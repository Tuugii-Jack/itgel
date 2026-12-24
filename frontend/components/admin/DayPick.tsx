"use client";

import type { ReactNode } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { IconButton, Pressable } from "@/components/ui";
import { shiftMonth } from "@/lib/month";

/** Сар сонгох: утсанд системийн сонгогч нээгдэнэ, компьютерт өмнөх, дараах сар руу товчтой. */
export function MonthPicker({ value, today, onChange, disabled }: { value: string; today: string; onChange: (month: string) => void; disabled?: boolean }) {
  const thisYear = Number(today.slice(0, 4));
  const years = Array.from({ length: 6 }, (_, i) => thisYear + 1 - i);
  if (!years.includes(Number(value.slice(0, 4)))) years.push(Number(value.slice(0, 4)));
  return (
    <div className="flex items-center">
      <IconButton label="Өмнөх сар" className="max-lg:hidden!" disabled={disabled} onClick={() => onChange(shiftMonth(value, -1))}><ChevronLeft className="size-5" aria-hidden /></IconButton>
      <div className="relative">
        <CalendarDays className="pointer-events-none absolute top-1/2 left-3.5 size-[18px] -translate-y-1/2" aria-hidden />
        <select aria-label="Сар" value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)} className="press h-11 cursor-pointer appearance-none rounded-[10px] border border-[#d6d3d1] bg-bg pr-4 pl-10 text-[15px] font-semibold disabled:opacity-60">
          {years.map((year) => <optgroup key={year} label={`${year} он`}>{Array.from({ length: 12 }, (_, i) => <option key={i} value={`${year}-${String(i + 1).padStart(2, "0")}`}>{year} оны {i + 1}-р сар</option>)}</optgroup>)}
        </select>
      </div>
      <IconButton label="Дараах сар" className="max-lg:hidden!" disabled={disabled} onClick={() => onChange(shiftMonth(value, 1))}><ChevronRight className="size-5" aria-hidden /></IconButton>
    </div>
  );
}

export type DayCard = { date: string; /** Дэлгэц уншигчид, тестэд: «12-р сарын 23, 6 хүргэлт». */ label: string; title: ReactNode; note?: ReactNode };

/** Өдрийн карт. Сонгосон нь цэнхэр дэвсгэр, 2px хүрээтэй. */
export function DayCards({ days, selected, onPick, disabled, className = "", align = "center" }: { days: DayCard[]; selected: readonly string[]; onPick: (date: string) => void; disabled?: boolean; className?: string; align?: "center" | "left" }) {
  return (
    <div className={`grid gap-2 ${className}`}>
      {days.map((day) => {
        const on = selected.includes(day.date);
        return (
          <Pressable key={day.date} data-day={day.date} aria-label={day.label} aria-pressed={on} disabled={disabled} onClick={() => onPick(day.date)}
            className={`min-h-[68px] min-w-0 rounded-[12px] border-2 py-2 text-[15px] leading-[1.35] ${align === "left" ? "px-2.5 text-left lg:px-4" : "px-1.5 text-center"} ${on ? "border-secondary bg-primary-soft" : "border-line bg-bg hover:border-[#d6d3d1] active:bg-primary-soft"}`}>
            <span className="block font-semibold">{day.title}</span>
            {day.note && <span className="block text-ink-2">{day.note}</span>}
          </Pressable>
        );
      })}
    </div>
  );
}
