import type { Prisma } from '@prisma/client';

/**
 * Түгжээний НЭГ дараалал. Захиалга, үлдэгдэл, багц хөдөлгөдөг transaction бүр үүгээр:
 *   1. захиалгууд (id-аар)  2. гаргалтууд (id-аар)  3. сонголтын үлдэгдэл (`RoundSkuStock`).
 * Урвуугаар авбал хоёр хүсэлт бие биенээ хүлээж, нэг нь 40P01 авна. Ийм transaction-ыг `lockedTransaction`-оор нээнэ.
 */

/** Hold until COMMIT. SELECT FOR UPDATE on the transaction connection. */
export async function lockOrder(tx: Prisma.TransactionClient, orderId: string): Promise<void> {
  await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${orderId} FOR UPDATE`;
}

/** Нэг асуулгаар, id-ийн дарааллаар. */
export async function lockOrders(tx: Prisma.TransactionClient, orderIds: string[]): Promise<void> {
  const ids = [...new Set(orderIds)].sort();
  if (ids.length === 0) return;
  await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ANY(${ids}) ORDER BY "id" COLLATE "C" FOR UPDATE`;
}

/** Өөр хүсэлт барьж байгааг алгасаж, түгжиж чадсанаа буцаана. Өөрийн захиалгаа аль хэдийн түгжсэн transaction бусдынхыг хүлээхгүй. */
export async function lockFreeOrders(tx: Prisma.TransactionClient, orderIds: string[]): Promise<string[]> {
  const ids = [...new Set(orderIds)].sort();
  if (ids.length === 0) return [];
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Order" WHERE "id" = ANY(${ids}) ORDER BY "id" COLLATE "C" FOR UPDATE SKIP LOCKED`;
  return rows.map((row) => row.id);
}

export async function lockRounds(tx: Prisma.TransactionClient, roundIds: string[]): Promise<void> {
  const ids = [...new Set(roundIds)].sort();
  if (ids.length === 0) return;
  await tx.$queryRaw`SELECT "id" FROM "ProductRound" WHERE "id" = ANY(${ids}) ORDER BY "id" COLLATE "C" FOR UPDATE`;
}
