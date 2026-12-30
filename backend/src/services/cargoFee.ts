import type { Prisma } from '@prisma/client';
import { prisma } from '../prisma.js';
import { recalcOrderTotals, staleTotals } from './money.js';
import { lockOrder } from '../lib/orderLock.js';
import { lockedTransaction } from '../lib/retryDeadlock.js';

export { lineCargoFee, unitCargoFee, type CargoFeeRow, type CargoRound } from '../lib/arrivedParts.js';

type Db = Prisma.TransactionClient | typeof prisma;

/** Захиалгын карго (`orderCargoFee`), дүнг дахин бодож хадгална. Олгосон, цуцлагдсан захиалгынх хөдлөхгүй. */
export async function syncOrderCargoFee(tx: Db, orderId: string): Promise<number> {
  if (tx === prisma) {
    return lockedTransaction((lockedTx) => syncOrderCargoFee(lockedTx, orderId));
  }
  await lockOrder(tx, orderId);
  if (!(await tx.order.findUnique({ where: { id: orderId }, select: { id: true } }))) return 0;
  return (await recalcOrderTotals(tx, orderId)).cargoFee;
}

/** Олон захиалгын карго, дүн: гурван асуулгаар шалгаад зөвхөн зөрсөн захиалгыг түгжиж бичнэ. Буцаах нь: засагдсан тоо. */
export async function syncOrdersCargoFees(orderIds: string[], onError?: (id: string, error: unknown) => void): Promise<number> {
  let updated = 0;
  for (const { id } of await staleTotals(prisma, orderIds)) {
    try {
      await syncOrderCargoFee(prisma, id);
      updated += 1;
    } catch (error) {
      if (!onError) throw error;
      onError(id, error);
    }
  }
  return updated;
}

const PAGE = 500;
/** Cron: ирээгүй бараанд ч карго нэхэж байсан хуучин захиалгууд, тасарсан бичилт. Нээлттэй захиалга бүрийг хуудас хуудсаар. */
export async function syncAllCargoFees(budgetMs = 15_000): Promise<number> {
  const until = Date.now() + budgetMs;
  let cursor: string | undefined, updated = 0;
  while (Date.now() < until) {
    const page = await prisma.order.findMany({
      where: { deletedAt: null, status: { notIn: ['HANDED_OVER', 'CANCELLED'] }, ...(cursor && { id: { gt: cursor } }) },
      select: { id: true }, orderBy: { id: 'asc' }, take: PAGE,
    });
    // Нэг захиалгын алдаа бусдыг зогсоохгүй: дараагийн удаа дахин оролдоно.
    updated += await syncOrdersCargoFees(page.map((order) => order.id), (id, error) => console.error(`[cron] ${id} карго шинэчилж чадсангүй:`, error));
    if (page.length < PAGE) break;
    cursor = page.at(-1)!.id;
  }
  return updated;
}
