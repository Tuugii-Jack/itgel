/**
 * Захиалга засах: сонголт солих, тоо өөрчлөх, өөр бараагаар солих, бараа нэмэх. Зөвхөн ADMIN.
 *
 * - Хөндөөгүй мөр захиалсан үнээрээ үлдэнэ. Сольсон, нэмсэн бараа, нэмсэн ширхэг одоогийн үнээр орно.
 * - Төлбөрийн бичлэгийг (`Payment`) хөндөхгүй. Дүн өөрчлөгдвөл үлдэгдэл эсвэл илүү төлөлт болж харагдана.
 * - Урьдчилж харах, хадгалах хоёр нэг `applyEdit`-ээр бодогдоно: урьдчилсан нь бүгдийг буцаадаг тул зөрөхгүй.
 * - Төлөх дүн өөрчлөгдөх бол нээлттэй QR-ыг QPay дээр эхэлж хаана. QPay-ийн дуудлага transaction-ы гадна.
 */
import type { Order, Prisma } from '@prisma/client';
import { prisma } from '../../prisma.js';
import { beginActorIdempotency, hashActorPayload, loadActorIdempotency } from '../../lib/actorIdempotency.js';
import { audit } from '../../lib/audit.js';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors.js';
import { unpaidHoldCutoff } from '../../lib/expiredReadyHold.js';
import { isLeasingOwned } from '../../lib/inventoryOwner.js';
import { syncDeliveriesWithArrivals, syncOrderFulfilment } from '../../lib/itemFulfilment.js';
import { lockBatchArrival, lockOrder, lockRounds } from '../../lib/orderLock.js';
import { lockedTransaction } from '../../lib/retryDeadlock.js';
import { skuKeyOf } from '../../lib/skuStock.js';
import { FEE_INCLUDE, lineCargoWorth } from '../../lib/arrivedParts.js';
import { releaseArrivals } from '../../services/arrivals.js';
import { syncOrderCargoFee } from '../../services/cargoFee.js';
import { recalcOrderTotals, type OrderTotals } from '../../services/money.js';
import { consumeReadyStock, releaseReadyStock, reserveReadyStock, restoreReadyStock, selectionsFromItem } from '../../services/readyStock.js';
import { getSettingsCached } from '../../services/settings.js';
import { releaseExpiredReadyHoldsForRounds, setItemHold } from '../../services/stockHold.js';
import { syncOrderStorageFee } from '../../services/storageFee.js';
import { confirmPaidOrder } from './autoConfirm.js';
import { syncTransit } from './transit.js';
import { assertCancelStillSafe, closeOrderInvoices, type ClosedInvoices } from './cancel.js';
import { pickSelections } from './checkoutLines.js';
import { addBlock, editVersion, isReady, lineEditBlock, orderEditBlock, swapBlock } from './editRules.js';
import { advanceOrderInTx, batchForOrder, markReadyItemsArrived } from './lifecycle.js';
import { snapshotOrderLines } from './lineSnapshots.js';
import { roundNotStarted } from '../../lib/roundShop.js';
import { holdRounds, notStartedError } from './roundStart.js';
import { planSwap, readyPlace, SWAP_ROUND, writeSwap, type SwapFacts, type SwapInput } from './swap.js';
import { qtyWithCourier } from '../deliveries/withCourier.js';

type Tx = Prisma.TransactionClient;

/** `itemId`-тай бол байгаа мөр, үгүй бол шинэ бараа. `productId` нь тойргийн id; байхгүй бол зөвхөн тоо солигдоно. */
export type EditLine = { itemId?: string; productId?: string; selections?: Record<string, string>; qty: number };
/** `swap` — «Солих»: мөрүүдийн оронд нэг барааг, ирсэн байсан ч. */
export type EditRequest = { orderId: string; role: string | undefined; version: string; lines: EditLine[]; swap?: SwapInput };
export type EditSave = EditRequest & {
  actorId: string;
  key: string;
  reason?: string;
  /** Баталгаажуулах цонхонд харсан дүн. */
  /** `waiting` — солих үед: шинэ өнгийг хүлээж байгаа хэдэн хүнийг харуулсан. */
  expected: { total: number; dueAmount: number; waiting?: number };
};

