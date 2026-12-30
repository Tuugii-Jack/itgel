import type { Prisma } from '@prisma/client';
import { serializeLeasing } from '../../lib/leasing.js';
import { accountedQtyOf } from '../../lib/itemQty.js';
import { FEE_INCLUDE } from '../../lib/arrivedParts.js';
import { itemSelections } from '../../lib/options.js';
import { skuKeyOf } from '../../lib/skuStock.js';
import { AppError, conflict, notFound } from '../../lib/errors.js';
import { prisma } from '../../prisma.js';
import { LINE_PRODUCT, publicOrderItem } from '../../services/serialize.js';
import { cancelOrder } from './cancel.js';
import { ownMade, returnToCart, savedLines, type ConsumedLine } from './cartLines.js';
import { loadCheckout, quoteLine } from './checkoutLines.js';
import type { StatusChangeOptions } from './lifecycle.js';
import { isOrdered, orderedWhere } from './state.js';
import { roundNotStarted, startText } from '../../lib/roundShop.js';

/**
 * Сагсны серверийн тал: хэрэглэгчийн төлөөгүй захиалгууд. Сагсаас үүссэн ч, админ шивсэн ч, ямар ч төхөөрөмжөөс нэвтэрсэн ч ижил.
 * Төлөгдмөгц `isOrdered` болж эндээс гараад «Миний захиалга» руу орно.
 */
const CART = {
  items: { where: { cancelledAt: null }, orderBy: { id: 'asc' }, include: { product: LINE_PRODUCT, ...FEE_INCLUDE } },
} satisfies Prisma.OrderInclude;
type CartOrder = Prisma.OrderGetPayload<{ include: typeof CART }>;

const MAX_CART_ORDERS = 50;
const unpaidWhere = (customerId: string): Prisma.OrderWhereInput => ({ customerId, deletedAt: null, debtClosedAt: null, status: 'NEW', NOT: orderedWhere() });
const netPaid = (order: { paidAmount: number; refundedAmount: number }) => order.paidAmount - order.refundedAmount;

type Closable = { paidAmount: number; refundedAmount: number; items: { cancelledAt: Date | null; qty: number; round: { closeAt: Date | null; status: string } }[] };
/** Захиалга авах хугацаа нь дууссан, ирээгүй бараатай. Мөнгө нь хэсэгчлэн орсон захиалгыг үлдэгдлээ төлөхөд саадгүй. */
const roundClosed = (order: Closable, now = new Date()): boolean =>
  netPaid(order) <= 0 && order.items.some((item) => !item.cancelledAt && accountedQtyOf(item) < item.qty && item.round.closeAt !== null && (item.round.status === 'CLOSED' || item.round.closeAt <= now));

const CLOSED_TEXT = 'Захиалга авах хугацаа дууссан тул төлөх боломжгүй. Сагснаас хасна уу.';

type Waiting = { paidAmount: number; refundedAmount: number; items: { cancelledAt: Date | null; round: { startAt: Date | null } }[] };
/** Захиалга нь эхлээгүй бараатай. Захиалга үүсэхэд ч шалгадаг: энд зөвхөн цуцлаад дараа нь сэргээсэн захиалга хүрнэ. */
function waitsUntil(order: Waiting, now = new Date()): string | null {
  const starts = netPaid(order) > 0 ? [] : order.items.flatMap(({ cancelledAt, round }) => (!cancelledAt && roundNotStarted(round, now) ? [round.startAt!.getTime()] : []));
  return starts.length > 0 ? `Захиалга ${startText(new Date(Math.max(...starts)), now)} эхэлнэ. Тэр болтол төлөх боломжгүй.` : null;
}

/** QR гаргахын өмнө. Хэрэглэгчийн өөрөө үүсгэсэн, хугацаа нь дууссан захиалгад шинэ QR гаргахгүй; өмнөх QR-аар орсон мөнгө бүртгэгдсээр. */
export async function assertCartPayable(orderId: string): Promise<void> {
  const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: { include: { round: { select: { closeAt: true, status: true, startAt: true } } } } } });
  if (order.status !== 'NEW' || isOrdered(order)) return;
  const waits = waitsUntil(order);
  if (waits) throw conflict(waits, { code: 'ROUND_NOT_STARTED' });
  if (!roundClosed(order)) return;
  if ((await ownMade([orderId])).has(orderId)) throw conflict(CLOSED_TEXT, { code: 'ROUND_CLOSED' });
}

