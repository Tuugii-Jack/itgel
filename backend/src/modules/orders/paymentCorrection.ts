import type { Payment, Prisma } from '@prisma/client';
import { beginActorIdempotency, hashActorPayload } from '../../lib/actorIdempotency.js';
import { conflict, notFound } from '../../lib/errors.js';
import { handedQtyOf } from '../../lib/itemQty.js';
import { lockOrder } from '../../lib/orderLock.js';
import { lockedTransaction } from '../../lib/retryDeadlock.js';
import { prisma } from '../../prisma.js';
import { recalcOrderTotals, type OrderTotals } from '../../services/money.js';
import { recordPaymentWithTotals } from '../../services/payments.js';
import { qtyWithCourier } from '../deliveries/withCourier.js';
import { assertMayRecord } from './manualPayment.js';

/**
 * «Буруу бүртгэсэн»: гараар бүртгэсэн төлбөрийг устгахгүй, аргаар нь эсрэг мөр нэмнэ. Мөнгө хөдлөөгүй тул буцаалт биш: касс, тайлан
 * анхны өдрөөсөө зөв болно (`REAL_PAYMENT`). Захиалгын төлөв, барааны нөөц хэвээр: юу хийхийг ажилтан шийднэ.
 */
const MANUAL = new Set<string>(['CARD', 'CASH', 'BANK_TRANSFER']);
type Row = Pick<Payment, 'kind' | 'method' | 'actor' | 'correctsId' | 'qpayInvoiceId'>;
export const isManualPayment = (payment: Row): boolean =>
  payment.kind === 'PAYMENT' && MANUAL.has(payment.method) && !payment.qpayInvoiceId && payment.actor.startsWith('admin:');

/** Залруулсны дараа юу болох: дэлгэц харуулж, хадгалахад дахин тулгана. */
export type CorrectionEffect = { dueAfter: number; handedQty: number; courierQty: number; settled: boolean };

async function effectOf(db: Prisma.TransactionClient, orderId: string, paymentId: string): Promise<{ payment: Payment; paidAmount: number; dueAmount: number; effect: CorrectionEffect }> {
  const order = await db.order.findUnique({ where: { id: orderId }, include: { items: true, payments: true, itgelSettlements: { where: { status: { not: 'VOID' } }, select: { id: true } } } });
  const payment = order?.payments.find((row) => row.id === paymentId);
  if (!order || !payment) throw notFound('Төлбөр олдсонгүй.');
  if (!isManualPayment(payment)) throw conflict('Зөвхөн гараар бүртгэсэн карт, бэлэн, дансны төлбөрийг залруулна.', { code: 'NOT_MANUAL' });
  if (order.payments.some((row) => row.correctsId === payment.id)) throw conflict('Энэ төлбөрийг аль хэдийн залруулсан байна.', { code: 'ALREADY_CORRECTED' });
  if (order.deletedAt) throw conflict('Устгасан захиалга. Эхлээд сэргээнэ үү.');
  if (order.debtClosedAt) throw conflict('Өр хаасан захиалгын төлбөрийг залруулахгүй.', { code: 'DEBT_CLOSED' });
  const legacy = order.isLeasing || order.payeeKind === 'LEASING' ? 'LEASING' : 'SHOP', payeeOf = (row: Payment) => row.payeeKind ?? legacy;
  const left = order.payments.filter((row) => payeeOf(row) === payeeOf(payment)).reduce((sum, row) => sum + (row.kind === 'PAYMENT' ? row.amount : -row.amount), 0);
  if (left < payment.amount) throw conflict('Энэ захиалгын мөнгийг буцаасан гэж бүртгэсэн тул залруулахгүй. Залруулбал авснаас их буцаасан болно.', { code: 'ALREADY_REFUNDED' });
  const out = await qtyWithCourier(db, { orderId });
  return {
    payment, paidAmount: order.paidAmount, dueAmount: order.dueAmount,
    effect: {
      dueAfter: order.dueAmount + payment.amount,
      handedQty: order.items.filter((item) => !item.cancelledAt).reduce((sum, item) => sum + handedQtyOf(item), 0),
      courierQty: [...out.values()].reduce((sum, qty) => sum + qty, 0),
      settled: order.itgelSettlements.length > 0,
    },
  };
}

export async function previewCorrection(orderId: string, paymentId: string, role: string | undefined) {
  assertMayRecord(role);
  const { payment, paidAmount, dueAmount, effect } = await effectOf(prisma, orderId, paymentId);
  return { amount: payment.amount, method: payment.method, paidAmount, dueAmount, ...effect };
}

export async function correctPayment(input: {
  orderId: string; paymentId: string; reason: string; seen: CorrectionEffect; role: string | undefined; actorAdminId: string; key: string;
}): Promise<{ payment: Payment; totals: OrderTotals }> {
  assertMayRecord(input.role);
  const { orderId, paymentId, reason, seen } = input;
  return lockedTransaction(async (tx) => {
    await lockOrder(tx, orderId);
    const attempt = await beginActorIdempotency(tx, { kind: 'PAYMENT_CORRECTION', actorId: input.actorAdminId, key: input.key, payloadHash: hashActorPayload([orderId, paymentId, reason]) });
    if (!attempt.created) {
      const saved = attempt.record.response as { paymentId: string };
      return { payment: await tx.payment.findUniqueOrThrow({ where: { id: saved.paymentId } }), totals: await recalcOrderTotals(tx, orderId) };
    }
    const { payment, effect } = await effectOf(tx, orderId, paymentId);
    if ((Object.keys(effect) as (keyof CorrectionEffect)[]).some((name) => effect[name] !== seen[name])) {
      throw conflict('Захиалга энэ хооронд өөрчлөгдсөн байна. Залруулаагүй. Дахин шалгана уу.', { code: 'CORRECTION_CHANGED' });
    }
    const saved = await recordPaymentWithTotals(tx, {
      orderId, kind: 'REFUND', amount: payment.amount, method: payment.method, note: reason, payeeKind: payment.payeeKind, correctsId: payment.id, actor: `admin:${input.actorAdminId}`,
    });
    await tx.actorIdempotency.update({ where: { id: attempt.record.id }, data: { response: { paymentId: saved.payment.id } } });
    return saved;
  });
}
