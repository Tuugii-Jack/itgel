import type { BatchStage, Prisma } from '@prisma/client';
import { loadActorIdempotency, beginActorIdempotency, hashActorPayload } from '../../lib/actorIdempotency.js';
import { audit } from '../../lib/audit.js';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { arrivedQtyOf } from '../../lib/itemQty.js';
import { LEASING_FEE_HOLD_WHERE } from '../../lib/leasing.js';
import { itemSelections, variantKey } from '../../lib/options.js';
import { lockBatchArrival } from '../../lib/orderLock.js';
import { canEditBatchComposition } from '../../lib/orderStatus.js';
import { lockedTransaction } from '../../lib/retryDeadlock.js';
import { prisma } from '../../prisma.js';
import { adminNames } from '../../services/adminNames.js';
import { detachOrdersForRound, findOrderIdsForBatch, lockRoundsWithOrders, promoteOrdersForBatchStage, resyncArrivalsForBatch } from '../../services/batches.js';
import { finalizeRoundClose, startCancelRun } from '../../services/orders.js';
import { isOrdered } from '../orders/state.js';
import { syncTransitOfRounds } from '../orders/transit.js';

/**
 * «Замд болгох»: хэвлэсэн, сонгосон бараануудыг нэг дор ачаанд оруулна. Багц, гаргалт, захиалга бүгд нэг transaction-д: бүгд, эсвэл аль нь ч үгүй.
 * Ажилтны харсан тоо серверийнхээс зөрвөл юу ч өөрчлөхгүй, зөрүүг буцаана. SMS явуулахгүй.
 * Түгжээ: багцын ирэлт (advisory), багцын мөр, захиалгууд, гаргалтууд.
 */
type Tx = Prisma.TransactionClient;
type Variant = { selections: Record<string, string>; qty: number };
export type ShipInput = {
  rounds: { roundId: string; qty: number; variants: Variant[] }[];
  /** Шинэ ачаа, эсвэл байгаа ачаанд. */
  batchId?: string;
  name?: string;
  etaFrom?: Date | null;
  etaTo?: Date | null;
};
type Line = { roundId: string; qty: number; variants: { key: string; label: string; qty: number }[]; dates: { from: string | null; to: string | null; items: string[] }[] };
export type ShipResult = { shipmentId: string; batch: { id: string; name: string; etaFrom: string | null; etaTo: string | null }; rounds: number; pieces: number; orders: number };
export type CountChange = { roundId: string; name: string; label: string; seen: number; now: number };

const KIND = 'BATCH_SHIP';
/** Олон гаргалт, зуу зуун захиалга нэг дор хөдөлнө. */
const TX = { timeout: 45_000 };
/** «160 см, хар». Сонголтгүй бол хоосон. */
const labelOf = (selections: Record<string, string>) => Object.values(selections).filter(Boolean).join(', ');
const iso = (date: Date | null) => date?.toISOString() ?? null;

/** Захиалсан ширхэг сонголт бүрээр: «Бараагаар» хуудасны тоотой ижил дүрэм. */
async function orderedOf(db: Tx, roundIds: string[]): Promise<Map<string, Map<string, { label: string; qty: number }>>> {
  const items = await db.orderItem.findMany({
    where: { roundId: { in: roundIds }, cancelledAt: null, order: { deletedAt: null, status: { not: 'CANCELLED' }, NOT: LEASING_FEE_HOLD_WHERE } },
    select: {
      roundId: true, qty: true, selections: true, size: true, color: true,
      order: { select: { status: true, subtotal: true, paidAmount: true, refundedAmount: true, leasingFee: true, shopPaidAmount: true } },
    },
  });
  const rounds = new Map(roundIds.map((id) => [id, new Map<string, { label: string; qty: number }>()]));
  for (const item of items) {
    if (!isOrdered(item.order)) continue;
    const selections = itemSelections(item), key = variantKey(selections), all = rounds.get(item.roundId)!;
    const entry = all.get(key) ?? { label: labelOf(selections), qty: 0 };
    entry.qty += item.qty;
    all.set(key, entry);
  }
  return rounds;
}
const totalOf = (variants: Map<string, { qty: number }> | undefined) => [...(variants?.values() ?? [])].reduce((sum, row) => sum + row.qty, 0);

