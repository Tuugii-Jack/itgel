import { Prisma, type OrderStatus } from '@prisma/client';
import { accountedQtyOf, handedQtyOf, pickableQtyOf, type QtyItem } from '../../lib/itemQty.js';
import { prisma } from '../../prisma.js';
import { isProductPaid } from '../../services/money.js';

/**
 * Хүнд харагдах төлөв, «Захиалсан эсэх» хоёрын ганц эх сурвалж. Хэрэглэгч, админ, тоолол бүгд эндээс.
 * Төлөв БАРАА тус бүрээр: нэг захиалгын нэг бараа ирсэн, нөгөө нь замд байж болно. Сангийн `Order.status` дотоод алхам хэвээр.
 */
export const GOODS_STATES = ['UNPAID', 'ORDERED', 'ON_THE_WAY', 'ARRIVED', 'TAKEN', 'CANCELLED'] as const;
export type GoodsState = (typeof GOODS_STATES)[number];

export const STATE_LABEL: Record<GoodsState, string> = {
  UNPAID: 'Төлөөгүй', ORDERED: 'Захиалсан', ON_THE_WAY: 'Замд', ARRIVED: 'Ирсэн', TAKEN: 'Олгосон', CANCELLED: 'Цуцлагдсан',
};
export const CUSTOMER_STATE_LABEL: Record<GoodsState, string> = { ...STATE_LABEL, TAKEN: 'Авсан' };

type Paid = Parameters<typeof isProductPaid>[0] & { status: OrderStatus };
/**
 * Захиалсан эсэх: барааны үнэ (лизингт шимтгэл) бүтэн төлөгдсөн, эсвэл ADMIN оруулсан. Нэг удаа захиалсан бол солих, засахад үлдэгдэл
 * гарсан ч захиалсан хэвээр. Бараагаар, багц, ирэлт, солих тоолол бүгд үүгээр. Олгох, жолоочид өгөхийг үлдэгдэл нь тусдаа хаана.
 */
export const isOrdered = (order: Paid): boolean => order.status !== 'CANCELLED' && (order.status !== 'NEW' || isProductPaid(order));

/** `isOrdered`-ийн сангийн хайлт. Төлөгдөөд сэжигтэй мөнгө, үлдэгдлийн саадаас болж `NEW` үлдсэн захиалга ч орно. */
export const orderedWhere = (): Prisma.OrderWhereInput => ({
  OR: [
    { status: { notIn: ['NEW', 'CANCELLED'] } },
    { status: 'NEW', refundedAmount: 0, leasingFee: { lte: 0 }, paidAmount: { gte: prisma.order.fields.subtotal } },
    { status: 'NEW', refundedAmount: 0, shopPaidAmount: 0, leasingFee: { gt: 0 }, paidAmount: { gte: prisma.order.fields.leasingFee } },
  ],
});

/** Түүхий SQL-д, захиалга нь `o` нэртэй байхад. */
export const ORDERED_SQL = Prisma.sql`(o."status" NOT IN ('NEW', 'CANCELLED') OR (o."status" = 'NEW' AND CASE WHEN o."leasingFee" > 0
  THEN o."paidAmount" - o."refundedAmount" - GREATEST(0, o."shopPaidAmount") >= o."leasingFee"
  ELSE o."paidAmount" - o."refundedAmount" >= o."subtotal" END))`;

type TransitItem = { cancelledAt?: Date | null; round: { batchId: string | null; closeAt: Date | null } };
type TransitOrder = { batchId: string | null; batchOmittedAt: Date | null; items: readonly TransitItem[] };
export const TRANSIT_ROUND = { select: { batchId: true, closeAt: true } } as const;

/** Замд: барааны тойрог ачааны багцад орсон. Захиалга өөрөө багцад холбогддог байсан хуучин бүртгэл ч мөн. Багцаас хассан захиалга үгүй. */
export function isOnTheWay(order: TransitOrder, item: TransitItem): boolean {
  if (item.cancelledAt || order.batchOmittedAt || item.round.closeAt === null) return false;
  return item.round.batchId !== null || (order.batchId !== null && !order.items.some((row) => !row.cancelledAt && row.round.batchId !== null));
}

