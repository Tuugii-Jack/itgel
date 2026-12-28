import type { Prisma } from '@prisma/client';
import { audit } from '../../lib/audit.js';
import { AppError, conflict } from '../../lib/errors.js';
import { lockOrders } from '../../lib/orderLock.js';
import { lockedTransaction } from '../../lib/retryDeadlock.js';
import { prisma } from '../../prisma.js';
import { confirmPaidOrder } from '../../modules/orders/autoConfirm.js';
import { overpaidAmount, shopShareOf } from '../../services/money.js';
import { flagUnrecordedQpay, recordOverpaidQpay, recordShortQpay, resolveUnrecordedQpay } from '../../services/paymentAlertKinds.js';
import { recordPaymentWithTotals } from '../../services/payments.js';
import { lockReadyRounds } from '../../services/stockHold.js';
import { cancelQpayInvoice, checkQpayInvoice, isQpayReady, qpayErrorCodeOf, type QpayAccountKind } from './client.js';

/**
 * Нийтийн QR: олон захиалгын дэлгүүрийн дансанд төлөх хэсгийг нэг нэхэмжлэлээр (`QpayInvoice.purpose = COMBINED`, `orderId` null).
 * Аль захиалгын хэдийг хамарсан нь `QpayInvoiceShare`-д, QR гаргах үеийн дүнгээр. Ганц захиалгын нэхэмжлэл өмнөх шигээ `ledger.ts`-д.
 */
export const COMBINED = 'COMBINED';

/** Захиалгын бүх нэхэмжлэл: өөрийнх нь ба түүнийг агуулсан нийтийн. Нэхэмжлэл хайдаг газар бүр үүгээр. Итгэлийн тооцоо орохгүй. */
export const invoicesOf = (orderId: string): Prisma.QpayInvoiceWhereInput => ({
  purpose: { not: 'ITGEL_SETTLEMENT' }, OR: [{ orderId }, { shares: { some: { orderId } } }],
});
/** Төлөгдөж болох нийтийн QR. */
export const OPEN_COMBINED = { purpose: COMBINED, cancelledAt: null, payments: { none: { kind: 'PAYMENT' } } } satisfies Prisma.QpayInvoiceWhereInput;

type Part = { orderId: string; amount: number; short: number };

/**
 * Банкнаас орсон `left` төгрөгийг захиалгуудад хуваана. Нийлбэр нь үргэлж `left`-тэй яг тэнцүү: хуучин захиалгаас нь эхлэн хэсгийг нь
 * дүүргэж, дутвал сүүлийнх нь дутуу, илүү гарвал эхний захиалга дээр нэмэгдэнэ.
 */
export function splitPayment(shares: readonly { orderId: string; amount: number }[], got: ReadonlyMap<string, number>, left: number): Part[] {
  const parts: Part[] = [];
  let rest = left;
  for (const share of shares) {
    const want = Math.max(0, share.amount - (got.get(share.orderId) ?? 0)), take = Math.min(want, rest);
    if (take <= 0) continue;
    parts.push({ orderId: share.orderId, amount: take, short: want - take });
    rest -= take;
  }
  if (rest > 0) {
    if (parts.length > 0) parts[0]!.amount += rest;
    else if (shares[0]) parts.push({ orderId: shares[0].orderId, amount: rest, short: 0 });
  }
  return parts;
}

const sharesOf = (db: Pick<Prisma.TransactionClient, 'qpayInvoiceShare'>, invoiceId: string) =>
  db.qpayInvoiceShare.findMany({ where: { invoiceId }, orderBy: [{ order: { createdAt: 'asc' } }, { orderId: 'asc' }], select: { orderId: true, amount: true, purpose: true } });

/**
 * `amount` — QPay-ийн энэ нэхэмжлэлээр орсон нийт дүн. Захиалга бүрт нэг төлбөрийн мөр, бүгд нэг transaction-д. Callback, «Төлбөр шалгах»,
 * cron хэдэн ч удаа зэрэг ирсэн нэг л удаа бүртгэнэ: захиалгуудын түгжээн дотор өмнө бүртгэснийг хасаж бодно.
 */