/** Хэвлэснээс хойш өөрчлөгдсөн тоо, сонголт бүрээр. */
function changesOf(seen: ShipInput['rounds'], now: Awaited<ReturnType<typeof orderedOf>>, names: Map<string, string>): CountChange[] {
  return seen.flatMap((round) => {
    const before = new Map<string, { label: string; qty: number }>();
    for (const row of round.variants) {
      const key = variantKey(row.selections), entry = before.get(key) ?? { label: labelOf(row.selections), qty: 0 };
      entry.qty += row.qty;
      before.set(key, entry);
    }
    const current = now.get(round.roundId)!;
    return [...new Set([...before.keys(), ...current.keys()])].flatMap((key) => {
      const was = before.get(key)?.qty ?? 0, is = current.get(key)?.qty ?? 0;
      return was === is ? [] : [{ roundId: round.roundId, name: names.get(round.roundId) ?? '', label: (current.get(key) ?? before.get(key))!.label, seen: was, now: is }];
    });
  });
}

async function lockBatchRow(tx: Tx, batchId: string) {
  await tx.$queryRaw`SELECT id FROM "Batch" WHERE id = ${batchId} FOR NO KEY UPDATE`;
  return tx.batch.findFirst({ where: { id: batchId, deletedAt: null } });
}

export async function shipRounds(input: ShipInput, actor: string, once: { actorId: string; key: string }): Promise<ShipResult> {
  const payloadHash = hashActorPayload(input);
  const saved = async () => {
    const record = await loadActorIdempotency(prisma, { kind: KIND, ...once });
    return record?.response && record.payloadHash === payloadHash ? (record.response as unknown as ShipResult) : null;
  };
  try {
    return (await saved()) ?? (await shipOnce(input, actor, { ...once, payloadHash }));
  } catch (error) {
    // Зэрэг ирсэн ижил даралт түрүүлсэн: «аль хэдийн ачаанд» гэсэн алдааны оронд түүний хариуг өгнө.
    const done = await saved();
    if (done) return done;
    throw error;
  }
}