/**
 * Админы жагсаалтын «Төлөөгүй», «Захиалсан», «Замд», «Ирсэн» шүүлт, товч тоо. `goodsParts`-тай ижил дүрэм: дор хаяж нэг ширхэг нь тэр төлөвтэй захиалга.
 * Хуучин холбоосын `status` утгаар ажиллана.
 */
export function stateWhere(status: OrderStatus): Prisma.OrderWhereInput {
  if (status === 'HANDED_OVER' || status === 'CANCELLED') return { status };
  if (status === 'NEW') return { status: 'NEW', NOT: orderedWhere() };
  const { handedOverQty, qty } = prisma.orderItem.fields;
  const waiting = { cancelledAt: null, handedOverAt: null, arrivedQty: { lt: qty }, handedOverQty: { lt: qty } };
  if (status === 'ARRIVED') return { status: { not: 'CANCELLED' }, items: { some: { cancelledAt: null, handedOverAt: null, arrivedQty: { gt: handedOverQty } } } };
  const live = { cancelledAt: null, round: { batchId: { not: null } } };
  const onTheWay: Prisma.OrderWhereInput = {
    batchOmittedAt: null,
    OR: [
      { items: { some: { ...waiting, round: { closeAt: { not: null }, batchId: { not: null } } } } },
      { batchId: { not: null }, items: { none: live, some: { ...waiting, round: { closeAt: { not: null } } } } },
    ],
  };
  if (status === 'IN_TRANSIT') return { AND: [orderedWhere(), onTheWay] };
  return { AND: [orderedWhere(), { items: { some: waiting } }, { OR: [
    { batchOmittedAt: { not: null } },
    { items: { some: { ...waiting, round: { closeAt: null } } } },
    { items: { some: { ...waiting, round: { batchId: null } } }, OR: [{ batchId: null }, { items: { some: live } }] },
  ] }] };
}

export type GoodsPart = { state: GoodsState; qty: number };

/** Нэг мөрийн ширхэг төлөвөөрөө, урагшилснаас нь эхлээд. Нийлбэр нь захиалсан тоотой тэнцүү. */
export function goodsParts(order: Paid & TransitOrder, item: QtyItem & TransitItem): GoodsPart[] {
  if (item.cancelledAt || order.status === 'CANCELLED') return [{ state: 'CANCELLED', qty: item.qty }];
  const waiting: GoodsState = !isOrdered(order) ? 'UNPAID' : isOnTheWay(order, item) ? 'ON_THE_WAY' : 'ORDERED';
  const parts: GoodsPart[] = [{ state: 'TAKEN', qty: handedQtyOf(item) }, { state: 'ARRIVED', qty: pickableQtyOf(item) }, { state: waiting, qty: item.qty - accountedQtyOf(item) }];
  return parts.filter((part) => part.qty > 0);
}

/** «Ирсэн», эсвэл «2 нь ирсэн, 1 нь замд». */
export function partsText(parts: readonly GoodsPart[], labels = STATE_LABEL): string {
  if (parts.length === 1) return labels[parts[0]!.state];
  return parts.map((part) => `${part.qty} нь ${labels[part.state].toLocaleLowerCase('mn')}`).join(', ');
}

/** Захиалгын бүх барааны нийлбэр төлөв: жагсаалтын нэг мөрөнд. Цуцалсан мөр бусадтай нь хамт бол орохгүй. */
export function orderParts(order: Paid & Omit<TransitOrder, 'items'> & { items: readonly (QtyItem & TransitItem)[] }): GoodsPart[] {
  const live = order.items.filter((item) => !item.cancelledAt), sum = new Map<GoodsState, number>();
  for (const item of live.length > 0 ? live : order.items) for (const part of goodsParts(order, item)) sum.set(part.state, (sum.get(part.state) ?? 0) + part.qty);
  const parts = [...GOODS_STATES].reverse().flatMap((state) => (sum.has(state) ? [{ state, qty: sum.get(state)! }] : []));
  return parts.length > 0 ? parts : [{ state: order.status === 'CANCELLED' ? 'CANCELLED' : isOrdered(order) ? 'ORDERED' : 'UNPAID', qty: 0 }];
}
