import type { Prisma } from '@prisma/client';
import { prisma } from '../prisma.js';
import {
  addUbMonths,
  diffUbDays,
  endOfUbDay,
  parseUbDay,
  startOfUbMonth,
  ubDateString,
} from '../lib/date.js';
import {
  itemSelections,
  sizeColorFromSelections,
  tallyVariants,
  type KindTally,
  type VariantTally,
} from '../lib/options.js';
import { LEASING_FEE_HOLD_WHERE } from '../lib/leasing.js';
import { accountedQtyOf } from '../lib/itemQty.js';
import { isOrdered, orderedWhere } from '../modules/orders/state.js';

export type ClosedFilter = 'all' | 'open' | 'closed';

/**
 * «Бараагаар»-ын гурван хэсэг: Захиалга авч байгаа, Замд гараагүй (хаагдсан, багцгүй), Замд. Бэлэн бараа, бүрэн ирсэн гаргалт алинд ч орохгүй.
 * «Замд» эсэх дүрэм `state.ts`-ийн `isOnTheWay`-тай ижил.
 */
export const ROUND_STATES = ['open', 'waiting', 'transit'] as const;
export type RoundState = (typeof ROUND_STATES)[number];

export interface OrdersByProductQuery {
  closed: ClosedFilter;
  state?: RoundState;
  year?: number;
  month?: number;
  /** Сонгосон өдрүүд — жишээ нь 1, 5, 14. Хоосон бол сар/оныг бүхэлд нь. */
  days?: number[];
  q?: string;
  page: number;
  pageSize: number;
}

/** Захиалсан бараатай тойрог л жагсаалтад гарна. Төлөөгүй ширхэг нь мөрөндөө тусдаа тоогоор. */
const orderedItemWhere = (): Prisma.OrderItemWhereInput => ({ AND: [liveItemWhere, { order: orderedWhere() }] });

const liveItemWhere: Prisma.OrderItemWhereInput = {
  cancelledAt: null,
  order: {
    deletedAt: null,
    status: { not: 'CANCELLED' },
    NOT: LEASING_FEE_HOLD_WHERE,
  },
};

const orderIs = (...parts: Prisma.OrderWhereInput[]): Prisma.OrderWhereInput => ({ AND: [liveItemWhere.order as Prisma.OrderWhereInput, orderedWhere(), ...parts] });
/** Захиалсан, хараахан ирээгүй ширхэгтэй мөр. */
const comingItem = (...parts: Prisma.OrderWhereInput[]): Prisma.OrderItemWhereInput => {
  const { qty } = prisma.orderItem.fields;
  return { cancelledAt: null, handedOverAt: null, arrivedQty: { lt: qty }, handedOverQty: { lt: qty }, order: orderIs(...parts) };
};
/** Захиалга нь өөрөө багцад холбогддог байсан хуучин бүртгэл: гаргалт нь багцгүй ч замд. */
const LINKED_ORDER: Prisma.OrderWhereInput = { batchOmittedAt: null, batchId: { not: null }, items: { none: { cancelledAt: null, round: { batchId: { not: null } } } } };
/** Захиалга авч байгаа: хугацаа нь болоогүй, хаагаагүй. */
export const takingOrders = (now: Date): Prisma.ProductRoundWhereInput => ({ closeAt: { gt: now }, status: { notIn: ['CLOSED', 'ARCHIVED'] } });

export function roundStateWhere(state: RoundState, now: Date): Prisma.ProductRoundWhereInput {
  if (state === 'open') return { ...takingOrders(now), batchId: null };
  if (state === 'waiting') return { closeAt: { not: null }, batchId: null, NOT: takingOrders(now), orderItems: { some: comingItem({ NOT: LINKED_ORDER }) } };
  return { closeAt: { not: null }, OR: [{ batchId: { not: null }, orderItems: { some: comingItem() } }, { batchId: null, NOT: takingOrders(now), orderItems: { some: comingItem(LINKED_ORDER) } }] };
}

