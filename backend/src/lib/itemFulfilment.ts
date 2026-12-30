import type { Fulfilment, OrderStatus, Prisma } from '@prisma/client';
import { byDistrict, readAreas } from '../modules/deliveries/couriers.js';
import { stampChosen } from '../modules/deliveries/withCourier.js';
import { audit } from './audit.js';
import { startOfUbDay } from './date.js';
import { pickableQtyOf } from './itemQty.js';

export type FulfilmentItem = {
  cancelledAt: Date | null;
  handedOverAt: Date | null;
  handedOverQty?: number | null;
  arrivedAt: Date | null;
  arrivedQty: number;
  qty?: number;
  fulfilment: Fulfilment | null;
};

/** Ирсэн, авгаагүй, авах арга сонгоогүй мөр. */
export function itemNeedsFulfilment(item: FulfilmentItem): boolean {
  if (item.cancelledAt || item.fulfilment) return false;
  const qty = item.qty ?? Math.max(item.arrivedQty, 1);
  return pickableQtyOf({ ...item, qty }) > 0;
}

export function orderCanChooseFulfilment(order: {
  status: OrderStatus;
  items: FulfilmentItem[];
}): boolean {
  if (order.status !== 'ARRIVED') return false;
  return order.items.some(itemNeedsFulfilment);
}

/** Дэлгүүрт биеэр өгөх боломжтой — хүргэлтээр сонгогдсоныг хасна. */
export function itemPickableAtStore(item: FulfilmentItem): boolean {
  if (item.cancelledAt || item.fulfilment === 'DELIVERY') return false;
  const qty = item.qty ?? Math.max(item.arrivedQty, 1);
  return pickableQtyOf({ ...item, qty }) > 0;
}

/** Одоо хүргэх бараатай юу. Мөр бүрд авах арга сонгодоггүй байсан хуучин захиалга бүхэлдээ хүргэгдэнэ. */
export function hasGoodsToDeliver(order: { fulfilment: Fulfilment | null; items: FulfilmentItem[] }): boolean {
  const legacy = order.fulfilment === 'DELIVERY' && order.items.every((item) => item.fulfilment === null);
  return order.items.some((item) =>
    !item.cancelledAt && (legacy || item.fulfilment === 'DELIVERY') &&
    pickableQtyOf({ ...item, qty: item.qty ?? Math.max(item.arrivedQty, 1) }) > 0);
}

/**
 * Захиалга нэг хүргэлтийн мөртэй. Хүргэсний дараа үлдсэн ширхэг нь ирвэл өнөөдрийн хүргэлт болж дахин гарна, дүүргийнхээ
 * одоогийн хүргэгчид шинээр оногдоно: өмнө нь хэн, хэзээ хүргэснийг үйлдлийн түүхэнд үлдээнэ;
 * ирэлтийг буцаагаад хүргэх юм үлдээгүй бол хүргэгдсэн төлөвтөө орно.
 */
export async function syncDeliveriesWithArrivals(tx: Prisma.TransactionClient, orderIds: string[]): Promise<void> {
  if (orderIds.length === 0) return;
  await readAreas(tx);
  const rows = await tx.delivery.findMany({
    where: { orderId: { in: orderIds }, order: { status: { not: 'CANCELLED' } } },
    select: {
      id: true, orderId: true, status: true, district: true, scheduledDay: true, courierName: true,
      order: { select: { fulfilment: true, items: { select: {
        cancelledAt: true, handedOverAt: true, handedOverQty: true, arrivedAt: true, arrivedQty: true, qty: true, fulfilment: true,
      } } } },
    },
  });
  const ids = (rowsToChange: typeof rows) => ({ id: { in: rowsToChange.map((row) => row.id) } });
  const reopen = rows.filter((row) => row.status === 'DELIVERED' && hasGoodsToDeliver(row.order));
  const settle = rows.filter((row) => row.status !== 'DELIVERED' && !hasGoodsToDeliver(row.order) && row.order.items.some((item) => item.handedOverQty > 0));
  for (const row of reopen) {
    const next = await byDistrict(tx, row.district);
    await tx.delivery.update({ where: { id: row.id }, data: { ...next, scheduledDay: startOfUbDay(new Date()) } });
    await audit({
      actor: 'system', action: 'REOPEN', entity: 'Delivery', entityId: row.id,
      before: { status: row.status, scheduledDay: row.scheduledDay, courierName: row.courierName }, after: { status: next.status, courierName: next.courierName },
    }, tx);
  }
  if (settle.length > 0) await tx.delivery.updateMany({ where: ids(settle), data: { status: 'DELIVERED' } });
  for (const row of rows) await stampChosen(tx, row.orderId, new Date(), reopen.includes(row));
}

/** Аль нэг мөр хүргэлт бол захиалга хүргэлтийн жагсаалтад үлдэнэ. */
export async function syncOrderFulfilment(
  tx: Prisma.TransactionClient,
  orderId: string,
): Promise<Fulfilment | null> {
  const items = await tx.orderItem.findMany({
    where: { orderId, cancelledAt: null },
    select: { fulfilment: true },
  });
  const methods = items.map((i) => i.fulfilment).filter((v): v is Fulfilment => v !== null);
  const fulfilment: Fulfilment | null = methods.includes('DELIVERY')
    ? 'DELIVERY'
    : methods.includes('PICKUP')
      ? 'PICKUP'
      : null;
  await tx.order.update({ where: { id: orderId }, data: { fulfilment } });
  if (fulfilment === 'DELIVERY') await stampChosen(tx, orderId);
  return fulfilment;
}
