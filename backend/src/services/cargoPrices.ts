import type { Prisma } from '@prisma/client';
import { FEE_ITEM, arrivedParts, isReadyLine, lineCargo, moneyForFees, unitCargoFee, type FeeItem } from '../lib/arrivedParts.js';
import { conflict } from '../lib/errors.js';
import { handedQtyOf, waitingQtyOf } from '../lib/itemQty.js';
import { itemSelections } from '../lib/options.js';
import { lockOrders, lockRounds } from '../lib/orderLock.js';
import { skuKeyOf } from '../lib/skuStock.js';
import { recalcOrdersTotals } from './money.js';

type Tx = Prisma.TransactionClient;
type Selections = Record<string, string>;
export type CargoPriceEdit = {
  roundId: string;
  cargoFee: number;
  /** Хуудас нээхэд харагдаж байсан үнэ. Энэ хооронд өөрчлөгдсөн бол дарж бичихгүй. */
  seen?: number;
  variants?: { selections: Selections; cargoFee: number; seen?: number }[];
};
/** `changed` — нэхэж байсан карго нь өөрчлөгдсөн хүн, `kept` — каргогоо төлсөн, бараагаа авсан тул хуучнаараа үлдсэн хүн. `orderIds` — дүн нь хөдөлсөн захиалга. */
export type CargoPriceResult = { changed: number; kept: number; orderIds: string[] };

const ORDER = {
  id: true, customerId: true, status: true, isLeasing: true, subtotal: true, leasingFee: true, storageFee: true, cargoFee: true,
  paidAmount: true, refundedAmount: true, shopPaidAmount: true, writtenOffAmount: true,
  items: { where: { cancelledAt: null }, orderBy: { id: 'asc' }, select: { id: true, roundId: true, ...FEE_ITEM } },
} satisfies Prisma.OrderSelect;

/** Гаргалтуудын захиалгыг эхэлж, гаргалтыг дараа нь түгжинэ (`lib/orderLock.ts`-ийн дараалал): зэрэг ирэлт, төлбөр, олголттой зөрөхгүй. */
export async function lockRoundOrders(tx: Tx, roundIds: string[]): Promise<string[]> {
  const orders = await tx.order.findMany({ where: { items: { some: { roundId: { in: roundIds } } } }, select: { id: true } });
  await lockOrders(tx, orders.map((order) => order.id));
  await lockRounds(tx, roundIds);
  return orders.map((order) => order.id);
}

/**
 * Карго үнэ засна. Каргогоо төлөөгүй хүнд л үйлчилнэ: ширхэг бүрийг захиалгад нь орсон каргоны мөнгөөр эхэлж ирснээс нь тооцож, төлөгдсөн
 * (хагас төлөгдсөн ч), олгосон хэсгийнх нь үнэ хуучнаараа. Дараагийн ирэлт шинэ үнээр эхэлнэ. Гаргалт, захиалгууд түгжигдсэн байна (`lockRoundOrders`).
 */
