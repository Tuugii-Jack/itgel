import { Prisma } from '@prisma/client';
import { payoutDateForReturn, toIso } from '../../lib/date.js';
import { itemNeedsFulfilment, orderCanChooseFulfilment } from '../../lib/itemFulfilment.js';
import { pickableQtyOf } from '../../lib/itemQty.js';
import { leasingHoldsGoods, serializeLeasing } from '../../lib/leasing.js';
import { goodsLabel } from '../../lib/orderWords.js';
import { prisma } from '../../prisma.js';
import { shopDueAmount, unpaidCargoFee } from '../../services/money.js';
import { paidRefundIds } from '../../services/returns.js';
import { CUSTOMER_REFUNDS, LINE_PRODUCT, publicOrderItem } from '../../services/serialize.js';
import { qtyWithCourier } from '../deliveries/withCourier.js';
import { accountOf, canRechoose, collectDue } from './collect.js';
import { CUSTOMER_STATE_LABEL, goodsParts, ORDERED_SQL, orderedWhere, partsText, type GoodsState } from './state.js';

/** «Миний захиалга»-ын 4 нүд. «Захиалсан» дотор Замд яваа бараа орно. Цуцлагдсан зөвхөн «Бүгд»-д. */
export const GOODS_TABS = ['all', 'ordered', 'arrived', 'taken'] as const;
export type GoodsTab = (typeof GOODS_TABS)[number];

/** `lib/itemQty.ts`-ийн `handedQtyOf`, `arrivedQtyOf`-той ижил дүрэм. */
const HANDED = Prisma.sql`(CASE WHEN i."handedOverQty" > 0 THEN LEAST(i."handedOverQty", i.qty) WHEN i."handedOverAt" IS NOT NULL THEN i.qty ELSE 0 END)`;
const ARRIVED = Prisma.sql`LEAST(i."arrivedQty", i.qty)`;

/** Төлөгдсөн, эсвэл ADMIN оруулсан бүх бараа. Төлөгдөлгүй цуцлагдсан нь сагснаас хасагдсан зүйл тул орохгүй. */
const goodsOf = (customerId: string) => Prisma.sql`
  SELECT i.id, o."createdAt" AS at,
         (i."cancelledAt" IS NULL AND o.status <> 'CANCELLED') AS live,
         GREATEST(${ARRIVED}, ${HANDED}) < i.qty AS waiting,
         ${ARRIVED} > ${HANDED} AS here,
         ${HANDED} > 0 AS taken
  FROM "OrderItem" i JOIN "Order" o ON o.id = i."orderId"
  WHERE o."customerId" = ${customerId} AND o."deletedAt" IS NULL AND i.qty > 0
    AND (${ORDERED_SQL} OR (o.status = 'CANCELLED' AND (o."confirmedAt" IS NOT NULL OR o."paidAmount" > 0)))`;

const IN_TAB: Record<GoodsTab, Prisma.Sql> = {
  all: Prisma.sql`TRUE`, ordered: Prisma.sql`g.live AND g.waiting`, arrived: Prisma.sql`g.live AND g.here`, taken: Prisma.sql`g.live AND g.taken`,
};

/** Нүд бүрийн тоо. Утасны доод цэс, толгойн улаан тоо (`/me`-ийн `arrivedCount`) мөн эндээс: хоёр тоо зөрөхгүй. */
export async function goodsCounts(customerId: string): Promise<Record<GoodsTab, number>> {
  const [row] = await prisma.$queryRaw<Record<GoodsTab, number>[]>`
    SELECT COUNT(*)::int AS "all", COUNT(*) FILTER (WHERE ${IN_TAB.ordered})::int AS ordered,
           COUNT(*) FILTER (WHERE ${IN_TAB.arrived})::int AS arrived, COUNT(*) FILTER (WHERE ${IN_TAB.taken})::int AS taken
    FROM (${goodsOf(customerId)}) g`;
  return row!;
}

const ROW = {
  product: LINE_PRODUCT,
  round: { select: { batchId: true, closeAt: true, batch: { select: { etaFrom: true, etaTo: true } } } },
  order: { include: { payments: CUSTOMER_REFUNDS, items: { select: { cancelledAt: true, round: { select: { batchId: true, closeAt: true } } } } } },
} satisfies Prisma.OrderItemInclude;
type Row = Prisma.OrderItemGetPayload<{ include: typeof ROW }>;

