import { Prisma } from '@prisma/client';
import { toIso } from '../../lib/date.js';
import { notFound } from '../../lib/errors.js';
import { pickableQtyOf } from '../../lib/itemQty.js';
import { leasingFeeHold, leasingView, SHOP_STAFF_ORDER_WHERE } from '../../lib/leasing.js';
import { goodsLabel, orderTitle } from '../../lib/orderWords.js';
import { prisma } from '../../prisma.js';
import { shopDueAmount } from '../../services/money.js';
import { LINE_PRODUCT, publicOrderItem } from '../../services/serialize.js';
import { qtyWithCourier } from '../deliveries/withCourier.js';
import { swapBlock } from './editRules.js';
import { orderHistory } from './history.js';
import { goodsParts, isOrdered, ORDERED_SQL, STATE_LABEL, TRANSIT_ROUND, type GoodsState } from './state.js';

/**
 * Админы «Захиалга»: нэг хүн нэг мөр. Төлөв бараа тус бүрээр тул нэг хүн хэд хэдэн цэсэнд байж болно; цэс бүрд зөвхөн тэр төлөвийн бараа, дүн.
 * Төлөөгүй бараа энд орохгүй. Харах хүрээ нь захиалгын хуучин жагсаалттай ижил (`SHOP_STAFF_ORDER_WHERE`).
 */
export const PEOPLE_TABS = ['ordered', 'arrived', 'taken'] as const;
export type PeopleTab = (typeof PEOPLE_TABS)[number];
export const PEOPLE_SUBS = ['waiting', 'transit', 'none', 'pickup', 'delivery'] as const;
export type PeopleSub = (typeof PEOPLE_SUBS)[number];
/** Дэд шүүлт аль цэсэнд хамаарах вэ. */
export const SUBS_OF: Record<PeopleTab, readonly PeopleSub[]> = { ordered: ['waiting', 'transit'], arrived: ['none', 'pickup', 'delivery'], taken: [] };

/** `lib/itemQty.ts`-тэй ижил дүрэм. */
const HANDED = Prisma.sql`(CASE WHEN i."handedOverQty" > 0 THEN LEAST(i."handedOverQty", i.qty) WHEN i."handedOverAt" IS NOT NULL THEN i.qty ELSE 0 END)`;
const ARRIVED = Prisma.sql`LEAST(GREATEST(i."arrivedQty", 0), i.qty)`;
/** `state.ts`-ийн `isOnTheWay`. Багцтай мөртэй захиалгуудыг урьдчилж олно: мөр бүрд дахин хайхгүй. */
const ON_WAY = Prisma.sql`(o."batchOmittedAt" IS NULL AND r."closeAt" IS NOT NULL AND (r."batchId" IS NOT NULL OR (o."batchId" IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM "OrderItem" x JOIN "ProductRound" rx ON rx.id = x."roundId" WHERE x."orderId" = o.id AND x."cancelledAt" IS NULL AND rx."batchId" IS NOT NULL))))`;

const likeOf = (text: string) => `%${text.replace(/[\\%_]/g, '\\$&')}%`;
type Owing = Parameters<typeof isOrdered>[0] & { dueAmount: number; debtClosedAt: Date | null };
/** «Үлдэгдэл»: зөвхөн захиалсан бараанд дутуу мөнгө. Жагсаалт, хүний хуудас хоёр үүнийг л ашиглана. Төлөөгүй сагс орохгүй. */
const owedOf = (order: Owing): number => (order.debtClosedAt || !isOrdered(order) ? 0 : Math.max(0, order.dueAmount));

/** Утсыг зай, зураастай бичсэн ч олно. */
const digitsOf = (text: string) => (/^[\d\s+()-]+$/.test(text) ? text.replace(/\D/g, '') : '');

