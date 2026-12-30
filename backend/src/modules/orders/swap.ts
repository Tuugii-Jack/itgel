/**
 * Бараа солих: ирсэн бараанд ч болох тусдаа үйлдэл. Урьдчилж харах, хувилбар, давхар дарах, QPay хаах, түгжээ нь `edit.ts`-ийнх:
 * энд зөвхөн «юуг юугаар» гэдэг дүрэм байна.
 *
 * - `WRONG` — ачаанд өөр өнгө ирсэн: хуучин сонголт ирээгүй, хаашаа ч нэмэгдэхгүй. Шинэ нь шууд ирсэн.
 * - `REQUEST` — хэрэглэгч хүссэн: шинэ нь агуулахад байгаа (`HERE`) эсвэл дараагийн ачаатай (`LATER`). Хуучин нь ирсэн байсан
 *   бол бэлэн бараа болно (`READY`) эсвэл зөвхөн тэмдэглэнэ (`NOTE`).
 * - Ирсэн тоо захиалгын мөр дээр байдаг: хуучин мөрөөс хасагдаж, шинэ мөрд нэмэгдэнэ. Тиймээс багцад нэг ширхэг хоёр удаа тоологдохгүй.
 */
import type { OrderItem, Prisma } from '@prisma/client';
import { badRequest, conflict } from '../../lib/errors.js';
import { arrivedQtyOf, accountedQtyOf } from '../../lib/itemQty.js';
import { findSku, skuKeyOf } from '../../lib/skuStock.js';
import { isOrdered } from './state.js';
import { commitReadyStock, consumeReadyStock, releaseReadyStock, reserveReadyStock, restoreReadyStock, selectionsFromItem } from '../../services/readyStock.js';
import { setItemHold } from '../../services/stockHold.js';
import { pickSelections } from './checkoutLines.js';
import { isReady, swapBlock, type EditableOrder } from './editRules.js';
import { snapshotOrderLines } from './lineSnapshots.js';
import { holdRounds } from './roundStart.js';
import { FEE_INCLUDE, lineCargoWorth, unitCargoFee } from '../../lib/arrivedParts.js';
import { recordArrivals, releaseArrivals } from '../../services/arrivals.js';

type Tx = Prisma.TransactionClient;
export type SwapInput = {
  itemId: string;
  /** Шинэ барааны гаргалт. Байхгүй бол ижил гаргалтын өөр сонголт. */
  roundId?: string;
  selections: Record<string, string>;
  qty: number;
  reason: 'WRONG' | 'REQUEST';
  arrival: 'HERE' | 'LATER';
  /** Үнэ зөрвөл заавал: анхны үнээр, эсвэл шинэ сонголтын үнээр. */
  price?: 'ORIGINAL' | 'NEW';
  /** Хэрэглэгч хүсэхэд ирсэн байсан хуучин барааг яах вэ. */
  old?: 'READY' | 'NOTE';
};
export type Waiter = { name: string | null; code: string; orderedAt: string; qty: number };
export type SwapFacts = {
  reason: SwapInput['reason']; arrival: SwapInput['arrival']; price: 'ORIGINAL' | 'NEW' | null; old: 'READY' | 'NOTE' | null;
  /** Хуучин мөрийн ирсэн байсан ширхгээс солигдсон нь. */
  oldArrived: number;
  /** Энэ өнгийг хүлээж байгаа бусад хүн, захиалсан дарааллаар. */
  waiting: Waiter[];
};

export const SWAP_ROUND = {
  product: { include: { variants: true } }, optionPrices: true, skuStocks: true, batch: { select: { id: true, stage: true, deletedAt: true, etaFrom: true, etaTo: true } },
} satisfies Prisma.ProductRoundInclude;
export type SwapRound = Prisma.ProductRoundGetPayload<{ include: typeof SWAP_ROUND }>;
type Item = EditableOrder['items'][number];

/** Барааны бэлэн гаргалт: хуучин барааг тавьж зарах газар. Байхгүй бол шалтгаан. */
export async function readyPlace(db: Tx, item: Item): Promise<{ round: SwapRound; blocked: null } | { round: null; blocked: string }> {
  const rounds = await db.productRound.findMany({
    where: isReady(item) ? { id: item.roundId } : { productId: item.productId, closeAt: null, deletedAt: null, ownerKind: 'SHOP', status: { in: ['ACTIVE', 'SOLD_OUT'] }, product: { deletedAt: null } },
    include: SWAP_ROUND, orderBy: { roundNo: 'desc' },
  });
  if (rounds.length === 0) return { round: null, blocked: 'Энэ барааны бэлэн гаргалт байхгүй. Эхлээд «Бэлэн бараа»-нд нэмнэ үү.' };
  const round = rounds.find((row) => row.skuStocks.length === 0 || findSku(row.skuStocks, selectionsFromItem(item)));
  return round ? { round, blocked: null } : { round: null, blocked: 'Бэлэн гаргалтад энэ сонголт бүртгэгдээгүй байна.' };
}

