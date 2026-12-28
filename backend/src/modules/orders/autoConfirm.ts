/**
 * Төлбөр нь бүрэн орсон захиалгыг өөрөө баталгаажуулна. Дүрэм нэг энд байна: callback, хэрэглэгч, админ, цуцлах
 * үеийн шалгалт, цаг тутмын cron бүгд `confirmPaidOrder`-оор орно.
 *
 * - Дэлгүүрийн захиалга: барааны үнийг QPay төлбөр гүйцээсэн бол. Дансаар, бэлнээр гүйцээснийг ажилтан баталгаажуулна.
 * - Лизинг: шимтгэл бүрэн орсон бол, аль ч аргаар.
 */
import type { Order, Prisma } from '@prisma/client';
import { prisma } from '../../prisma.js';
import { REAL_PAYMENT } from '../../lib/realPayment.js';
import { leasingView } from '../../lib/leasing.js';
import { stepsToStatus } from '../../lib/orderStatus.js';
import { createItgelSettlementsForOrder } from '../../services/itgelSettlement.js';
import { isProductPaid } from '../../services/money.js';
import { advanceOrderInTx, changeOrderStatus } from './lifecycle.js';

type Tx = Prisma.TransactionClient;

/** Энэ хугацаанаас хуучин төлбөрийг дахин шалгахад баталгаажуулахгүй: хуучин захиалгуудад гэнэт и-мэйл явна. */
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
  if (!order.isLeasing && completed.method !== 'QPAY') return false;
  // Ажилтан баталгаажуулалтыг буцаасан: түүнээс өмнөх мөнгө дахин баталгаажуулахгүй.
  return !reverted || completed.createdAt > reverted.createdAt;
}

/**
 * Тойрог нь аль хэдийн хаагдсан захиалга бусад төлсөн захиалгатай хамт замд гарна, «Баталгаажсан» дээр гацахгүй.
 * Ирсэн тоог хүн бүртгэдэг тул түүнээс цааш ахиулахгүй.
 */
export async function joinClosedRound(tx: Tx, order: Order, options: { actor: string; now: Date }): Promise<Order> {
  if (order.status !== 'CONFIRMED') return order;
  const rounds = await tx.productRound.findMany({
    where: {
      closeAt: { not: null },
      OR: [{ status: 'CLOSED' }, { closeAt: { lte: options.now } }],
      orderItems: { some: { orderId: order.id, cancelledAt: null } },
    },
    select: { id: true, status: true, batchId: true },
  });
  if (rounds.length === 0) return order;
  const peers = await tx.order.findMany({
    where: {
      id: { not: order.id }, deletedAt: null, status: { notIn: ['NEW', 'CANCELLED'] },
      items: { some: { roundId: { in: rounds.map((round) => round.id) }, cancelledAt: null } },
    },
    select: { status: true },
    distinct: ['status'],
  });
  const moved = peers.some((peer) => stepsToStatus(peer.status, 'IN_TRANSIT').length === 0);
  // Ганц төлсөн захиалга бол тойрог хаах үеийн дүрмээр.
  const alone = peers.length === 0 && rounds.some((round) => round.status === 'CLOSED')
    && (rounds.some((round) => round.batchId) || ((await tx.setting.findUnique({ where: { id: 1 }, select: { autoCloseOnDeadline: true } }))?.autoCloseOnDeadline ?? true));
  if (!moved && !alone) return order;
  return advanceOrderInTx(tx, order, 'IN_TRANSIT', { ...options, reason: 'Захиалга хаагдсан — замд гарлаа.' });
}

/**
 * Болохгүй, аль хэдийн баталгаажсан бол чимээгүй өнгөрнө: зэрэг ирсэн дуудлага бүр амжилттай.
 * `fresh` — төлбөр яг одоо бүртгэгдсэн, эсвэл хүн захиалгыг сэргээсэн. Бусад үед сүүлийн 48 цагийн QPay төлбөртэйг л үзнэ.
 */
export async function confirmPaidOrder(orderId: string, actor: string, options: { fresh: boolean }): Promise<void> {
  const seen = await prisma.order.findFirst({ where: { id: orderId, deletedAt: null, debtClosedAt: null } });
  if (!seen || seen.status === 'CANCELLED' || !paidEnough(seen)) return;
  if (!options.fresh && (await prisma.payment.count({ where: { orderId, ...recentQpay() } })) === 0) return;

  if (seen.status === 'NEW') {
    const now = new Date();
    await changeOrderStatus(orderId, 'CONFIRMED', {
      actor,
      reason: seen.isLeasing ? 'Лизингийн шимтгэл төлөгдсөн' : 'QPay төлбөр бүрэн орсон',
      requirePayment: true,
      now,
      when: mayConfirm,
      then: (tx, order) => joinClosedRound(tx, order, { actor, now }),
    });
  }
  // NEW, CANCELLED, шимтгэлгүй бол өөрөө юу ч үүсгэхгүй. Давтан дуудахад тооцоо давхардахгүй.
  if (seen.isLeasing) await createItgelSettlementsForOrder(orderId);
}

const recentQpay = (now = Date.now()) => ({
  kind: 'PAYMENT' as const, method: 'QPAY' as const, createdAt: { gte: new Date(now - RETRY_WITHIN_MS) },
});

/**
 * Мөнгө бүртгэгдсэн ч баталгаажуулалт нь унасан захиалгыг гүйцээнэ (цаг тутмын cron). Зөвхөн сүүлийн 48 цагт QPay
 * төлбөр орсон захиалга: өмнө нь төлөөд NEW үлдсэнийг бөөнөөр баталгаажуулахгүй.
 */
export async function confirmPaidOrders(limit = 200): Promise<number> {
  const open = { none: { status: 'OPEN' } };
  const rows = await prisma.order.findMany({
    where: {
      deletedAt: null, debtClosedAt: null, payments: { some: recentQpay() }, moneyExceptions: open,
      OR: [
        { status: 'NEW' },
        // Баталгаажсан ч Итгэлийн тооцоо нь үүсээгүй лизинг.
        { isLeasing: true, status: { notIn: ['NEW', 'CANCELLED'] }, items: { some: { cancelledAt: null, qty: { gt: 0 }, itgelSettlement: null } } },
      ],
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
      console.error(`[cron] ${row.code} төлсөн захиалгыг баталгаажуулж чадсангүй:`, error);
    }
  }
  if (confirmed > 0) console.info(`[cron] ${confirmed} төлсөн захиалга баталгаажлаа.`);
  return confirmed;
}