export async function applyCombinedPayment(invoiceId: string, amount: number, paymentRef: string | undefined, actor: string, options: { cancelling?: boolean } = {}): Promise<boolean> {
  const shares = await sharesOf(prisma, invoiceId), ids = shares.map((share) => share.orderId), reference = paymentRef ?? `qpay:${invoiceId}`;
  const flag = (reason: string) =>
    flagUnrecordedQpay({ orderId: null, shares, invoiceId, amount, reference: paymentRef, reason, actor })
      .catch((error: unknown) => console.error(`[qpay] ${invoiceId} төлөгдсөн ч анхааруулга үүссэнгүй:`, error));
  if (shares.length === 0) {
    await flag('Энэ нэхэмжлэлийн захиалга олдсонгүй.');
    return false;
  }
  const paid = await lockedTransaction(async (tx) => {
    await lockOrders(tx, ids);
    const rows = await tx.payment.groupBy({ by: ['orderId'], where: { qpayInvoiceId: invoiceId, kind: 'PAYMENT' }, _sum: { amount: true } });
    const got = new Map(rows.map((row) => [row.orderId, row._sum.amount ?? 0]));
    const left = amount - [...got.values()].reduce((sum, value) => sum + value, 0);
    if (left <= 0) return [];
    // Бэлэн барааны гаргалтуудыг нэг дор, id-аар: захиалга захиалгаар түгжвэл дараалал урвуулагдаж болно.
    await lockReadyRounds(tx, ids);
    const parts = splitPayment(shares, got, left);
    for (const part of parts) {
      const { orderId } = part;
      await recordPaymentWithTotals(tx, { orderId, kind: 'PAYMENT', amount: part.amount, method: 'QPAY', reference, qpayInvoiceId: invoiceId, note: 'QPay нийтийн QR', actor, payeeKind: 'SHOP' });
      await audit({ actor, action: 'QPAY_PAID', entity: 'Order', entityId: orderId, after: { invoiceId, amount: part.amount, reference, purpose: COMBINED, payeeKind: 'SHOP' } }, tx);
      const now = await tx.order.findUniqueOrThrow({ where: { id: orderId } });
      // Цуцлагдсан захиалгад орсон мөнгө бүхэлдээ өөр анхааруулгатай (`recordLatePaymentAlert`).
      if (now.status === 'CANCELLED' || now.deletedAt) continue;
      const extra = Math.min(part.amount, overpaidAmount(now, 'SHOP'));
      if (extra > 0) await recordOverpaidQpay(tx, { orderId, invoiceId, amount: extra, reference, actor });
      if (part.short > 0) await recordShortQpay(tx, { orderId, invoiceId, amount: part.amount, short: part.short, reference, actor });
    }
    await resolveUnrecordedQpay(tx, invoiceId, actor);
    return parts.map((part) => part.orderId);
  }).catch(async (error: unknown) => {
    await flag(error instanceof AppError ? error.message : 'Систем бүртгэж чадсангүй. QPay дахин мэдэгдэхэд бүртгэгдвэл өөрөө хаагдана.');
    throw error;
  });
  for (const orderId of paid.length > 0 ? paid : options.cancelling ? [] : ids) {
    // Мөнгө аль хэдийн бүртгэгдсэн: хэрэглэгч, QPay-д алдаа өгөхгүй. Унавал цаг тутмын cron гүйцээнэ.
    await confirmPaidOrder(orderId, actor, { fresh: paid.length > 0 }).catch((error: unknown) => console.error(`[qpay] ${orderId} төлбөр бүртгэгдсэн ч «Захиалсан» болсонгүй:`, error));
  }
  return paid.length > 0;
}

export type ClosableInvoice = { id: string; account: string };
export type CloseResult = { closed: string[]; recorded: boolean; disputed: boolean };
type Apply = (invoice: ClosableInvoice, amount: number, reference: string | undefined, actor: string) => Promise<unknown>;

/**
 * Нэхэмжлэлүүдийг QPay дээр хаана. Хаахаас татгалзвал төлөгдсөн байж болно: шалгаад бүртгэнэ (`recorded`). QPay хариу өгөхгүй бол үлдээнэ:
 * «Төлбөр шалгах», цаг тутмын cron дахин оролдоно.
 */