/** Энэ сонголтыг захиалаад хүлээж байгаа бусад захиалга. */
export async function waitersFor(db: Tx, productId: string, selections: Record<string, string>, exceptOrderId?: string): Promise<Waiter[]> {
  const key = skuKeyOf(selections);
  const items = await db.orderItem.findMany({
    where: {
      productId, cancelledAt: null, round: { closeAt: { not: null } }, ...(exceptOrderId && { orderId: { not: exceptOrderId } }),
      order: { deletedAt: null, status: { notIn: ['CANCELLED', 'NEW', 'HANDED_OVER'] } },
    },
    include: { order: { include: { customer: { select: { name: true } } } } },
  });
  return items
    .filter((item) => accountedQtyOf(item) < item.qty && isOrdered(item.order) && skuKeyOf(selectionsFromItem(item)) === key)
    .sort((a, b) => a.order.createdAt.getTime() - b.order.createdAt.getTime() || a.id.localeCompare(b.id))
    .map((item) => ({ name: item.order.customer.name, code: item.order.code, orderedAt: item.order.createdAt.toISOString(), qty: item.qty - accountedQtyOf(item) }));
}

export type SwapPlan = {
  item: Item; round: SwapRound; selections: Record<string, string>; qty: number; movedArrived: number;
  dest: SwapRound | null; line: ReturnType<typeof snapshotOrderLines>[number]; facts: SwapFacts;
};

/** Бүх шалгалт. Юу ч бичихгүй. `assertSellable` — «Захиалга засах»-тай ижил дүрэм. */
export async function planSwap(tx: Tx, order: EditableOrder, input: SwapInput, out: ReadonlyMap<string, number>, assertSellable: (round: SwapRound) => void, stale: () => Error): Promise<SwapPlan> {
  const item = order.items.find((row) => row.id === input.itemId && !row.cancelledAt);
  if (!item) throw stale();
  const blocked = swapBlock(order, item, out);
  if (blocked) throw conflict(`"${item.nameSnapshot}": ${blocked}`, { code: 'SWAP_BLOCKED' });
  const { qty, reason, arrival } = input;
  if (qty > item.qty) throw badRequest(`Энэ мөрд ${item.qty} ширхэг байна.`);

  if (input.roundId) await holdRounds(tx, [input.roundId]);
  const round = await tx.productRound.findFirst({ where: { id: input.roundId ?? item.roundId, deletedAt: null, product: { deletedAt: null } }, include: SWAP_ROUND });
  if (!round) throw conflict('Сонгосон бараа олдсонгүй.');
  if (round.id !== item.roundId) assertSellable(round);
  const selections = pickSelections(round.product, { selections: input.selections });
  if (round.id === item.roundId && skuKeyOf(selections) === skuKeyOf(selectionsFromItem(item))) throw badRequest('Ижил сонголт байна. Өөр сонголт, эсвэл өөр бараа сонгоно уу.');

  const ready = round.closeAt === null;
  if (reason === 'WRONG' && arrival !== 'HERE') throw badRequest('Өөр өнгө ирсэн бол шинэ бараа нь ирсэн байна.');
  if (arrival === 'LATER' && ready) throw conflict('Бэлэн бараа дараагийн ачаагаар ирдэггүй. «Агуулахад байгаа» гэж сонгоно уу.');
  if (arrival === 'HERE' && !ready && !(round.batch && !round.batch.deletedAt && ['IN_TRANSIT', 'AT_WAREHOUSE', 'DONE'].includes(round.batch.stage))) {
    throw conflict(`"${round.product.name}" ачаанд гараагүй байна: ирсэн гэж бүртгэхгүй.`, { code: 'NOT_SHIPPED' });
  }

  // Мөрийн заримыг солиход эхлээд ирээгүй ширхгийг нь сольно: ирсэн нь хэрэглэгчид үлдэнэ.
  const movedArrived = isReady(item) ? qty : Math.max(0, qty - (item.qty - arrivedQtyOf(item)));
  const asksOld = reason === 'REQUEST' && movedArrived > 0;
  if (asksOld && !input.old) throw badRequest('Ирсэн байсан хуучин барааг яахаа сонгоно уу.', { code: 'OLD_CHOICE' });
  const old = asksOld ? input.old! : null;
  const place = old === 'READY' ? await readyPlace(tx, item) : null;
  if (place?.blocked) throw conflict(place.blocked, { code: 'NO_READY_ROUND' });

  const [line] = snapshotOrderLines([{ productId: round.id, qty, selections }], new Map([[round.id, round]]));
  const current = line!.unitPrice;
  if (current <= 0) throw conflict('Энэ сонголтод үнэ тохируулаагүй байна.');
  if (current !== item.unitPrice && !input.price) throw conflict('Үнэ нь өөр байна. Аль үнээр солихоо сонгоно уу.', { code: 'PRICE_CHOICE', original: item.unitPrice, current, qty });
  const price = current === item.unitPrice ? null : input.price!;
  return {
    item, round, selections, qty, movedArrived, dest: place?.round ?? null,
    line: { ...line!, unitPrice: price === 'ORIGINAL' ? item.unitPrice : current },
    facts: { reason, arrival, price, old, oldArrived: movedArrived, waiting: arrival === 'HERE' ? await waitersFor(tx, round.productId, selections, order.id) : [] },
  };
}

