import { dayLabel, dayTimeLabel } from "@/lib/format";

/** Захиалгыг хүнд бараагаар нь нэрлэнэ: дотоод код дэлгэцэд гарахгүй. Серверийн тал: backend/src/lib/orderWords.ts. React-гүй, тестлэгдэнэ. */
type Named = { items: readonly { name: string; cancelled?: boolean }[] };
type Dated = Named & { createdAt: string };

/** «Модон ор», «Модон ор ба 1 бараа». Цуцалсан мөр орохгүй, бүгд цуцлагдсан бол орно. */
export function goodsLabel({ items }: Named): string {
  const live = items.filter((item) => !item.cancelled);
  const names = [...new Set((live.length > 0 ? live : items).map((item) => item.name.trim()).filter(Boolean))];
  return names.length > 1 ? `${names[0]} ба ${names.length - 1} бараа` : (names[0] ?? "Бараа");
}

/** «Модон ор ба 1 бараа, 12-р сарын 20» */
export const orderName = (order: Dated): string => `${goodsLabel(order)}, ${dayLabel(order.createdAt)}`;

/** Зэрэгцэж харагдах захиалгуудын нэр, кодоор. Бараа, өдөр нь ижил бол захиалсан цагаар нь ялгана. */
export function orderNames(orders: readonly (Dated & { code: string })[]): ReadonlyMap<string, string> {
  const count = new Map<string, number>();
  for (const order of orders) count.set(orderName(order), (count.get(orderName(order)) ?? 0) + 1);
  return new Map(orders.map((order) => [order.code, (count.get(orderName(order)) ?? 0) > 1 ? `${goodsLabel(order)}, ${dayTimeLabel(order.createdAt)}` : orderName(order)]));
}

/** Татах файлын нэр: «Модон-ор-ба-1-бараа-12-р-сарын-20». */
export const orderFile = (order: Dated): string => orderName(order).replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 60);
