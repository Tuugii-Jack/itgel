"use client";

import { useSyncExternalStore } from "react";

/** Хуудсанд хэдэн ч карт байсан нэг л тоолуур ажиллана. */
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;

function subscribe(listener: () => void) {
  listeners.add(listener);
  timer ??= setInterval(() => listeners.forEach((notify) => notify()), 1000);
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    clearInterval(timer);
    timer = undefined;
  };
}
/** Дараагийн секундийг хүлээлгүй: серверийн цаг дөнгөж мэдэгдсэн. */
export const tickClosing = () => listeners.forEach((notify) => notify());
const never = () => () => {};

/**
 * `read(closeAt)`-ийн хариу өөрчлөгдөхөд л дуудсан хэсэг дахин зурагдана: секунд тутам биш.
 * Серверийн HTML-д `server` гарна: кэшлэгдсэн хуудсанд үлдсэн хугацаа бичвэл хуучирна.
 */
export function useClosing<T extends string | boolean>(closeAt: string | null | undefined, read: (closeAt: string) => T, server: T): T {
  return useSyncExternalStore(closeAt ? subscribe : never, () => (closeAt ? read(closeAt) : server), () => server);
}