export type LineView = { name: string; selections: Record<string, string>; qty: number; unitPrice: number };
export type EditChange = { from: LineView | null; to: LineView[] };
type Money = Pick<OrderTotals, 'subtotal' | 'cargoFee' | 'storageFee' | 'total' | 'netPaid' | 'dueAmount'>;
export type EditOutcome = { changes: EditChange[]; before: Money; after: Money; swap?: SwapFacts };

export const ORDER_EDIT = 'ORDER_EDIT';
export const ORDER_SWAP = 'ORDER_SWAP';
const WITH_ITEMS = { items: { orderBy: { id: 'asc' }, include: { round: true } } } satisfies Prisma.OrderInclude;
const ROUND = {
  product: { include: { variants: true } }, optionPrices: true, skuStocks: true, batch: { select: { etaFrom: true, etaTo: true } },
} satisfies Prisma.ProductRoundInclude;
type Round = Prisma.ProductRoundGetPayload<{ include: typeof ROUND }>;
type Item = Prisma.OrderGetPayload<{ include: typeof WITH_ITEMS }>['items'][number];

const changed = (message = 'Захиалга энэ хооронд өөрчлөгдсөн байна. Шинэ байдлыг нь хараад дахин засна уу.') => conflict(message, { code: 'ORDER_CHANGED' });
const moneyOf = ({ subtotal, cargoFee, storageFee, total, netPaid, dueAmount }: OrderTotals): Money => ({ subtotal, cargoFee, storageFee, total, netPaid, dueAmount });
const viewOf = (line: { nameSnapshot: string; selections: unknown; size: string | null; color: string | null; qty: number; unitPrice: number }, qty = line.qty): LineView =>
  ({ name: line.nameSnapshot, selections: selectionsFromItem(line), qty, unitPrice: line.unitPrice });

function assertMayEdit(role: string | undefined): void {
  if (role !== 'ADMIN') throw forbidden('Захиалгыг зөвхөн үндсэн ADMIN засна.');
}

/** Ажилтны гараар оруулах захиалгатай ижил: хаагдсан гаргалтаас ч нэмж болно. */
function assertSellable(round: Round): void {
  const name = round.product.name;
  if (isLeasingOwned(round.ownerKind)) throw conflict(`"${name}" нь лизингийн эзэмшлийн бараа. Дэлгүүрийн захиалгад оруулах боломжгүй.`);
  const open = round.status === 'ACTIVE' || round.status === 'CLOSED' || (round.closeAt === null && round.status === 'SOLD_OUT');
  if (!open) throw conflict(`"${name}" одоогоор захиалах боломжгүй байна.`);
  if (roundNotStarted(round)) throw notStartedError(round);
}

type Step =
  | { kind: 'less'; item: Item; qty: number }
  | { kind: 'more' | 'swap'; item: Item; round: Round; selections: Record<string, string>; qty: number }
  | { kind: 'add'; item: null; round: Round; selections: Record<string, string>; qty: number };