export async function editCargoPrices(tx: Tx, edits: readonly CargoPriceEdit[], orderIds: string[]): Promise<CargoPriceResult> {
  const roundIds = edits.map((edit) => edit.roundId);
  const saved = new Map((await tx.productRound.findMany({ where: { id: { in: roundIds } }, select: { id: true, closeAt: true, cargoFee: true, cargoFees: true } })).map((round) => [round.id, round]));
  for (const edit of edits) {
    const lines = edit.variants?.length ? edit.variants : [{ selections: {}, seen: edit.seen }];
    if (lines.some((line) => line.seen !== undefined && line.seen !== unitCargoFee(saved.get(edit.roundId), line.selections))) {
      throw conflict('Карго үнийг энэ хооронд өөр хүн өөрчилсөн байна. Шинэ үнийг шалгаад дахин хадгална уу.', { code: 'CARGO_CHANGED' });
    }
  }

  // Хуучин үнээр одоогийн дүн: энэ бүртгэлээс өмнөх захиалгын каргонд ирээгүй ширхэг нь ч орсон байж болно.
  const moved = new Set(await recalcOrdersTotals(tx, orderIds));
  const orders = await tx.order.findMany({ where: { id: { in: orderIds }, status: { notIn: ['HANDED_OVER', 'CANCELLED'] } }, select: ORDER });
  const next = new Map(edits.map((edit) => [edit.roundId, {
    cargoFee: edit.cargoFee,
    cargoFees: [...new Map((edit.variants ?? []).filter((row) => skuKeyOf(row.selections)).map((row) => [skuKeyOf(row.selections), { skuKey: skuKeyOf(row.selections), selections: row.selections, cargoFee: row.cargoFee }])).values()],
  }]));

  const changed = new Set<string>(), kept = new Set<string>(), reprice = new Map<number, string[]>();
  const touched: string[] = [];
  for (const order of orders) {
    /** Каргонд орсон мөнгө: барааны үнэ, хураамжийн дараа үлдсэн нь. */
    const paid = Math.max(0, moneyForFees(order) - order.storageFee);
    let owed = 0;
    const parts = order.items.flatMap((item, line) => {
      if (isReadyLine(item)) return [{ item, line, qty: 0, cargoFee: 0, total: lineCargo(item).fee, arrivedAt: 0, allocationId: null, handed: true }];
      let gone = handedQtyOf(item);
      return arrivedParts(item).map((part) => {
        const handed = gone > 0;
        gone -= part.qty;
        return { item, line, qty: part.qty, cargoFee: part.cargoFee, total: part.qty * part.cargoFee, arrivedAt: part.arrivedAt?.getTime() ?? 0, allocationId: part.allocationId, handed };
      });
    }).sort((a, b) => Number(b.handed) - Number(a.handed) || a.arrivedAt - b.arrivedAt || a.line - b.line);
    for (const part of parts) {
      const settled = part.handed || (part.total > 0 && owed < paid);
      owed += part.total;
      const round = next.get(part.item.roundId);
      if (!round || part.qty === 0) continue;
      const price = unitCargoFee(round, itemSelections(part.item));
      if (price === part.cargoFee) continue;
      if (settled) {
        kept.add(order.customerId);
        // Бүртгэлгүй хуучин ширхэг гаргалтынхаа үнийг дагадаг: төлсөн үнийг нь мөрд нь тогтооно.
        if (!part.allocationId) await tx.orderItem.update({ where: { id: part.item.id }, data: { cargoUnitFee: part.cargoFee } });
        continue;
      }
      changed.add(order.customerId);
      touched.push(order.id);
      if (part.allocationId) reprice.set(price, [...(reprice.get(price) ?? []), part.allocationId]);
      else if (part.item.cargoUnitFee !== null) await tx.orderItem.update({ where: { id: part.item.id }, data: { cargoUnitFee: null } });
    }
    await keepPrepaid(tx, order.items.filter((item) => next.has(item.roundId)), paid > owed, (item) => unitCargoFee(next.get(item.roundId), itemSelections(item)));
  }
  for (const [cargoFee, ids] of reprice) await tx.arrivalAllocation.updateMany({ where: { id: { in: ids } }, data: { cargoFee } });
  for (const [roundId, round] of next) {
    await tx.productRound.update({ where: { id: roundId }, data: { cargoFee: round.cargoFee } });
    await tx.roundCargoFee.deleteMany({ where: { roundId } });
    if (round.cargoFees.length > 0) await tx.roundCargoFee.createMany({ data: round.cargoFees.map((row) => ({ roundId, ...row })) });
  }
  for (const id of await recalcOrdersTotals(tx, orderIds)) moved.add(id);
  return { changed: changed.size, kept: [...kept].filter((id) => !changed.has(id)).length, orderIds: [...new Set([...moved, ...touched])] };
}

/** Үнэ буурахад ирээгүй ширхэгт нь хуучин үнээр төлчихсөн мөнгө илүү төлөлт болж харагдахгүй: ирэхэд нь тооцогдоно. */
async function keepPrepaid<I extends FeeItem & { id: string }>(tx: Tx, items: I[], prepaid: boolean, unit: (item: I) => number): Promise<void> {
  if (!prepaid) return;
  for (const item of items) {
    const waiting = waitingQtyOf(item), { prepaidRoom } = lineCargo(item);
    if (waiting > 0 && prepaidRoom > Math.max(waiting * unit(item), item.cargoPrepaid ?? 0)) await tx.orderItem.update({ where: { id: item.id }, data: { cargoPrepaid: prepaidRoom } });
  }
}
