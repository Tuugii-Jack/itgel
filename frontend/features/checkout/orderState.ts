import { leasingFeeHold } from "@/lib/leasing";
import { sameGoods } from "@/lib/cartParse";
import type { CartLine } from "@/lib/cart";
import type { CartOrder, PublicOrder } from "@/types";

export type Placement = "unpaid" | "placed" | "cancelled";

/** Захиалга төлбөрөө хүлээж байна уу, бүртгэгдсэн үү, цуцлагдсан уу. Лизингт шимтгэл орсноор бүртгэгдэнэ. */
export function placementOf(order: Pick<PublicOrder, "status" | "isLeasing" | "leasingFeePaid" | "nextPayKind" | "paidAmount" | "refundedAmount" | "subtotal">): Placement {
  if (order.status === "CANCELLED") return "cancelled";
  if (order.status !== "NEW") return "placed";
  if (order.isLeasing) return leasingFeeHold(order) ? "unpaid" : "placed";
  return order.paidAmount - order.refundedAmount >= order.subtotal ? "placed" : "unpaid";
}

/** Дууссан бэлэн бараа нь өөрийнх нь төлөөгүй захиалгад нөөцлөгдсөн үү. */
export const heldBy = (line: CartLine, orders: readonly CartOrder[]): boolean =>
  line.type === "ready" && orders.some((row) => row.items.some((item) => sameGoods(line, item)));

/** Одоо төлж болох захиалгууд. */
export const payable = (orders: readonly CartOrder[]): CartOrder[] => orders.filter((order) => !order.blocked && order.payAmount > 0);