/** Хүсэлтийг алхам болгоно. Юу ч бичихгүй. Өөрчлөгдөөгүй мөрийг алгасна. */
function planSteps(items: Item[], lines: EditLine[], rounds: Map<string, Round>, noAdd: string | null, out: Map<string, number>): Step[] {
  const seen = new Set<string>();
  return lines.flatMap((line): Step[] => {
    const item = line.itemId ? items.find((row) => row.id === line.itemId) : null;
    if (item === undefined) throw changed();
    if (!item) {
      if (noAdd) throw conflict(noAdd);
      const round = rounds.get(line.productId ?? '');
      if (!round) throw badRequest('Нэмэх бараагаа сонгоно уу.');
      assertSellable(round);
      return [{ item: null, round, selections: pickSelections(round.product, line), qty: line.qty, kind: 'add' }];
    }
    if (seen.has(item.id)) throw badRequest('Нэг барааг хоёр удаа илгээсэн байна.');
    seen.add(item.id);
    const own = selectionsFromItem(item);
    const other = (line.productId ?? item.roundId) !== item.roundId || (line.selections !== undefined && skuKeyOf(line.selections) !== skuKeyOf(own));
    if (!other && line.qty === item.qty) return [];
    const blocked = lineEditBlock(item, out);
    if (blocked) throw conflict(`"${item.nameSnapshot}": ${blocked}`);
    // Устгасан барааны тоог ч багасгаж болно: шинэ бараа авахгүй.
    if (!other && line.qty < item.qty) return [{ kind: 'less', item, qty: line.qty }];
    const round = rounds.get(line.productId ?? item.roundId);
    if (!round) throw conflict(`"${item.nameSnapshot}" олдсонгүй.`);
    if (round.id !== item.roundId) assertSellable(round);
    // Хүргэлтийн хуудсанд гарсан барааны оронд ирээгүй бараа орохгүй.
    if (item.fulfilment === 'DELIVERY' && round.closeAt !== null) throw conflict(`"${item.nameSnapshot}" хүргэлтээр явах бараа тул урьдчилсан захиалгын бараагаар солихгүй.`);
    return [{ item, round, selections: pickSelections(round.product, other ? line : { selections: own }), qty: line.qty, kind: other ? 'swap' : 'more' }];
  });
}

/** Мөрийн эзэлсэн бэлэн барааны `qty` ширхгийг суллана. Хугацаа нь дуусаж аль хэдийн сулларсан бол хөдлөхгүй. */
async function giveBack(tx: Tx, item: Item, qty: number): Promise<void> {
  if (item.stockHold === 'RELEASED') return;
  const round = await tx.productRound.findUniqueOrThrow({ where: { id: item.roundId }, include: ROUND });
  await (item.stockHold === 'RESERVED' ? releaseReadyStock : restoreReadyStock)(tx, round, qty, selectionsFromItem(item));
}

/** Агуулахад орсон багцын бараагаар солиход захиалга тэр багцад тоологдоно. */
async function shippedBatch(tx: Tx, orderId: string): Promise<string | null> {
  const items = await tx.orderItem.findMany({ where: { orderId, cancelledAt: null, round: { closeAt: { not: null } } }, select: { round: { select: { batchId: true, batch: { select: { deletedAt: true } } } } } });
  const ids = new Set(items.map(({ round }) => (round.batch && !round.batch.deletedAt ? round.batchId : null)));
  return ids.size === 1 ? [...ids][0]! : null;
}

/** Гаргалт солигдсоны дараах багц: хуучин багцын бараа үлдээгүй бол шинээр тодорхойлно. */
async function settleBatch(tx: Tx, order: Order, swapped = false): Promise<void> {
  if (order.batchId && (await tx.orderItem.count({ where: { orderId: order.id, cancelledAt: null, round: { batchId: order.batchId } } })) > 0) return;
  const batchId = order.status === 'NEW' ? null : (await batchForOrder(tx, order.id)) ?? (swapped ? await shippedBatch(tx, order.id) : null);
  if (batchId !== order.batchId) await tx.order.update({ where: { id: order.id }, data: { batchId, batchOmittedAt: null } });
}

