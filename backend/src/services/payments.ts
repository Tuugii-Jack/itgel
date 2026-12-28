import type { Payment, PaymentKind, PaymentMethod, Prisma } from '@prisma/client';
import { prisma } from '../prisma.js';
import { beginActorIdempotency, hashActorPayload } from '../lib/actorIdempotency.js';
import { audit } from '../lib/audit.js';
import { conflict, notFound } from '../lib/errors.js';
import { assertRefundable, computeTotals, recalcOrderTotals, type OrderTotals } from './money.js';
import { confirmPaidOrder } from '../modules/orders/autoConfirm.js';
import { commitOrderReadyStock, releaseItemReadyStock } from './stockHold.js';
import { assertNoOpenLatePayment, recordLatePaymentAlert } from './paymentAlertKinds.js';
import { syncOrderCargoFee } from './cargoFee.js';
import { lockOrder } from '../lib/orderLock.js';
import { handedQtyOf } from '../lib/itemQty.js';
import { lockedTransaction } from '../lib/retryDeadlock.js';
import { qtyWithCourier, WITH_COURIER_WORDS } from '../modules/deliveries/withCourier.js';

type Tx = Prisma.TransactionClient;

export interface RecordPaymentInput {
  orderId: string;
  kind: PaymentKind;
  amount: number;
  method?: PaymentMethod;
  reference?: string | null;
  qpayInvoiceId?: string;
  note?: string | null;
  actor: string;
  payeeKind?: 'SHOP' | 'LEASING' | null;
  /** Залруулж байгаа төлбөр. `kind` нь `REFUND`. */
  correctsId?: string;
}

/**
 * Дэвтэрт мөр нэмж, захиалгын дүнг дахин бодно.
 * Мөр устгагдахгүй — алдаатай бичилтийг эсрэг мөрөөр залруулна.
 */
export async function recordPayment(
  input: RecordPaymentInput,
): Promise<{ payment: Payment; totals: OrderTotals }> {
  const result = await lockedTransaction(async (tx) => {
    await lockOrder(tx, input.orderId);
    return recordPaymentWithTotals(tx, input);
  });

  if (input.kind === 'PAYMENT') {
    await confirmPaidOrder(input.orderId, input.actor, { fresh: true });
  }
  return result;
}

const REFUND_KIND = 'MANUAL_REFUND';

/**
 * Захиалгын хуудаснаас гараар бүртгэх буцаалт. Хоцорсон төлбөр шийдэгдээгүй бол 409.
 * `once` — нэг маягтын түлхүүр: хариу нь тасарсны дараа дахин ирсэн хүсэлт хоёр дахь буцаалт бичихгүй, анхныхыг буцаана.
 */
export async function recordManualRefund(
  input: Omit<RecordPaymentInput, 'kind'>,
  role?: string,
  once?: { actorId: string; key: string },
): Promise<{ payment: Payment; totals: OrderTotals }> {
  // Түгжээ хүлээж байх хооронд анхааруулга шийдэгдэж болзошгүй тул хүсэлт ИРСЭН мөчид ч шалгана.
  await assertNoOpenLatePayment(prisma, input.orderId, role);
  return prisma.$transaction(async (tx) => {
    await lockOrder(tx, input.orderId);
    const payloadHash = hashActorPayload([input.orderId, input.amount, input.method ?? null, input.reference ?? null, input.note ?? null]);
    const attempt = once && (await beginActorIdempotency(tx, { kind: REFUND_KIND, ...once, payloadHash }));
    if (attempt && !attempt.created) {
      const { paymentId } = attempt.record.response as { paymentId: string };
      return { payment: await tx.payment.findUniqueOrThrow({ where: { id: paymentId } }), totals: await recalcOrderTotals(tx, input.orderId) };
    }
    await assertNoOpenLatePayment(tx, input.orderId, role);
    const saved = await recordPaymentWithTotals(tx, { ...input, kind: 'REFUND' });
    if (attempt) await tx.actorIdempotency.update({ where: { id: attempt.record.id }, data: { response: { paymentId: saved.payment.id } } });
    return saved;
  });
}

