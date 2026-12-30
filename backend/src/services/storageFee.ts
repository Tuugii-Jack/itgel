import type { Prisma, Setting } from '@prisma/client';
import { prisma } from '../prisma.js';
import { diffUbDays } from '../lib/date.js';
import { FEE_ITEM, moneyForFees, partsAfter, storedParts, type ArrivedPart, type FeeItem } from '../lib/arrivedParts.js';
import { remainingStoredQtyOf } from '../lib/itemQty.js';
import { getSettingsCached } from './settings.js';
import { recalcOrderTotals } from './money.js';
import { lockOrder, lockOrders } from '../lib/orderLock.js';
import { lockedTransaction } from '../lib/retryDeadlock.js';

type Tx = Prisma.TransactionClient;

export type StorageItemInput = FeeItem;

export type StorageFeeBreakdown = {
  /** Бодох ёстой нийт хураамж ₮. */
  fee: number;
  /** Төлбөртэй мөрийн-хоног (qty-тай). */
  billableItemDays: number;
  /**
   * Идэвхтэй (аваагүй) ирсэн барааны үнэгүй үлдсэн хоногийн хамгийн бага.
   * Бараа байхгүй эсвэл унтраалттай бол null.
   */
  freeDaysLeft: number | null;
  /** Үнэгүй хадгалалтын хоног (тохиргоо). */
  freeDays: number;
  /** Хоног бүрийн хураамж ₮. */
  feePerDay: number;
};

const STORAGE_PAGE = 200;

type OrderForStorage = {
  id: string;
  storageFee: number;
  status: string;
  items: StorageItemInput[];
};

/** Нэг хэсгийн хоногийн тооцоо. Ирсэн өдөргүй хэсгээс хураамж авахгүй. */
const daysOf = (part: ArrivedPart, freeDays: number, now: Date) => {
  const stored = Math.max(0, diffUbDays(now, part.arrivedAt!));
  return { free: Math.max(0, freeDays - stored), billable: Math.max(0, stored - freeDays) };
};

/**
 * Үнэгүй хоног ирэлтийн хэсэг бүрд өөрийн өдрөөс эхэлнэ; дууссаны дараа агуулахад үлдсэн ширхэг бүрд хоногт `feePerDay`.
 * Бүртгэлгүй хуучин ширхэг, бэлэн барааны өдөр нь мөр бүтэн ирсэн `arrivedAt`: хоосон бол хураамжгүй, өдөр зохиохгүй.
 * Хэсэгчилсэн олголт үнэгүй хугацааг дахин эхлүүлэхгүй: эхэлж ирсэн ширхэг эхэлж гарна.
 * Хүргэлтээр сонгосон мөр (`DELIVERY`) тооцогдохгүй. Олгосон ширхгийн хураамж энд орохгүй (`settledStorageOf`).
 */
export function computeStorageFee(
  items: StorageItemInput[],
  feePerDay: number,
  freeDays: number,
  now = new Date(),
): StorageFeeBreakdown {
  if (feePerDay <= 0) {
    return { fee: 0, billableItemDays: 0, freeDaysLeft: null, freeDays, feePerDay };
  }

  let billableItemDays = 0;
  let freeDaysLeft: number | null = null;

  for (const item of items) {
    if (item.fulfilment === 'DELIVERY') continue;
    for (const part of storedParts(item)) {
      if (!part.arrivedAt) continue;
      const { free, billable } = daysOf(part, freeDays, now);
      if (freeDaysLeft === null || free < freeDaysLeft) freeDaysLeft = free;
      billableItemDays += billable * part.qty;
    }
  }

  return { fee: billableItemDays * feePerDay, billableItemDays, freeDaysLeft, freeDays, feePerDay };
}

/** Аль хэдийн олгосон ширхгийн хураамж. */
const settledStorageOf = (items: readonly StorageItemInput[]): number => items.reduce((sum, item) => sum + (item.storageSettled ?? 0), 0);