/** Бараа нь солигдсон захиалгын төлөв: бэлэн бараа орсон бол «Ирсэн», ирсэн бараа үлдээгүй бол буцна. */
async function settleStatus(tx: Tx, order: Order, options: { actor: string; now: Date }): Promise<void> {
  if (order.status === 'NEW') return;
  const items = await tx.orderItem.findMany({ where: { orderId: order.id, cancelledAt: null }, select: { arrivedQty: true, round: { select: { closeAt: true } } } });
  if (items.some((item) => item.round.closeAt === null)) {
    await advanceOrderInTx(tx, order, 'ARRIVED', { ...options, reason: 'Захиалга засахад бэлэн бараа орсон' });
    return;
  }
  if (items.some((item) => item.arrivedQty > 0)) return;
  // Ирсэн бараа үлдээгүй бол «Захиалсан», багцад орсон бараатай бол «Замд».
  if (order.status === 'ARRIVED') {
    await tx.order.update({ where: { id: order.id }, data: { status: 'CONFIRMED', arrivedAt: null, arrivalNotifiedAt: null, inBatchAt: null, inTransitAt: null } });
    await audit({
      actor: options.actor, action: 'STATUS_REVERT', entity: 'Order', entityId: order.id,
      before: { status: order.status }, after: { status: 'CONFIRMED', reason: 'Захиалга засахад ирээгүй бараагаар солигдсон' },
    }, tx);
  }
  await syncTransit(tx, [order.id], { ...options, reason: 'Захиалга засахад бараа солигдсон' });
}

/** Барааны хуучин, шинэ гаргалтын багц. Ачаа бүртгэхтэй нэг түгжээ: тоо нь зэрэг хоёр талаас өөрчлөгдөхгүй. */
async function lockSwapBatches(tx: Tx, orderId: string, swap: SwapInput): Promise<string[]> {
  const rounds = await tx.productRound.findMany({ where: { OR: [{ id: swap.roundId ?? '' }, { orderItems: { some: { id: swap.itemId, orderId } } }] }, select: { batchId: true } });
  const ids = [...new Set(rounds.flatMap((round) => (round.batchId ? [round.batchId] : [])))].sort();
  for (const id of ids) await lockBatchArrival(tx, id);
  return ids;
}