async function shipOnce(input: ShipInput, actor: string, once: { actorId: string; key: string; payloadHash: string }): Promise<ShipResult> {
  const ids = [...new Set(input.rounds.map((row) => row.roundId))];
  if (ids.length !== input.rounds.length) throw badRequest('Нэг барааг хоёр удаа сонгосон байна.');
  if (!input.batchId && !input.name?.trim()) throw badRequest('Ачааны нэрээ бичнэ үү.');
  if (input.etaFrom && input.etaTo && input.etaTo < input.etaFrom) throw badRequest('Ирж дуусах өдөр эхлэх өдрөөс өмнө байна.');

  // Хугацаа нь дуусахад цуцлагдаагүй үлдсэн төлөөгүй захиалга: багцад нэмэх одоогийн дүрэмтэй ижил. QPay-ээс асуудаг тул transaction-аас өмнө.
  const run = startCancelRun(), now = new Date();
  for (const round of await prisma.productRound.findMany({ where: { id: { in: ids }, deletedAt: null, batchId: null, closeAt: { not: null }, OR: [{ closeAt: { lte: now } }, { status: 'CLOSED' }] }, select: { id: true } })) await finalizeRoundClose(round.id, actor, run);

  return lockedTransaction(async (tx) => {
    const attempt = await beginActorIdempotency(tx, { kind: KIND, ...once });
    if (!attempt.created) return attempt.record.response as ShipResult;
    if (input.batchId) await lockBatchArrival(tx, input.batchId);
    const target = input.batchId ? await lockBatchRow(tx, input.batchId) : null;
    if (input.batchId && !target) throw notFound('Ачаа олдсонгүй.');
    if (target && !canEditBatchComposition(target.stage)) throw conflict(`«${target.name}» агуулахад орсон тул бараа нэмэхгүй. Өөр ачаа сонгоно уу.`, { code: 'BATCH_CLOSED' });

    await lockRoundsWithOrders(tx, ids);
    const rounds = await tx.productRound.findMany({ where: { id: { in: ids }, deletedAt: null }, include: { product: { select: { name: true } }, batch: { select: { name: true } } } });
    if (rounds.length !== ids.length) throw notFound('Зарим гаргалт олдсонгүй. Хуудсаа шинэчилнэ үү.');
    const refused = rounds.flatMap((round) => {
      const reason = round.ownerKind !== 'SHOP' ? 'лизингийн бараа'
        : round.closeAt === null ? 'бэлэн бараа, ачаанд орохгүй'
        : round.batchId ? `аль хэдийн «${round.batch?.name ?? ''}»-нд орсон`
        : round.closeAt > now && !['CLOSED', 'ARCHIVED'].includes(round.status) ? 'захиалга авч байгаа' : null;
      return reason ? [{ roundId: round.id, name: round.product.name, reason }] : [];
    });
    if (refused.length > 0) throw conflict(`Замд болгоогүй. ${refused.map((row) => `«${row.name}»: ${row.reason}`).join('. ')}.`, { code: 'NOT_SHIPPABLE', rounds: refused });

    const names = new Map(rounds.map((round) => [round.id, round.product.name])), counted = await orderedOf(tx, ids), changes = changesOf(input.rounds, counted, names);
    if (changes.length > 0) throw conflict('Хэвлэснээс хойш тоо өөрчлөгдсөн. Замд болгоогүй.', { code: 'COUNT_CHANGED', changes });

    const batch = target
      ? (input.etaFrom || input.etaTo) && !target.etaFrom && !target.etaTo ? await tx.batch.update({ where: { id: target.id }, data: { etaFrom: input.etaFrom ?? null, etaTo: input.etaTo ?? null } }) : target
      : await tx.batch.create({ data: { name: input.name!.trim(), stage: 'IN_TRANSIT', etaFrom: input.etaFrom ?? null, etaTo: input.etaTo ?? null } });
    // Буцаахад ирэх өдөр нь урьдынхаараа болно.
    const items = await tx.orderItem.findMany({ where: { roundId: { in: ids } }, select: { id: true, roundId: true, arriveFrom: true, arriveTo: true }, orderBy: { id: 'asc' } });

    await tx.productRound.updateMany({ where: { id: { in: ids } }, data: { batchId: batch.id } });
    // Хугацаа нь дууссан ч cron хараахан хаагаагүй байсан.
    await tx.productRound.updateMany({ where: { id: { in: ids }, status: { notIn: ['CLOSED', 'ARCHIVED'] } }, data: { status: 'CLOSED' } });
    const orderIds = await findOrderIdsForBatch(tx, batch.id, ids);
    await tx.order.updateMany({ where: { id: { in: orderIds }, batchId: null }, data: { batchId: batch.id } });
    await promoteOrdersForBatchStage(tx, batch.id, batch.stage, actor, orderIds);
    await resyncArrivalsForBatch(tx, batch);

    const lines = ids.map((roundId): Line => {
      const variants = [...counted.get(roundId)!].map(([key, row]) => ({ key, ...row })), dates = new Map<string, Line['dates'][number]>();
      for (const item of items.filter((row) => row.roundId === roundId)) {
        const from = iso(item.arriveFrom), to = iso(item.arriveTo), entry = dates.get(`${from}|${to}`) ?? { from, to, items: [] };
        entry.items.push(item.id);
        dates.set(`${from}|${to}`, entry);
      }
      return { roundId, qty: totalOf(counted.get(roundId)), variants, dates: [...dates.values()] };
    });
    const shipment = await tx.batchShipment.create({ data: { batchId: batch.id, createdBatch: !target, lines, actor } });
    const pieces = lines.reduce((sum, line) => sum + line.qty, 0);
    await audit({ actor, action: 'BATCH_SHIP', entity: 'Batch', entityId: batch.id, after: { name: batch.name, created: !target, pieces, goods: lines.map((line) => ({ name: names.get(line.roundId), qty: line.qty })) } }, tx);
    const result: ShipResult = { shipmentId: shipment.id, batch: { id: batch.id, name: batch.name, etaFrom: iso(batch.etaFrom), etaTo: iso(batch.etaTo) }, rounds: ids.length, pieces, orders: orderIds.length };
    await tx.actorIdempotency.update({ where: { id: attempt.record.id }, data: { response: result } });
    return result;
  }, TX);
}