/** Явцын зурвасын хэдэн хэсэг будагдах вэ. Хэсэгчилсэн мөрөнд хамгийн хоцорсон ширхгээр: бүтэн ирсэн мэт харагдахгүй. */
const STEP: Record<GoodsState, number> = { UNPAID: 0, CANCELLED: 0, ORDERED: 1, ON_THE_WAY: 2, ARRIVED: 3, TAKEN: 4 };

function whenOf(state: GoodsState, { order, ...item }: Row): Date | null {
  switch (state) {
    case 'TAKEN': return item.handedOverAt ?? order.handedOverAt;
    case 'ARRIVED': return item.arrivedAt ?? order.arrivedAt;
    case 'ON_THE_WAY': return order.inTransitAt;
    case 'CANCELLED': return item.cancelledAt ?? order.cancelledAt;
    default: return order.confirmedAt ?? order.createdAt;
  }
}

function goodsRow(row: Row, courier: number, paidIds: ReadonlySet<string>) {
  const { order, ...item } = row;
  const line = publicOrderItem(row, { rows: order.payments, paidIds }), parts = goodsParts(order, row), state = parts[parts.length - 1]!.state;
  const delivering = item.fulfilment === 'DELIVERY' && state !== 'CANCELLED' ? pickableQtyOf(item) : 0;
  return {
    id: item.id,
    orderCode: order.code,
    name: line.name, image: line.image, selections: line.selections, size: line.size, color: line.color, qty: line.qty,
    states: parts,
    state,
    step: STEP[state],
    stateLabel: partsText(parts, CUSTOMER_STATE_LABEL),
    /** Тэр төлөвт орсон өдөр. Мэдэгдэхгүй бол null. */
    at: toIso(whenOf(state, row)),
    /** Багцын ирэх хугацаа. Дэлгүүрт харуулахгүй: замд яваа бараанд «Ирэхэд SMS очно» гэнэ. */
    eta: state === 'ON_THE_WAY' && row.round.batch?.etaFrom ? { from: row.round.batch.etaFrom.toISOString(), to: toIso(row.round.batch.etaTo) } : null,
    /** Хүргүүлэхээр сонгосон ширхэг: `out` нь жолоочид өгсөн, үлдсэн нь бэлдэгдэж байна. */
    delivery: delivering > 0 ? { qty: delivering, out: Math.min(delivering, courier) } : null,
    /** Сонгосон авах арга, сольж болох эсэх. Жолоочид өгсний дараа солихгүй. */
    method: state !== 'CANCELLED' && pickableQtyOf(item) > 0 ? item.fulfilment : null,
    canRechoose: order.status === 'ARRIVED' && canRechoose(item, new Map([[item.id, courier]])),
    refundPayoutOn: line.refundPayoutOn, refundPaid: line.refundPaid,
    orderedAt: order.createdAt.toISOString(),
  };
}
export type CustomerGoodsRow = ReturnType<typeof goodsRow>;

const LIVE_ORDER = { items: { orderBy: { id: 'asc' } } } satisfies Prisma.OrderInclude;

/** Авах аргаа сонгоод QPay-ээр төлөхөөр болсон ч төлөөгүй, дэлгүүрийн данстай. Бүгд нэг QR-аар төлөгдөнө. */
const paysNow = (order: Prisma.OrderGetPayload<{ include: typeof LIVE_ORDER }>): boolean =>
  order.status === 'ARRIVED' && order.cargoPayMethod === 'QPAY' && accountOf(order) === 'SHOP' && collectDue(order) > 0 && !leasingHoldsGoods(order)
  && order.items.some((item) => !item.cancelledAt && item.fulfilment !== null && pickableQtyOf(item) > 0);

/**
 * Захиалсны дараа төлөх үлдсэн мөнгө: солилт, засварын зөрүү, ADMIN дутуу төлбөртэй оруулсан, лизингийн ойрын төлөлт, авах аргаа
 * сонгосон ирсэн барааны карго, хураамж. Авах арга сонгоогүй карго нь «ирсэн» картад.
 */