/** Түгжээн дотор бүгдийг бичнэ. Дуудагч нь хадгалах, эсвэл бүтнээр нь буцаахаа шийднэ. */
async function applyEdit(tx: Tx, input: EditRequest, actor: string, now: Date): Promise<EditOutcome> {
  if (input.swap) await lockSwapBatches(tx, input.orderId, input.swap);
  await lockOrder(tx, input.orderId);
  // Карго, хураамжийг эхэлж шинэчилнэ (карго нь хэрэглэгч захиалгаа нээхэд л нэмэгддэг): зөрүүд зөвхөн засвар орно.
  await syncOrderCargoFee(tx, input.orderId);
  await syncOrderStorageFee(input.orderId, now, tx);
  const order = await tx.order.findFirst({ where: { id: input.orderId, deletedAt: null }, include: WITH_ITEMS });
  if (!order) throw notFound('Захиалга олдсонгүй.');
  const blocked = orderEditBlock(order);
  if (blocked) throw conflict(blocked, { code: 'ORDER_EDIT_BLOCKED' });
  const out = await qtyWithCourier(tx, { orderId: order.id });
  if (editVersion(order, out) !== input.version) throw changed();
  const before = await recalcOrderTotals(tx, order.id);
  if (input.swap) return applySwap(tx, order, input.swap, { out, before, actor, now });
  const items = order.items.filter((item) => !item.cancelledAt);

  const roundIds = [...new Set(input.lines.flatMap((line) => [line.productId, items.find((item) => item.id === line.itemId)?.roundId]).filter((id): id is string => Boolean(id)))];
  const readRounds = async (ids: string[]) => new Map((await tx.productRound.findMany({ where: { id: { in: ids }, deletedAt: null, product: { deletedAt: null } }, include: ROUND })).map((round) => [round.id, round]));
  await holdRounds(tx, roundIds);
  const steps = planSteps(items, input.lines, await readRounds(roundIds), addBlock(order, out), out);
  if (steps.length === 0) throw badRequest('Өөрчилсөн зүйл алга.');

  const ready = [...new Set(steps.flatMap((step) => [step.kind === 'less' ? null : step.round, step.item?.round]).filter((round) => round?.closeAt === null).map((round) => round!.id))];
  if (ready.length > 0) {
    await releaseExpiredReadyHoldsForRounds(tx, ready, unpaidHoldCutoff((await getSettingsCached()).unpaidCancelHours, now), 'system:order-edit', order.id);
    await lockRounds(tx, ready);
  }
  const paid = (await tx.payment.count({ where: { orderId: order.id, kind: 'PAYMENT' } })) > 0;
  const hold = paid ? 'CONSUMED' : 'RESERVED';

  // Эхлээд хуучныг бүгдийг суллана: хоёр мөр сонголтоо хооронд нь сольж болно.
  for (const { item, kind, qty } of steps) {
    if (item && kind !== 'more' && isReady(item)) await giveBack(tx, item, kind === 'less' ? item.qty - qty : item.qty);
  }

  const changes: EditChange[] = [];
  for (const step of steps) {
    const { item, qty } = step;
    if (step.kind === 'less') {
      const { arrivedQty, cargoPrepaid } = step.item, waiting = step.item.qty - arrivedQty;
      await tx.orderItem.update({ where: { id: step.item.id }, data: { qty, arrivedQty: Math.min(arrivedQty, qty), ...(waiting > 0 && { cargoPrepaid: Math.floor((cargoPrepaid * Math.max(0, qty - arrivedQty)) / waiting) }) } });
      await releaseArrivals(tx, [{ orderItemId: step.item.id, qty: arrivedQty - qty }], { waiting: false, now });
      changes.push({ from: viewOf(step.item), to: [viewOf(step.item, qty)] });
      continue;
    }
    const { round, selections, kind } = step;
    const isReadyRound = round.closeAt === null;
    const take = async (itemId: string, count: number) => {
      if (!isReadyRound) return;
      await (paid ? consumeReadyStock : reserveReadyStock)(tx, round, count, selections);
      await setItemHold(tx, itemId, hold);
    };
    const extra = item && kind === 'more' ? qty - item.qty : qty;
    const [snapshot] = snapshotOrderLines([{ productId: round.id, qty: extra, selections }], new Map([[round.id, round]]));
    const line = {
      ...snapshot!,
      arriveFrom: isReadyRound ? null : (round.batch?.etaFrom ?? round.batch?.etaTo ?? null),
      arriveTo: isReadyRound ? null : (round.batch?.etaTo ?? round.batch?.etaFrom ?? null),
    };
    if (item && kind === 'more') {
      // Үнэ, өртөг, ирсэн өдөр нь ижил бол нэг мөрөнд нэмэгдэнэ. Үгүй бол нэмсэн ширхэг тусдаа мөр: хуучин нь үнээрээ үлдэнэ.
      if (line.unitPrice === item.unitPrice && line.costPriceSnapshot === item.costPriceSnapshot && !item.arrivedAt && (!isReadyRound || item.stockHold === hold)) {
        await tx.orderItem.update({ where: { id: item.id }, data: { qty } });
        await take(item.id, extra);
        changes.push({ from: viewOf(item), to: [viewOf(item, qty)] });
        continue;
      }
      const row = await tx.orderItem.create({ data: { ...line, orderId: order.id, fulfilment: item.fulfilment } });
      await take(row.id, extra);
      changes.push({ from: viewOf(item), to: [viewOf(item), viewOf(row)] });
      continue;
    }
    // Урьд нь төлчихсөн карго нь шинэ барааных нь ирэлтэд тооцогдоно. Тоо нь цөөрсөн бол тэр хэмжээгээр.
    const cargoPrepaid = item && !isReadyRound ? Math.floor((lineCargoWorth(await tx.orderItem.findUniqueOrThrow({ where: { id: item.id }, include: FEE_INCLUDE })) * Math.min(qty, item.qty)) / item.qty) : 0;
    if (item) await releaseArrivals(tx, [{ orderItemId: item.id, qty: item.arrivedQty }], { waiting: false, now });
    const row = item
      ? await tx.orderItem.update({
          where: { id: item.id },
          data: { ...line, arrivedAt: null, arrivedQty: 0, stockHold: 'NONE', stockShortfall: false, cargoUnitFee: null, cargoPrepaid, fulfilment: isReadyRound ? item.fulfilment : null },
        })
      : await tx.orderItem.create({ data: { ...line, orderId: order.id } });
    await take(row.id, qty);
    changes.push({ from: item ? viewOf(item) : null, to: [viewOf(row)] });
  }

  await syncOrderCargoFee(tx, order.id);
  if (order.status !== 'NEW') await markReadyItemsArrived(tx, order.id, now);
  const moved = steps.some((step) => step.kind !== 'less' && step.round.id !== step.item?.roundId);
  if (moved) {
    await settleBatch(tx, order);
    await settleStatus(tx, order, { actor, now });
  }
  if (steps.some((step) => step.kind === 'swap' && step.item.fulfilment && step.round.closeAt !== null)) await syncOrderFulfilment(tx, order.id);
  await syncDeliveriesWithArrivals(tx, [order.id]);
  await syncOrderStorageFee(order.id, now, tx);
  return { changes, before: moneyOf(before), after: moneyOf(await recalcOrderTotals(tx, order.id)) };
}

