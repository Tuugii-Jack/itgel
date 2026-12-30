import { useSyncExternalStore } from "react";
import { useSession } from "./session";

/**
 * Ирсэн, аваагүй барааны тоо: доод цэс, толгой, «Ирсэн» нүд гурвуулаа эндээс уншина. Тоог сервер нэг SQL-ээр бодно: `/me`-ийн `arrivedCount`,
 * «Миний захиалга»-ын жагсаалт хоёулаа ижил. Сүүлд асуусных нь үлдэнэ: түрүүлж асуугаад хоцорсон хариу шинийг дарахгүй.
 */
let arrived = { ticket: 0, customerId: "", count: 0 };
let tickets = 0;
const listeners = new Set<() => void>();

/** Хүсэлт илгээхийн өмнө авна. */
export const arrivedTicket = (): number => ++tickets;

export function setArrivedCount(ticket: number, customerId: string, count: number) {
  if (ticket < arrived.ticket) return;
  arrived = { ticket, customerId, count };
  listeners.forEach((listener) => listener());
}
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const snapshot = () => arrived;

export function useArrivedCount(): number {
  const { me } = useSession();
  const now = useSyncExternalStore(subscribe, snapshot, snapshot);
  return me && now.customerId === me.id ? now.count : 0;
}

export const arrivedLabel = (count: number) => `${count} бараа ирсэн`;
