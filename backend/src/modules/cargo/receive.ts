import type { Prisma } from '@prisma/client';
import { beginActorIdempotency, hashActorPayload, loadActorIdempotency } from '../../lib/actorIdempotency.js';
import { audit } from '../../lib/audit.js';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { arrivedParts } from '../../lib/arrivedParts.js';
import { handedQtyOf } from '../../lib/itemQty.js';
import { variantKey } from '../../lib/options.js';
import { lockBatchArrival, lockRounds } from '../../lib/orderLock.js';
import { lockedTransaction } from '../../lib/retryDeadlock.js';
import { prisma } from '../../prisma.js';
import { releaseArrivals } from '../../services/arrivals.js';
import { applyArrivals, demoteOrdersMissingArrival, lockOrdersOfRounds, settleArrivals } from '../../services/batchArrival.js';
import { CARGO_ORDER, cargoParts, rememberCargoPrices } from '../../services/cargoPrices.js';
import { qtyWithCourier } from '../deliveries/withCourier.js';

type Tx = Prisma.TransactionClient;
type Selections = Record<string, string>;
export type ReceiveLine = {
  roundId: string;
  selections: Selections;
  /** Дэлгэцэд харагдсан, өмнө нь ирсэн тоо. Энэ хооронд өөрчлөгдсөн бол юу ч бүртгэхгүй. */
  seen: number;
  add: number;
  /** Нэг ширхгийн карго. Хоосон бол хадгалахгүй. */
  cargoFee: number | null;
};
export type ReceiveInput = { lines: ReceiveLine[]; /** Карго 0₮ гэж дахин баталсан. */ zeroOk?: boolean };
export type ReceiveResult = { groupId: string; goods: number; pieces: number; people: number };

const KIND = 'CARGO_RECEIVE';
/** Олон бараа, зуу зуун захиалга нэг дор хөдөлнө. */
const TX = { timeout: 45_000 };

/** Гаргалтуудын ачаа, id-аар эрэмбэлсэн. Захиалга нь өөрөө ачаанд холбогддог байсан хуучин гаргалтад тэр ачааг нь олгоно. */
async function batchesOf(tx: Tx, roundIds: string[]): Promise<Map<string, string>> {
  const rounds = await tx.productRound.findMany({
    where: { id: { in: roundIds }, deletedAt: null, closeAt: { not: null } },
    select: { id: true, batchId: true, product: { select: { name: true } } },
  });
  if (rounds.length !== roundIds.length) throw notFound('Зарим бараа олдсонгүй. Хуудсаа шинэчилнэ үү.');
  const out = new Map(rounds.flatMap((round) => (round.batchId ? [[round.id, round.batchId] as const] : []))), loose = rounds.filter((round) => !round.batchId);
  if (loose.length === 0) return out;
  const linked = await tx.orderItem.findMany({
    where: { roundId: { in: loose.map((round) => round.id) }, cancelledAt: null, order: { deletedAt: null, batchId: { not: null } } },
    select: { roundId: true, order: { select: { batchId: true } } }, orderBy: { id: 'asc' },
  });
  for (const item of linked) if (!out.has(item.roundId)) out.set(item.roundId, item.order.batchId!);
  const missing = loose.filter((round) => !out.has(round.id));
  if (missing.length > 0) throw conflict(`${missing.map((round) => `«${round.product.name}»`).join(', ')} замд гараагүй байна. Эхлээд «Замд» болгоно уу.`, { code: 'NOT_SHIPPED' });
  return out;
}

function checkLines(input: ReceiveInput): ReceiveLine[] {
  const lines = input.lines.filter((line) => line.add > 0);
  if (lines.length === 0) throw badRequest('Ирсэн тоогоо оруулна уу.');
  if (new Set(lines.map((line) => `${line.roundId}\0${variantKey(line.selections)}`)).size !== lines.length) throw badRequest('Нэг сонголтыг хоёр удаа оруулсан байна.');
  if (lines.some((line) => line.cargoFee === null)) throw badRequest('Каргоо бичнэ үү. Карго байхгүй бол 0 гэж бичнэ.', { code: 'CARGO_EMPTY' });
  if (!input.zeroOk && lines.some((line) => line.cargoFee === 0)) throw badRequest('Карго 0₮ байна. Үнэгүй юм бол дахин баталгаажуулна уу.', { code: 'CARGO_ZERO' });
  return lines;
}

/**
 * «Ирсэн болгох»: өөр өөр ачааны олон барааг нэг дор. Бүгд, эсвэл аль нь ч үгүй. Захиалсан дарааллаар хуваарилж, карго энэ ирэлтийнхээ үнээр
 * нэмэгдэнэ. Үлдсэн нь «Замд» хэвээр. Түгжээ: ачаа бүрийн ирэлт (id-аар), захиалгууд, гаргалтууд. SMS явуулахгүй.
 */