/** «Солих»: үлдэгдэл, мөр, багц, төлөв, хүргэлт, дүн. Дүрмүүд нь `swap.ts`-д. */
async function applySwap(tx: Tx, order: Prisma.OrderGetPayload<{ include: typeof WITH_ITEMS }>, swap: SwapInput, { out, before, actor, now }: { out: Map<string, number>; before: OrderTotals; actor: string; now: Date }): Promise<EditOutcome> {
  const plan = await planSwap(tx, order, swap, out, assertSellable, changed);
  const { item, round, qty, facts } = plan;
  const ready = [...new Set([round.closeAt === null && round.id, isReady(item) && item.roundId, plan.dest?.id])].filter((id): id is string => Boolean(id));
  if (ready.length > 0) {
    await releaseExpiredReadyHoldsForRounds(tx, ready, unpaidHoldCutoff((await getSettingsCached()).unpaidCancelHours, now), 'system:order-swap', order.id);
    await lockRounds(tx, ready);
  }
  const paid = (await tx.payment.count({ where: { orderId: order.id, kind: 'PAYMENT' } })) > 0;
  const row = await writeSwap(tx, order, plan, paid, { actor, now });
  await syncOrderCargoFee(tx, order.id);
  if (round.id !== item.roundId) await settleBatch(tx, order, true);
  if (facts.arrival === 'HERE') await advanceOrderInTx(tx, order, 'ARRIVED', { actor, now, reason: 'Ирсэн бараагаар сольсон' });
  else {
    await settleStatus(tx, order, { actor, now });
    if (item.fulfilment || order.fulfilment) await syncOrderFulfilment(tx, order.id);
  }
  await syncDeliveriesWithArrivals(tx, [order.id]);
  await syncOrderStorageFee(order.id, now, tx);
  return { changes: [{ from: viewOf(item, qty), to: [viewOf(row)] }], before: moneyOf(before), after: moneyOf(await recalcOrderTotals(tx, order.id)), swap: facts };
}

class Rollback extends Error {
  constructor(readonly outcome: EditOutcome) { super('preview'); }
}

/** Хадгалахад яг ямар болохыг бодоод бүгдийг буцаана. */
export async function previewOrderEdit(input: EditRequest, actor: string, now = new Date()): Promise<EditOutcome> {
  assertMayEdit(input.role);
  try {
    return await lockedTransaction<EditOutcome>(async (tx) => { throw new Rollback(await applyEdit(tx, input, actor, now)); });
  } catch (error) {
    if (error instanceof Rollback) return error.outcome;
    throw error;
  }
}