type RoundHere = { id: string; name: string; arrived: boolean };
/** Ачаанд одоо байгаа гаргалтууд. Нэг ширхэг ч ирсэн, эсвэл ирэлтийн тэмдэглэлтэй бол `arrived`. */
async function roundsHere(db: Tx, batchId: string): Promise<RoundHere[]> {
  const rounds = await db.productRound.findMany({ where: { batchId }, select: { id: true, product: { select: { name: true } } }, orderBy: { createdAt: 'asc' } }), ids = rounds.map((round) => round.id);
  const items = await db.orderItem.findMany({ where: { roundId: { in: ids } }, select: { roundId: true, qty: true, arrivedQty: true, arrivedAt: true, handedOverQty: true, handedOverAt: true, cancelledAt: true } });
  const noted = await db.batchArrivalNote.findMany({ where: { batchId, roundId: { in: ids } }, select: { roundId: true } });
  const arrived = new Set([...noted, ...items.filter((item) => arrivedQtyOf(item) > 0 || item.arrivedQty > 0)].map((row) => row.roundId));
  return rounds.map((round) => ({ id: round.id, name: round.product.name, arrived: arrived.has(round.id) }));
}
/** Яагаад буцаахгүй вэ. Багцын хуудас, буцаах үйлдэл хоёр ижил шалтгаан хэлнэ. */
function undoRefusal(batch: { name: string; stage: BatchStage }, rounds: RoundHere[]): { message: string; details: Record<string, unknown> } | null {
  const arrived = rounds.filter((round) => round.arrived);
  if (arrived.length > 0) return { message: `${arrived.map((round) => `«${round.name}»`).join(', ')} ирсэн гэж бүртгэгдсэн тул буцаахгүй.`, details: { code: 'ALREADY_ARRIVED', rounds: arrived.map((round) => ({ roundId: round.id, name: round.name })) } };
  if (!canEditBatchComposition(batch.stage)) return { message: `«${batch.name}» агуулахад орсон тул буцаахгүй. Эхлээд багцын шатыг буцаана уу.`, details: { code: 'BATCH_CLOSED' } };
  return null;
}

/** Энэ ачаанд «Замд болгох»-оор орсон үйлдэл бүр, шинэ нь эхэндээ. `goods`, `pieces` нь гарах үеийнх, `left` нь одоо ч энд байгаа, буцаахад хөдлөх бараа. */
export async function shipmentsOf(batch: { id: string; name: string; stage: BatchStage }) {
  const shipments = await prisma.batchShipment.findMany({ where: { batchId: batch.id }, orderBy: { createdAt: 'desc' } });
  if (shipments.length === 0) return [];
  const [here, names] = await Promise.all([roundsHere(prisma, batch.id), adminNames(shipments.map((row) => row.actor))]);
  return shipments.map((shipment) => {
    const lines = shipment.lines as unknown as Line[], ids = new Set(lines.map((line) => line.roundId)), rounds = here.filter((round) => ids.has(round.id));
    return {
      id: shipment.id, createdAt: shipment.createdAt.toISOString(), by: names.get(shipment.actor) ?? null, goods: lines.length, pieces: lines.reduce((sum, line) => sum + line.qty, 0), left: rounds.length,
      undoneAt: iso(shipment.undoneAt), reason: shipment.undoneAt ? null : rounds.length === 0 ? 'Бараа нь энэ ачаанаас аль хэдийн гарсан.' : undoRefusal(batch, rounds)?.message ?? null,
    };
  });
}

export type UndoResult = { rounds: number; batchRemoved: boolean; already: boolean };