function cartOrder(order: CartOrder, mine: boolean, gaps: number[] | null, stockOf: (item: CartOrder['items'][number]) => number | null) {
  const leasing = serializeLeasing(order, gaps);
  return {
    code: order.code,
    createdAt: order.createdAt.toISOString(),
    /** `stock` — бэлэн барааны авч болох дээд тоо, өөрийнх нь нөөцөлсөнтэй нь. */
    items: order.items.map((item) => ({ ...publicOrderItem(item), stock: stockOf(item) })),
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
    blocked: waitsUntil(order) ?? (mine && roundClosed(order) ? CLOSED_TEXT : null),
    /** Мөнгө огт ороогүй. */
    removable: order.paidAmount === 0,
    /** Өөрийн үүсгэсэн, мөнгө огт ороогүй: барааг нь нэг нэгээр хасах, тоог нь солих. */
    editable: mine && order.paidAmount === 0,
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
    key ? prisma.checkoutIdempotency.findUnique({ where: { customerId_idempotencyKey: { customerId, idempotencyKey: key } }, select: { orderIds: true, response: true } }) : null,
  ]);
  const [mine, placed, saved, checkout] = await Promise.all([
    ownMade(orders.map((order) => order.id)),
    sent && sent.orderIds.length > 0 ? prisma.order.findMany({ where: { id: { in: sent.orderIds }, customerId }, include: { items: true } }) : [],
    savedLines(customerId),
    loadCheckout(orders.flatMap((order) => order.items.filter((item) => item.round.closeAt === null).map((item) => ({ productId: item.roundId })))),
  ]);
  const stockOf = (item: CartOrder['items'][number]): number | null =>
    item.round.closeAt === null ? (quoteLine({ productId: item.roundId, selections: itemSelections(item) }, checkout).stock ?? 0) + item.qty : null;
  const taken = ((sent?.response as { fromCart?: ConsumedLine[] } | null)?.fromCart ?? []).map((line) => ({ ...line }));
  /** Хөтчийн сагснаас хасах тоо: серверийн сагснаас авсан ширхэг хөтчид байгаагүй. */
  const ownQty = (item: { roundId: string; qty: number } & Parameters<typeof itemSelections>[0]): number => {
    const line = taken.find((row) => row.roundId === item.roundId && row.skuKey === skuKeyOf(itemSelections(item))), used = Math.min(line?.qty ?? 0, item.qty);
    if (line) line.qty -= used;
    return item.qty - used;
  };
  return {
    orders: orders.map((order) => cartOrder(order, mine.has(order.id), gaps, stockOf)),
    /** Захиалгаас буцсан, захиалаагүй бараа: төхөөрөмж бүрт ижил. */
    lines: saved,
    placed: placed.map((order) => ({ code: order.code, items: order.items.map((item) => ({ ...publicOrderItem(item), qty: ownQty(item) })).filter((item) => item.qty > 0) })),
  };
}

/** Цэсний «Сагс» дээрх тоонд нэмэгдэх ширхэг: төлөөгүй захиалга, буцсан бараа. */
export async function cartPieces(customerId: string): Promise<number> {
  const [ordered, saved] = await Promise.all([
    prisma.orderItem.aggregate({ where: { cancelledAt: null, order: unpaidWhere(customerId) }, _sum: { qty: true } }),
    prisma.cartLine.aggregate({ where: { customerId }, _sum: { qty: true } }),
  ]);
  return (ordered._sum.qty ?? 0) + (saved._sum.qty ?? 0);
}

const RETRY = 'QPay одоо хариу өгөхгүй байна. Төлбөр орсон эсэхийг шалгаж чадаагүй тул хассангүй. Хэдэн минутын дараа дахин оролдоно уу.';