/** Caller must hold lockOrder for the whole read/check/write transaction. */
export async function recordPaymentWithTotals(
  tx: Tx,
  input: RecordPaymentInput,
): Promise<{ payment: Payment; totals: OrderTotals }> {
  if (!Number.isSafeInteger(input.amount) || input.amount <= 0) {
    throw conflict('Дүн 0-ээс их бүхэл тоо байх ёстой.');
  }

  const order = await tx.order.findFirst({
    where: { id: input.orderId },
    select: {
      id: true,
      code: true,
      status: true,
      deletedAt: true,
      subtotal: true,
      deliveryFee: true,
      storageFee: true,
      cargoFee: true,
      leasingFee: true,
      paidAmount: true,
      refundedAmount: true,
      isLeasing: true,
      payeeKind: true,
    },
  });
  if (!order) throw notFound('Захиалга олдсонгүй.');

  if (input.kind === 'REFUND') {
    assertRefundable(computeTotals(order), input.amount);
    if (input.payeeKind) {
      const legacyPayee = order.isLeasing || order.payeeKind === 'LEASING' ? 'LEASING' : 'SHOP';
      const own = await tx.payment.groupBy({
        by: ['kind'],
        where: { orderId: order.id, OR: [{ payeeKind: input.payeeKind }, ...(input.payeeKind === legacyPayee ? [{ payeeKind: null }] : [])] },
        _sum: { amount: true },
      });
      const available = own.reduce((sum, row) => sum + (row.kind === 'PAYMENT' ? 1 : -1) * (row._sum.amount ?? 0), 0);
      if (input.amount > Math.max(0, available)) throw conflict('Энэ хүлээн авагчид орсон мөнгөнөөс их дүнг буцаах боломжгүй.');
    }
  }

  const payment = await tx.payment.create({
    data: {
      orderId: order.id,
      kind: input.kind,
      amount: input.amount,
      method: input.method ?? 'BANK_TRANSFER',
      reference: input.reference ?? null,
      qpayInvoiceId: input.qpayInvoiceId,
      note: input.note ?? null,
      payeeKind: input.payeeKind ?? null,
      correctsId: input.correctsId,
      // Хэрэглэгчид шилжүүлэх буцаалтын жагсаалт `admin:` мөрүүдээс гардаг: залруулга тэнд орж болохгүй.
      actor: input.correctsId ? input.actor.replace(/^admin:/, 'correction:') : input.actor,
    },
  });

  const totals = await recalcOrderTotals(tx, order.id);

  if (input.kind === 'PAYMENT') {
    if (order.status === 'CANCELLED' || order.deletedAt) {
      // Мөнгийг бүртгээд хүнд мэдэгдэнэ. Бараа, төлөвийг хүн шийдэх хүртэл хөдөлгөхгүй.
      await recordLatePaymentAlert(tx, {
        orderId: order.id,
        deleted: order.deletedAt != null,
        amount: input.amount,
        qpayInvoiceId: input.qpayInvoiceId,
        reference: input.reference,
        actor: input.actor,
      });
    } else {
      await commitOrderReadyStock(tx, order, input.actor);
    }
  }

  await audit(
    {
      actor: input.actor,
      action: input.correctsId ? 'PAYMENT_CORRECTED' : input.kind === 'PAYMENT' ? 'PAYMENT_RECORDED' : 'REFUND_RECORDED',
      entity: 'Order',
      entityId: order.id,
      after: {
        code: order.code,
        amount: input.amount,
        method: payment.method,
        reference: payment.reference,
        ...(input.correctsId && { paymentId: input.correctsId, reason: input.note }),
        dueAmount: totals.dueAmount,
      },
    },
    tx,
  );

  return { payment, totals };
}

/**
 * Захиалгын нэг мөрийг цуцлана.
 * Бэлэн барааны үлдэгдлийг буцааж нэмнэ. Бүх мөр цуцлагдвал захиалга өөрөө цуцлагдана.
 */