/** Мөр бүр төлөвөөрөө задарсан: нэг бараа 2 нь ирсэн, 1 нь замд бол хоёр мөр. `hit` — хайсан бараа, код. */
function piecesOf(q: string | undefined): Prisma.Sql {
  const like = q ? likeOf(q) : null, digits = q ? digitsOf(q) : '';
  const hit = like ? Prisma.sql`(i."nameSnapshot" ILIKE ${like} OR o.code ILIKE ${like})` : Prisma.sql`TRUE`;
  const person = like
    ? Prisma.sql`(c.name ILIKE ${like} OR c.email ILIKE ${like}${digits.length > 1 ? Prisma.sql` OR c.phone LIKE ${likeOf(digits)}` : Prisma.empty})`
    : Prisma.sql`TRUE`;
  return Prisma.sql`
    WITH g AS MATERIALIZED (
      SELECT i.id, i."orderId", o."customerId", i."nameSnapshot" AS name, i."unitPrice" AS price, i.fulfilment::text AS method, o."createdAt" AS ordered_at,
             COALESCE(i."arrivedAt", o."arrivedAt", o."createdAt") AS arrived_at, COALESCE(i."handedOverAt", o."handedOverAt", o."createdAt") AS handed_at,
             i.qty, ${ARRIVED} AS arrived, ${HANDED} AS handed, ${ON_WAY} AS on_way, ${hit} AS hit, ${person} AS person_hit
      FROM "OrderItem" i JOIN "Order" o ON o.id = i."orderId" JOIN "Customer" c ON c.id = o."customerId" LEFT JOIN "ProductRound" r ON r.id = i."roundId"
      WHERE o."deletedAt" IS NULL AND i."cancelledAt" IS NULL AND i.qty > 0 AND ${ORDERED_SQL}
        AND NOT (o."isLeasing" AND o.status = 'NEW' AND o."paidAmount" = 0)
    ), p AS (
      SELECT g.id, g."orderId", g."customerId", g.name, g.price, g.hit, g.person_hit, s.tab, s.sub, s.pieces, s.at
      FROM g CROSS JOIN LATERAL (VALUES
        ('ordered', CASE WHEN g.on_way THEN 'transit' ELSE 'waiting' END, g.qty - GREATEST(g.arrived, g.handed), g.ordered_at),
        ('arrived', CASE g.method WHEN 'PICKUP' THEN 'pickup' WHEN 'DELIVERY' THEN 'delivery' ELSE 'none' END, g.arrived - g.handed, g.arrived_at),
        ('taken', 'taken', g.handed, g.handed_at)) AS s(tab, sub, pieces, at)
      WHERE s.pieces > 0
    )`;
}

type PageRow = {
  customerId: string; pieces: number; amount: bigint; first_at: Date; last_at: Date; names: number; top: string[]; total: number;
  waiting: number | null; transit: number | null; none: number | null; pickup: number | null; delivery: number | null;
};

