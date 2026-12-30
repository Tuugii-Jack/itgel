import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { skuKeyOf } from '../lib/skuStock.js';

type Tx = Prisma.TransactionClient;
type Selections = Record<string, string>;

/** ARRIVAL — ачаа хүлээн авсан, SWAP — солиход ирсэн бараанаас өгсөн, STAGE — багцыг бүтнээр ирсэн болгосон. */
export type ArrivalSource = 'ARRIVAL' | 'SWAP' | 'STAGE';
export type ArrivalWrite = { roundId: string; selections: Selections; cargoFee: number; allocations: { orderItemId: string; qty: number }[] };

/**
 * Ирэлт, хуваарилалтыг бичнэ. `OrderItem.arrivedQty`-г нэмсэн газар бүр үүнийг нэг transaction-д, захиалгууд түгжигдсэн үед дуудна:
 * хуваарилсан ширхгийн нийлбэр ирсэн тоотой үргэлж тэнцэнэ. Дараа нь дүнг `recalcOrdersTotals`-оор бодно. Бэлэн бараанд дуудахгүй.
 */
export async function recordArrivals(tx: Tx, writes: ArrivalWrite[], opts: { actor: string; now: Date; source?: ArrivalSource; groupId?: string }): Promise<{ groupId: string; arrivalIds: string[] }> {
  const groupId = opts.groupId ?? randomUUID();
  const rows = writes.map((write) => ({ ...write, id: randomUUID(), allocations: write.allocations.filter((row) => row.qty > 0) })).filter((write) => write.allocations.length > 0);
  if (rows.length === 0) return { groupId, arrivalIds: [] };
  await tx.arrival.createMany({
    data: rows.map(({ id, roundId, selections, cargoFee }) => ({ id, groupId, roundId, skuKey: skuKeyOf(selections), selections, cargoFee, arrivedAt: opts.now, actor: opts.actor, source: opts.source ?? 'ARRIVAL' })),
  });
  const allocations = rows.flatMap((row) => row.allocations.map(({ orderItemId, qty }) => ({ arrivalId: row.id, orderItemId, qty, cargoFee: row.cargoFee, arrivedAt: opts.now })));
  await tx.arrivalAllocation.createMany({ data: allocations });
  // Урьдчилж төлсөн карго нь энэ ирэлтэд тооцогдлоо.
  const used = new Map<string, number>();
  for (const row of allocations) used.set(row.orderItemId, (used.get(row.orderItemId) ?? 0) + row.qty * row.cargoFee);
  const prepaid = await tx.orderItem.findMany({ where: { id: { in: [...used.keys()] }, cargoPrepaid: { gt: 0 } }, select: { id: true, cargoPrepaid: true } });
  for (const item of prepaid) await tx.orderItem.update({ where: { id: item.id }, data: { cargoPrepaid: Math.max(0, item.cargoPrepaid - used.get(item.id)!) } });
  return { groupId, arrivalIds: rows.map((row) => row.id) };
}

/**
 * Мөрийн ирсэн тоо `qty`-аар багасав: хамгийн сүүлийн ирэлтээс нь хасна, эхэлж ирсэн нь (олгосон байж болох нь) үлдэнэ. Бүртгэл хүрэлцэхгүй бол
 * үлдсэн нь бүртгэлгүй хуучин ширхэг.
 *
 * `waiting` — захиалгадаа үлдэж, дахин ирэлтээ хүлээнэ: төлчихсөн карго нь илүү төлөлт болохгүй. `undoneBy` — ирэлт өөрөө буруу байсан:
 * ширхэг үлдээгүй ирэлт буцаагдсан болно. `only` — зөвхөн эдгээр ирэлтээс, өмнөх ба дараагийнхад хүрэхгүй.
 */
export async function releaseArrivals(tx: Tx, releases: { orderItemId: string; qty: number }[], opts: { waiting: boolean; now: Date; undoneBy?: string; only?: string[] }): Promise<void> {
  const left = new Map(releases.filter((row) => row.qty > 0).map((row) => [row.orderItemId, row.qty]));
  if (left.size === 0) return;
  const rows = await tx.arrivalAllocation.findMany({ where: { orderItemId: { in: [...left.keys()] }, ...(opts.only && { arrivalId: { in: opts.only } }) }, orderBy: [{ arrivedAt: 'desc' }, { id: 'desc' }] });
  const gone: string[] = [], arrivals = new Set<string>(), prepaid = new Map<string, number>();
  for (const row of rows) {
    const take = Math.min(row.qty, left.get(row.orderItemId)!);
    if (take <= 0) continue;
    left.set(row.orderItemId, left.get(row.orderItemId)! - take);
    arrivals.add(row.arrivalId);
    if (row.cargoFee > 0) prepaid.set(row.orderItemId, (prepaid.get(row.orderItemId) ?? 0) + take * row.cargoFee);
    if (take === row.qty) gone.push(row.id);
    else await tx.arrivalAllocation.update({ where: { id: row.id }, data: { qty: row.qty - take } });
  }
  if (gone.length > 0) await tx.arrivalAllocation.deleteMany({ where: { id: { in: gone } } });
  if (opts.waiting) for (const [id, amount] of prepaid) await tx.orderItem.update({ where: { id }, data: { cargoPrepaid: { increment: amount } } });
  if (opts.undoneBy && arrivals.size > 0) {
    await tx.arrival.updateMany({ where: { id: { in: [...arrivals] }, undoneAt: null, allocations: { none: {} } }, data: { undoneAt: opts.now, undoneBy: opts.undoneBy } });
  }
}