function dayRange(year: number, month: number, day: number): { gte: Date; lte: Date } | null {
  const stamp = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const start = parseUbDay(stamp);
  if (ubDateString(start) !== stamp) return null;
  return { gte: start, lte: endOfUbDay(start) };
}

function closeAtWhere(
  q: Pick<OrdersByProductQuery, 'year' | 'month' | 'days'>,
): Prisma.ProductRoundWhereInput | null {
  if (!q.year) return null;
  const selected = [...new Set(q.days ?? [])].filter((d) => d >= 1 && d <= 31);
  if (q.month && selected.length > 0) {
    const ranges = selected
      .map((d) => dayRange(q.year!, q.month!, d))
      .filter((r): r is { gte: Date; lte: Date } => r !== null);
    if (ranges.length === 0) return { closeAt: { in: [] } };
    if (ranges.length === 1) return { closeAt: ranges[0] };
    return { OR: ranges.map((closeAt) => ({ closeAt })) };
  }
  if (q.month) {
    const start = startOfUbMonth(
      parseUbDay(`${q.year}-${String(q.month).padStart(2, '0')}-01`),
    );
    return { closeAt: { gte: start, lte: new Date(addUbMonths(start, 1).getTime() - 1) } };
  }
  const start = startOfUbMonth(parseUbDay(`${q.year}-01-01`));
  return { closeAt: { gte: start, lte: new Date(addUbMonths(start, 12).getTime() - 1) } };
}

function closedWhere(closed: ClosedFilter, now: Date): Prisma.ProductRoundWhereInput {
  if (closed === 'closed') {
    return {
      OR: [{ status: 'CLOSED' }, { closeAt: { lte: now } }],
    };
  }
  if (closed === 'open') {
    return {
      status: { in: ['ACTIVE', 'HIDDEN'] },
      OR: [{ closeAt: null }, { closeAt: { gt: now } }],
    };
  }
  return {};
}

function roundListWhere(q: OrdersByProductQuery, now: Date): Prisma.ProductRoundWhereInput {
  const dateFilter = closeAtWhere(q);
  const statusFilter = closedWhere(q.closed, now);
  const parts: Prisma.ProductRoundWhereInput[] = q.state ? [roundStateWhere(q.state, now)] : [];
  if (Object.keys(statusFilter).length > 0) parts.push(statusFilter);
  if (dateFilter) parts.push(dateFilter);
  if (q.q) parts.push({ product: { name: { contains: q.q, mode: 'insensitive' } } });
  return {
    deletedAt: null,
    ownerKind: 'SHOP',
    ...(parts.length > 0 ? { AND: parts } : {}),
    orderItems: { some: orderedItemWhere() },
  };
}

export interface OrdersByProductRow {
  roundId: string;
  roundNo: number;
  productId: string;
  name: string;
  image: string | null;
  status: string;
  /** `ready` — бэлэн бараа, `arrived` — бүрэн ирсэн: «Замд болгох» эдгээрт хамаарахгүй. */
  state: RoundState | 'ready' | 'arrived';
  batch: { id: string; name: string; etaFrom: string | null; etaTo: string | null } | null;
  arrivedQty: number;
  leadMinDays: number;
  leadMaxDays: number;
  closed: boolean;
  closeAt: string | null;
  createdAt: string;
  daysOpen: number | null;
  daysSinceClose: number | null;
  sellPrice: number;
  customerCount: number;
  orderCount: number;
  qty: number;
  /** Төлөөгүй ширхэг. `qty`-д ороогүй. */
  unpaidQty: number;
  revenue: number;
  byKind: KindTally[];
  byVariant: VariantTally[];
}

const ROW_ROUND = {
  product: { select: { id: true, name: true, images: true } },
  batch: { select: { id: true, name: true, etaFrom: true, etaTo: true } },
} satisfies Prisma.ProductRoundInclude;
type RowRound = Prisma.ProductRoundGetPayload<{ include: typeof ROW_ROUND }>;

