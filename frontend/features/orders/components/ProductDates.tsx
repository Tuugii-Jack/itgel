"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { ErrorNote, LinkButton, Pressable, Skeleton } from "@/components/ui";
import { adminApi } from "@/lib/api";
import { deferEffect } from "@/lib/deferEffect";
import { updateWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import type { OrdersByProductDate, ProductTab } from "@/types";

export const DATE_LABEL: Record<ProductTab, string> = { open: "Хаагдах огноо", closed: "Хаагдсан огноо" };

/** Хаагдах он, сар, өдөр. Бэлэн бараа огноогүй тул огноо сонгоход харагдахгүй. */
export function ProductDates({ tab, year, month, days }: { tab: ProductTab; year: number | null; month: number | null; days: number[] }) {
  const [dates, setDates] = useState<{ tab: ProductTab; rows: OrdersByProductDate[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    setFailed(false);
    try {
      setDates({ tab, rows: await adminApi.productDates(tab) });
    } catch {
      setFailed(true);
    }
  }, [tab]);
  useEffect(() => deferEffect(() => { void load(); }), [load]);
  const rows = dates?.tab === tab ? dates.rows : null;
  const years = [...new Set((rows ?? []).map((date) => date.year))].sort((a, b) => b - a);
  const months = [...new Set((rows ?? []).filter((date) => date.year === year).map((date) => date.month))].sort((a, b) => a - b);
  const options = (rows ?? []).filter((date) => date.year === year && date.month === month).sort((a, b) => a.day - b.day);
  const every = options.length > 0 && options.every((date) => days.includes(date.day));
  const setDays = (next: number[]) => updateWorkspaceQuery({ days: next.length > 0 ? [...next].sort((a, b) => a - b).join(",") : null });
  const chip = (key: number, on: boolean, onClick: () => void, label: ReactNode) => <Pressable key={key} aria-pressed={on} onClick={onClick} className={`tnum min-h-11 rounded-full border px-[15px] text-[15px] font-semibold ${on ? "border-primary bg-primary text-secondary" : "border-[#d6d3d1] bg-bg active:bg-primary-soft"}`}>{label}</Pressable>;
  const group = (label: ReactNode, chips: ReactNode) => <div><div className="mb-1.5 flex items-center justify-between gap-2 text-[15px] text-ink-2">{label}</div><div className="flex flex-wrap gap-2">{chips}</div></div>;
  return (
    <section aria-label={DATE_LABEL[tab]} className="mb-2 flex flex-col gap-3 rounded-[14px] border border-line bg-bg p-3.5 lg:px-5 lg:py-4">
      {failed ? <ErrorNote onRetry={load}>Огнооны сонголт ачаалсангүй.</ErrorNote> : rows === null ? <Skeleton className="h-[74px]" /> : years.length === 0 ? <p className="m-0 text-[15px] text-ink-2">Огноотой бараа алга.</p> : <>
        {group("Он", years.map((value) => chip(value, year === value, () => updateWorkspaceQuery({ year: year === value ? null : String(value), month: null, days: null }), value)))}
        {months.length > 0 && group("Сар", months.map((value) => chip(value, month === value, () => updateWorkspaceQuery({ month: month === value ? null : String(value), days: null }), `${value}-р сар`)))}
        {options.length > 0 && group(<><span>Өдөр, хажууд нь барааны тоо</span><LinkButton onClick={() => setDays(every ? [] : options.map((date) => date.day))}>{every ? "Өдрүүдийг арилгах" : "Бүх өдрийг сонгох"}</LinkButton></>, options.map((date) => chip(date.day, days.includes(date.day), () => setDays(days.includes(date.day) ? days.filter((day) => day !== date.day) : [...days, date.day]), <>{date.day} <span className="font-normal">({date.count})</span></>)))}
      </>}
    </section>
  );
}
