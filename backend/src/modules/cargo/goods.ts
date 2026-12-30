import { Prisma } from '@prisma/client';
import { arrivedParts, FEE_ITEM, unitCargoFee } from '../../lib/arrivedParts.js';
import { ubDateString } from '../../lib/date.js';
import { notFound } from '../../lib/errors.js';
import { itemSelections, variantKey } from '../../lib/options.js';
import { prisma } from '../../prisma.js';
import { adminNames } from '../../services/adminNames.js';
import { summarizeRoundArrivals } from '../../services/batchArrival.js';
import { roundStateWhere, waitingRowsOf } from '../../services/ordersByProduct.js';
import { shipmentsOf } from '../batches/ship.js';
import { ORDERED_SQL } from '../orders/state.js';
import { goodChanges } from './history.js';

/**
 * «Ачаа»-гийн жагсаалтууд. Өдөр бүр нэг хаалттай мөр: дугаар, тоо, эхний зургууд нь л ирнэ. Барааг нь өдрийг нээхэд татна (`cargoGoods`).
 *   print   — хаагдсан, замд гараагүй. Өдөр нь хаагдсан өдөр.
 *   transit — замд гарсан, ирээгүй ширхэгтэй. Өдөр нь замд гарсан өдөр, удаан яваа нь эхэндээ.
 *   arrived — ирэлт бүр нэг мөр. Өдөр нь ирсэн өдөр. Энэ бүртгэлээс өмнө ирсэн нь `old:` мөрөөр.
 */
export const CARGO_STAGES = ['print', 'transit', 'arrived'] as const;
export type CargoStage = (typeof CARGO_STAGES)[number];
/** `day` хоосон бол огноо нь бүртгэгдээгүй. `goods` нь нэрээр эрэмбэлэгдсэн. */
export type CargoDay = { day: string | null; goods: { id: string; qty: number; total?: number }[]; images: string[] };

const IMAGES = 6, ARRIVED_DAYS = 30;
const pieces = Prisma.sql`LEAST(GREATEST(i."arrivedQty", 0), i.qty)`;
/** Захиалсан, агуулахад тооцогдоогүй ширхэг: `lib/itemQty.ts`-ийн `accountedQtyOf`-той ижил. */
const waitingSql = Prisma.sql`GREATEST(0, i.qty - GREATEST(${pieces}, CASE WHEN i."handedOverQty" > 0 THEN LEAST(i."handedOverQty", i.qty) WHEN i."handedOverAt" IS NOT NULL THEN i.qty ELSE 0 END))`;

type RoundQty = { ordered: number; waiting: number; people: number };
async function qtyOf(roundIds: string[]): Promise<Map<string, RoundQty>> {
  if (roundIds.length === 0) return new Map();
  const rows = await prisma.$queryRaw<(RoundQty & { id: string })[]>`
    SELECT i."roundId" AS id, SUM(i.qty)::int AS ordered, SUM(${waitingSql})::int AS waiting, COUNT(DISTINCT o."customerId") FILTER (WHERE ${waitingSql} > 0)::int AS people
    FROM "OrderItem" i JOIN "Order" o ON o.id = i."orderId"
    WHERE i."roundId" = ANY(${roundIds}) AND i."cancelledAt" IS NULL AND o."deletedAt" IS NULL AND ${ORDERED_SQL} GROUP BY i."roundId"`;
  return new Map(rows.map(({ id, ...row }) => [id, row]));
}

/** `total` — барааны дүн, «Бараагаар»-т. */
export type DayGood = { id: string; day: string | null; name: string; image: string | null; qty: number; total?: number };
export function daysOf(rows: DayGood[], newestFirst: boolean): CargoDay[] {
  const days = new Map<string | null, DayGood[]>();
  for (const row of rows) if (row.qty > 0) days.set(row.day, [...(days.get(row.day) ?? []), row]);
  return [...days].sort(([a], [b]) => (a === null ? 1 : b === null ? -1 : newestFirst ? b.localeCompare(a) : a.localeCompare(b))).map(([day, own]) => {
    own.sort((a, b) => a.name.localeCompare(b.name, 'mn') || a.id.localeCompare(b.id));
    return { day, goods: own.map(({ id, qty, total }) => ({ id, qty, ...(total !== undefined && { total }) })), images: [...new Set(own.flatMap((row) => (row.image ? [row.image] : [])))].slice(0, IMAGES) };
  });
}

