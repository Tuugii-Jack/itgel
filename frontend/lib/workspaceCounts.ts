import { useSyncExternalStore } from "react";

/**
 * Цэсний тоо: шалгах төлбөр, шинэ захиалга, олгох, хүргэлт. `dueToday` — лизингийн порталд өнөөдөр төлөх захиалга.
 * Үүний төлөө хүсэлт ХЭЗЭЭ Ч гаргахгүй: «Өнөөдрийн ажил», «Захиалга» хуудас өөрт нь ирсэн тоог энд үлдээнэ.
 * Мэдэгдээгүй, хуучирсан тоог харуулахгүй.
 */
export type CountKey = "alerts" | "newOrders" | "handover" | "deliveries" | "dueToday";
type Counts = Partial<Record<CountKey, number>>;

const KEEP_MS = 10 * 60_000;
const EMPTY: Counts = {};
const known = new Map<CountKey, { value: number; at: number }>();
const listeners = new Set<() => void>();
let snapshot: Counts = EMPTY;

function publish(now: number) {
  const next: Counts = {};
  for (const [key, { value, at }] of known) if (now - at < KEEP_MS) next[key] = value;
  const same = Object.keys(next).length === Object.keys(snapshot).length && Object.entries(next).every(([key, value]) => snapshot[key as CountKey] === value);
  if (same) return;
  snapshot = next;
  listeners.forEach((listener) => listener());
}

export function rememberCounts(counts: Counts, now = Date.now()): void {
  for (const [key, value] of Object.entries(counts) as [CountKey, number | undefined][]) if (value !== undefined) known.set(key, { value, at: now });
  publish(now);
}

/** Хуудас солигдох бүрд: хуучирсан тоог арилгана. */
export const refreshCounts = (now = Date.now()): void => publish(now);

/** Өөр хүн нэвтэрсэн. */
export function forgetCounts(): void {
  known.clear();
  publish(Date.now());
}

export const readCounts = (): Counts => snapshot;

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const useWorkspaceCounts = (): Counts => useSyncExternalStore(subscribe, readCounts, () => EMPTY);
