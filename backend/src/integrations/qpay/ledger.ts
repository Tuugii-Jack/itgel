import type { Prisma } from '@prisma/client';
import { audit } from '../../lib/audit.js';
import { AppError, conflict, notFound } from '../../lib/errors.js';
import { lockOrder } from '../../lib/orderLock.js';
import { prisma } from '../../prisma.js';
import { overpaidAmount, qpayInvoiceMoney, shopShareOf } from '../../services/money.js';
import { confirmPaidOrder } from '../../modules/orders/autoConfirm.js';
import { flagUnrecordedQpay, recordOverpaidQpay, resolveUnrecordedQpay } from '../../services/paymentAlertKinds.js';
import { recordPaymentWithTotals } from '../../services/payments.js';
import { applySettlementQpayPayment } from '../../services/itgelSettlementPay.js';
import {
  cancelQpayInvoice,
  cancelQpayPayment,
  checkQpayInvoice,
  getQpayPayment,
  qpayAccountForOrder,
  qpayErrorCodeOf,
  refundQpayPayment,
  type QpayAccountKind,
  type QpayPaymentDetail,
} from './client.js';
import { lockedTransaction } from '../../lib/retryDeadlock.js';
import { applyCombinedPayment, closeOnQpay, COMBINED, combinedRefundRefused } from './combined.js';

/** Keep invoice ownership after replacement, cancellation, or a payment-method switch. */
export async function rememberQpayInvoice(
  orderId: string | null,
  invoiceId: string,
  account: QpayAccountKind,
  client: Pick<typeof prisma, 'qpayInvoice'> = prisma,
  extras?: { purpose?: string; amount?: number; settlementPaymentId?: string },
): Promise<void> {
  const invoice = await client.qpayInvoice.upsert({
    where: { id: invoiceId },
    create: {
      id: invoiceId,
      orderId: orderId ?? undefined,
      account,
      purpose: extras?.purpose ?? 'ORDER',
      amount: extras?.amount ?? 0,
      settlementPaymentId: extras?.settlementPaymentId ?? undefined,
    },
    update: {},
  });
  if (orderId && invoice.orderId && invoice.orderId !== orderId) {
    throw conflict('QPay нэхэмжлэл өөр захиалга эсвэл данстай холбогдсон байна.');
  }
  if (invoice.account !== account) {
    throw conflict('QPay нэхэмжлэл өөр захиалга эсвэл данстай холбогдсон байна.');
  }
}

/** QPay дээр хаагдсан нь батлагдсан нэхэмжлэлийг тэмдэглэж, захиалгын идэвхтэй QR-аас салгана. */
export async function markQpayInvoicesCancelled(orderId: string, invoiceIds: string[]): Promise<void> {
  if (invoiceIds.length === 0) return;
  await prisma.qpayInvoice.updateMany({
    where: { id: { in: invoiceIds }, cancelledAt: null },
    data: { cancelledAt: new Date() },
  });
  await prisma.order.updateMany({
    where: { id: orderId, qpayInvoiceId: { in: invoiceIds } },
    data: { qpayInvoiceId: null, qpayInvoiceAt: null },
  });
  await prisma.order.updateMany({
    where: { id: orderId, qpayCargoInvoiceId: { in: invoiceIds } },
    data: { qpayCargoInvoiceId: null },
  });
}

const RECORDED = 'Таны төлбөр орсон байна. Хуудсаа шинэчилж захиалгаа шалгана уу.';

type ReplacedShare = { orderId: string; purpose: 'ORDER' | 'CARGO' };
/** Шинэ QR-тай зэрэг төлөгдөж болохгүй хуучин QR-ууд: ижил зориулалтынх ба захиалгыг агуулсан нийтийн. */
const replacedWhere = (orders: readonly ReplacedShare[]): Prisma.QpayInvoiceWhereInput => ({
  cancelledAt: null, payments: { none: { kind: 'PAYMENT' } },
  OR: [...orders.map(({ orderId, purpose }) => ({ orderId, purpose })), { purpose: COMBINED, shares: { some: { orderId: { in: orders.map((row) => row.orderId) } } } }],
});

/**
 * Шинэ QR-ыг захиалгын түгжээн дотор бүртгэх үед үлдсэн хуучнууд (`tried` — өмнө нь хаах гэж оролдсон). Зөвхөн эднийг хаана:
 * дараа нь гарсныг ч хаавал зэрэг гаргасан төхөөрөмжүүд бие биеийнхээ QR-ыг хааж, нэг ч үлдэхгүй.
 */