export async function closeOnQpay(rows: readonly ClosableInvoice[], deadlineMs: number, apply: Apply): Promise<CloseResult> {
  const result: CloseResult = { closed: [], recorded: false, disputed: false };
  await Promise.all(rows.map(async (row) => {
    const kind = row.account as QpayAccountKind;
    try {
      await cancelQpayInvoice(row.id, { kind, deadlineMs });
      result.closed.push(row.id);
    } catch (error) {
      if (error instanceof AppError && error.status >= 500) return;
      const check = await checkQpayInvoice(row.id, kind, { deadlineMs }).catch(() => null);
      if (check?.paid && check.paidAmount > 0) {
        await apply(row, check.paidAmount, check.paymentIds[0], kind === 'leasing' ? 'system:leasing-qpay' : 'system:qpay');
        result.recorded = true;
      } else if (qpayErrorCodeOf(error) === 'INVOICE_PAID') result.disputed = true;
    }
  }));
  if (result.closed.length > 0) await prisma.qpayInvoice.updateMany({ where: { id: { in: result.closed }, cancelledAt: null }, data: { cancelledAt: new Date() } });
  return result;
}

const applyShared: Apply = (row, amount, reference, actor) => applyCombinedPayment(row.id, amount, reference, actor);

/**
 * Захиалгын төлөх дүн QR гаргаснаас хойш өөрчлөгдсөн нийтийн QR-ыг хаана. `recalcOrderTotals` дүн өөрчлөх бүрд transaction-ийн дараа дуудагдана
 * (солих, засах, цуцлах, гараар ба касс дээр төлөх, хураамж, залруулга, буцаалт). Хаагдаагүй үлдвэл cron дахин хаана.
 */
export async function closeStaleCombined({ orderIds, limit = 20, deadlineMs = 4_000 }: { orderIds?: string[]; limit?: number; deadlineMs?: number } = {}): Promise<number> {
  const rows = await prisma.qpayInvoice.findMany({
    where: { ...OPEN_COMBINED, ...(orderIds && { shares: { some: { orderId: { in: orderIds } } } }) },
    include: { shares: { include: { order: true } } }, orderBy: { createdAt: 'desc' }, take: limit,
  });
  const stale = rows.filter((row) => row.shares.some((share) => { const now = shopShareOf(share.order); return now?.amount !== share.amount || now.purpose !== share.purpose; }));
  if (stale.length === 0) return 0;
  return (await closeOnQpay(stale, deadlineMs, applyShared)).closed.length;
}

const CHECK_AFTER_MS = 2 * 60_000, CHECK_WITHIN_MS = 48 * 60 * 60_000;
/** Цаг тутам: мэдэгдэл нь ирээгүй төлбөрийг олж бүртгэнэ, хуучирсан QR-ыг хаана. */
export async function reconcileCombined({ limit = 50, budgetMs = 15_000, now = Date.now() } = {}): Promise<{ recorded: number; closed: number }> {
  const until = Date.now() + budgetMs, out = { recorded: 0, closed: 0 };
  if (!isQpayReady('shop')) return out;
  const rows = await prisma.qpayInvoice.findMany({
    where: { ...OPEN_COMBINED, createdAt: { gte: new Date(now - CHECK_WITHIN_MS), lte: new Date(now - CHECK_AFTER_MS) } }, orderBy: { createdAt: 'desc' }, take: limit, select: { id: true },
  });
  for (const { id } of rows) {
    if (Date.now() >= until) break;
    try {
      const check = await checkQpayInvoice(id, 'shop', { deadlineMs: 5_000 });
      if (check.paid && check.paidAmount > 0 && (await applyCombinedPayment(id, check.paidAmount, check.paymentIds[0], 'system:qpay-cron'))) out.recorded += 1;
    } catch (error) {
      console.error(`[cron] нийтийн QR ${id} шалгагдсангүй:`, error);
      if (error instanceof AppError && error.status >= 500) break;
    }
  }
  out.closed = await closeStaleCombined({ limit });
  return out;
}

/** Нэг захиалгын хуудаснаас нийтийн төлбөрийг QPay-ээр буцаахгүй: банк бүтэн дүнг нь буцаадаг тул бусад захиалгын мөнгө хамт явна. */
export const combinedRefundRefused = () =>
  conflict('Энэ төлбөр хэд хэдэн захиалгын нийтийн QR-аар орсон. QPay бүтэн дүнг нь буцаадаг тул эндээс буцаахгүй. Мөнгөө дансаар буцаагаад захиалга бүрд нь «Буцаалт бүртгэх»-ээр бүртгэнэ үү.', { code: 'COMBINED_PAYMENT' });
