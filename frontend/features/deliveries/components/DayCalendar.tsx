"use client";

import { MonthPicker } from "@/components/admin/DayPick";
import { Button, ErrorNote, Pressable, Skeleton } from "@/components/ui";
import { updateWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import type { useDeliveries } from "../hooks/useDeliveries";
import { monthCells } from "../utils";

const WEEKDAYS = ["Да", "Мя", "Лх", "Пү", "Ба", "Бя", "Ня"];

/** Олон өдөр зэрэг сонгох. Хүргэлтгүй өдрийг сонгохгүй. */
export function DayCalendar({ monthKey, year, month, today, days, monthDays, historyLoading, historyError, loadHistory, setDays }: Pick<ReturnType<typeof useDeliveries>, "monthKey" | "year" | "month" | "today" | "days" | "monthDays" | "historyLoading" | "historyError" | "loadHistory" | "setDays">) {
  const all = [...monthDays.keys()].sort();
  const every = all.length > 0 && all.every((day) => days.includes(day));
  return (
    <section aria-label="Өдөр сонгох" className="rounded-[14px] border border-line bg-bg p-3.5 lg:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <MonthPicker value={monthKey} today={today} onChange={(next) => updateWorkspaceQuery({ month: next === today.slice(0, 7) ? null : next })} />
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="ghost" onClick={() => setDays([today])}>Өнөөдөр</Button>
          <Button size="sm" variant="outline" disabled={all.length === 0} onClick={() => setDays(every ? [today] : all)}>{every ? "Сонголтыг арилгах" : "Энэ сарын бүх хүргэлт"}</Button>
        </div>
      </div>
      {historyError ? <ErrorNote onRetry={loadHistory}>{historyError}</ErrorNote> : historyLoading && monthDays.size === 0 ? <Skeleton className="h-64" /> : (
        <div className="grid grid-cols-7 gap-1">
          {WEEKDAYS.map((name) => <div key={name} className="py-1 text-center text-[14px] text-ink-2">{name}</div>)}
          {monthCells(year, month).map((day, i) => {
            if (day === null) return <div key={`-${i}`} />;
            const date = `${monthKey}-${String(day).padStart(2, "0")}`;
            const stats = monthDays.get(date), on = days.includes(date);
            return (
              <Pressable key={date} data-date={date} aria-pressed={on} aria-label={`${month}-р сарын ${day} сонгох, ${stats?.total ?? 0} хүргэлт`} disabled={!stats && !on} onClick={() => setDays(on ? days.filter((entry) => entry !== date) : [...days, date].sort())}
                className={`min-h-[52px] rounded-[10px] border-2 p-1 text-center leading-tight ${on ? "border-secondary bg-primary-soft" : stats ? "border-line bg-bg active:bg-primary-soft" : "border-transparent text-ink-2"} ${date === today ? "underline underline-offset-4" : ""}`}>
                <span className="tnum block text-[16px] font-semibold">{day}</span>
                {stats && <span className="tnum block text-[14px] text-ink-2">{stats.total}</span>}
              </Pressable>
            );
          })}
        </div>
      )}
    </section>
  );
}