/** Гаргалтуудын захиалсан тоо, сонголт бүрээр. */
async function rowsOf(rounds: RowRound[], stateOf: (round: RowRound) => OrdersByProductRow['state'], now: Date): Promise<OrdersByProductRow[]> {
  const items =
    rounds.length === 0
      ? []
      : await prisma.orderItem.findMany({
          where: { roundId: { in: rounds.map((r) => r.id) }, ...liveItemWhere },
          select: {
            roundId: true,
            qty: true,
            unitPrice: true,
            selections: true,
            size: true,
            color: true,
            arrivedQty: true,
            arrivedAt: true,
            handedOverQty: true,
            handedOverAt: true,
            orderId: true,
            order: { select: { customerId: true, status: true, subtotal: true, paidAmount: true, refundedAmount: true, leasingFee: true, shopPaidAmount: true } },
          },
        });

  const byRound = new Map<
    string,
    {
      qty: number;
      unpaidQty: number;
      arrivedQty: number;
      revenue: number;
      customers: Set<string>;
      orders: Set<string>;
      lines: {
        selections: Record<string, string>;
        size: string | null;
        color: string | null;
        qty: number;
      }[];
    }
  >();

  for (const item of items) {
    const selections = itemSelections(item);
    const { size, color } = sizeColorFromSelections(selections);
    const bucket =
      byRound.get(item.roundId) ??
      {
        qty: 0,
        unpaidQty: 0,
        arrivedQty: 0,
        revenue: 0,
        customers: new Set<string>(),
        orders: new Set<string>(),
        lines: [],
      };
    byRound.set(item.roundId, bucket);
    if (!isOrdered(item.order)) {
      bucket.unpaidQty += item.qty;
      continue;
    }
    bucket.qty += item.qty;
    bucket.arrivedQty += accountedQtyOf(item);
    bucket.revenue += item.unitPrice * item.qty;
    bucket.customers.add(item.order.customerId);
    bucket.orders.add(item.orderId);
    bucket.lines.push({
      selections,
      size: size ?? item.size,
      color: color ?? item.color,
      qty: item.qty,
    });
  }

  return rounds.map((round) => {
    const stats = byRound.get(round.id);
    const tallied = tallyVariants(stats?.lines ?? []);
    const closed =
      round.status === 'CLOSED' || (round.closeAt !== null && round.closeAt <= now);
    return {
      roundId: round.id,
      roundNo: round.roundNo,
      productId: round.product.id,
      name: round.product.name,
      image: round.product.images[0] ?? null,
      status: round.status,
      state: stateOf(round),
      batch: round.batch && { id: round.batch.id, name: round.batch.name, etaFrom: round.batch.etaFrom?.toISOString() ?? null, etaTo: round.batch.etaTo?.toISOString() ?? null },
      arrivedQty: stats?.arrivedQty ?? 0,
      leadMinDays: round.leadMinDays,
      leadMaxDays: round.leadMaxDays,
      closed,
      closeAt: round.closeAt?.toISOString() ?? null,
      createdAt: round.createdAt.toISOString(),
      daysOpen:
        round.closeAt !== null ? Math.max(0, diffUbDays(round.closeAt, round.createdAt)) : null,
      daysSinceClose:
        closed && round.closeAt ? Math.max(0, diffUbDays(now, round.closeAt)) : null,
      sellPrice: round.sellPrice,
      customerCount: stats?.customers.size ?? 0,
      orderCount: stats?.orders.size ?? 0,
      qty: stats?.qty ?? 0,
      unpaidQty: stats?.unpaidQty ?? 0,
      revenue: stats?.revenue ?? 0,
      byKind: tallied.byKind,
      byVariant: tallied.byVariant,
    };
  });
}