const named = (q: string | undefined): Prisma.ProductRoundWhereInput => ({ deletedAt: null, ownerKind: 'SHOP', ...(q && { product: { name: { contains: q, mode: 'insensitive' } } }) });
const PRODUCT = { select: { name: true, images: true } } as const;

async function printDays(q: string | undefined): Promise<CargoDay[]> {
  const now = new Date(), rounds = await prisma.productRound.findMany({ where: { AND: [named(q), roundStateWhere('waiting', now)] }, select: { id: true, closeAt: true, product: PRODUCT } });
  const qty = await qtyOf(rounds.map((round) => round.id));
  // Хугацаанаас нь өмнө гараар хаасан бол хаагдах цаг нь ирээдүйд байна: өнөөдрийн мөрөнд.
  return daysOf(rounds.map((round) => ({ id: round.id, day: ubDateString(round.closeAt! < now ? round.closeAt! : now), name: round.product.name, image: round.product.images[0] ?? null, qty: qty.get(round.id)?.ordered ?? 0 })), true);
}

type InTransit = { id: string; batchId: string | null; cargoFee: number; cargoFees: { skuKey: string; cargoFee: number }[]; batch: { createdAt: Date } | null; product: { name: string; images: string[] } };
const transitRounds = (where: Prisma.ProductRoundWhereInput): Promise<InTransit[]> =>
  prisma.productRound.findMany({ where: { AND: [where, roundStateWhere('transit', new Date())] }, select: { id: true, batchId: true, cargoFee: true, cargoFees: { select: { skuKey: true, cargoFee: true } }, batch: { select: { createdAt: true } }, product: PRODUCT } });

/** Гаргалт бүрийн замд гарсан цаг: сүүлийн «Замд болгох». Тийм бүртгэлгүй хуучин ачаа үүссэн өдрөөрөө. */
async function shippedAt(rounds: InTransit[]): Promise<Map<string, Date>> {
  const batchIds = [...new Set(rounds.flatMap((round) => (round.batchId ? [round.batchId] : [])))], loose = rounds.filter((round) => !round.batchId).map((round) => round.id);
  const [shipments, linked] = await Promise.all([
    batchIds.length === 0 ? [] : prisma.$queryRaw<{ batchId: string; roundId: string; at: Date }[]>`
      SELECT s."batchId", l->>'roundId' AS "roundId", MAX(s."createdAt") AS at FROM "BatchShipment" s, jsonb_array_elements(s.lines) l
      WHERE s."undoneAt" IS NULL AND s."batchId" = ANY(${batchIds}) GROUP BY 1, 2`,
    loose.length === 0 ? [] : prisma.orderItem.findMany({ where: { roundId: { in: loose }, cancelledAt: null, order: { deletedAt: null, batchId: { not: null } } }, select: { roundId: true, order: { select: { batch: { select: { createdAt: true } } } } }, orderBy: { id: 'desc' } }),
  ]);
  const exact = new Map(shipments.map((row) => [`${row.batchId}:${row.roundId}`, row.at])), own = new Map(linked.map((row) => [row.roundId, row.order.batch!.createdAt]));
  return new Map(rounds.map((round) => [round.id, (round.batchId ? exact.get(`${round.batchId}:${round.id}`) ?? round.batch?.createdAt : own.get(round.id)) ?? new Date()]));
}

async function transitDays(q: string | undefined): Promise<CargoDay[]> {
  const rounds = await transitRounds(named(q)), [qty, at] = await Promise.all([qtyOf(rounds.map((round) => round.id)), shippedAt(rounds)]);
  return daysOf(rounds.map((round) => ({ id: round.id, day: ubDateString(at.get(round.id)!), name: round.product.name, image: round.product.images[0] ?? null, qty: qty.get(round.id)?.waiting ?? 0 })), false);
}

/** Зарим нь ирсэн, үлдсэн нь замд яваа бараа: «Өнөөдрийн ажил»-ын «Дутуу ирсэн бараа». Удаан яваа нь эхэндээ. */
export async function shortGoods(): Promise<{ id: string; name: string; waiting: number }[]> {
  const rounds = await transitRounds(named(undefined)), [qty, at] = await Promise.all([qtyOf(rounds.map((round) => round.id)), shippedAt(rounds)]);
  return rounds.flatMap((round) => { const row = qty.get(round.id); return row && row.waiting > 0 && row.waiting < row.ordered ? [{ id: round.id, name: round.product.name, waiting: row.waiting }] : []; })
    .sort((a, b) => at.get(a.id)!.getTime() - at.get(b.id)!.getTime() || a.id.localeCompare(b.id));
}

