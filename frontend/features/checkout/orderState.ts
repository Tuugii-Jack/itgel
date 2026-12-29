import { sameGoods } from "@/lib/cartParse";
import type { CartLine } from "@/lib/cart";
import { leasingFeeHold } from "@/lib/leasing";
import { orderNames } from "@/lib/orderName";
import type { PublicOrder } from "@/types";

export type Placement = "unpaid" | "placed" | "cancelled";

/** Захиалга төлбөрөө хүлээж байна уу, бүртгэгдсэн үү, цуцлагдсан уу. Лизингт шимтгэл орсноор бүртгэгдэнэ. */
export function placementOf(order: Pick<PublicOrder, "status" | "isLeasing" | "leasingFeePaid" | "nextPayKind" | "paidAmount" | "refundedAmount" | "subtotal">): Placement {
  if (order.status === "CANCELLED") return "cancelled";
  if (order.status !== "NEW") return "placed";
  if (order.isLeasing) return leasingFeeHold(order) ? "unpaid" : "placed";
  return order.paidAmount - order.refundedAmount >= order.subtotal ? "placed" : "unpaid";
}

/** Сагс нь эдгээр захиалгатай яг ижил бараа, сонголт, тоотой юу. */
export function sameAsCart(lines: CartLine[], orders: PublicOrder[]): boolean {
  const items = orders.flatMap((order) => order.items.filter((item) => !item.cancelled));
  return items.length === lines.length && lines.every((line) => items.some((item) => item.qty === line.qty && sameGoods(line, item)));
}

/** Энэ бэлэн бараа аль төлөөгүй захиалгад нь нөөцлөгдсөн бэ: захиалгын нэр. */
export function heldBy(line: CartLine, orders: PublicOrder[]): string | null {
  if (line.type !== "ready") return null;
  const order = orders.find((row) => row.items.some((item) => !item.cancelled && sameGoods(line, item)));
  return order ? orderNames(orders).get(order.code)! : null;
}

/** Өгүүлбэр дунд: «Модон ор, 12-р сарын 20», «Аяга, 12-р сарын 21» */
export const namesOf = (orders: PublicOrder[]): string => [...orderNames(orders).values()].map((name) => `«${name}»`).join(", ");