/** Гаргалт бүр аль хэсэгт байна. */
async function statesOf(rounds: RowRound[], now: Date): Promise<(round: RowRound) => OrdersByProductRow['state']> {
  const ids = rounds.map((round) => round.id);
  const idsIn = async (state: RoundState) => new Set((ids.length === 0 ? [] : await prisma.productRound.findMany({ where: { id: { in: ids }, ...roundStateWhere(state, now) }, select: { id: true } })).map((row) => row.id));
  const [open, waiting, transit] = await Promise.all([idsIn('open'), idsIn('waiting'), idsIn('transit')]);
  return (round) => (round.closeAt === null ? 'ready' : open.has(round.id) ? 'open' : waiting.has(round.id) ? 'waiting' : transit.has(round.id) ? 'transit' : 'arrived');
}

const inOrder = (rows: OrdersByProductRow[], ids: string[]) => { const place = new Map(ids.map((id, index) => [id, index])); return rows.sort((a, b) => place.get(a.roundId)! - place.get(b.roundId)!); };
/** Сонгосон гаргалтууд, өгсөн дарааллаар: «Ачаа»-гийн «Хэвлэх» хэсэг өдрөө нээх, хэвлэхэд. Хаагдсан, замд гараагүй нь л. */
export async function waitingRowsOf(ids: string[]): Promise<OrdersByProductRow[]> {
  const now = new Date(), rounds = await prisma.productRound.findMany({ where: { id: { in: ids }, deletedAt: null, ownerKind: 'SHOP', ...roundStateWhere('waiting', now) }, include: ROW_ROUND });
  return inOrder(await rowsOf(rounds, () => 'waiting', now), ids);
}
/** «Бараагаар»-ын нээсэн өдрийн, сонгосон бараанууд, өгсөн дарааллаар. Захиалгагүй болсон нь хасагдана. */
export async function productRowsOf(ids: string[]): Promise<OrdersByProductRow[]> {
  const now = new Date(), rounds = await prisma.productRound.findMany({ where: { id: { in: ids }, deletedAt: null, ownerKind: 'SHOP', orderItems: { some: orderedItemWhere() } }, include: ROW_ROUND });
  return inOrder(await rowsOf(rounds, await statesOf(rounds, now), now), ids);
}

export async function listOrdersByProduct(q: OrdersByProductQuery): Promise<{
  rows: OrdersByProductRow[];
  total: number;
  page: number;
  pageSize: number;
  counts: Record<RoundState, number>;
}> {
  const now = new Date();
  const where = roundListWhere(q, now);

  const countOf = (state: RoundState) => prisma.productRound.count({ where: roundListWhere({ ...q, closed: 'all', state }, now) });
  const [open, waiting, transit, total, rounds] = await Promise.all([
    countOf('open'), countOf('waiting'), countOf('transit'),
    prisma.productRound.count({ where }),
    prisma.productRound.findMany({
      where,
      orderBy: [{ closeAt: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
      include: ROW_ROUND,
    }),
  ]);
  const rows = await rowsOf(rounds, q.state ? () => q.state! : await statesOf(rounds, now), now);
  return { rows, total, page: q.page, pageSize: q.pageSize, counts: { open, waiting, transit } };
}

export async function ordersByProductDates(closed: ClosedFilter, state?: RoundState): Promise<
  { date: string; year: number; month: number; day: number; count: number }[]
> {
  const now = new Date();
  const rounds = await prisma.productRound.findMany({
    where: {
      deletedAt: null,
      ownerKind: 'SHOP',
      closeAt: { not: null },
      AND: [closedWhere(closed, now), ...(state ? [roundStateWhere(state, now)] : [])],
      orderItems: { some: orderedItemWhere() },
    },
    select: { closeAt: true },
  });

  const counts = new Map<string, number>();
  for (const r of rounds) {
    if (!r.closeAt) continue;
    const date = ubDateString(r.closeAt);
    counts.set(date, (counts.get(date) ?? 0) + 1);
  }

  return [...counts.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([date, count]) => {
      const [y, m, d] = date.split('-').map(Number);
      return { date, year: y!, month: m!, day: d!, count };
    });
}
