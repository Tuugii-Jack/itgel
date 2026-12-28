import type { Prisma } from '@prisma/client';
import { serializeLeasing } from '../../lib/leasing.js';
import { accountedQtyOf } from '../../lib/itemQty.js';
import { AppError, conflict, notFound } from '../../lib/errors.js';
import { prisma } from '../../prisma.js';
import { LINE_PRODUCT, publicOrderItem } from '../../services/serialize.js';
import { cancelOrder } from './cancel.js';
import { isOrdered, orderedWhere } from './state.js';

/**
 * Сагсны серверийн тал: хэрэглэгчийн төлөөгүй захиалгууд. Сагсаас үүссэн ч, админ шивсэн ч, ямар ч төхөөрөмжөөс нэвтэрсэн ч ижил.
 * Төлөгдмөгц `isOrdered` болж эндээс гараад «Миний захиалга» руу орно.
 */
const CART = {
  items: { where: { cancelledAt: null }, orderBy: { id: 'asc' }, include: { product: LINE_PRODUCT, round: { include: { cargoFees: true } } } },
} satisfies Prisma.OrderInclude;
type CartOrder = Prisma.OrderGetPayload<{ include: typeof CART }>;

const MAX_CART_ORDERS = 50;
const unpaidWhere = (customerId: string): Prisma.OrderWhereInput => ({ customerId, deletedAt: null, debtClosedAt: null, status: 'NEW', NOT: orderedWhere() });
const netPaid = (order: { paidAmount: number; refundedAmount: number }) => order.paidAmount - order.refundedAmount;

/** Хэрэглэгч өөрөө сагсаасаа үүсгэсэн захиалгууд. Админы шивснийг ялгана. */
async function ownMade(ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const rows = await prisma.auditLog.findMany({ where: { entity: 'Order', entityId: { in: ids }, action: 'CREATE', actor: { startsWith: 'customer:' } }, select: { entityId: true } });
  return new Set(rows.map((row) => row.entityId));
}

type Closable = { paidAmount: number; refundedAmount: number; items: { cancelledAt: Date | null; qty: number; round: { closeAt: Date | null; status: string } }[] };
/** Захиалга авах хугацаа нь дууссан, ирээгүй бараатай. Мөнгө нь хэсэгчлэн орсон захиалгыг үлдэгдлээ төлөхөд саадгүй. */
const roundClosed = (order: Closable, now = new Date()): boolean =>
  netPaid(order) <= 0 && order.items.some((item) => !item.cancelledAt && accountedQtyOf(item) < item.qty && item.round.closeAt !== null && (item.round.status === 'CLOSED' || item.round.closeAt <= now));

const CLOSED_TEXT = 'Захиалга авах хугацаа дууссан тул төлөх боломжгүй. Сагснаас хасна уу.';

/** QR гаргахын өмнө. Хэрэглэгчийн өөрөө үүсгэсэн, хугацаа нь дууссан захиалгад шинэ QR гаргахгүй; өмнөх QR-аар орсон мөнгө бүртгэгдсээр. */
export async function assertCartPayable(orderId: string): Promise<void> {
  const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: { include: { round: { select: { closeAt: true, status: true } } } } } });
  if (order.status !== 'NEW' || isOrdered(order) || !roundClosed(order)) return;
  if ((await ownMade([orderId])).has(orderId)) throw conflict(CLOSED_TEXT, { code: 'ROUND_CLOSED' });
}

function cartOrder(order: CartOrder, mine: boolean, gaps: number[] | null) {
  const leasing = serializeLeasing(order, gaps);
  return {
    code: order.code,
    createdAt: order.createdAt.toISOString(),
    items: order.items.map((item) => publicOrderItem(item)),
    subtotal: order.subtotal,
    paidAmount: Math.max(0, netPaid(order)),
    dueAmount: order.dueAmount,
    /** Одоо QPay-ээр төлөх дүн: лизингт шимтгэл, бусад нь бүтэн үлдэгдэл. */
    payAmount: order.isLeasing ? leasing.nextPayAmount : order.dueAmount,
    isLeasing: order.isLeasing,
    leasingFee: order.leasingFee,
    payeeKind: order.payeeKind,
    /** QPay, лизинг хоёрын хооронд сольж болно. */
    canSwitch: netPaid(order) <= 0 && (order.payeeKind !== 'LEASING' || order.isLeasing),
    blocked: mine && roundClosed(order) ? CLOSED_TEXT : null,
    /** Мөнгө огт ороогүй. */
    removable: order.paidAmount === 0,
  };
}
export type CartOrderView = ReturnType<typeof cartOrder>;