export async function listPeople(input: { tab: PeopleTab; sub?: PeopleSub; q?: string; page: number; pageSize: number }) {
  const { tab, page, pageSize } = input, sub = input.sub && SUBS_OF[tab].includes(input.sub) ? input.sub : null, q = input.q?.trim() || undefined, pieces = piecesOf(q);
  const only = Prisma.sql`p.tab = ${tab}${sub ? Prisma.sql` AND p.sub = ${sub}` : Prisma.empty}`, piecesIn = (key: string) => Prisma.sql`(SUM(p.pieces) FILTER (WHERE p.sub = ${key}))::int`;
  // Удаан хүлээсэн нь дээрээ, бусад нь шинэ нь дээрээ.
  const order = tab === 'arrived' ? Prisma.sql`first_at ASC, "customerId"` : Prisma.sql`last_at DESC, "customerId"`;
  const [counted, rows] = await Promise.all([
    prisma.$queryRaw<{ tab: PeopleTab; sub: string | null; people: number }[]>`
      ${pieces}, d AS (SELECT p.tab, p.sub, p."customerId" FROM p GROUP BY GROUPING SETS ((p.tab, p."customerId"), (p.tab, p.sub, p."customerId")) HAVING bool_or(p.hit OR p.person_hit))
      SELECT d.tab, d.sub, COUNT(*)::int AS people FROM d GROUP BY d.tab, d.sub`,
    prisma.$queryRaw<PageRow[]>`
      ${pieces}, page AS (
        SELECT p."customerId", SUM(p.pieces)::int AS pieces, SUM(p.pieces::bigint * p.price) AS amount, MIN(p.at) AS first_at, MAX(p.at) AS last_at, COUNT(DISTINCT p.name)::int AS names,
               (ARRAY_AGG(p.id ORDER BY p.hit DESC, p.at DESC, p.id))[1:12] AS top, COUNT(*) OVER ()::int AS total,
               ${piecesIn('waiting')} AS waiting, ${piecesIn('transit')} AS transit, ${piecesIn('none')} AS "none", ${piecesIn('pickup')} AS pickup, ${piecesIn('delivery')} AS delivery
        FROM p WHERE ${only} GROUP BY p."customerId" HAVING bool_or(p.hit OR p.person_hit)
        ORDER BY ${order} LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}
      )
      SELECT page."customerId", page.pieces, page.amount, page.first_at, page.last_at, page.names, page.top, page.total, page.waiting, page.transit, page."none", page.pickup, page.delivery
      FROM page ORDER BY ${order}`,
  ]);
  const [customers, items, owing] = rows.length === 0 ? [[], [], []] : await Promise.all([
    prisma.customer.findMany({ where: { id: { in: rows.map((row) => row.customerId) } }, select: { id: true, name: true, phone: true } }),
    prisma.orderItem.findMany({ where: { id: { in: rows.flatMap((row) => row.top) } }, include: { product: LINE_PRODUCT } }),
    prisma.order.findMany({ where: { customerId: { in: rows.map((row) => row.customerId) }, deletedAt: null, dueAmount: { gt: 0 }, debtClosedAt: null, ...SHOP_STAFF_ORDER_WHERE } }),
  ]);
  /** Хүний нийт үлдэгдэл, аль ч цэсэнд ижил. Дэлгүүрт ба лизингийн дансанд төлөх нь тусдаа: лизингийнхийг дэлгүүрийн кассанд авахгүй. */
  const dues = new Map<string, { due: number; shop: number; leasing: number }>();
  for (const order of owing) {
    if (leasingFeeHold(order) || owedOf(order) === 0) continue;
    const { feeDue, principalDue } = leasingView(order), sum = dues.get(order.customerId) ?? { due: 0, shop: 0, leasing: 0 };
    dues.set(order.customerId, { due: sum.due + owedOf(order), shop: sum.shop + shopDueAmount(order), leasing: sum.leasing + feeDue + principalDue });
  }
  const people = new Map(customers.map((row) => [row.id, row])), goods = new Map(items.map((row) => [row.id, row]));
  const countOf = (key: PeopleTab, part: string | null) => counted.find((row) => row.tab === key && row.sub === part)?.people ?? 0;
  return {
    data: rows.map((row) => {
      const { name, phone } = people.get(row.customerId)!, first = row.top.map((id) => goods.get(id)!);
      const owed = dues.get(row.customerId);
      // Өөр өөр барааны зураг: ижил барааг гурав давтахгүй.
      const shown = [...new Map(first.map((item) => [item.nameSnapshot, item])).values()].slice(0, 3);
      return {
        customer: { id: row.customerId, name: name?.trim() || null, phone },
        images: shown.map((item) => publicOrderItem(item).image),
        goods: row.names > 1 ? `${shown[0]!.nameSnapshot} ба ${row.names - 1} бараа` : shown[0]!.nameSnapshot,
        pieces: row.pieces,
        /** Энэ цэсний ширхэг дэд төлөвөөрөө. */
        parts: SUBS_OF[tab].flatMap((key) => (row[key] ? [{ key, qty: row[key]! }] : [])),
        /** Захиалсан, Олгосон: сүүлийнх. Ирсэн: хамгийн удаан хүлээсэн барааных. */
        at: (tab === 'arrived' ? row.first_at : row.last_at).toISOString(),
        amount: Number(row.amount), due: owed?.due ?? 0, shopDue: owed?.shop ?? 0, leasingDue: owed?.leasing ?? 0,
      };
    }),
    meta: {
      total: rows[0]?.total ?? 0, page, pageSize, pages: Math.max(1, Math.ceil((rows[0]?.total ?? 0) / pageSize)),
      counts: Object.fromEntries(PEOPLE_TABS.map((key) => [key, countOf(key, null)])) as Record<PeopleTab, number>,
      subs: Object.fromEntries(SUBS_OF[tab].map((key) => [key, countOf(tab, key)])) as Partial<Record<PeopleSub, number>>,
    },
  };
}

