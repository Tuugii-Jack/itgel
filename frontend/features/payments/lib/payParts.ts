import { leasingFeeHold } from "@/lib/leasing";
import { shouldPollSuccess } from "@/lib/orderPolling";
import type { PublicOrder } from "@/types";

/** Ирсэн барааныхаа авах аргыг сонгосон: одоо төлөх нь карго, хураамж. */
export const isCollecting = (order: Pick<PublicOrder, "status" | "items">): boolean =>
  order.status === "ARRIVED" && order.items.some((item) => !item.cancelled && item.fulfilment && (item.pickableQty ?? 0) > 0);

/** Дэлгүүрийн дансанд төлөх дүн. */
export const shopDueOf = (order: Pick<PublicOrder, "shopDue" | "dueAmount">): number => order.shopDue ?? order.dueAmount;

/** Төлбөрийн хуудсанд энэ захиалгаас одоо аль дансанд төлөх вэ. Төлөх юмгүй бол null. Лизингийн захиалгын карго дэлгүүрийн дансанд. */
export function payPartOf(order: PublicOrder): "SHOP" | "LEASING" | null {
  if (order.isLeasing && !leasingFeeHold(order)) return isCollecting(order) && (order.shopDue ?? 0) > 0 ? "SHOP" : null;
  if (!shouldPollSuccess(order)) return null;
  return order.isLeasing || order.payeeKind === "LEASING" ? "LEASING" : "SHOP";
}

/**
 * Дэлгүүрийн дансных нь нэг QR-т, лизингийн дансных нь тус тусдаа. Ганц энгийн захиалга өмнөх шигээ өөрийн QR-аар;
 * лизингийн захиалгын карго ганцаараа ч нийтийн QR-аар: захиалгын өөрийнх нь QR лизингийн дансных.
 */
export function payGroups(orders: readonly PublicOrder[]): { combined: PublicOrder[]; single: PublicOrder[] } {
  const waiting = orders.filter((order) => payPartOf(order)), shop = waiting.filter((order) => payPartOf(order) === "SHOP");
  const combined = shop.length > 1 || shop.some((order) => order.isLeasing) ? shop : [];
  return { combined, single: waiting.filter((order) => !combined.includes(order)) };
}