/** Гаргалтууд түгжигдсэн үед. Үлдэгдэл, мөрүүдийг бичнэ. */
export async function writeSwap(tx: Tx, order: EditableOrder, plan: SwapPlan, paid: boolean, { actor, now }: { actor: string; now: Date }): Promise<OrderItem> {
  const { item, round, selections, qty, movedArrived, dest, facts } = plan;
  const feeItem = (id: string) => tx.orderItem.findUniqueOrThrow({ where: { id }, include: FEE_INCLUDE }), worth = lineCargoWorth(await feeItem(item.id));
  const own = selectionsFromItem(item), hold = paid ? 'CONSUMED' : 'RESERVED';
  if (isReady(item)) {
    const source = await tx.productRound.findUniqueOrThrow({ where: { id: item.roundId }, include: SWAP_ROUND });
    // Нөөцөд байсан ширхгийг буцаахгүй бол зарлагадна: агуулахад байхгүй бараа зарагдахгүй.
    if (facts.old === 'READY') { if (item.stockHold !== 'RELEASED') await (item.stockHold === 'RESERVED' ? releaseReadyStock : restoreReadyStock)(tx, source, qty, own); }
    else if (item.stockHold === 'RESERVED') await commitReadyStock(tx, source, qty, own);
  } else if (dest) await restoreReadyStock(tx, dest, movedArrived, own);

  const here = facts.arrival === 'HERE', rest = item.qty - qty;
  const data = {
    ...plan.line,
    arriveFrom: round.closeAt === null || here ? null : (round.batch?.etaFrom ?? round.batch?.etaTo ?? null),
    arriveTo: round.closeAt === null || here ? null : (round.batch?.etaTo ?? round.batch?.etaFrom ?? null),
    arrivedQty: here ? qty : 0, arrivedAt: here ? now : null,
    // Ирсэн хэвээр бол хүргэлтдээ үлдэнэ. Дараа ирэх бол ирэхэд нь хэрэглэгч дахин сонгоно.
    fulfilment: here ? item.fulfilment : null, deliveryChosenAt: here ? item.deliveryChosenAt : null,
    stockHold: 'NONE', stockShortfall: false, cargoUnitFee: null, cargoPrepaid: 0, storageSettled: 0,
  };
  // Мөр бүрд авах арга сонгодоггүй байсан хуучин захиалга: үлдсэн нь хүргэлтээрээ, дараа ирэх нь дахин сонгогдоно.
  if (!here && order.fulfilment && order.items.every((row) => row.cancelledAt || row.fulfilment === null)) {
    await tx.orderItem.updateMany({ where: { orderId: order.id, cancelledAt: null, ...(rest === 0 && { id: { not: item.id } }) }, data: { fulfilment: order.fulfilment } });
  }
  // Солигдсон ширхгийн ирэлтийн хуваарилалт хуучин мөрөөс хасагдана.
  await releaseArrivals(tx, [{ orderItemId: item.id, qty: movedArrived }], { waiting: false, now });
  let row: OrderItem;
  if (rest === 0) row = await tx.orderItem.update({ where: { id: item.id }, data });
  else {
    const left = arrivedQtyOf(item) - movedArrived;
    await tx.orderItem.update({ where: { id: item.id }, data: { qty: rest, arrivedQty: Math.max(0, left), arrivedAt: left >= rest ? (item.arrivedAt ?? now) : null } });
    row = await tx.orderItem.create({ data: { ...data, orderId: order.id } });
  }
  if (here && round.closeAt !== null) {
    const { cargoFee, cargoFees } = await tx.productRound.findUniqueOrThrow({ where: { id: round.id }, include: { cargoFees: true } });
    await recordArrivals(tx, [{ roundId: round.id, selections, cargoFee: unitCargoFee({ cargoFee, cargoFees }, selections), allocations: [{ orderItemId: row.id, qty }] }], { actor, now, source: 'SWAP' });
  }
  // Дараа ирэх бол хуучин барааных нь төлчихсөн карго шинийнх нь ирэлтэд тооцогдоно.
  if (!here) {
    const moved = worth - (rest === 0 ? 0 : lineCargoWorth(await feeItem(item.id)));
    if (moved > 0) row = await tx.orderItem.update({ where: { id: row.id }, data: { cargoPrepaid: moved } });
  }
  if (round.closeAt === null) {
    await (paid ? consumeReadyStock : reserveReadyStock)(tx, round, qty, selections);
    await setItemHold(tx, row.id, hold);
  }
  return row;
}