function balancesOf(order: Prisma.OrderGetPayload<{ include: typeof LIVE_ORDER }>, gaps: number[] | null) {
  if (order.debtClosedAt || order.dueAmount <= 0) return [];
  const base = { orderCode: order.code, name: goodsLabel(order.items), late: false, dueDay: null as string | null };
  const { payPlan, nextPayKind, nextPayAmount } = serializeLeasing(order, gaps);
  const goods = order.isLeasing ? 0 : Math.max(0, Math.min(order.dueAmount, order.subtotal - (order.paidAmount - order.refundedAmount)));
  const chosen = order.items.some((item) => !item.cancelledAt && item.fulfilment !== null && pickableQtyOf(item) > 0);
  const cargo = chosen ? Math.max(0, shopDueAmount(order) - goods) : 0;
  // Дээд картын нэг QR-т орсон дүн энд давтагдахгүй.
  const inTop = paysNow(order);
  return [
    ...(goods > 0 && !inTop ? [{ ...base, kind: 'GOODS' as const, amount: goods }] : []),
    ...(order.isLeasing && nextPayKind === 'PRINCIPAL' && nextPayAmount > 0
      ? [{ ...base, kind: 'LEASING' as const, amount: nextPayAmount, late: Boolean(payPlan?.overdue), dueDay: payPlan?.steps.find((step) => step.remaining > 0)?.dueDay ?? null }] : []),
    ...(cargo > 0 && !inTop ? [{ ...base, kind: 'CARGO' as const, amount: cargo, atStore: order.cargoPayMethod === 'CASH' }] : []),
  ];
}

export async function customerGoods(customerId: string, q: { state: GoodsTab; page: number; pageSize: number }, gaps: number[] | null) {
  const [counts, ids, open] = await Promise.all([
    goodsCounts(customerId),
    prisma.$queryRaw<{ id: string }[]>`
      SELECT g.id FROM (${goodsOf(customerId)}) g WHERE ${IN_TAB[q.state]}
      ORDER BY g.at DESC, g.id DESC LIMIT ${q.pageSize} OFFSET ${(q.page - 1) * q.pageSize}`,
    // Дээд карт, үлдэгдэл: дуусаагүй захиалгууд л. Хуудаслалтаас хамаарахгүй.
    prisma.order.findMany({
      where: { customerId, deletedAt: null, AND: [orderedWhere(), { OR: [{ status: 'ARRIVED' }, { dueAmount: { gt: 0 } }] }] },
      include: LIVE_ORDER, orderBy: { createdAt: 'desc' }, take: 200,
    }),
  ]);
  const rows = await prisma.orderItem.findMany({ where: { id: { in: ids.map((row) => row.id) } }, include: ROW });
  const [courier, paidIds] = await Promise.all([
    qtyWithCourier(prisma, { id: { in: rows.map((row) => row.id) } }),
    paidRefundIds(customerId, [...new Set(rows.flatMap((row) => row.order.payments.map((refund) => payoutDateForReturn(refund.createdAt))))]),
  ]);
  const byId = new Map(rows.map((row) => [row.id, row]));
  const total = counts[q.state];

  const toPay = open.filter(paysNow);
  const choosable = open.filter((order) => orderCanChooseFulfilment(order) && !leasingHoldsGoods(order));
  const waiting = choosable.flatMap((order) => order.items.filter(itemNeedsFulfilment)), first = waiting.slice(0, 3).map((item) => item.id);
  const pictured = new Map((first.length > 0 ? await prisma.orderItem.findMany({ where: { id: { in: first } }, include: { product: LINE_PRODUCT } }) : []).map((item) => [item.id, publicOrderItem(item).image]));
  return {
    data: ids.flatMap(({ id }) => (byId.has(id) ? [goodsRow(byId.get(id)!, courier.get(id) ?? 0, paidIds)] : [])),
    meta: { total, page: q.page, pageSize: q.pageSize, pages: Math.max(1, Math.ceil(total / q.pageSize)), counts },
    /** Ирсэн, авах аргаа сонгоогүй бараа, төлөх карго, хураамж. */
    arrived: {
      count: waiting.length,
      cargo: choosable.reduce((sum, order) => sum + unpaidCargoFee(order), 0),
      /** Эхний 3 барааны зураг. */
      images: first.map((id) => pictured.get(id) ?? null),
    },
    /** Сонголтоо хадгалаад төлөөгүй гарсан: дээд карт нэг товчоор үргэлжлүүлнэ. */
    toPay: toPay.length > 0 ? { amount: toPay.reduce((sum, order) => sum + collectDue(order), 0), codes: toPay.map((order) => order.code) } : null,
    balances: open.flatMap((order) => balancesOf(order, gaps)),
  };
}