/** Хуучин дүнтэй QR-аар төлүүлэхгүй. Нэг нь ч хаагдаагүй бол засвар хадгалагдахгүй. */
async function closeOldInvoices(orderId: string): Promise<ClosedInvoices> {
  const closed = await closeOrderInvoices(orderId, { mode: 'auto' });
  if (closed.paid) throw changed('Энэ захиалгад яг одоо QPay төлбөр орж, бүртгэгдлээ. Засвар хадгалагдаагүй. Захиалгаа шинээр хараад дахин засна уу.');
  if (closed.disputed || closed.unresolved.length > 0) {
    throw conflict('Өмнөх QR-ыг QPay дээр хааж чадсангүй. Засвар хадгалагдаагүй. Хэдэн минутын дараа дахин оролдоно уу.', { code: 'QPAY_OLD_INVOICE_OPEN' });
  }
  return closed;
}

export async function saveOrderEdit(input: EditSave, now = new Date()): Promise<void> {
  assertMayEdit(input.role);
  const actor = `admin:${input.actorId}`;
  const once = { kind: ORDER_EDIT, actorId: input.actorId, key: input.key, payloadHash: hashActorPayload([input.orderId, input.version, input.swap ?? input.lines, input.reason ?? null, input.expected]) };
  const saved = async () => {
    const row = await loadActorIdempotency(prisma, once);
    return row?.payloadHash === once.payloadHash && row.response !== null;
  };
  if (!(await saved())) {
    try {
      const expect = (outcome: EditOutcome) => {
        if ((outcome.swap?.waiting.length ?? 0) !== (input.expected.waiting ?? 0)) throw changed('Энэ өнгийг хүлээж байгаа хүмүүс энэ хооронд өөрчлөгдсөн байна. Шинэ жагсаалтыг хараад дахин хадгална уу.');
        if (outcome.after.total === input.expected.total && outcome.after.dueAmount === input.expected.dueAmount) return outcome;
        throw changed('Барааны үнэ эсвэл дүн энэ хооронд өөрчлөгдсөн байна. Шинэ дүнг хараад дахин хадгална уу.');
      };
      // Хадгалагдахгүй засвараас болж хэрэглэгчийн QR хаагдахгүй: эхлээд болох эсэхийг нь үзнэ.
      const seen = expect(await previewOrderEdit(input, actor, now));
      const closed = seen.before.dueAmount === seen.after.dueAmount ? null : await closeOldInvoices(input.orderId);
      await lockedTransaction(async (tx) => {
        const batches = input.swap ? await lockSwapBatches(tx, input.orderId, input.swap) : [];
        await lockOrder(tx, input.orderId);
        const { record, created } = await beginActorIdempotency(tx, once);
        if (!created) return;
        const outcome = expect(await applyEdit(tx, input, actor, now));
        if (closed) await assertCancelStillSafe(tx, input.orderId, closed, { doing: 'Засаж', again: 'Дахин хадгална уу.' });
        else if (outcome.before.dueAmount !== outcome.after.dueAmount) throw changed();
        const after = { total: outcome.after.total, dueAmount: outcome.after.dueAmount, reason: input.reason || null, changes: outcome.changes };
        await audit({
          actor, action: input.swap ? ORDER_SWAP : ORDER_EDIT, entity: 'Order', entityId: input.orderId,
          before: { total: outcome.before.total, dueAmount: outcome.before.dueAmount },
          after: outcome.swap ? { ...after, swap: { ...outcome.swap, waiting: outcome.swap.waiting.length } } : after,
        }, tx);
        if (input.swap && outcome.swap) {
          const { code } = await tx.order.findUniqueOrThrow({ where: { id: input.orderId }, select: { code: true } });
          for (const batchId of batches) await audit({ actor, action: ORDER_SWAP, entity: 'Batch', entityId: batchId, after: { orderCode: code, changes: outcome.changes, swap: { ...outcome.swap, waiting: outcome.swap.waiting.length }, note: input.reason || null } }, tx);
        }
        await tx.actorIdempotency.update({ where: { id: record.id }, data: { response: { orderId: input.orderId } } });
      });
    } catch (error) {
      // Зэрэг дарсан хоёр дахь нь түрүүлснийхээ үр дүнг авна.
      if (!(await saved())) throw error;
    }
  }
  // Дүн нь багасаж, орсон мөнгө нь бүрэн хүрсэн шинэ захиалга ердийн дүрмээрээ баталгаажна.
  await confirmPaidOrder(input.orderId, actor, { fresh: true });
}