/** Тухайн цэс, шүүлт, хайлтад орсон захиалгууд: Excel, хэвлэхэд дэлгэц дээрхтэй ижил хүрээ. */
export async function peopleOrderIds({ tab, sub, q }: { tab: PeopleTab; sub?: PeopleSub; q?: string }, limit: number): Promise<string[]> {
  const part = sub && SUBS_OF[tab].includes(sub) ? Prisma.sql` AND p.sub = ${sub}` : Prisma.empty;
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    ${piecesOf(q?.trim() || undefined)}, found AS (SELECT p."customerId" FROM p WHERE p.tab = ${tab}${part} GROUP BY p."customerId" HAVING bool_or(p.hit OR p.person_hit))
    SELECT p."orderId" AS id FROM p JOIN found USING ("customerId") WHERE p.tab = ${tab}${part} GROUP BY p."orderId" ORDER BY MAX(p.at) DESC, p."orderId" LIMIT ${limit}`;
  return rows.map((row) => row.id);
}

const PERSON_ORDER = {
  items: { orderBy: { id: 'asc' }, include: { product: LINE_PRODUCT, round: TRANSIT_ROUND } },
} satisfies Prisma.OrderInclude;
/** Хүний хуудасны хэсэг бүр. */
const SECTION: Partial<Record<GoodsState, PeopleTab>> = { ORDERED: 'ordered', ON_THE_WAY: 'ordered', ARRIVED: 'arrived', TAKEN: 'taken' };

/** Хүний хуудас: бүх захиалгынх нь бараа төлөвөөрөө, үлдэгдэл, түүх. Түүх зөвхөн ADMIN, OWNER-т. */
export async function personOrders(customerId: string, role: string | undefined) {
  const [customer, orders] = await Promise.all([
    prisma.customer.findUnique({ where: { id: customerId }, select: { id: true, name: true, phone: true, email: true } }),
    prisma.order.findMany({ where: { customerId, deletedAt: null, ...SHOP_STAFF_ORDER_WHERE }, include: PERSON_ORDER, orderBy: { createdAt: 'desc' } }),
  ]);
  if (!customer) throw notFound('Хэрэглэгч олдсонгүй.');
  const visible = orders.filter((order) => !leasingFeeHold(order));
  // «Солих» зөвхөн ADMIN-д, сольж болох мөрөнд л. Дүрэм нь солих дэлгэцийнхтэй нэг.
  const out = role === 'ADMIN' ? await qtyWithCourier(prisma, { orderId: { in: visible.map((order) => order.id) } }) : null;
  const goods = visible.flatMap((order) => order.items.flatMap((item) => goodsParts(order, item).flatMap((part) => {
    const tab = SECTION[part.state];
    if (!tab) return [];
    const { name, image, selections, size, color } = publicOrderItem(item);
    return [{
      key: `${item.id}-${part.state}`, itemId: item.id, orderId: order.id, tab, state: part.state, stateLabel: STATE_LABEL[part.state], name, image, selections, size, color, qty: part.qty, amount: part.qty * item.unitPrice,
      swap: out !== null && part.state !== 'TAKEN' && swapBlock(order, item, out) === null, method: part.state === 'ARRIVED' ? item.fulfilment : null, orderedAt: order.createdAt.toISOString(),
      at: toIso(part.state === 'TAKEN' ? item.handedOverAt ?? order.handedOverAt : part.state === 'ARRIVED' ? item.arrivedAt ?? order.arrivedAt : null),
    }];
  })));
  const live = visible.filter((order) => order.status !== 'CANCELLED');
  return {
    customer: { id: customer.id, name: customer.name?.trim() || null, phone: customer.phone, email: customer.email },
    goods,
    /** Худалдан авалт бүр: үлдэгдэл, төлөөгүй, цуцлагдсан нь. Дэлгэрэнгүй рүү `id`-аар орно. */
    orders: visible.map((order) => ({
      id: order.id, title: orderTitle(order), goods: goodsLabel(order.items), createdAt: order.createdAt.toISOString(), status: order.status, ordered: isOrdered(order), isLeasing: order.isLeasing,
      subtotal: order.subtotal, due: order.status === 'CANCELLED' || order.debtClosedAt ? 0 : Math.max(0, order.dueAmount), shopDue: order.status === 'CANCELLED' || order.debtClosedAt ? 0 : shopDueAmount(order),
      claimed: order.paymentClaimedAt !== null && order.dueAmount > 0,
    })),
    due: visible.reduce((sum, order) => sum + owedOf(order), 0),
    /** Сагсанд байгаа, төлөөгүй захиалгуудын дүн. Үлдэгдэлд орохгүй. */
    cartDue: live.reduce((sum, order) => sum + (order.debtClosedAt || isOrdered(order) ? 0 : Math.max(0, order.dueAmount)), 0),
    /** Дэлгүүрт бэлэн ширхэг: «Бараа олгох» товч. */
    ready: live.reduce((sum, order) => sum + (isOrdered(order) ? order.items.reduce((pieces, item) => pieces + pickableQtyOf(item), 0) : 0), 0),
    history: role === 'ADMIN' || role === 'OWNER' ? await orderHistory(visible) : null,
  };
}
