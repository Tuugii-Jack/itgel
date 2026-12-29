import { Prisma } from '@prisma/client';
import { ORDERED_SQL } from '../modules/orders/state.js';
import { prisma } from '../prisma.js';
import type { RoundStats } from './serialize.js';

/**
 * Тойрог бүрд хэдэн хүн, хэдэн ширхэг авсныг НЭГ асуулгаар бодно.
 *
 * Нэгтгэлийг DB дээр хийнэ — мөр бүрийг Node руу татаж тоолбол олон
 * зарагдсан тойрогт хариу нь том, удаан болдог.
 *
 * Зөвхөн захиалсан (`isOrdered`) бараа: нийлүүлэгч рүү захиалах тоонд төлөөгүй, цуцалсан, устгасан нь орохгүй. Төлөөгүй нь тусдаа `unpaidQty`.
 */
export async function roundStats(roundIds: string[]): Promise<Map<string, RoundStats>> {
  const map = new Map<string, RoundStats>();
  if (roundIds.length === 0) return map;

  const rows = await prisma.$queryRaw<{ roundId: string; qty: number; customerCount: number; unpaidQty: number }[]>`
    SELECT oi."roundId",
           COALESCE(SUM(oi."qty") FILTER (WHERE ${ORDERED_SQL}), 0)::int AS "qty",
           COALESCE(SUM(oi."qty") FILTER (WHERE NOT ${ORDERED_SQL}), 0)::int AS "unpaidQty",
           COUNT(DISTINCT o."customerId") FILTER (WHERE ${ORDERED_SQL})::int AS "customerCount"
    FROM "OrderItem" oi
    JOIN "Order" o ON o."id" = oi."orderId"
    WHERE oi."roundId" IN (${Prisma.join(roundIds)})
      AND oi."cancelledAt" IS NULL
      AND o."deletedAt" IS NULL
      AND o."status" <> 'CANCELLED'
      AND o."batchOmittedAt" IS NULL
    GROUP BY oi."roundId"
  `;

  for (const row of rows) {
    map.set(row.roundId, { qty: row.qty, customerCount: row.customerCount, unpaidQty: row.unpaidQty });
  }
  return map;
}
