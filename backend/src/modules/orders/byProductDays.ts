import { Prisma } from '@prisma/client';
import { sqlTime } from '../../lib/sqlTime.js';
import { prisma } from '../../prisma.js';
import { daysOf, likeOf, ubDay, type CargoDay, type DayGood } from '../cargo/goods.js';
import { ORDERED_SQL } from './state.js';

/**
 * «Бараагаар»-ын хоёр таб, өдрөөр. Захиалга авч байгаа: хаагдаагүй, бэлэн барааг оролцуулна. Бусад захиалгатай гаргалт бүр «Хаагдсан»-д: аль нэгд нь заавал орно.
 * Өдөр бүр нэг хаалттай мөр: дугаар, тоо, дүн, эхний зургууд. Барааг нь нээхэд татна (`productRowsOf`).
 */
export const PRODUCT_TABS = ['open', 'closed'] as const;
export type ProductTab = (typeof PRODUCT_TABS)[number];
export type ProductDates = { year?: number; month?: number; days?: number[] };
export type ProductDaysQuery = ProductDates & { tab: ProductTab; q?: string; /** Өмнөх хуудасны хамгийн хуучин өдөр. */ before?: string; /** Холбоосоор нээсэн нэг гаргалт, аль ч табынх нь. */ good?: string };

const CLOSED_DAYS = 30;
const PAID_ITEMS = Prisma.sql`"OrderItem" i JOIN "Order" o ON o.id = i."orderId" WHERE i."roundId" = r.id AND i."cancelledAt" IS NULL AND o."deletedAt" IS NULL AND ${ORDERED_SQL}`;

/** Захиалгатай гаргалтууд. Хугацаанаас нь өмнө гараар хаасан бол хаагдах цаг нь ирээдүйд байна: өнөөдрийн мөрөнд. Бэлэн бараа өдөргүй. */
function rounds(now: Date, where: Prisma.Sql = Prisma.empty): Prisma.Sql {
  const at = sqlTime(now), open = Prisma.sql`(r.status NOT IN ('CLOSED', 'ARCHIVED') AND (r."closeAt" IS NULL OR r."closeAt" > ${at}))`;
  return Prisma.sql`SELECT r.id, r."productId", ${open} AS open, ${ubDay(Prisma.sql`(CASE WHEN r."closeAt" > ${at} AND NOT ${open} THEN ${at} ELSE r."closeAt" END)`)} AS day
    FROM "ProductRound" r WHERE r."deletedAt" IS NULL AND r."ownerKind" = 'SHOP' ${where} AND EXISTS (SELECT 1 FROM ${PAID_ITEMS})`;
}
const pad = (value: number) => String(value).padStart(2, '0');
function onDates({ year, month, days = [] }: ProductDates): Prisma.Sql {
  if (!year) return Prisma.empty;
  if (month && days.length > 0) return Prisma.sql`AND r.day = ANY(${days.map((day) => `${year}-${pad(month)}-${pad(day)}`)})`;
  return Prisma.sql`AND r.day LIKE ${month ? `${year}-${pad(month)}-%` : `${year}-%`}`;
}

export async function productDays(q: ProductDaysQuery): Promise<{ days: CargoDay[]; more: boolean; tab: ProductTab; counts: Record<ProductTab, number> }> {
  const now = new Date(), like = likeOf(q.q?.trim() || undefined), only = q.good ? Prisma.sql`AND r.id = ${q.good}` : Prisma.empty;
  const found = Prisma.sql`SELECT r.*, p.name, p.images[1] AS image FROM (${rounds(now, only)}) r JOIN "Product" p ON p.id = r."productId" WHERE TRUE ${like ? Prisma.sql`AND p.name ILIKE ${like}` : Prisma.empty} ${onDates(q)}`;
  const mine = q.good ? Prisma.empty : Prisma.sql`AND r.open = ${q.tab === 'open'}`, before = q.before ? Prisma.sql`AND COALESCE(r.day, '') < ${q.before}` : Prisma.empty;
  const [rows, [counts]] = await Promise.all([
    prisma.$queryRaw<(DayGood & { open: boolean; place: number; total: number })[]>`
      WITH shown AS (SELECT r.*, dense_rank() OVER (ORDER BY COALESCE(r.day, '') DESC)::int AS place FROM (${found}) r WHERE TRUE ${mine} ${before})
      SELECT r.id, r.day, r.name, r.image, r.open, r.place, s.qty, s.total FROM shown r CROSS JOIN LATERAL (SELECT SUM(i.qty)::int AS qty, SUM(i.qty::bigint * i."unitPrice")::float8 AS total FROM ${PAID_ITEMS}) s
      WHERE r.open OR r.place <= ${CLOSED_DAYS + 1}`,
    prisma.$queryRaw<Record<ProductTab, number>[]>`SELECT COUNT(*) FILTER (WHERE r.open)::int AS open, COUNT(*) FILTER (WHERE NOT r.open)::int AS closed FROM (${found}) r`,
  ]);
  const tab = q.good && rows[0] ? (rows[0].open ? 'open' : 'closed') : q.tab, inPage = (row: { open: boolean; place: number }) => row.open || row.place <= CLOSED_DAYS;
  // Удахгүй хаагдах нь эхэндээ, хаагдсанаас сүүлийнх нь эхэндээ.
  return { days: daysOf(rows.filter(inPage), tab === 'closed'), more: rows.some((row) => !inPage(row)), tab, counts: counts! };
}

/** Огнооны сонголт: өдөр бүрд хэдэн гаргалт хаагдсан, хаагдах. */
export async function productDates(tab: ProductTab): Promise<{ date: string; year: number; month: number; day: number; count: number }[]> {
  const rows = await prisma.$queryRaw<{ date: string; count: number }[]>`SELECT r.day AS date, COUNT(*)::int AS count FROM (${rounds(new Date())}) r WHERE r.open = ${tab === 'open'} AND r.day IS NOT NULL GROUP BY 1 ORDER BY 1 DESC`;
  return rows.map((row) => { const [year, month, day] = row.date.split('-').map(Number); return { ...row, year: year!, month: month!, day: day! }; });
}
