import { useCallback } from "react";
import { useCart } from "@/lib/cart";
import { finishCheckoutOrder, forgetCheckoutOrder } from "@/lib/checkoutDraft";
import { useSession } from "@/lib/session";
import type { PublicOrder } from "@/types";
import { placementOf, type Placement } from "./orderState";

/**
 * Сагснаас үүссэн захиалга дууссан бол мартана. Төлөгдсөн бол түүнд орсон бараа, тоог л сагснаас хасна,
 * цуцлагдсан бол сагс хэвээр. Давтан дуудахад юу ч хийхгүй.
 * `keepForm` — сагсны хуудас: дэлгэц дээр бичээстэй байгаа тэмдэглэл, төлбөрийн хэлбэр дараагийн захиалгынх тул арилгахгүй.
 */
export function useSettleOrder({ keepForm = false } = {}): (order: PublicOrder) => Placement {
  const { me } = useSession();
  const { removeOrdered } = useCart();
  const customerId = me?.id;
  return useCallback((order) => {
    const placement = placementOf(order);
    if (!customerId || placement === "unpaid") return placement;
    if (placement !== "placed") forgetCheckoutOrder(customerId, order.code);
    else if ((keepForm ? forgetCheckoutOrder : finishCheckoutOrder)(customerId, order.code)) removeOrdered(order.code, order.items);
    return placement;
  }, [customerId, removeOrdered, keepForm]);
}