export async function racedInvoices(tx: Prisma.TransactionClient, orders: readonly ReplacedShare[], ownId: string, tried: readonly string[]): Promise<string[]> {
  const rows = await tx.qpayInvoice.findMany({ where: { ...replacedWhere(orders), id: { notIn: [ownId, ...tried] } }, select: { id: true } });
  return rows.map((row) => row.id);
}

/**
 * Захиалгуудын хаагдаагүй хуучин QR-уудыг хаана (`only` өгвөл зөвхөн тэднийг), оролдсон нэхэмжлэлүүдийг буцаана.
 * QPay хаахаас татгалзвал төлөгдсөн байж болно: мөнгийг бүртгээд 409, эс бөгөөс хэрэглэгч хоёр төлнө.
 */
export async function closeReplacedInvoices(orders: readonly ReplacedShare[], opts: { deadlineMs: number; only?: readonly string[] }): Promise<string[]> {
  const open = await prisma.qpayInvoice.findMany({
    where: { ...replacedWhere(orders), ...(opts.only && { id: { in: [...opts.only] } }) },
    orderBy: { createdAt: 'desc' },
    take: 5 * orders.length,
  });
  const owner = new Map(open.map((row) => [row.id, row.orderId]));
  const { closed, recorded, disputed } = await closeOnQpay(open, opts.deadlineMs, (row, amount, reference, actor) => applyQpayPayment(owner.get(row.id) ?? '', row.id, amount, reference, actor));
  for (const id of closed) if (owner.get(id)) await markQpayInvoicesCancelled(owner.get(id)!, [id]);
  if (recorded) throw conflict(RECORDED, { code: 'QPAY_PAYMENT_RECORDED' });
  if (disputed) {
    throw conflict('Таны төлбөр QPay дээр шалгагдаж байна. Хэдэн минутын дараа «Төлбөр шалгах» дарна уу.', { code: 'QPAY_PAYMENT_PENDING' });
  }
  return open.map((row) => row.id);
}

/**
 * Карго үнэ зассаны дараа: хуучин дүнтэй нээлттэй QR-уудыг хаана, нийтийнхийг ч (`closeStaleCombined`). Төлөгдсөн нь илэрвэл бүртгэнэ.
 * QPay хариу өгөхгүй бол үлдсэн тоог буцаана: дуудагч хүнд хэлнэ. Лизингийн барааны QR-т карго ордоггүй тул хөндөхгүй.
 */
export async function closeStaleInvoices(orderIds: readonly string[], { deadlineMs = 8_000 }: { deadlineMs?: number } = {}): Promise<{ closed: number; left: number }> {
  if (orderIds.length === 0) return { closed: 0, left: 0 };
  const open = await prisma.qpayInvoice.findMany({
    where: { orderId: { in: [...orderIds] }, cancelledAt: null, purpose: { in: ['ORDER', 'CARGO'] }, payments: { none: { kind: 'PAYMENT' } } },
    include: { order: true }, orderBy: { createdAt: 'desc' },
  });
  const stale = open.filter(({ order, purpose, amount }) => {
    const now = order && (shopShareOf(order) ?? { amount: Math.max(0, order.dueAmount), purpose: 'ORDER' });
    return now ? now.purpose === purpose && now.amount !== amount : false;
  });
  const owner = new Map(stale.map((row) => [row.id, row.orderId!])), until = Date.now() + deadlineMs;
  let closed = 0;
  for (let i = 0; i < stale.length && Date.now() < until; i += 10) {
    const result = await closeOnQpay(stale.slice(i, i + 10), Math.max(1_000, until - Date.now()), (row, amount, reference, actor) => applyQpayPayment(owner.get(row.id)!, row.id, amount, reference, actor));
    for (const id of result.closed) await markQpayInvoicesCancelled(owner.get(id)!, [id]);
    closed += result.closed.length;
  }
  const rest = await prisma.qpayInvoice.count({ where: { id: { in: stale.map((row) => row.id) }, cancelledAt: null, payments: { none: { kind: 'PAYMENT' } } } });
  return { closed, left: rest };
}

