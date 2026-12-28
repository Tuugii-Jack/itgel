import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { useCart } from "@/lib/cart";
import { setUnpaidCount } from "@/lib/cartCount";
import { checkoutOrderCodes, forgetCheckoutOrder, readCheckoutDraft } from "@/lib/checkoutDraft";
import { clearCheckoutIdempotencyKey, pendingCheckoutKey } from "@/lib/checkoutIdempotency";
import { deferEffect } from "@/lib/deferEffect";
import type { CartOrder } from "@/types";
import { placementOf } from "./orderState";

/**
 * Серверт байгаа төлөөгүй захиалгууд: сагсаас үүссэн ч, админ шивсэн ч, өөр төхөөрөмж дээр үүссэн ч ижил.
 * Захиалга үүсмэгц бараа нь хөтчийн сагснаас гарч энд шилждэг тул нэг бараа хоёр мөр болохгүй. Хариу нь тасарсан хүсэлтийн
 * захиалгыг түлхүүрээр нь олж, мөн адил хасна.
 */
export function useServerCart(customerId: string | undefined) {
  const { ready, removeOrdered } = useCart();
  const [loaded, setLoaded] = useState<{ customerId: string; orders: CartOrder[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const asked = useRef(0);

  const load = useCallback(async (): Promise<{ orders: CartOrder[]; found: boolean }> => {
    if (!customerId) return { orders: [], found: false };
    const request = ++asked.current, key = pendingCheckoutKey();
    try {
      const { orders, placed } = await api.myCart(key ?? undefined);
      for (const order of placed) removeOrdered(order.code, order.items);
      // Энэ хооронд шинэ хүсэлтийн түлхүүр үүссэн бол түүнийг устгахгүй.
      if (placed.length > 0 && pendingCheckoutKey() === key) clearCheckoutIdempotencyKey();
      // Өмнөх хувилбарт захиалсан бараа төлөгдөх хүртлээ хөтчийн сагсанд үлддэг байсан.
      for (const code of checkoutOrderCodes(readCheckoutDraft(customerId))) {
        const order = orders.find((row) => row.code === code) ?? (await api.order(code).catch(() => null));
        if (order && ("payAmount" in order || placementOf(order) === "placed")) removeOrdered(code, order.items);
        forgetCheckoutOrder(customerId, code);
      }
      if (request === asked.current) {
        setLoaded({ customerId, orders });
        setError(null);
        setUnpaidCount(customerId, orders.reduce((sum, order) => sum + order.items.reduce((pieces, item) => pieces + item.qty, 0), 0));
      }
      return { orders, found: placed.length > 0 };
    } catch (e) {
      if (request === asked.current) setError(e instanceof ApiError ? e.message : "Төлөөгүй барааг ачаалж чадсангүй.");
      throw e;
    }
  }, [customerId, removeOrdered]);

  useEffect(() => {
    if (!customerId || !ready) return;
    const reload = () => void load().catch(() => undefined);
    // Утсаараа төлөөд, өөр цонхноос буцаж ирэхэд төлөгдсөн бараа сагсанд үлдэхгүй.
    const back = () => { if (document.visibilityState === "visible") reload(); };
    const cancel = deferEffect(reload);
    document.addEventListener("visibilitychange", back);
    window.addEventListener("pageshow", back);
    return () => {
      cancel();
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("pageshow", back);
    };
  }, [customerId, ready, load]);

  const orders = loaded && loaded.customerId === customerId ? loaded.orders : null;
  return { orders, error, load };
}