/** Улаанбаатарын өдөр. */
export const ubDay = (at: Prisma.Sql) => Prisma.sql`to_char(${at} + interval '8 hours', 'YYYY-MM-DD')`;
/** Ирэлтийн бүртгэлгүй хуучин ирсэн ширхэг. */
const unrecorded = Prisma.sql`(${pieces} - COALESCE((SELECT SUM(x.qty) FROM "ArrivalAllocation" x WHERE x."orderItemId" = i.id), 0))`;
const OLD = Prisma.sql`
  SELECT i."roundId", ${ubDay(Prisma.sql`COALESCE(i."arrivedAt", o."arrivedAt")`)} AS day, SUM(${unrecorded})::int AS qty
  FROM "OrderItem" i JOIN "Order" o ON o.id = i."orderId" JOIN "ProductRound" r ON r.id = i."roundId"
  WHERE r."closeAt" IS NOT NULL AND i."cancelledAt" IS NULL AND i."arrivedQty" > 0 AND o."deletedAt" IS NULL AND o.status <> 'CANCELLED' AND ${unrecorded} > 0
  GROUP BY 1, 2`;

/** Нэрээр хайх `ILIKE`-ийн хэв. */
export const likeOf = (q: string | undefined) => q && `%${q.replace(/[\\%_]/g, '\\$&')}%`;

/** Шинэ 30 өдөр. `before` — өмнөх хуудасны хамгийн хуучин өдөр, `good` — нэг гаргалтын ирэлтүүд. Огноогүй нь хамгийн сүүлд. */
async function arrivedDays(q: string | undefined, before: string | undefined, good: string | undefined): Promise<{ days: CargoDay[]; more: boolean }> {
  const like = likeOf(q);
  const rows = await prisma.$queryRaw<(Omit<DayGood, 'image'> & { image: string | null; place: number })[]>`
    WITH a AS (
      SELECT a."groupId" || ':' || a."roundId" AS id, a."roundId", ${ubDay(Prisma.sql`MIN(a."arrivedAt")`)} AS day, SUM(x.qty)::int AS qty
      FROM "Arrival" a JOIN "ArrivalAllocation" x ON x."arrivalId" = a.id WHERE a."undoneAt" IS NULL GROUP BY a."groupId", a."roundId"
      UNION ALL SELECT 'old:' || o."roundId" || ':' || COALESCE(o.day, ''), o."roundId", o.day, o.qty FROM (${OLD}) o
    ), shown AS (
      SELECT a.id, a.day, a.qty, p.name, p.images[1] AS image, dense_rank() OVER (ORDER BY COALESCE(a.day, '') DESC)::int AS place
      FROM a JOIN "ProductRound" r ON r.id = a."roundId" JOIN "Product" p ON p.id = r."productId"
      WHERE a.qty > 0 ${like ? Prisma.sql`AND p.name ILIKE ${like}` : Prisma.empty} ${before ? Prisma.sql`AND COALESCE(a.day, '') < ${before}` : Prisma.empty} ${good ? Prisma.sql`AND r.id = ${good}` : Prisma.empty}
    ) SELECT * FROM shown WHERE place <= ${ARRIVED_DAYS + 1}`;
  return { days: daysOf(rows.filter((row) => row.place <= ARRIVED_DAYS), true), more: rows.some((row) => row.place > ARRIVED_DAYS) };
}

export async function cargoDays(stage: CargoStage, { q, before, good }: { q?: string; before?: string; good?: string } = {}): Promise<{ days: CargoDay[]; more: boolean }> {
  const text = q?.trim() || undefined;
  if (stage === 'arrived') return arrivedDays(text, before, good);
  return { days: await (stage === 'print' ? printDays : transitDays)(text), more: false };
}

export type TransitGood = {
  id: string; roundId: string; name: string; image: string | null; shippedAt: string; ordered: number; arrived: number; waiting: number; people: number;
  /** `cargoFee` — сүүлийн ирэлтийн нэг ширхгийн үнэ. Тавигдаагүй бол `null`. */
  variants: { selections: Record<string, string>; ordered: number; arrived: number; waiting: number; cargoFee: number | null }[];
};
export type ArrivedGood = {
  id: string; roundId: string; groupId: string | null; name: string; image: string | null; at: string | null; by: string | null; qty: number; people: number;
  /** `ARRIVAL` л буцаагдана. `SWAP` — солилтоор орсон, `OLD` — энэ бүртгэлээс өмнө ирсэн. */
  source: 'ARRIVAL' | 'SWAP' | 'OLD';
  variants: { selections: Record<string, string>; qty: number; cargoFee: number }[];
};