/** amount is QPay's cumulative paid amount for this invoice, never the order balance. */
export async function applyQpayPayment(
  orderId: string,
  invoiceId: string,
  amount: number,
  paymentRef?: string,
  actor = 'system:qpay',
  /** Цуцлах гэж байгаа захиалга: шинэ мөнгө илрээгүй бол баталгаажуулахгүй. */
  options: { cancelling?: boolean } = {},
): Promise<boolean> {
  if (!Number.isSafeInteger(amount) || amount <= 0) return false;
  const invoiceMeta = await prisma.qpayInvoice.findUnique({ where: { id: invoiceId } });
  if (invoiceMeta?.purpose === 'ITGEL_SETTLEMENT') {
    return applySettlementQpayPayment(invoiceId, amount, actor, paymentRef);
  }
  if (invoiceMeta?.purpose === COMBINED) return applyCombinedPayment(invoiceId, amount, paymentRef, actor, options);
  // QPay мөнгө орсныг баталсан: бүртгэж чадаагүй шалтгаан юу ч байсан хүнд харагдана. Дахин мэдэгдэл бүрд давтагдахгүй.
  const flag = (reason: string, owner: string | null = orderId) =>
    flagUnrecordedQpay({ orderId: owner, invoiceId, amount, reference: paymentRef, reason, actor })
      .catch((error: unknown) => console.error(`[qpay] ${invoiceId} төлөгдсөн ч анхааруулга үүссэнгүй:`, error));
  const recorded = await lockedTransaction(async (tx) => {
    await lockOrder(tx, orderId);
    const order = await tx.order.findFirst({
      where: { id: orderId },
      select: { id: true, isLeasing: true, payeeKind: true, status: true, deletedAt: true },
    });
    if (!order) return null;
    const invoice = await tx.qpayInvoice.findUnique({ where: { id: invoiceId } });
    if (invoice && invoice.orderId && invoice.orderId !== orderId) {
      throw conflict('QPay нэхэмжлэлийн захиалга зөрсөн.');
    }
    const account = (invoice?.account as QpayAccountKind | undefined) ?? qpayAccountForOrder(order);
    const purpose = invoice?.purpose ?? 'ORDER';
    if (purpose === 'CARGO' && account !== 'shop') {
      throw conflict('Карго нэхэмжлэл Итгэлийн QPay данстай байх ёстой.');
    }
    if (purpose === 'ORDER' && order.isLeasing && account !== 'leasing' && order.payeeKind === 'LEASING') {
      throw conflict('Лизингийн нэхэмжлэл лизингийн QPay данстай байх ёстой.');
    }
    if (!invoice) await rememberQpayInvoice(orderId, invoiceId, account, tx, { purpose });

    const payeeKind = account === 'shop' || purpose === 'CARGO' ? 'SHOP' : 'LEASING';

    // Associate legacy records before calculating the already recorded cumulative amount.
    const reference = paymentRef ?? `qpay:${invoiceId}`;
    await tx.payment.updateMany({
      where: {
        orderId, kind: 'PAYMENT', method: 'QPAY', qpayInvoiceId: null,
        reference: { in: [...new Set([reference, `qpay:${invoiceId}`])] },
      },
      data: { qpayInvoiceId: invoiceId, payeeKind },
    });
    const previous = await tx.payment.aggregate({
      where: { orderId, kind: 'PAYMENT', qpayInvoiceId: invoiceId },
      _sum: { amount: true },
    });
    const payAmount = amount - (previous._sum.amount ?? 0);
    if (payAmount <= 0) return false;

    await recordPaymentWithTotals(tx, {
      orderId, kind: 'PAYMENT', amount: payAmount, method: 'QPAY',
      reference, qpayInvoiceId: invoiceId, note: 'QPay автомат бүртгэл', actor,
      payeeKind,
    });
    await audit({
      actor, action: 'QPAY_PAID', entity: 'Order', entityId: orderId,
      after: { invoiceId, amount: payAmount, reference, purpose, payeeKind },
    }, tx);
    await resolveUnrecordedQpay(tx, invoiceId, actor);
    // Цуцлагдсан захиалгад орсон мөнгө бүхэлдээ өөр анхааруулгатай (`recordLatePaymentAlert`).
    if (order.status !== 'CANCELLED' && !order.deletedAt) {
      const now = await tx.order.findUniqueOrThrow({
        where: { id: orderId },
        select: {
          isLeasing: true, payeeKind: true, subtotal: true, leasingFee: true, storageFee: true, cargoFee: true,
          paidAmount: true, refundedAmount: true, shopPaidAmount: true,
        },
      });
      const extra = Math.min(payAmount, overpaidAmount(now, payeeKind));
      if (extra > 0) await recordOverpaidQpay(tx, { orderId, invoiceId, amount: extra, reference, actor });
    }
    return true;
  }).catch(async (error: unknown) => {
    await flag(error instanceof AppError ? error.message : 'Систем бүртгэж чадсангүй. QPay дахин мэдэгдэхэд бүртгэгдвэл өөрөө хаагдана.');
    throw error;
  });
  if (recorded === null) {
    await flag('Энэ нэхэмжлэлийн захиалга олдсонгүй.', null);
    return false;
  }
  if (recorded || !options.cancelling) {
    // Мөнгө аль хэдийн бүртгэгдсэн: хэрэглэгч, QPay-д алдаа өгөхгүй. Унавал цаг тутмын cron гүйцээнэ.
    await confirmPaidOrder(orderId, actor, { fresh: recorded }).catch((error: unknown) =>
      console.error(`[qpay] ${orderId} төлбөр бүртгэгдсэн ч баталгаажсангүй:`, error));
  }
  return recorded;
}

