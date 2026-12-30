/**
 * «Шалгах төлбөр» — хүн шийдэх ёстой мөнгөний анхааруулга (`MoneyException`).
 * Мөнгийг хэзээ ч автоматаар буцаахгүй: буцаалт нь зөвхөн дэвтрийн бичилт.
 */
import { orderTitle, withoutCode } from '../lib/orderWords.js';
import type { Prisma } from '@prisma/client';
import { prisma } from '../prisma.js';
import { audit } from '../lib/audit.js';
import { isOwnerRole } from '../lib/adminRoles.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { orderParts, partsText, TRANSIT_ROUND } from '../modules/orders/state.js';
import { lockOrder } from '../lib/orderLock.js';
import { confirmPaidOrder } from '../modules/orders/autoConfirm.js';
import { revertOrderStatusInTx } from '../modules/orders/lifecycle.js';
import { overpaidAmount, qpayInvoiceMoney } from './money.js';
import { alertLabel } from './paymentAlertKinds.js';
import { recordPaymentWithTotals } from './payments.js';
import { commitOrderReadyStock } from './stockHold.js';
import { lockedTransaction } from '../lib/retryDeadlock.js';

export type PaymentAlertAction = 'RESTORE' | 'REFUND' | 'CLOSE';

type AlertOrder = { status: string; isLeasing: boolean; payeeKind: string };

/** Лизингийн мөнгийг ADMIN бичдэггүй — одоогийн буцаалтын дүрэм энд ч үйлчилнэ. */
function canRefund(order: AlertOrder, role: string | undefined): boolean {
  return isOwnerRole(role) || !(order.isLeasing || order.payeeKind === 'LEASING');
}

/** Буцаалтыг анхааруулгаас нь бүртгэж болох төрлүүд: мөнгө нь захиалгад бүртгэгдсэн. */
const REFUNDABLE = new Set(['LATE_AFTER_CANCEL', 'QPAY_OVERPAID']);

function actionsFor(kind: string, order: AlertOrder | null, role: string | undefined): PaymentAlertAction[] {
  // Хариуцагч сонгоход систем өөрөө хаадаг; эндээс хаавал тооцоо үүсэхгүй үлдэнэ.
  if (kind === 'SETTLEMENT_OWNER_MISSING') return [];
  if (!order || !REFUNDABLE.has(kind)) return ['CLOSE'];
  return [
    ...(kind === 'LATE_AFTER_CANCEL' && order.status === 'CANCELLED' ? (['RESTORE'] as const) : []),
    ...(canRefund(order, role) ? (['REFUND'] as const) : []),
    'CLOSE',
  ];
}

const alertOrderSelect = {
  id: true, code: true, status: true, deletedAt: true, isLeasing: true, payeeKind: true,
  paidAmount: true, refundedAmount: true, subtotal: true, leasingFee: true, storageFee: true, cargoFee: true,
  shopPaidAmount: true, batchId: true, batchOmittedAt: true,
  createdAt: true,
  items: { orderBy: { id: 'asc' }, select: { nameSnapshot: true, qty: true, arrivedQty: true, arrivedAt: true, handedOverQty: true, handedOverAt: true, cancelledAt: true, round: TRANSIT_ROUND } },
  customer: { select: { name: true, phone: true } },
} satisfies Prisma.OrderSelect;

export async function listPaymentAlerts(input: { page: number; pageSize: number; role?: string }) {
  const where = { status: 'OPEN' };
  const [total, rows] = await Promise.all([
    prisma.moneyException.count({ where }),
    prisma.moneyException.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (input.page - 1) * input.pageSize,
      take: input.pageSize,
      include: { order: { select: alertOrderSelect } },
    }),
  ]);
  return {
    total,
    rows: rows.map((row) => ({
      id: row.id,
      label: alertLabel(row.kind),
      amount: row.amount,
      note: withoutCode(row.note),
      reference: row.reference,
      createdAt: row.createdAt.toISOString(),
      settlement: row.kind.startsWith('SETTLEMENT_'),
      actions: actionsFor(row.kind, row.order, input.role),
      order: row.order && {
        id: row.order.id,
        code: row.order.code,
        title: orderTitle(row.order),
        statusLabel: partsText(orderParts(row.order)),
        deleted: row.order.deletedAt != null,
        customerName: row.order.customer.name?.trim() || row.order.customer.phone || 'Нэргүй',
      },
    })),
  };
}

