"use client";

import { useEffect, useRef } from "react";
import { serverNow, watchServerTime } from "./serverTime";
import { hasStarted, startsOn, startsText } from "./starting";
import { useClosing } from "./useClosing";

const isWaiting = (startAt: string): boolean => { const now = serverNow(); return now === null || !hasStarted(startAt, now); };
const label = (startAt: string): string => { const now = serverNow(); return now === null ? startsOn(startAt) : startsText(startAt, now); };

/** Захиалга нь хараахан эхлээгүй. Цаг нь болоход хуудсаа шинэчлэхгүйгээр `false` болно. */
export function useWaiting(startAt: string | null | undefined): boolean {
  useEffect(() => (startAt ? watchServerTime() : undefined), [startAt]);
  return useClosing(startAt, isWaiting, Boolean(startAt));
}

/** «Маргааш 10:00-д эхэлнэ». `useWaiting`-тэй хамт хэрэглэнэ: цагийг тэр асууна. */
export const useStartsText = (startAt: string): string => useClosing(startAt, label, startAt && startsOn(startAt));

/** Олон хүн яг нэг мөчид хүсэлт явуулахгүй. */
const SPREAD_MS = 2_500, SOONEST_MS = 300;
const AGAIN_MS = 10_000, TRIES = 4;

/** Цаг нь болоход нэг удаа ажиллана: кэшлэгдсэн хуудас түүнээс хойш нээгдсэн ч. Унавал хэд дахин оролдоно. */
export function useAtStart(startAt: string | null | undefined, run: (startAt: string) => Promise<unknown>): void {
  const due = !useWaiting(startAt) && startAt ? startAt : null;
  const latest = useRef(run);
  useEffect(() => { latest.current = run; });
  useEffect(() => {
    if (!due) return;
    let timer: ReturnType<typeof setTimeout>;
    let live = true;
    const go = (left: number) => latest.current(due).catch(() => { if (live && left > 0) timer = setTimeout(go, AGAIN_MS, left - 1); });
    timer = setTimeout(go, SOONEST_MS + Math.random() * SPREAD_MS, TRIES);
    return () => { live = false; clearTimeout(timer); };
  }, [due]);
}