export async function findOrderByQpayInvoice(invoiceId: string) {
  if (!invoiceId) return null;
  const select = {
      id: true,
      code: true,
      dueAmount: true,
      paidAmount: true,
      qpayInvoiceId: true,
      qpayInvoiceAt: true,
      isLeasing: true,
      payeeKind: true,
      deletedAt: true,
    } as const;
  const invoice = await prisma.qpayInvoice.findUnique({
    where: { id: invoiceId },
    include: { order: { select } },
  });
  if (invoice) {
    if (!invoice.order) {
      return {
        id: '',
        code: '',
        dueAmount: 0,
        paidAmount: 0,
        qpayInvoiceId: invoice.id,
        qpayInvoiceAt: invoice.createdAt,
        isLeasing: false,
        payeeKind: 'SHOP' as const,
        deletedAt: null,
        qpayAccount: invoice.account as QpayAccountKind,
        purpose: invoice.purpose,
      };
    }
    return { ...invoice.order, qpayAccount: invoice.account as QpayAccountKind, purpose: invoice.purpose };
  }
  // Устгасан захиалгад ч мөнгө нь бүртгэгдэж, «Шалгах төлбөр» үүснэ.
  const order = await prisma.order.findFirst({ where: { qpayInvoiceId: invoiceId }, select });
  return order ? { ...order, qpayAccount: qpayAccountForOrder(order), purpose: 'ORDER' } : null;
}

/** Нэхэмжлэлийг QPay дээр цуцалж, захиалгаас id-г авна. */
export async function cancelStoredQpayInvoice(
  orderId: string,
  actor: string,
): Promise<{ invoiceId: string }> {
  const order = await prisma.order.findFirst({
    where: { id: orderId, deletedAt: null },
    select: { id: true, code: true, qpayInvoiceId: true, isLeasing: true, payeeKind: true },
  });
  if (!order) throw notFound('Захиалга олдсонгүй.');
  if (!order.qpayInvoiceId) throw conflict('QPay нэхэмжлэл алга.');

  await rememberQpayInvoice(order.id, order.qpayInvoiceId, qpayAccountForOrder(order));
  await cancelQpayInvoice(order.qpayInvoiceId, {
    kind: qpayAccountForOrder(order),
  });

  await markQpayInvoicesCancelled(order.id, [order.qpayInvoiceId]);

  await audit({
    actor,
    action: 'QPAY_INVOICE_CANCELLED',
    entity: 'Order',
    entityId: order.id,
    after: { code: order.code, invoiceId: order.qpayInvoiceId },
  });

  return { invoiceId: order.qpayInvoiceId };
}

/**
 * QPay дээрх төлбөрийг буцаасны дараа дэвтэрт REFUND бичнэ.
 * QPay амжилттай болсны дараа дуудна — дэвтрийн алдааг 500 болгохгүй.
 */
