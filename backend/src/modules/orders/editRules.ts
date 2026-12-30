/** Захиалга засаж болох эсэхийн дүрэм. Дэлгэц, сервер хоёр үүнийг л хэрэглэнэ. */
import { createHash } from 'node:crypto';
import type { Order, OrderItem } from '@prisma/client';
import { arrivedQtyOf, handedQtyOf } from '../../lib/itemQty.js';
import { skuKeyOf } from '../../lib/skuStock.js';
import { selectionsFromItem } from '../../services/readyStock.js';

type Line = OrderItem & { round: { closeAt: Date | null } };
export type EditableOrder = Order & { items: Line[] };

/** Мөр бүрийн жолоочид байгаа ширхэг. */
type Out = ReadonlyMap<string, number>;
const NONE: Out = new Map();

const live = (order: EditableOrder) => order.items.filter((item) => !item.cancelledAt);
export const isReady = (item: Line) => item.round.closeAt === null;

/** Захиалгыг бүхэлд нь засаж болохгүй шалтгаан. */
export function orderEditBlock(order: EditableOrder): string | null {
  if (order.isLeasing || order.payeeKind === 'LEASING') return 'Лизингийн захиалгыг засахгүй.';
  if (order.status === 'CANCELLED') return 'Цуцлагдсан захиалгыг засахгүй.';
  if (order.debtClosedAt) return 'Өр хаасан захиалгыг засахгүй.';
  if (order.status === 'HANDED_OVER') return 'Барааг нь олгосон захиалгыг засахгүй.';
  return null;
}

/** Нэг мөрийг засаж болохгүй шалтгаан: урьдчилсан бараа ирсэн, эсвэл бараа олгогдсон. */
export function lineEditBlock(item: Line, out: Out = NONE): string | null {
  if (item.cancelledAt) return 'Цуцлагдсан бараа.';
  if (out.has(item.id)) return 'Жолоочид өгсөн барааг засахгүй.';
  if (handedQtyOf(item) > 0) return 'Олгосон барааг засахгүй.';
  if (!isReady(item) && arrivedQtyOf(item) > 0) return 'Бараа ирсэн тул засахгүй.';
  return null;
}

/** «Солих»-д болохгүй шалтгаан: ирсэн бараанд болно, олгосон, жолоочид өгсөн, цуцалсан, лизингийнхэд болохгүй. */
export function swapBlock(order: EditableOrder, item: Line, out: Out = NONE): string | null {
  const blocked = orderEditBlock(order);
  if (blocked) return blocked.replace('засахгүй', 'солихгүй');
  if (order.status === 'NEW') return 'Баталгаажаагүй захиалга. «Захиалга засах»-аар солино уу.';
  if (item.cancelledAt) return 'Цуцлагдсан барааг солихгүй.';
  if (out.has(item.id)) return 'Жолоочид өгсөн барааг солихгүй.';
  if (handedQtyOf(item) > 0) return 'Олгосон барааг солихгүй.';
  return null;
}

/** Шинэ бараа нэмж болохгүй шалтгаан. */
export function addBlock(order: EditableOrder, out: Out = NONE): string | null {
  const items = live(order);
  if (items.some((item) => handedQtyOf(item) > 0 || out.has(item.id))) return 'Барааг нь олгож эхэлсэн захиалгад шинэ бараа нэмэхгүй. Шинэ захиалга үүсгэнэ үү.';
  if (items.some((item) => !isReady(item) && arrivedQtyOf(item) > 0)) return 'Бараа нь ирсэн захиалгад шинэ бараа нэмэхгүй. Шинэ захиалга үүсгэнэ үү.';
  return null;
}

/** Ажилтны харсан захиалга. Мөр, төлөв, мөнгө нь өөрчлөгдвөл энэ ч өөрчлөгдөнө. */
export function editVersion(order: EditableOrder, out: Out = NONE): string {
  const lines = live(order).sort((a, b) => (a.id < b.id ? -1 : 1))
    .map((item) => [item.id, item.roundId, skuKeyOf(selectionsFromItem(item)), item.qty, item.unitPrice, arrivedQtyOf(item), handedQtyOf(item), ...(out.has(item.id) ? [out.get(item.id)] : [])]);
  return createHash('sha256').update(JSON.stringify([order.status, order.paidAmount, order.refundedAmount, lines])).digest('hex').slice(0, 32);
}