export async function cancelOrderItem(input: {
  orderId: string;
  itemId: string;
  reason?: string | null;
  actor: string;
  /** Мөрийн дүнг автоматаар буцаах эсэх. */
  refund: boolean;
  role?: string;
}): Promise<{ totals: OrderTotals; orderCancelled: boolean; refunded: number }> {
  if (input.refund) await assertNoOpenLatePayment(prisma, input.orderId, input.role);
  // Сүүлийн мөр бол захиалга бүхэлдээ цуцлагдана — QPay-ийн QR-ыг transaction-аас өмнө хаана.
  const live = await prisma.orderItem.findMany({
    where: {
      orderId: input.orderId, cancelledAt: null,
      order: { deletedAt: null, status: { notIn: ['HANDED_OVER', 'CANCELLED'] } },
    },
    select: { id: true, qty: true, handedOverQty: true, handedOverAt: true },
  });
  const [last] = live;
  // (cancel → qpay → payments тойргийг таслахын тулд дуудах үедээ ачаална.)
  const { assertCancelStillSafe, prepareOrderCancel } = await import('../modules/orders/cancel.js');
  const closed = live.length === 1 && last!.id === input.itemId && handedQtyOf(last!) === 0
    ? await prepareOrderCancel(input.orderId, { mode: 'manual' })
    : null;

  const result = await lockedTransaction(async (tx) => {
    await lockOrder(tx, input.orderId);
    const order = await tx.order.findFirst({
      where: { id: input.orderId, deletedAt: null },
      select: { id: true, code: true, status: true },
    });
    if (!order) throw notFound('Захиалга олдсонгүй.');
    if (order.status === 'HANDED_OVER') {
      throw conflict('Хүлээлгэн өгсөн захиалгын мөрийг цуцлах боломжгүй.');
    }

    const item = await tx.orderItem.findFirst({
      where: { id: input.itemId, orderId: order.id },
      include: { round: { include: { skuStocks: true, product: { select: { name: true } } } } },
    });
    if (!item) throw notFound('Захиалгын мөр олдсонгүй.');
    if (item.cancelledAt) throw conflict('Энэ мөр аль хэдийн цуцлагдсан байна.');
    if (handedQtyOf(item) > 0) {
      throw conflict('Хүлээлгэн өгсөн барааг цуцлах боломжгүй.');
    }
    if ((await qtyWithCourier(tx, { id: item.id })).size > 0) throw conflict(`Энэ бараа ${WITH_COURIER_WORDS}`, { code: 'WITH_COURIER' });

    const lineTotal = item.unitPrice * item.qty;

    const cancelled = await tx.orderItem.updateMany({
      where: { id: item.id, cancelledAt: null, handedOverQty: 0, handedOverAt: null },
      data: { cancelledAt: new Date(), cancelReason: input.reason ?? null },
    });
    if (cancelled.count !== 1) {
      throw conflict('Энэ мөрийн төлөв өөрчлөгдсөн байна. Дахин ачаална уу.');
    }

    // Бэлэн бараа байсан бол үлдэгдлийг тухайн тойрогт нь буцаана.
    if (item.round && item.round.closeAt === null && order.status !== 'CANCELLED') {
      await releaseItemReadyStock(tx, {
        id: item.id,
        qty: item.qty,
        stockHold: item.stockHold,
        round: item.round,
        selections: item.selections,
        size: item.size,
        color: item.color,
      });
    }

    let refunded = 0;
    if (input.refund && lineTotal > 0) {
      await assertNoOpenLatePayment(tx, order.id, input.role);
      const before = await tx.order.findUniqueOrThrow({
        where: { id: order.id },
        select: { subtotal: true, deliveryFee: true, storageFee: true, cargoFee: true, leasingFee: true, paidAmount: true, refundedAmount: true },
      });
      // Цэвэр орлогоос хэтрэхгүй хэмжээгээр л буцаана.
      const refundable = Math.min(lineTotal, computeTotals(before).netPaid);
      if (refundable > 0) {
        await tx.payment.create({
          data: {
            orderId: order.id,
            kind: 'REFUND',
            amount: refundable,
            method: 'BANK_TRANSFER',
            note: `Мөр цуцлагдсан: ${item.nameSnapshot}`,
            actor: input.actor,
          },
        });
        refunded = refundable;
      }
    }

    const remaining = await tx.orderItem.count({
      where: { orderId: order.id, cancelledAt: null },
    });

    let orderCancelled = false;
    if (remaining === 0 && order.status !== 'CANCELLED') {
      if (!closed) throw conflict('Захиалгын мөрүүд өөрчлөгдсөн байна. Дахин ачаалаад оролдоно уу.');
      await assertCancelStillSafe(tx, order.id, closed);
      await tx.order.update({
        where: { id: order.id },
        data: { status: 'CANCELLED', cancelledAt: new Date() },
      });
      orderCancelled = true;
    } else {
      await syncOrderCargoFee(tx, order.id);
    }

    const totals = await recalcOrderTotals(tx, order.id);

    await audit(
      {
        actor: input.actor,
        action: 'ITEM_CANCELLED',
        entity: 'Order',
        entityId: order.id,
        before: { item: item.nameSnapshot, qty: item.qty, lineTotal },
        after: {
          reason: input.reason,
          refunded,
          remainingItems: remaining,
          orderCancelled,
          dueAmount: totals.dueAmount,
        },
      },
      tx,
    );

    return { totals, orderCancelled, refunded };
  });

  return result;
}

/** Захиалгын төлбөрийн дэвтэр. */
export async function listPayments(orderId: string): Promise<Payment[]> {
  return prisma.payment.findMany({
    where: { orderId },
    orderBy: { createdAt: 'asc' },
  });
}

export function serializePayment(payment: Payment) {
  return {
    id: payment.id,
    kind: payment.kind,
    amount: payment.amount,
    /** Дэвтэрт харагдах чиглэлтэй дүн. */
    signedAmount: payment.kind === 'REFUND' ? -payment.amount : payment.amount,
    method: payment.method,
    payeeKind: payment.payeeKind,
    reference: payment.reference,
    note: payment.note,
    actor: payment.actor,
    correctsId: payment.correctsId,
    createdAt: payment.createdAt.toISOString(),
  };
}

/** Tx дотроос дуудахад зориулсан хувилбар — захиалга үүсгэх урсгалд хэрэглэнэ. */
export async function recordPaymentInTx(tx: Tx, input: RecordPaymentInput): Promise<Payment> {
  return tx.payment.create({
    data: {
      orderId: input.orderId,
      kind: input.kind,
      amount: input.amount,
      method: input.method ?? 'BANK_TRANSFER',
      reference: input.reference ?? null,
      note: input.note ?? null,
      actor: input.actor,
    },
  });
}