/**
 * Дэлгүүрээс яг одоо олгож байгаа `qty` ширхгийн хураамж. Олгосны дараа эдгээр нь агуулахад байхгүй тул мөрд нь тогтооно: үгүй бол
 * дараагийн ирэлтийн хураамж өмнө төлсөнд нь шингэнэ. Бэлэн бараанд хамаарахгүй, хүргэлтээр гарсан нь хураамжгүй.
 */
export function leavingStorageFee(item: StorageItemInput, qty: number, settings: Pick<Setting, 'storageFeePerDay' | 'storageFreeDays'>, now: Date): number {
  if (settings.storageFeePerDay <= 0 || item.fulfilment === 'DELIVERY' || item.round?.closeAt === null) return 0;
  return partsAfter(storedParts(item), 0, qty).reduce((sum, part) => sum + (part.arrivedAt ? daysOf(part, settings.storageFreeDays, now).billable * part.qty : 0), 0) * settings.storageFeePerDay;
}

function deliveryChosen(items: StorageItemInput[]): boolean {
  return items.some(
    (item) =>
      item.fulfilment === 'DELIVERY' && !item.cancelledAt && remainingStoredQtyOf(item) > 0,
  );
}

function targetStorageFee(
  order: Pick<OrderForStorage, 'storageFee' | 'status' | 'items'>,
  breakdown: StorageFeeBreakdown,
): number {
  if (order.status === 'HANDED_OVER' || order.status === 'CANCELLED') {
    return order.storageFee;
  }
  const fee = settledStorageOf(order.items) + breakdown.fee;
  // Хүргэлтээр авна гэж сонгосон мөрийг агуулахад үлдээхгүй — хураамжийг бууруулна.
  if (deliveryChosen(order.items)) return fee;
  return Math.max(order.storageFee, fee);
}

/**
 * Ирэлтийг буцаасан, ирсэн тоог багасгасан захиалгууд: агуулахад байхгүй болсон ширхгийн хураамж үлдэхгүй. Төлчихсөн хураамж буурахгүй.
 * Дуудагч захиалгуудыг түгжсэн, дүнг дараа нь `recalcOrdersTotals`-оор бодно.
 */
export async function lowerStorageFees(tx: Tx, orderIds: string[], now: Date): Promise<void> {
  const settings = await getSettingsCached();
  const orders = await tx.order.findMany({
    where: { id: { in: orderIds }, storageFee: { gt: 0 }, status: { notIn: ['HANDED_OVER', 'CANCELLED'] } },
    select: { id: true, storageFee: true, isLeasing: true, subtotal: true, leasingFee: true, paidAmount: true, refundedAmount: true, shopPaidAmount: true, writtenOffAmount: true, items: { select: FEE_ITEM } },
  });
  for (const order of orders) {
    // Энэ бүртгэлээс өмнө олгосон ширхгийн хураамжийг салгаж мэдэх аргагүй: дүн нь хэвээр.
    if (order.items.some((item) => (item.handedOverQty > 0 || item.handedOverAt) && item.storageSettled === 0)) continue;
    const fee = settledStorageOf(order.items) + computeStorageFee(order.items, settings.storageFeePerDay, settings.storageFreeDays, now).fee;
    const target = Math.min(order.storageFee, Math.max(fee, moneyForFees(order)));
    if (target !== order.storageFee) await tx.order.update({ where: { id: order.id }, data: { storageFee: target } });
  }
}

/** Аль хэдийн ачаалсан захиалгаас задаргаа — нэмэлт DB query байхгүй. */
export function peekStorageFee(
  order: OrderForStorage,
  settings: Pick<Setting, 'storageFeePerDay' | 'storageFreeDays'>,
  now = new Date(),
): StorageFeeBreakdown {
  const breakdown = computeStorageFee(
    order.items,
    settings.storageFeePerDay,
    settings.storageFreeDays,
    now,
  );
  return { ...breakdown, fee: targetStorageFee(order, breakdown) };
}

/**
 * Олон захиалгыг нэг Setting + нэг findMany-аар sync.
 * Жагсаалт дээр N×sync хийхгүй — зөвхөн handover/cron/нэг захиалга.
 */