export async function recordQpayRefund(input: {
  invoiceId: string | null;
  paymentId: string;
  amount: number;
  actor: string;
  note: string;
}): Promise<{ orderId: string | null; orderCode: string | null; recorded: boolean; error: string | null }> {
  if (!input.invoiceId) {
    return { orderId: null, orderCode: null, recorded: false, error: null };
  }

  const order = await findOrderByQpayInvoice(input.invoiceId);
  if (!order) {
    return { orderId: null, orderCode: null, recorded: false, error: null };
  }

  const reference = `qpay-refund:${input.paymentId}`;
  if (order.purpose === 'ITGEL_SETTLEMENT' || !order.id) {
    return { orderId: null, orderCode: null, recorded: false,
      error: 'Итгэлд төлөх тооцооны буцаалтыг захиалгын дэвтэрт бичих боломжгүй.' };
  }

  const amount = input.amount;
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    return { orderId: order.id, orderCode: order.code, recorded: false, error: null };
  }

  try {
    const recorded = await lockedTransaction(async (tx) => {
      await lockOrder(tx, order.id);
      // Давхар хүсэлт шалгалт + бичилт хоёрыг нэг түгжээний дотор гүйцэтгэнэ.
      const existing = await tx.payment.findFirst({
        where: { orderId: order.id, reference, kind: 'REFUND' },
      });
      if (existing) return false;
      await assertInvoiceNotRefunded(tx, order.id, input.invoiceId!, amount);
      await rememberQpayInvoice(order.id, input.invoiceId!, order.qpayAccount, tx);
      await recordPaymentWithTotals(tx, {
        orderId: order.id,
        kind: 'REFUND',
        amount,
        method: 'QPAY',
        reference,
        qpayInvoiceId: input.invoiceId!,
        payeeKind: order.qpayAccount === 'shop' ? 'SHOP' : 'LEASING',
        note: input.note,
        actor: input.actor,
      });
      return true;
    });
    return { orderId: order.id, orderCode: order.code, recorded, error: null };
  } catch (e) {
    const message = e instanceof AppError ? e.message : 'Дэвтэрт буцаалт бичиж чадсангүй.';
    return { orderId: order.id, orderCode: order.code, recorded: false, error: message };
  }
}

/**
 * Дэвтэрт энэ нэхэмжлэлийн буцаалт аль хэдийн байгаа бол («Шалгах төлбөр»-өөс бүртгэсэн г.м.) дахин
 * буцаахгүй. Төлбөр нь дэвтэрт ороогүй нэхэмжлэлд хамаарахгүй — тэр нь өмнөх шалгалтаар явна.
 */
async function assertInvoiceNotRefunded(
  client: Pick<typeof prisma, 'payment'>,
  orderId: string,
  invoiceId: string,
  amount: number,
): Promise<void> {
  const money = await qpayInvoiceMoney(client, orderId, invoiceId);
  if (money.refunded > 0 && money.left < amount) {
    throw conflict(
      'Энэ QPay төлбөрийн буцаалт дэвтэрт аль хэдийн бүртгэгдсэн тул дахин буцаахгүй. ' +
        'Мөнгийг үнэхээр буцаагаагүй бол QPay-ийн порталаас буцаана уу.',
    );
  }
}

/** QPay дээр төлбөр цуцлах/буцаах, олдвол дэвтэрт REFUND бичнэ. */
export async function reverseQpayPayment(input: {
  paymentId: string;
  mode: 'cancel' | 'refund';
  actor: string;
  kind?: QpayAccountKind;
  /** Захиалгын endpoint дээр төлбөрийн харьяаллыг QPay буцаахаас ӨМНӨ шалгана. */
  expectedOrderId?: string;
}): Promise<{
  payment: QpayPaymentDetail;
  recorded: boolean;
  orderId: string | null;
  orderCode: string | null;
  ledgerError: string | null;
}> {
  const kind = input.kind ?? 'shop';
  const payment = await getQpayPayment(input.paymentId, kind);
  const order = payment.invoiceId ? await findOrderByQpayInvoice(payment.invoiceId) : null;
  if (input.expectedOrderId && order?.purpose !== COMBINED && order?.id !== input.expectedOrderId) {
    throw conflict('QPay төлбөр энэ захиалгад хамаарахгүй.');
  }
  if (order && order.qpayAccount !== kind) {
    throw conflict('QPay төлбөрийн данс зөрсөн.');
  }
  if (order?.purpose === COMBINED) throw combinedRefundRefused();
  if (order?.purpose === 'ITGEL_SETTLEMENT') {
    throw conflict('Итгэлд төлөх тооцооны төлбөрийг захиалгын буцаалтаар буцаах боломжгүй.');
  }
  // Жинхэнэ мөнгө хөдлөхөөс ӨМНӨ шалгана.
  if (order?.id && payment.invoiceId) await assertInvoiceNotRefunded(prisma, order.id, payment.invoiceId, payment.amount);
  if (input.mode === 'cancel') await cancelQpayPayment(input.paymentId, kind);
  else await refundQpayPayment(input.paymentId, kind);

  const ledger = await recordQpayRefund({
    invoiceId: payment.invoiceId,
    paymentId: input.paymentId,
    amount: payment.amount,
    actor: input.actor,
    note: input.mode === 'cancel' ? 'QPay төлбөр цуцалсан' : 'QPay буцаалт',
  });

  return {
    payment,
    recorded: ledger.recorded,
    orderId: ledger.orderId,
    orderCode: ledger.orderCode,
    ledgerError: ledger.error,
  };
}