export async function resolvePaymentAlert(input: {
  id: string;
  action: PaymentAlertAction;
  note?: string;
  actor: string;
  role?: string;
}): Promise<{ id: string; orderId: string | null }> {
  const note = input.note?.trim() || null;
  if (input.action === 'CLOSE' && !note) throw badRequest('Хаах шалтгаанаа бичнэ үү.');

  const orderId = await lockedTransaction(async (tx) => {
    const found = await tx.moneyException.findUnique({ where: { id: input.id }, select: { orderId: true } });
    if (!found) throw notFound('Анхааруулга олдсонгүй.');
    if (found.orderId) await lockOrder(tx, found.orderId);
    // Эхлээд эзэмшинэ: зэрэг дарсан хоёр админы нэг нь л үргэлжилнэ. Дараа нь алдаа гарвал буцна.
    const claimed = await tx.moneyException.updateMany({
      where: { id: input.id, status: 'OPEN' },
      data: { status: 'RESOLVED', resolvedAt: new Date(), resolvedBy: input.actor },
    });
    if (claimed.count !== 1) throw conflict('Энэ анхааруулгыг аль хэдийн шийдсэн байна.');
    const alert = await tx.moneyException.findUniqueOrThrow({
      where: { id: input.id }, include: { order: { select: alertOrderSelect } },
    });
    const { order } = alert;

    if (!actionsFor(alert.kind, order, input.role).includes(input.action)) {
      if (input.action === 'REFUND' && REFUNDABLE.has(alert.kind) && order) {
        throw forbidden('Лизинг захиалгын буцаалтыг эзэмшигч бүртгэнэ.');
      }
      if (input.action === 'RESTORE' && order && order.status !== 'CANCELLED') {
        throw conflict('Захиалга аль хэдийн идэвхтэй байна. «Хаах» сонгож тайлбарлана уу.');
      }
      throw conflict('Энэ анхааруулгыг ингэж шийдэх боломжгүй.');
    }

    if (input.action === 'RESTORE') await restoreOrder(tx, order!.id, { actor: input.actor, note });
    if (input.action === 'REFUND') {
      // Захиалгад өөр төлбөр байвал нийт үлдэгдэл хангалттай харагдана — нэхэмжлэлийнхийг нь тусад нь шалгана.
      const invoice = alert.qpayInvoiceId ? await qpayInvoiceMoney(tx, order!.id, alert.qpayInvoiceId) : null;
      if ((invoice?.left ?? Infinity) < alert.amount || order!.paidAmount - order!.refundedAmount < alert.amount) {
        throw conflict('Буцаах мөнгө үлдээгүй байна. Буцаалтыг өмнө нь бүртгэсэн бол «Хаах» сонгож тайлбарлана уу.');
      }
      const paid = alert.qpayInvoiceId
        ? await tx.payment.findFirst({
            where: { orderId: order!.id, kind: 'PAYMENT', qpayInvoiceId: alert.qpayInvoiceId },
            select: { payeeKind: true },
          })
        : null;
      const payeeKind = paid?.payeeKind ?? (order!.isLeasing || order!.payeeKind === 'LEASING' ? 'LEASING' : 'SHOP');
      // Захиалгын хуудаснаас буцаасан бол захиалгад мөнгө үлдсэн ч илүү нь үлдээгүй.
      if (alert.kind === 'QPAY_OVERPAID' && overpaidAmount(order!, payeeKind) < alert.amount) {
        throw conflict('Илүү төлсөн мөнгийг өмнө нь буцаасан байна. «Хаах» сонгож тайлбарлана уу.');
      }
      await recordPaymentWithTotals(tx, {
        orderId: order!.id,
        kind: 'REFUND',
        amount: alert.amount,
        qpayInvoiceId: alert.qpayInvoiceId ?? undefined,
        reference: `late-refund:${alert.id}`,
        note: note ?? (alert.kind === 'QPAY_OVERPAID' ? 'Илүү төлсөн мөнгийг буцаасан' : 'Цуцлагдсан захиалгад орсон мөнгийг буцаасан'),
        actor: input.actor,
        payeeKind,
      });
    }

    await audit({
      actor: input.actor,
      action: 'PAYMENT_ALERT_RESOLVED',
      entity: 'MoneyException',
      entityId: alert.id,
      before: { kind: alert.kind, status: 'OPEN' },
      after: { action: input.action, note, amount: alert.amount, orderId: order?.id ?? null, orderCode: order?.code ?? null },
    }, tx);
    return order?.id ?? null;
  });

  if (input.action === 'RESTORE' && orderId) {
    // Мөнгө нь бүрэн орсон бол баталгаажна. Сэргээлт өөрөө аль хэдийн хадгалагдсан.
    await confirmPaidOrder(orderId, input.actor, { fresh: true }).catch((error: unknown) =>
      console.error('[payment-alert] сэргээсэн захиалга баталгаажсангүй:', error));
  }
  return { id: input.id, orderId };
}

async function restoreOrder(
  tx: Prisma.TransactionClient,
  orderId: string,
  opts: { actor: string; note: string | null },
): Promise<void> {
  if ((await tx.orderItem.count({ where: { orderId, cancelledAt: null } })) === 0) {
    throw conflict('Бүх бараа нь тусдаа цуцлагдсан тул захиалгыг сэргээх боломжгүй.');
  }
  // Үлдэгдэл хүрэлцэхгүй бол энд 409 гарч, бүх өөрчлөлт буцна.
  const order = await revertOrderStatusInTx(tx, orderId, {
    actor: opts.actor,
    reason: opts.note ?? 'Хоцорч орсон төлбөрөөр сэргээсэн',
    restoreDeleted: true,
  });
  // Мөнгө нь орчихсон тул нөөцийг ердийн төлбөр шиг зарлагадана.
  await commitOrderReadyStock(tx, order, opts.actor);
}