export async function receiveGoods(input: ReceiveInput, actor: string, once: { actorId: string; key: string }): Promise<ReceiveResult> {
  const payloadHash = hashActorPayload(input);
  const saved = async () => {
    const record = await loadActorIdempotency(prisma, { kind: KIND, ...once });
    return record?.response && record.payloadHash === payloadHash ? (record.response as unknown as ReceiveResult) : null;
  };
  try {
    return (await saved()) ?? (await receiveOnce(input, actor, { ...once, payloadHash }));
  } catch (error) {
    // Зэрэг ирсэн ижил даралт түрүүлсэн: «энэ хооронд бүртгэгдсэн» гэсэн алдааны оронд түүний хариуг өгнө.
    const done = await saved();
    if (done) return done;
    throw error;
  }
}

async function receiveOnce(input: ReceiveInput, actor: string, once: { actorId: string; key: string; payloadHash: string }): Promise<ReceiveResult> {
  const lines = checkLines(input), roundIds = [...new Set(lines.map((line) => line.roundId))];
  return lockedTransaction(async (tx) => {
    const attempt = await beginActorIdempotency(tx, { kind: KIND, ...once });
    if (!attempt.created) return attempt.record.response as ReceiveResult;
    for (const batchId of [...new Set((await batchesOf(tx, roundIds)).values())].sort()) await lockBatchArrival(tx, batchId);
    await lockOrdersOfRounds(tx, roundIds);
    await lockRounds(tx, roundIds);
    // Түгжсэний дараа: энэ хооронд «Замд болгох»-ыг буцаасан байж болно.
    const batchOf = await batchesOf(tx, roundIds), now = new Date();
    for (const [roundId, batchId] of batchOf) await tx.productRound.updateMany({ where: { id: roundId, batchId: null }, data: { batchId } });

    const names = new Map((await tx.productRound.findMany({ where: { id: { in: roundIds } }, select: { id: true, product: { select: { name: true } } } })).map((round) => [round.id, round.product.name]));
    const priced = lines.map((line) => ({ roundId: line.roundId, selections: line.selections, addQty: line.add, arrivedQty: line.seen + line.add, cargoFee: line.cargoFee! }));
    await rememberCargoPrices(tx, priced);
    const done = await applyArrivals(tx, priced, {
      actor, now, expected: lines.map((line) => ({ roundId: line.roundId, selections: line.selections, arrivedQty: line.seen })),
      nameOf: (id) => names.get(id) ?? '', promoteReason: 'Ачаанд ирсэн', demoteReason: '',
    });
    const people = (await tx.order.findMany({ where: { id: { in: done.orderIds } }, select: { customerId: true }, distinct: ['customerId'] })).length;
    const goodsOf = (batchId: string) => priced.filter((line) => batchOf.get(line.roundId) === batchId).map(({ arrivedQty: _total, ...line }) => ({ ...line, name: names.get(line.roundId) }));
    for (const batchId of new Set(batchOf.values())) {
      await audit({ actor, action: 'BATCH_ARRIVAL', entity: 'Batch', entityId: batchId, after: { mode: 'add', groupId: done.groupId, lines: goodsOf(batchId) } }, tx);
    }
    const result: ReceiveResult = { groupId: done.groupId, goods: roundIds.length, pieces: done.allocated, people };
    await tx.actorIdempotency.update({ where: { id: attempt.record.id }, data: { response: result } });
    return result;
  }, TX);
}

export type UndoArrival = { groupId: string; /** Хоосон бол тэр удаа бүртгэсэн бүх бараа. */ roundId?: string };
export type UndoArrivalResult = { goods: number; pieces: number; /** Энэ ирэлтийг хэлсэн SMS нь явчихсан хүн. */ told: number; already: boolean };

/**
 * Зөвхөн энэ ирэлтийг буцаана: өмнөх, дараагийнх нь хэвээр. Олгосон, жолоочид өгсөн, карго нь төлөгдсөн нэг ч ширхэг байвал юу ч буцаахгүй,
 * хэнийх яагаад болохыг хэлнэ.
 */
