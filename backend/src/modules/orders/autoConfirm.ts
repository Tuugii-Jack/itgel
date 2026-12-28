/**
 * Төлбөр нь бүтэн орсон захиалга өөрөө «Захиалсан» болно. Дүрэм нэг энд: callback, хэрэглэгч, админ, цуцлах үеийн шалгалт,
 * цаг тутмын cron бүгд `confirmPaidOrder`-оор орно. QPay, карт, бэлэн, данс ялгаагүй: гараар бүртгэснийг дахин баталгаажуулах алхам байхгүй.
 *
 * - Дэлгүүрийн захиалга: барааны үнэ бүтэн орсон бол.
 * - Лизинг: шимтгэл бүрэн орсон бол.
 */
import type { Order, Prisma } from '@prisma/client';
import { prisma } from '../../prisma.js';
import { REAL_PAYMENT } from '../../lib/realPayment.js';
import { leasingView } from '../../lib/leasing.js';
import { createItgelSettlementsForOrder } from '../../services/itgelSettlement.js';
import { isProductPaid } from '../../services/money.js';
import { changeOrderStatus } from './lifecycle.js';
import { orderedWhere } from './state.js';

type Tx = Prisma.TransactionClient;

/** Энэ хугацаанаас хуучин төлбөртэй захиалгыг гүйцээхэд и-мэйл явуулахгүй: хүнд гэнэтийн захидал очно. */
const RETRY_WITHIN_MS = 48 * 60 * 60 * 1000;

/** Лизингт шимтгэл, бусад захиалгад барааны үнэ бүрэн орсон. */
const paidEnough = (order: Order): boolean => isProductPaid(order) && (!order.isLeasing || leasingView(order).feePaid);

/** Төлөх дүнг гүйцээсэн төлбөр. Буцаалтаар дутаад дахин гүйцсэн бол сүүлийнх нь. */
async function completingPayment(tx: Tx, order: Order) {
  const need = order.isLeasing ? leasingView(order).leasingFee : order.subtotal;
  const rows = await tx.payment.findMany({
    where: { orderId: order.id, ...REAL_PAYMENT },
    select: { kind: true, amount: true, method: true, payeeKind: true, createdAt: true },
    orderBy: { createdAt: 'asc' },
  });
  let net = 0;
  let completed: (typeof rows)[number] | null = null;
  for (const row of rows) {
    // Лизингийн захиалгад дэлгүүрт төлсөн карго, агуулах шимтгэлд тооцогдохгүй.
    if (order.isLeasing && row.payeeKind === 'SHOP') continue;
    net += row.kind === 'REFUND' ? -row.amount : row.amount;
    if (net < need || net <= 0) completed = null;
    else completed ??= row;
  }
  return completed;
}

/** Захиалгын түгжээн дотор: систем өөрөө баталгаажуулж болох эсэх. */
async function mayConfirm(tx: Tx, order: Order): Promise<boolean> {
  if (order.status !== 'NEW' || order.deletedAt || order.debtClosedAt || !paidEnough(order)) return false;
  const [completed, alerts, short, reverted] = await Promise.all([
    completingPayment(tx, order),
    // Илүү төлсөн мөнгө бараа явахад саад болохгүй: буцаалтыг нь тусад нь шийднэ.
    tx.moneyException.count({ where: { orderId: order.id, status: 'OPEN', kind: { not: 'QPAY_OVERPAID' } } }),
    tx.orderItem.count({ where: { orderId: order.id, cancelledAt: null, stockShortfall: true } }),
    tx.auditLog.findFirst({
      where: { entity: 'Order', entityId: order.id, action: 'STATUS_REVERT', before: { path: ['status'], equals: 'CONFIRMED' } },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    }),
  ]);
  if (!completed || alerts > 0 || short > 0) return false;
  // Ажилтан баталгаажуулалтыг буцаасан: түүнээс өмнөх мөнгө дахин баталгаажуулахгүй.
  return !reverted || completed.createdAt > reverted.createdAt;
}

/**
 * Болохгүй, аль хэдийн захиалсан бол чимээгүй өнгөрнө: зэрэг ирсэн дуудлага бүр амжилттай.
 * `fresh` — төлбөр яг одоо бүртгэгдсэн, эсвэл хүн захиалгыг сэргээсэн. Бусад үед сүүлийн 48 цагт төлбөр ороогүй бол и-мэйлгүй.
 */
export async function confirmPaidOrder(orderId: string, actor: string, options: { fresh: boolean }): Promise<void> {
  const seen = await prisma.order.findFirst({ where: { id: orderId, deletedAt: null, debtClosedAt: null } });
  if (!seen || seen.status === 'CANCELLED' || !paidEnough(seen)) return;

  if (seen.status === 'NEW') {
    const recent = { orderId, kind: 'PAYMENT' as const, createdAt: { gte: new Date(Date.now() - RETRY_WITHIN_MS) } };
    await changeOrderStatus(orderId, 'CONFIRMED', {
      actor,
      reason: seen.isLeasing ? 'Лизингийн шимтгэл төлөгдсөн' : 'Барааны төлбөр бүтэн орсон',
      requirePayment: true,
      quiet: !options.fresh && (await prisma.payment.count({ where: recent })) === 0,
      when: mayConfirm,
    });
  }
  // NEW, CANCELLED, шимтгэлгүй бол өөрөө юу ч үүсгэхгүй. Давтан дуудахад тооцоо давхардахгүй.
  if (seen.isLeasing) await createItgelSettlementsForOrder(orderId);
}

/** Мөнгө бүртгэгдсэн ч «Захиалсан» болж амжаагүй захиалгыг гүйцээнэ (цаг тутмын cron). Сэжигтэй мөнгө, үлдэгдлийн саадтайг хөндөхгүй. */
export async function confirmPaidOrders(limit = 200): Promise<number> {
  const open = { none: { status: 'OPEN' } };
  const rows = await prisma.order.findMany({
    where: {
      deletedAt: null, debtClosedAt: null, payments: { some: { kind: 'PAYMENT' } }, moneyExceptions: open,
      AND: [{ OR: [
        { status: 'NEW', items: { none: { cancelledAt: null, stockShortfall: true } }, AND: orderedWhere() },
        // Захиалсан ч Итгэлийн тооцоо нь үүсээгүй лизинг.
        { isLeasing: true, status: { notIn: ['NEW', 'CANCELLED'] }, items: { some: { cancelledAt: null, qty: { gt: 0 }, itgelSettlement: null } }, payments: { some: { kind: 'PAYMENT', createdAt: { gte: new Date(Date.now() - RETRY_WITHIN_MS) } } } },
      ] }],
    },
    select: { id: true, code: true, status: true },
    orderBy: { createdAt: 'asc' },
    take: limit,
  });
  let confirmed = 0;
  for (const row of rows) {
    try {
      await confirmPaidOrder(row.id, 'system:auto-confirm', { fresh: false });
      if (row.status !== 'NEW') continue;
      const { status } = await prisma.order.findUniqueOrThrow({ where: { id: row.id }, select: { status: true } });
      if (status !== 'NEW') confirmed += 1;
    } catch (error) {
      console.error(`[cron] ${row.code} төлсөн захиалгыг «Захиалсан» болгож чадсангүй:`, error);
    }
  }
  if (confirmed > 0) console.info(`[cron] ${confirmed} төлсөн захиалга «Захиалсан» боллоо.`);
  return confirmed;
}