/**
 * `key` — хариу нь хүрээгүй сүүлийн «QPay-ээр төлөх» хүсэлтийн түлхүүр. Захиалга нь үүссэн бол барааг нь буцаана: хөтчийн сагс тэр мөрөө
 * хасаж, нэг бараа хоёр харагдахгүй.
 */
export async function customerCart(customerId: string, gaps: number[] | null, key?: string) {
  const [orders, sent] = await Promise.all([
    prisma.order.findMany({ where: unpaidWhere(customerId), include: CART, orderBy: { createdAt: 'desc' }, take: MAX_CART_ORDERS }),
    key ? prisma.checkoutIdempotency.findUnique({ where: { customerId_idempotencyKey: { customerId, idempotencyKey: key } }, select: { orderIds: true } }) : null,
  ]);
  const [mine, placed] = await Promise.all([
    ownMade(orders.map((order) => order.id)),
    sent && sent.orderIds.length > 0 ? prisma.order.findMany({ where: { id: { in: sent.orderIds }, customerId }, include: { items: true } }) : [],
  ]);
  return {
    orders: orders.map((order) => cartOrder(order, mine.has(order.id), gaps)),
    placed: placed.map((order) => ({ code: order.code, items: order.items.map((item) => publicOrderItem(item)) })),
  };
}

/** Цэсний «Сагс» дээрх тоонд нэмэгдэх, төлөөгүй захиалгын ширхэг. */
export async function cartPieces(customerId: string): Promise<number> {
  const { _sum } = await prisma.orderItem.aggregate({ where: { cancelledAt: null, order: unpaidWhere(customerId) }, _sum: { qty: true } });
  return _sum.qty ?? 0;
}

const RETRY = 'QPay одоо хариу өгөхгүй байна. Төлбөр орсон эсэхийг шалгаж чадаагүй тул хассангүй. Хэдэн минутын дараа дахин оролдоно уу.';

/**
 * Сагснаас хасах: мөнгө огт ороогүй захиалгыг бүхэлд нь цуцална. Эхлээд бүх QR-ыг QPay дээр хаана. Төлөгдсөн нь илэрвэл төлбөрийг
 * бүртгэж, цуцлахгүй. Хаагдсан нь батлагдаагүй бол хасахгүй: дараа нь орсон мөнгө цуцлагдсан захиалгад үлдэнэ.
 */
export async function removeFromCart(code: string, customerId: string): Promise<void> {
  const order = await prisma.order.findFirst({ where: { code, customerId, deletedAt: null } });
  if (!order) throw notFound('Захиалга олдсонгүй.');
  if (order.status === 'CANCELLED') return;
  if (isOrdered(order)) throw conflict('Энэ бараа төлөгдсөн байна. «Миний захиалга»-аас харна уу.', { code: 'ALREADY_ORDERED' });
  if (order.paidAmount > 0) throw conflict('Хэсэгчлэн төлсөн захиалгыг эндээс хасах боломжгүй. Дэлгүүртэй холбогдоно уу.', { code: 'PARTLY_PAID' });
  try {
    await cancelOrder(order.id, { actor: `customer:${customerId}`, reason: 'Хэрэглэгч сагснаасаа хассан', cancelMode: 'auto' });
  } catch (error) {
    const reason = error instanceof AppError ? (error.details as { code?: string } | undefined)?.code : undefined;
    if (reason === 'CANCEL_ORDER_PAID') throw conflict('Төлбөр тань орсон байна. Бараа «Миний захиалга» руу орлоо.', { code: 'ALREADY_ORDERED' });
    if (reason === 'CANCEL_QPAY_UNAVAILABLE' || reason === 'CANCEL_QPAY_PAID' || reason === 'CANCEL_TIME_BUDGET') throw conflict(RETRY, { code: 'CART_RETRY' });
    if (reason === 'CANCEL_NEW_INVOICE' || reason === 'CANCEL_STATE_CHANGED') throw conflict('Захиалга энэ хооронд өөрчлөгдсөн байна. Сагсаа шинэчлээд дахин оролдоно уу.', { code: 'CART_CHANGED' });
    throw error;
  }
}