/** «Солих» цонхонд: солих ширхэг, ирсэн нь, хуучин барааг зарж болох эсэх, энэ барааны гаргалтууд. */
export async function swapInfo(orderId: string, itemId: string, role: string | undefined) {
  assertMayEdit(role);
  const order = await prisma.order.findFirst({ where: { id: orderId, deletedAt: null }, include: WITH_ITEMS });
  const item = order?.items.find((row) => row.id === itemId);
  if (!order || !item) throw notFound('Бараа олдсонгүй.');
  const out = await qtyWithCourier(prisma, { orderId });
  const rounds = await prisma.productRound.findMany({
    where: { productId: item.productId, deletedAt: null, ownerKind: 'SHOP', OR: [{ id: item.roundId }, { status: { in: ['ACTIVE', 'CLOSED'] } }] },
    include: SWAP_ROUND, orderBy: { roundNo: 'desc' },
  });
  return {
    version: editVersion(order, out), blocked: swapBlock(order, item, out), qty: item.qty, arrivedQty: isReady(item) ? item.qty : Math.min(item.arrivedQty, item.qty),
    readyBlocked: (await readyPlace(prisma, item)).blocked,
    /** Энэ барааны гаргалтууд. `shipped` — багц нь замд гарсан: ирсэн гэж бүртгэж болно. */
    rounds: rounds.map((round) => ({
      id: round.id, roundNo: round.roundNo, own: round.id === item.roundId, ready: round.closeAt === null,
      shipped: Boolean(round.batch && !round.batch.deletedAt && ['IN_TRANSIT', 'AT_WAREHOUSE', 'DONE'].includes(round.batch.stage)),
    })),
  };
}

/** Дэлгэцэд: засаж болох эсэх, өмнөх засварууд. */
export async function orderEditInfo(orderId: string, role: string | undefined) {
  const [order, out, logs] = await Promise.all([
    prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: WITH_ITEMS }),
    qtyWithCourier(prisma, { orderId }),
    prisma.auditLog.findMany({ where: { entity: 'Order', entityId: orderId, action: { in: [ORDER_EDIT, ORDER_SWAP] } }, orderBy: { createdAt: 'desc' }, take: 50 }),
  ]);
  const names = logs.length === 0 ? new Map<string, string>() : new Map((await prisma.adminUser.findMany({
    where: { id: { in: logs.map((log) => log.actor.replace('admin:', '')) } }, select: { id: true, name: true },
  })).map((admin) => [admin.id, admin.name]));
  return {
    /** Зөвхөн ADMIN засна: бусдад `null`. */
    edit: role !== 'ADMIN' ? null : {
      version: editVersion(order, out),
      blocked: orderEditBlock(order),
      addBlocked: addBlock(order, out),
      lines: Object.fromEntries(order.items.map((item) => [item.id, lineEditBlock(item, out)])),
      /** «Солих»: `null` — болно, бичвэр — яагаад болохгүй. */
      swaps: Object.fromEntries(order.items.map((item) => [item.id, swapBlock(order, item, out)])),
    },
    edits: logs.map((log) => {
      const before = log.before as { total: number; dueAmount: number };
      const after = log.after as { total: number; dueAmount: number; reason: string | null; changes: EditChange[]; swap?: Omit<SwapFacts, 'waiting'> };
      return {
        id: log.id, at: log.createdAt.toISOString(), by: names.get(log.actor.replace('admin:', '')) ?? null,
        reason: after.reason, changes: after.changes, totalFrom: before.total, totalTo: after.total, dueTo: after.dueAmount, ...(after.swap && { swap: after.swap }),
      };
    }),
  };
}