async function transitGoods(ids: string[]): Promise<TransitGood[]> {
  const rounds = await transitRounds({ id: { in: ids }, deletedAt: null }), shown = rounds.map((round) => round.id);
  const [qty, at, variants] = await Promise.all([qtyOf(shown), shippedAt(rounds), summarizeRoundArrivals(prisma, shown)]);
  return rounds.map((round) => {
    const own = (variants.get(round.id) ?? []).map((row) => ({ selections: row.selections, ordered: row.orderedQty, arrived: row.arrivedQty, waiting: row.remainingQty, cargoFee: unitCargoFee(round, row.selections) || null }));
    const sum = (key: 'ordered' | 'arrived' | 'waiting') => own.reduce((total, row) => total + row[key], 0);
    return { id: round.id, roundId: round.id, name: round.product.name, image: round.product.images[0] ?? null, shippedAt: at.get(round.id)!.toISOString(), ordered: sum('ordered'), arrived: sum('arrived'), waiting: sum('waiting'), people: qty.get(round.id)?.people ?? 0, variants: own };
  });
}

type Tally = { qty: number; people: Set<string>; variants: Map<string, ArrivedGood['variants'][number]> };
const tally = (): Tally => ({ qty: 0, people: new Set(), variants: new Map() });
function count(into: Tally, selections: Record<string, string>, qty: number, cargoFee: number, customerId: string): void {
  const key = `${variantKey(selections)}\0${cargoFee}`, row = into.variants.get(key) ?? { selections, qty: 0, cargoFee };
  row.qty += qty;
  into.variants.set(key, row);
  into.qty += qty;
  into.people.add(customerId);
}
const totals = ({ qty, people, variants }: Tally) => ({ qty, people: people.size, variants: [...variants.values()].sort((a, b) => variantKey(a.selections).localeCompare(variantKey(b.selections), 'mn') || a.cargoFee - b.cargoFee) });
const oldParts = (id: string) => { const [, roundId = '', day = ''] = id.split(':'); return { roundId, day }; };

async function arrivedGoods(ids: string[]): Promise<ArrivedGood[]> {
  const fresh = ids.filter((id) => !id.startsWith('old:')), old = ids.filter((id) => id.startsWith('old:'));
  const [arrivals, items] = await Promise.all([
    fresh.length === 0 ? [] : prisma.arrival.findMany({
      where: { undoneAt: null, OR: fresh.map((id) => ({ groupId: id.split(':')[0]!, roundId: id.split(':')[1] ?? '' })) }, orderBy: { id: 'asc' },
      include: { round: { select: { product: PRODUCT } }, allocations: { select: { qty: true, cargoFee: true, orderItem: { select: { order: { select: { customerId: true } } } } } } },
    }),
    old.length === 0 ? [] : prisma.orderItem.findMany({
      where: { roundId: { in: old.map((id) => oldParts(id).roundId) }, cancelledAt: null, arrivedQty: { gt: 0 }, order: { deletedAt: null, status: { not: 'CANCELLED' } } },
      select: { roundId: true, ...FEE_ITEM, order: { select: { customerId: true, arrivedAt: true } } },
    }),
  ]);
  const out = new Map<string, Omit<ArrivedGood, 'qty' | 'people' | 'variants'> & { sum: Tally }>(), names = await adminNames(arrivals.map((row) => row.actor));
  for (const row of arrivals) {
    const id = `${row.groupId}:${row.roundId}`;
    const good = out.get(id) ?? { id, roundId: row.roundId, groupId: row.groupId, name: row.round.product.name, image: row.round.product.images[0] ?? null, at: row.arrivedAt.toISOString(), by: names.get(row.actor) ?? null, source: row.source === 'SWAP' ? 'SWAP' as const : 'ARRIVAL' as const, sum: tally() };
    for (const one of row.allocations) count(good.sum, row.selections as Record<string, string>, one.qty, one.cargoFee, one.orderItem.order.customerId);
    out.set(id, good);
  }
  if (old.length > 0) {
    const products = new Map((await prisma.productRound.findMany({ where: { id: { in: old.map((id) => oldParts(id).roundId) } }, select: { id: true, product: PRODUCT } })).map((round) => [round.id, round.product]));
    for (const id of old) {
      const { roundId, day } = oldParts(id), product = products.get(roundId), sum = tally();
      for (const item of items) {
        const at = item.arrivedAt ?? item.order.arrivedAt;
        if (item.roundId !== roundId || (at ? ubDateString(at) : '') !== day) continue;
        for (const part of arrivedParts(item)) if (!part.allocationId) count(sum, itemSelections(item), part.qty, part.cargoFee, item.order.customerId);
      }
      if (product) out.set(id, { id, roundId, groupId: null, name: product.name, image: product.images[0] ?? null, at: null, by: null, source: 'OLD', sum });
    }
  }
  return [...out.values()].flatMap(({ sum, ...good }) => (sum.qty > 0 ? [{ ...good, ...totals(sum) }] : []));
}

