"use client";

import { Pressable } from "@/components/ui";

/** Нэмэх, хасах товчтой, шууд бичиж болох тоо, 0-ээс эхэлнэ: 40 ширхгийг 40 удаа дарахгүй. */
export function CountField({ label, value, max, onChange }: { label: string; value: number; max: number; onChange: (value: number) => void }) {
  const key = "grid size-11 shrink-0 place-items-center text-[22px] leading-none font-semibold text-secondary active:bg-primary-soft disabled:text-muted";
  return (
    <div role="group" aria-label={label} className="inline-flex shrink-0 items-center overflow-hidden rounded-[10px] border border-muted bg-bg">
      <Pressable aria-label="Хасах" disabled={value <= 0} onClick={() => onChange(value - 1)} className={key}>−</Pressable>
      <input aria-label={`${label} ширхэг`} inputMode="numeric" maxLength={6} value={value} onChange={(event) => onChange(Math.min(max, Number(event.target.value.replace(/\D/g, ""))))} onFocus={(event) => event.target.select()} className="tnum h-11 w-11 border-0 bg-transparent p-0 text-center text-[17px] font-bold outline-offset-[-3px]" />
      <Pressable aria-label="Нэмэх" disabled={value >= max} onClick={() => onChange(value + 1)} className={key}>+</Pressable>
    </div>
  );
}