/** Бараанууд «Замд гараагүй» руу буцна. Аль нэг нь ирсэн гэж бүртгэгдсэн бол юу ч буцаахгүй. */
export async function undoShipment(id: string, actor: string): Promise<UndoResult> {
  const found = await prisma.batchShipment.findUnique({ where: { id }, select: { batchId: true } });
  if (!found) throw notFound('Үйлдэл олдсонгүй.');
  return lockedTransaction(async (tx) => {
    // Ирэлт бүртгэхтэй нэг түгжээ: аль нэг нь түрүүлж дуусна.
    await lockBatchArrival(tx, found.batchId);
    const batch = await lockBatchRow(tx, found.batchId), shipment = await tx.batchShipment.findUniqueOrThrow({ where: { id } });
    const lines = shipment.lines as unknown as Line[];
    if (shipment.undoneAt) return { rounds: lines.length, batchRemoved: batch === null, already: true };
    if (!batch) throw conflict('Ачаа нь устсан байна.');
    const ids = lines.map((line) => line.roundId);
    await lockRoundsWithOrders(tx, ids);
    // Энэ хооронд гараар хассан, өөр ачаанд орсон барааг хөндөхгүй.
    const rounds = (await roundsHere(tx, batch.id)).filter((round) => ids.includes(round.id)), own = rounds.map((round) => round.id), refused = undoRefusal(batch, rounds);
    if (refused) throw conflict(refused.message, refused.details);

    // Эхлээд гаргалтууд: нэг захиалгын хоёр бараа хоёулаа гарч байвал захиалга нь багцад үлдэхгүй.
    await tx.productRound.updateMany({ where: { id: { in: own } }, data: { batchId: null } });
    for (const roundId of own) await detachOrdersForRound(tx, roundId, batch.id);
    await syncTransitOfRounds(tx, own, { actor, reason: `«${batch.name}» буцаагдсан` });
    for (const line of lines.filter((row) => own.includes(row.roundId))) for (const { from, to, items: itemIds } of line.dates) {
      await tx.orderItem.updateMany({ where: { id: { in: itemIds }, roundId: line.roundId }, data: { arriveFrom: from && new Date(from), arriveTo: to && new Date(to) } });
    }
    const left = await tx.productRound.count({ where: { batchId: batch.id, deletedAt: null } }) + await tx.order.count({ where: { batchId: batch.id, deletedAt: null, status: { not: 'CANCELLED' } } });
    const batchRemoved = shipment.createdBatch && left === 0;
    if (batchRemoved) await tx.batch.update({ where: { id: batch.id }, data: { deletedAt: new Date() } });
    await tx.batchShipment.update({ where: { id }, data: { undoneAt: new Date(), undoneBy: actor } });
    await audit({ actor, action: 'BATCH_SHIP_UNDO', entity: 'Batch', entityId: batch.id, before: { name: batch.name }, after: { goods: rounds.map((round) => ({ name: round.name })), batchRemoved } }, tx);
    return { rounds: own.length, batchRemoved, already: false };
  }, TX);
}

/** Ачаа гарсны дараа нэмэгдсэн ширхэг, гаргалтаар: сонголт бүрт гарахдаа байснаас илүү гарсан нь. */
export async function addedAfterShipping(batchId: string, current: Map<string, { key: string; orderedQty: number }[]>): Promise<Map<string, { qty: number; at: string }>> {
  const shipments = await prisma.batchShipment.findMany({ where: { batchId, undoneAt: null }, orderBy: { createdAt: 'asc' } }), added = new Map<string, { qty: number; at: string }>();
  for (const shipment of shipments) for (const line of shipment.lines as unknown as Line[]) {
    const then = new Map(line.variants.map((row) => [row.key, row.qty]));
    const qty = (current.get(line.roundId) ?? []).reduce((sum, row) => sum + Math.max(0, row.orderedQty - (then.get(row.key) ?? 0)), 0);
    if (qty > 0) added.set(line.roundId, { qty, at: shipment.createdAt.toISOString() }); else added.delete(line.roundId);
  }
  return added;
}
