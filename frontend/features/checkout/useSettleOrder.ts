import { useCallback } from "react";
import { useCart } from "@/lib/cart";
import { forgetCheckoutOrder } from "@/lib/checkoutDraft";
import { useSession } from "@/lib/session";
import type { PublicOrder } from "@/types";
import { placementOf, type Placement } from "./orderState";

/**
 * Сагснаас үүссэн захиалга дууссан бол мартана. Төлөгдсөн бол түүнд орсон бараа, тоог л сагснаас хасна,
 * цуцлагдсан бол сагс хэвээр. Давтан дуудахад юу ч хийхгүй.
 */
export function useSettleOrder(): (order: PublicOrder) => Placement {
  const { me } = useSession();
  const { removeOrdered } = useCart();
  const customerId = me?.id;
  return useCallback((order) => {
    const placement = placementOf(order);
    if (customerId && placement !== "unpaid" && forgetCheckoutOrder(customerId, order.code) && placement === "placed") removeOrdered(order.items);
    return placement;
  }, [customerId, removeOrdered]);
}
