import { sameGoods } from "@/lib/cartParse";
import type { CartLine } from "@/lib/cart";
import { leasingFeeHold } from "@/lib/leasing";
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

/** Энэ бэлэн бараа аль төлөөгүй захиалгад нь нөөцлөгдсөн бэ. */
export function heldBy(line: CartLine, orders: PublicOrder[]): string | null {
  if (line.type !== "ready") return null;
  return orders.find((order) => order.items.some((item) => !item.cancelled && sameGoods(line, item)))?.code ?? null;
}
