import type { Prisma, Setting } from '@prisma/client';
import { prisma } from '../prisma.js';
import { diffUbDays } from '../lib/date.js';
import { remainingStoredQtyOf } from '../lib/itemQty.js';
import { getSettingsCached } from './settings.js';
import { recalcOrderTotals } from './money.js';
import { lockOrder, lockOrders } from '../lib/orderLock.js';
import { lockedTransaction } from '../lib/retryDeadlock.js';

type Tx = Prisma.TransactionClient;

export type StorageItemInput = {
  arrivedAt: Date | null;
  handedOverAt: Date | null;
  cancelledAt: Date | null;
  qty: number;
  arrivedQty?: number | null;
  handedOverQty?: number | null;
  fulfilment?: 'PICKUP' | 'DELIVERY' | null;
};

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

const STORAGE_ITEM_SELECT = {
  arrivedAt: true,
  handedOverAt: true,
  cancelledAt: true,
  qty: true,
  arrivedQty: true,
  handedOverQty: true,
  fulfilment: true,
} as const;

type OrderForStorage = {
  id: string;
  storageFee: number;
  status: string;
  items: StorageItemInput[];
};

/**
 * Үнэгүй хоног тухайн захиалгын барааны мөр бүтэн ирсэн `arrivedAt`-аас эхэлнэ.
 * Хэсэгчлэн ирсэн (`arrivedAt` хоосон) мөрөнд хураамж нэмэхгүй.
 * Үнэгүй хоног дууссаны дараа олгоогүй үлдсэн ширхэгт одоогийн `feePerDay`.
 * Хэсэгчилсэн олголт үнэгүй хугацааг дахин эхлүүлэхгүй — цаг `arrivedAt` дээр үлдэнэ.
 * Хүргэлтээр сонгосон мөр (`DELIVERY`) тооцогдохгүй.
 * Давалгааны FIFO огноо зохиохгүй.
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

  let fee = 0;
  let billableItemDays = 0;
  let freeDaysLeft: number | null = null;

  for (const item of items) {
    if (!item.arrivedAt || item.cancelledAt) continue;
    if (item.fulfilment === 'DELIVERY') continue;
    const remaining = remainingStoredQtyOf(item);
    if (remaining <= 0) continue;
    const storedDays = Math.max(0, diffUbDays(now, item.arrivedAt));
    const freeLeft = Math.max(0, freeDays - storedDays);
    const billable = Math.max(0, storedDays - freeDays);
    if (freeDaysLeft === null || freeLeft < freeDaysLeft) freeDaysLeft = freeLeft;
    billableItemDays += billable * remaining;
    fee += billable * feePerDay * remaining;
  }

  return { fee, billableItemDays, freeDaysLeft, freeDays, feePerDay };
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
  // Хүргэлтээр авна гэж сонгосон мөрийг агуулахад үлдээхгүй — хураамжийг бууруулна.
  if (deliveryChosen(order.items)) return breakdown.fee;
  return Math.max(order.storageFee, breakdown.fee);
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
        select: STORAGE_ITEM_SELECT,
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
        select: STORAGE_ITEM_SELECT,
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
        items: { some: { arrivedAt: { not: null }, cancelledAt: null } },
      },
      select: { id: true, code: true, storageFee: true, status: true, items: { select: STORAGE_ITEM_SELECT } },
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