export async function syncOrdersStorageFees(
  orderIds: string[],
  now = new Date(),
  client: Tx | typeof prisma = prisma,
): Promise<number> {
  const ids = [...new Set(orderIds.filter(Boolean))];
  if (ids.length === 0) return 0;

  const settings = await getSettingsCached();
  if (settings.storageFeePerDay <= 0) return 0;

  if (client !== prisma) await lockOrders(client, ids);

  const orders = await client.order.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      storageFee: true,
      status: true,
      items: {
        select: FEE_ITEM,
      },
    },
  });

  let updated = 0;
  for (const order of orders) {
    const breakdown = computeStorageFee(
      order.items,
      settings.storageFeePerDay,
      settings.storageFreeDays,
      now,
    );
    const targetFee = targetStorageFee(order, breakdown);
    if (targetFee === order.storageFee) continue;

    if (client === prisma) {
      const fresh = await syncOrderStorageFee(order.id, now);
      if (fresh.fee !== order.storageFee) updated += 1;
      continue;
    }

    await client.order.update({
      where: { id: order.id },
      data: { storageFee: targetFee },
    });
    await recalcOrderTotals(client, order.id);
    updated += 1;
  }
  return updated;
}

/** Нэг захиалга — batch-ийн нимгэн wrapper. */
export async function syncOrderStorageFee(
  orderId: string,
  now = new Date(),
  client: Tx | typeof prisma = prisma,
): Promise<StorageFeeBreakdown> {
  if (client === prisma) {
    return lockedTransaction((tx) => syncOrderStorageFee(orderId, now, tx));
  }
  await lockOrder(client, orderId);
  const settings = await getSettingsCached();
  const order = await client.order.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      storageFee: true,
      status: true,
      items: {
        select: FEE_ITEM,
      },
    },
  });
  if (!order) {
    return {
      fee: 0,
      billableItemDays: 0,
      freeDaysLeft: null,
      freeDays: settings.storageFreeDays,
      feePerDay: settings.storageFeePerDay,
    };
  }

  const breakdown = peekStorageFee(order, settings, now);
  if (breakdown.fee !== order.storageFee) {
    await client.order.update({
      where: { id: orderId },
      data: { storageFee: breakdown.fee },
    });
    await recalcOrderTotals(client, orderId);
  }
  return breakdown;
}

/**
 * Cron — ирсэн, аваагүй бүх захиалгыг хуудаслан шалгаж, өөрчлөгдсөнийг л түгжээтэй шинэчилнэ.
 * Хураамж хоногоор бодогддог тул давтан ажиллахад нэмэгдэхгүй. Нэг захиалгын алдаа бусдыг зогсоохгүй.
 */
export async function syncAllStorageFees(now = new Date(), budgetMs = 40_000): Promise<number> {
  const settings = await getSettingsCached();
  if (settings.storageFeePerDay <= 0) return 0;

  const until = Date.now() + budgetMs;
  let updated = 0;
  let cursor: string | undefined;
  while (Date.now() < until) {
    const orders = await prisma.order.findMany({
      where: {
        deletedAt: null,
        status: { in: ['ARRIVED', 'IN_TRANSIT', 'IN_BATCH', 'CONFIRMED'] },
        items: { some: { arrivedQty: { gt: 0 }, cancelledAt: null } },
      },
      select: { id: true, code: true, storageFee: true, status: true, items: { select: FEE_ITEM } },
      orderBy: { id: 'asc' },
      take: STORAGE_PAGE,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    for (const order of orders) {
      const breakdown = computeStorageFee(order.items, settings.storageFeePerDay, settings.storageFreeDays, now);
      if (targetStorageFee(order, breakdown) === order.storageFee) continue;
      try {
        const fresh = await syncOrderStorageFee(order.id, now);
        if (fresh.fee !== order.storageFee) updated += 1;
      } catch (error) {
        console.error(`[cron] ${order.code} хураамж шинэчилж чадсангүй:`, error);
      }
    }
    if (orders.length < STORAGE_PAGE) return updated;
    cursor = orders.at(-1)!.id;
  }
  console.warn('[cron] агуулахын хураамж хугацаандаа дуусаагүй, маргааш үргэлжилнэ.');
  return updated;
}
