import { orderTitle, TITLE_ITEMS } from '../../lib/orderWords.js';
import { prisma } from '../../prisma.js';

/** Захиалгын гарчиг, id-аар: «Модон ор ба 1 бараа, 12-р сарын 28». Дотоод код админд ч харагдахгүй. Хэдэн ч захиалгад нэг асуулга. */
export async function orderTitles(ids: Iterable<string | null | undefined>): Promise<ReadonlyMap<string, string>> {
  const wanted = [...new Set([...ids].filter((id): id is string => Boolean(id)))];
  if (wanted.length === 0) return new Map();
  const orders = await prisma.order.findMany({ where: { id: { in: wanted } }, select: { id: true, createdAt: true, items: TITLE_ITEMS } });
  return new Map(orders.map((order) => [order.id, orderTitle(order)]));
}