export async function undoArrival({ groupId, roundId }: UndoArrival, actor: string): Promise<UndoArrivalResult> {
  const where = { groupId, ...(roundId && { roundId }) };
  const found = await prisma.arrival.findMany({ where, select: { roundId: true, source: true, undoneAt: true, round: { select: { batchId: true } } } });
  if (found.length === 0) throw notFound('Ирэлт олдсонгүй.');
  if (found.some((row) => row.source !== 'ARRIVAL')) throw conflict('Солилтоор орсон барааг эндээс буцаахгүй. Захиалга дээр нь солино.', { code: 'SWAPPED' });
  return lockedTransaction(async (tx) => {
    for (const batchId of [...new Set(found.flatMap((row) => (row.round.batchId ? [row.round.batchId] : [])))].sort()) await lockBatchArrival(tx, batchId);
    const roundIds = [...new Set(found.map((row) => row.roundId))];
    await lockOrdersOfRounds(tx, roundIds);
    await lockRounds(tx, roundIds);
    const arrivals = await tx.arrival.findMany({ where: { ...where, undoneAt: null }, include: { allocations: { include: { orderItem: { select: { orderId: true } } } }, round: { select: { batchId: true, product: { select: { name: true } } } } } });
    if (arrivals.length === 0) return { goods: roundIds.length, pieces: 0, told: 0, already: true };

    const ids = arrivals.map((row) => row.id), allocations = arrivals.flatMap((row) => row.allocations), own = new Set(allocations.map((row) => row.id));
    const orderIds = [...new Set(allocations.map((row) => row.orderItem.orderId))], itemIds = [...new Set(allocations.map((row) => row.orderItemId))];
    await assertUndoable(tx, orderIds, own);

    const now = new Date(), take = new Map<string, number>();
    for (const row of allocations) take.set(row.orderItemId, (take.get(row.orderItemId) ?? 0) + row.qty);
    const told = new Set((await tx.order.findMany({ where: { id: { in: orderIds }, arrivalNotifiedAt: { not: null } }, select: { customerId: true } })).map((order) => order.customerId)).size;
    for (const item of await tx.orderItem.findMany({ where: { id: { in: itemIds } }, select: { id: true, qty: true, arrivedQty: true } })) {
      await tx.orderItem.update({ where: { id: item.id }, data: { arrivedQty: item.arrivedQty - take.get(item.id)!, arrivedAt: null } });
    }
    await releaseArrivals(tx, [...take].map(([orderItemId, qty]) => ({ orderItemId, qty })), { waiting: true, now, only: ids });
    await tx.arrival.updateMany({ where: { id: { in: ids } }, data: { undoneAt: now, undoneBy: actor } });
    await demoteOrdersMissingArrival(tx, orderIds, actor, 'Ирэлтийг буцаасан');
    await settleArrivals(tx, [], orderIds, now);

    const pieces = allocations.reduce((sum, row) => sum + row.qty, 0);
    for (const batchId of new Set(arrivals.map((row) => row.round.batchId))) {
      if (batchId) await audit({ actor, action: 'BATCH_ARRIVAL_UNDO', entity: 'Batch', entityId: batchId, before: { groupId, lines: arrivals.filter((row) => row.round.batchId === batchId).map((row) => ({ roundId: row.roundId, name: row.round.product.name, selections: row.selections, qty: row.allocations.reduce((sum, one) => sum + one.qty, 0), cargoFee: row.cargoFee })) } }, tx);
    }
    return { goods: new Set(arrivals.map((row) => row.roundId)).size, pieces, told, already: false };
  }, TX);
}

/** Аль нэг ширхэг нь агуулахаас гарсан, карго нь төлөгдсөн бол шалтгаан, хүний нэртэй. */
async function assertUndoable(tx: Tx, orderIds: string[], allocationIds: Set<string>): Promise<void> {
  const [orders, out] = await Promise.all([
    tx.order.findMany({ where: { id: { in: orderIds } }, select: { ...CARGO_ORDER, customer: { select: { name: true, phone: true } } }, orderBy: { id: 'asc' } }),
    qtyWithCourier(tx, { orderId: { in: orderIds } }),
  ]);
  const left = { gone: new Set<string>(), paid: new Set<string>() };
  for (const order of orders) {
    const name = order.customer.name?.trim() || order.customer.phone || 'Нэргүй';
    for (const item of order.items) {
      // Эхэлж ирсэн ширхэг эхэлж гардаг: энэ ирэлтийнх агуулахад хэвээр байвал буцааж болно.
      let away = handedQtyOf(item) + (out.get(item.id) ?? 0);
      for (const part of arrivedParts(item)) {
        if (away > 0 && part.allocationId && allocationIds.has(part.allocationId)) left.gone.add(name);
        away -= part.qty;
      }
    }
    if (cargoParts(order).parts.some((part) => part.settled && !part.handed && part.allocationId && allocationIds.has(part.allocationId))) left.paid.add(name);
  }
  const listed = (names: Set<string>) => [...names].slice(0, 3).join(', ') + (names.size > 3 ? ` болон өөр ${names.size - 3} хүн` : '');
  if (left.gone.size > 0) throw conflict(`Буцаахгүй. ${listed(left.gone)} энэ барааг авсан, эсвэл жолоочид өгсөн байна.`, { code: 'HANDED_OVER' });
  if (left.paid.size > 0) throw conflict(`Буцаахгүй. ${listed(left.paid)} каргогоо төлсөн байна.`, { code: 'CARGO_PAID' });
}

