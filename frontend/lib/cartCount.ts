import { useEffect, useSyncExternalStore } from "react";
import { useCart } from "./cart";
import { useSession } from "./session";

/** Төлөөгүй захиалгын ширхэг: серверт байдаг тул аль ч төхөөрөмжийн «Сагс» дээр тоо нь гарна. */
let unpaid = { customerId: "", count: 0 };
const listeners = new Set<() => void>();

export function setUnpaidCount(customerId: string, count: number) {
  if (unpaid.customerId === customerId && unpaid.count === count) return;
  unpaid = { customerId, count };
  listeners.forEach((listener) => listener());
}
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const snapshot = () => unpaid;

/** Хөтчийн сагс, төлөөгүй захиалга хоёрын нийт ширхэг. */
export function useCartCount(): number {
  const { count } = useCart();
  const { me } = useSession();
  const server = useSyncExternalStore(subscribe, snapshot, snapshot);
  useEffect(() => {
    if (me?.cartCount !== undefined) setUnpaidCount(me.id, me.cartCount);
  }, [me]);
  return count + (me && server.customerId === me.id ? server.count : 0);
}
