import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { useCart } from "@/lib/cart";
import { setUnpaidCount } from "@/lib/cartCount";
import { checkoutOrderCodes, forgetCheckoutOrder, readCheckoutDraft } from "@/lib/checkoutDraft";
import { clearCheckoutIdempotencyKey, pendingCheckoutKey } from "@/lib/checkoutIdempotency";
import { deferEffect } from "@/lib/deferEffect";
import type { CartOrder, SavedCartLine } from "@/types";
import { placementOf } from "./orderState";

const NONE: SavedCartLine[] = [];

/**
 * Серверт байгаа төлөөгүй захиалгууд: сагсаас үүссэн ч, админ шивсэн ч, өөр төхөөрөмж дээр үүссэн ч ижил.
 * Захиалга үүсмэгц бараа нь хөтчийн сагснаас гарч энд шилждэг тул нэг бараа хоёр мөр болохгүй. Хариу нь тасарсан хүсэлтийн
 * захиалгыг түлхүүрээр нь олж, мөн адил хасна. `saved` — цуцлагдсан захиалгаас сагсанд буцсан бараа.
 */
export function useServerCart(customerId: string | undefined) {
  const { ready, removeOrdered } = useCart();
  const [loaded, setLoaded] = useState<{ customerId: string; orders: CartOrder[]; saved: SavedCartLine[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const asked = useRef(0);
  /** Серверт хүрээгүй байж болох тоо. Нэг мөрд нэг хүсэлт явж, хурдан дарсны сүүлийнх нь үлдэнэ. */
  const edits = useRef(new Map<string, { qty: number; sent: boolean; at: number; running: Promise<boolean> | null }>());

  const load = useCallback(async (): Promise<{ orders: CartOrder[]; found: boolean }> => {
    if (!customerId) return { orders: [], found: false };
    const request = ++asked.current, key = pendingCheckoutKey();
    try {
      const { orders, lines = [], placed } = await api.myCart(key ?? undefined);
      // Энэ уншилтаас хойш өөрчилсөн тоог хуучин хариу дарахгүй.
      const saved = lines.flatMap((line) => {
        const edit = edits.current.get(line.id);
        return !edit || (edit.at < request && !edit.running) ? [line] : edit.qty > 0 ? [{ ...line, qty: edit.qty }] : [];
      });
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
        setLoaded({ customerId, orders, saved });
        setError(null);
        setUnpaidCount(customerId, orders.reduce((sum, order) => sum + order.items.reduce((pieces, item) => pieces + item.qty, 0), 0) + saved.reduce((sum, line) => sum + line.qty, 0));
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

  /** Дэлгэц шууд өөрчлөгдөнө. `false` — мөр нь алга болсон: өөр төхөөрөмж захиалсан, хассан. */
  const setSaved = useCallback((id: string, qty: number) => {
    setLoaded((now) => now && { ...now, saved: now.saved.flatMap((line) => (line.id !== id ? [line] : qty > 0 ? [{ ...line, qty }] : [])) });
    const edit = edits.current.get(id) ?? { qty, sent: true, at: 0, running: null };
    Object.assign(edit, { qty, sent: false, at: ++asked.current });
    edits.current.set(id, edit);
    edit.running ??= (async () => {
      let found = true;
      try {
        while (!edit.sent) {
          edit.sent = true;
          found = (await api.setCartLine(id, edit.qty)).changed || edit.qty === 0;
        }
        return found;
      } finally {
        edit.running = null;
      }
    })();
    return edit.running;
  }, []);
  /** Захиалахын өмнө: дэлгэц дээрх тоо серверт хүрсэн байна. */
  const settle = useCallback(() => Promise.all([...edits.current.values()].map((edit) => edit.running)), []);

  const mine = loaded && loaded.customerId === customerId ? loaded : null;
  return { orders: mine?.orders ?? null, saved: mine?.saved ?? NONE, error, load, setSaved, settle };
}
