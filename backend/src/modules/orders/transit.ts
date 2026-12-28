import type { Order, Prisma } from '@prisma/client';
import { audit } from '../../lib/audit.js';
import { lockOrders } from '../../lib/orderLock.js';
import { isOnTheWay, TRANSIT_ROUND } from './state.js';

/**
 * Дотоод `IN_TRANSIT` нь тойргийн багцыг дагана: багцад орвол замд, гарвал буцаад «Захиалсан». Захиалга хаагдсан нь замд гарсан гэсэн үг биш.
 * Ирсэн, олгосон, цуцлагдсан, төлөөгүй захиалгыг хөндөхгүй.
 */
export async function syncTransit(tx: Prisma.TransactionClient, orderIds: readonly string[], options: { actor: string; reason: string; now?: Date }): Promise<number> {
  const ids = [...new Set(orderIds)], now = options.now ?? new Date();
  if (ids.length === 0) return 0;
  await lockOrders(tx, ids);
  const orders = await tx.order.findMany({
    where: { id: { in: ids }, deletedAt: null, status: { in: ['CONFIRMED', 'IN_BATCH', 'IN_TRANSIT'] } },
    include: { items: { select: { cancelledAt: true, round: TRANSIT_ROUND } } },
  });
  let moved = 0;
  for (const order of orders) {
    const status = order.items.some((item) => isOnTheWay(order, item)) ? 'IN_TRANSIT' : 'CONFIRMED';
    if (status === order.status) continue;
    await tx.order.update({ where: { id: order.id }, data: status === 'IN_TRANSIT' ? { status, inTransitAt: now, inBatchAt: order.inBatchAt ?? now } : { status, inTransitAt: null, inBatchAt: null } });
    await audit({
      actor: options.actor, action: status === 'IN_TRANSIT' ? 'STATUS_CHANGE' : 'STATUS_REVERT', entity: 'Order', entityId: order.id,
      before: { status: order.status }, after: { status, reason: options.reason },
    }, tx);
    moved += 1;
  }
  return moved;
}

/** Тойргийн багц солигдсоны дараа түүний бүх захиалга. */
export async function syncTransitOfRounds(tx: Prisma.TransactionClient, roundIds: string[], options: { actor: string; reason: string }): Promise<number> {
  const rows = await tx.orderItem.findMany({
    where: { roundId: { in: roundIds }, cancelledAt: null, order: { deletedAt: null, status: { in: ['CONFIRMED', 'IN_BATCH', 'IN_TRANSIT'] } } },
    select: { orderId: true }, distinct: ['orderId'],
  });
  return syncTransit(tx, rows.map((row) => row.orderId), options);
}

export const freshOrder = (tx: Prisma.TransactionClient, id: string): Promise<Order> => tx.order.findUniqueOrThrow({ where: { id } });