/** Мөнгө огт ороогүй, өөрийнх нь захиалга. Аль хэдийн цуцлагдсан бол null. */
async function openCartOrder(code: string, customerId: string) {
  const order = await prisma.order.findFirst({ where: { code, customerId, deletedAt: null }, include: { items: { where: { cancelledAt: null } } } });
  if (!order) {
    // Автоматаар цуцлагдсан захиалга жагсаалтаас устдаг: бараа нь сагсанд буцсан.
    if (await prisma.order.count({ where: { code, customerId, status: 'CANCELLED' } })) return null;
    throw notFound('Захиалга олдсонгүй.');
  }
  if (order.status === 'CANCELLED') return null;
  if (isOrdered(order)) throw conflict('Энэ бараа төлөгдсөн байна. «Миний захиалга»-аас харна уу.', { code: 'ALREADY_ORDERED' });
  if (order.paidAmount > 0) throw conflict('Хэсэгчлэн төлсөн захиалгыг эндээс өөрчлөх боломжгүй. Дэлгүүртэй холбогдоно уу.', { code: 'PARTLY_PAID' });
  return order;
}

/**
 * Эхлээд бүх QR-ыг QPay дээр хааж байж цуцална. Төлөгдсөн нь илэрвэл төлбөрийг бүртгэж, цуцлахгүй. Хаагдсан нь батлагдаагүй бол цуцлахгүй:
 * дараа нь орсон мөнгө цуцлагдсан захиалгад үлдэнэ. Өөр төхөөрөмж яг зэрэг цуцалсан бол `false`.
 */
async function cancelInCart(orderId: string, customerId: string, reason: string, whenCancelled?: StatusChangeOptions['whenCancelled']): Promise<boolean> {
  try {
    await cancelOrder(orderId, { actor: `customer:${customerId}`, reason, cancelMode: 'auto', whenCancelled });
    return true;
  } catch (error) {
    const code = error instanceof AppError ? (error.details as { code?: string } | undefined)?.code : undefined;
    if (code === 'CANCEL_ORDER_PAID') throw conflict('Төлбөр тань орсон байна. Бараа «Миний захиалга» руу орлоо.', { code: 'ALREADY_ORDERED' });
    if (code === 'CANCEL_QPAY_UNAVAILABLE' || code === 'CANCEL_QPAY_PAID' || code === 'CANCEL_TIME_BUDGET') throw conflict(RETRY, { code: 'CART_RETRY' });
    if (error instanceof AppError && (await prisma.order.count({ where: { id: orderId, status: 'CANCELLED' } }))) return false;
    if (code === 'CANCEL_NEW_INVOICE' || code === 'CANCEL_STATE_CHANGED') throw conflict('Захиалга энэ хооронд өөрчлөгдсөн байна. Сагсаа шинэчлээд дахин оролдоно уу.', { code: 'CART_CHANGED' });
    throw error;
  }
}

/** Захиалгыг бүхэлд нь сагснаас хасаж цуцална. Бараа нь буцаж ирэхгүй. */
export async function removeFromCart(code: string, customerId: string): Promise<void> {
  const order = await openCartOrder(code, customerId);
  if (order) await cancelInCart(order.id, customerId, 'Хэрэглэгч сагснаасаа хассан');
}

/**
 * Төлөөгүй захиалгын нэг барааг хасах (`qty` = 0), тоог нь солих: захиалга цуцлагдаж, үлдсэн бараа нь энгийн мөр болж сагсанд буцна.
 * `changed: false` — өөр төхөөрөмж, эсвэл хугацаа дууссаны цуцлалт түрүүлсэн: хөтөч сагсаа дахин уншина. `note` — захиалгад бичсэн тэмдэглэл.
 */
export async function changeCartOrder(code: string, customerId: string, itemId: string, qty: number): Promise<{ changed: boolean; note: string | null }> {
  const order = await openCartOrder(code, customerId);
  if (!order) return { changed: false, note: null };
  if (!(await ownMade([order.id])).has(order.id)) throw conflict('Дэлгүүрийн ажилтны бүртгэсэн захиалгыг эндээс өөрчлөхгүй. Дэлгүүртэй холбогдоно уу.', { code: 'NOT_EDITABLE' });
  if (!order.items.some((item) => item.id === itemId)) throw conflict('Захиалга энэ хооронд өөрчлөгдсөн байна. Сагсаа шинэчлээд дахин оролдоно уу.', { code: 'CART_CHANGED' });
  const changed = await cancelInCart(order.id, customerId, 'Хэрэглэгч сагсандаа барааг нь өөрчилсөн', (tx) => returnToCart(tx, order.id, new Map([[itemId, qty]])));
  return { changed, note: changed ? order.note : null };
}