/** Нээсэн өдрийн, сонгосон бараанууд. Өгсөн дарааллаар; энэ хооронд өөр шатанд орсон нь хасагдана. */
export async function cargoGoods(stage: CargoStage, ids: string[]) {
  if (stage === 'print') return waitingRowsOf(ids);
  const rows: { id: string }[] = stage === 'transit' ? await transitGoods(ids) : await arrivedGoods(ids), byId = new Map(rows.map((row) => [row.id, row]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}

const NOTE_LIMIT = 50;
/** Мөрийн «…»: сонголт бүрийн тоо, карго, зөрүүний тэмдэглэл, хэн хэзээ замд гаргаж, хүлээн авсан, буцаасан. */
export async function cargoGoodDetail(roundId: string) {
  const round = await prisma.productRound.findFirst({ where: { id: roundId, deletedAt: null, closeAt: { not: null } }, include: { product: PRODUCT, cargoFees: true, batch: true } });
  if (!round) throw notFound('Бараа олдсонгүй.');
  const [variants, notes, arrivals, shipments, changes] = await Promise.all([
    summarizeRoundArrivals(prisma, [round.id]),
    prisma.batchArrivalNote.findMany({ where: { roundId: round.id }, orderBy: { createdAt: 'desc' }, take: NOTE_LIMIT }),
    prisma.arrival.findMany({ where: { roundId: round.id, source: 'ARRIVAL' }, orderBy: [{ arrivedAt: 'desc' }, { id: 'asc' }], include: { allocations: { select: { qty: true } } } }),
    round.batch ? shipmentsOf(round.batch) : [],
    round.batchId ? goodChanges(round.batchId, { roundId: round.id, name: round.product.name }) : [],
  ]);
  const names = await adminNames([...notes.map((note) => note.actor), ...arrivals.flatMap((row) => [row.actor, ...(row.undoneBy ? [row.undoneBy] : [])])]);
  const groups = new Map<string, { groupId: string; at: string; by: string | null; qty: number | null; undoneAt: string | null; undoneBy: string | null }>();
  for (const row of arrivals) {
    const entry = groups.get(row.groupId) ?? { groupId: row.groupId, at: row.arrivedAt.toISOString(), by: names.get(row.actor) ?? null, qty: row.undoneAt ? null : 0, undoneAt: row.undoneAt?.toISOString() ?? null, undoneBy: row.undoneBy ? names.get(row.undoneBy) ?? null : null };
    // Буцаасан ирэлтэд хуваарилалт үлддэггүй: тоог нь зохиохгүй.
    if (entry.qty !== null) entry.qty += row.allocations.reduce((sum, one) => sum + one.qty, 0);
    groups.set(row.groupId, entry);
  }
  return {
    roundId: round.id, productId: round.productId, batchId: round.batchId, name: round.product.name, image: round.product.images[0] ?? null, cargoFee: round.cargoFee,
    variants: (variants.get(round.id) ?? []).map((row) => ({ ...row, cargoFee: unitCargoFee(round, row.selections) })),
    notes: notes.map((note) => ({ id: note.id, kind: note.kind, qty: note.qty, note: note.note, selections: note.selections, by: names.get(note.actor) ?? null, createdAt: note.createdAt.toISOString() })),
    arrivals: [...groups.values()],
    /** Энэ барааг оролцуулан замд гаргасан үйлдлүүд. `reason` — яагаад буцаахгүй. */
    shipments: shipments.filter((row) => row.roundIds.includes(round.id)),
    /** Тоо, карго зассан, бараа сольсон: хэн, хэзээ, яагаад. */
    changes,
  };
}
