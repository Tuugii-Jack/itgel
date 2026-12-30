import { REAL_PAYMENT } from '../../lib/realPayment.js';
import type { Prisma } from '@prisma/client';
import { handedQtyOf, pickableQtyOf, type QtyItem } from '../../lib/itemQty.js';

/**
 * Хүргэлтийн ширхэг хоёр газар байна: бэлдэх (агуулахад) ба жолоочид өгсөн. Жолоочид өгсөн ширхгийг хүргэх эсвэл буцааж
 * авах хүртэл дэлгүүрээс олгохгүй, засахгүй, цуцлахгүй, ирсэн тооноос хасахгүй.
 */
type Db = Prisma.TransactionClient;

/** Жолоочид байгаа: хүргээгүй, буцаж ирээгүй. */
export const WITH_COURIER = { deliveredAt: null, returnedAt: null } satisfies Prisma.DeliveryTripWhereInput;

/** Мөр бүрийн жолоочид байгаа ширхэг. */
export async function qtyWithCourier(db: Pick<Db, 'deliveryTripItem'>, where: Prisma.OrderItemWhereInput): Promise<Map<string, number>> {
  const rows = await db.deliveryTripItem.groupBy({ by: ['orderItemId'], where: { orderItem: where, trip: WITH_COURIER }, _sum: { qty: true } });
  return new Map(rows.map((row) => [row.orderItemId, row._sum.qty ?? 0]));
}

export const WITH_COURIER_WORDS = 'жолоочид өгсөн байна. Буцаж ирсэн бол эхлээд «Хүргэлт» хэсэгт «Буцаж ирсэн» гэж тэмдэглэнэ үү.';

export type DeliveryLine = QtyItem & { id: string; fulfilment: string | null };

/** Бэлдэх ширхэг. Мөр бүрд авах арга сонгодоггүй байсан хуучин захиалга бүхэлдээ хүргэгдэнэ. */
export function toPrepare<T extends DeliveryLine>(order: { fulfilment: string | null; items: T[] }, out: Map<string, number>): { item: T; qty: number }[] {
  const legacy = order.fulfilment === 'DELIVERY' && order.items.every((item) => item.fulfilment === null);
  return order.items.flatMap((item) => {
    const qty = item.cancelledAt || !(legacy || item.fulfilment === 'DELIVERY') ? 0 : pickableQtyOf(item) - (out.get(item.id) ?? 0);
    return qty > 0 ? [{ item, qty }] : [];
  });
}

/**
 * Хүргэх хугацаа эхэлсэн цаг. Цаг нь бичигдээгүй өмнөх хүргэлт: хүргэлт үүссэн, эсвэл дахин товлогдсон өдрөөс. Сонгосноос
 * хойш төлсөн бол бүрэн төлсөн цагаас (`paidAt`).
 */
export function chosenAtOf(item: { deliveryChosenAt: Date | null }, delivery: { createdAt: Date; scheduledDay: Date }, paidAt?: Date): Date {
  const chosen = item.deliveryChosenAt ?? new Date(Math.max(delivery.createdAt.getTime(), delivery.scheduledDay.getTime()));
  return paidAt && paidAt > chosen ? paidAt : chosen;
}

/** Дэлгүүрт хамгийн сүүлд төлсөн цаг: үлдэгдэлгүй захиалгын бүрэн төлсөн цаг. Лизингийн дансны төлбөр хүргэлтийг барьдаггүй. */
export async function lastShopPayment(db: Pick<Db, 'payment'>, orderIds: string[]): Promise<Map<string, Date>> {
  const rows = await db.payment.groupBy({
    by: ['orderId'], _max: { createdAt: true },
    where: { orderId: { in: orderIds }, kind: 'PAYMENT', ...REAL_PAYMENT, OR: [{ payeeKind: 'SHOP' }, { payeeKind: null, order: { isLeasing: false } }] },
  });
  return new Map(rows.flatMap((row) => (row._max.createdAt ? [[row.orderId, row._max.createdAt] as const] : [])));
}

/**
 * Сонгосон цагийг мөр бүрд бичнэ. Бэлдэж байгаа барааны цаг хөдлөхгүй; бэлдэх зүйлгүй болсон мөрийнх арилж, дараа ирсэн
 * ширхэгт шинээр эхэлнэ. `reopened` — үлдсэн ширхэг нь сая ирсэн. Захиалгын түгжээн дотор дуудна.
 */
export async function stampChosen(tx: Db, orderId: string, now = new Date(), picked = true): Promise<void> {
  const [order, out] = await Promise.all([
    tx.order.findUniqueOrThrow({ where: { id: orderId }, select: { fulfilment: true, items: { where: { cancelledAt: null }, include: { _count: { select: { tripItems: true } } } } } }),
    qtyWithCourier(tx, { orderId }),
  ]);
  const waiting = new Set(toPrepare(order, out).map((row) => row.item.id));
  for (const item of order.items) {
    if (!waiting.has(item.id)) {
      if (item.deliveryChosenAt) await tx.orderItem.update({ where: { id: item.id }, data: { deliveryChosenAt: null } });
    } else if (!item.deliveryChosenAt && (picked || item._count.tripItems > 0 || handedQtyOf(item) > 0)) {
      await tx.orderItem.update({ where: { id: item.id }, data: { deliveryChosenAt: now } });
    }
  }
}

/** Хүргэх ёстой хэвээр байгаа. Үлдсэн ширхэг нь ирэх, дахин сонгоход `DELIVERED`-ээс өөрөө буцаж нээгдэнэ. */
export const OPEN_DELIVERY = { status: { not: 'DELIVERED' }, order: { deletedAt: null, status: { notIn: ['CANCELLED', 'HANDED_OVER'] } } } satisfies Prisma.DeliveryWhereInput;

/** Бэлдэх бараатай хүргэлтүүд. Бүх бараа нь жолоочид гарсан хүргэлт тоологдохгүй. */
export async function deliveriesToPrepare(db: Pick<Db, 'delivery' | 'deliveryTripItem'>): Promise<string[]> {
  const rows = await db.delivery.findMany({ where: OPEN_DELIVERY, select: { id: true, orderId: true, order: { select: { fulfilment: true, items: { where: { cancelledAt: null } } } } } });
  const out = await qtyWithCourier(db, { orderId: { in: rows.map((row) => row.orderId) } });
  return rows.filter((row) => toPrepare(row.order, out).length > 0).map((row) => row.id);
}
