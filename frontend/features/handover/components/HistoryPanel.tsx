"use client";

import { Printer } from "lucide-react";
import { DayCards, MonthPicker } from "@/components/admin/DayPick";
import { Panel } from "@/components/admin/shared";
import { Button, Empty, ErrorNote, Skeleton, Stale } from "@/components/ui";
import { customerNameLabel, dayLabel, money, phoneLabel, recentLabel } from "@/lib/format";
import { noonOf } from "@/lib/month";
import { selectionValues } from "@/lib/options";
import type { HandoverReceiptStore } from "@/lib/printing/handoverReceipt";
import { useToast } from "@/lib/toast";
import { useWide } from "@/lib/useWide";
import type { HandoverHistoryDay, HandoverHistoryRow } from "@/types";
import { useHandoverHistory } from "../hooks/useHandoverHistory";
import { printHistoryRow } from "../utils";

const taken = (row: HandoverHistoryRow) => [row.cash > 0 && `Бэлэн ${money(row.cash)}`, row.card > 0 && `Карт ${money(row.card)}`, row.bank > 0 && `Данс, QPay ${money(row.bank)}`].filter(Boolean).join(", ");
const goods = (row: HandoverHistoryRow) => row.items.map((item) => `${[item.name, selectionValues(item.selections, item.size, item.color)].filter(Boolean).join(" ")}, ${item.qty} ш`);
const pieces = (row: HandoverHistoryRow) => row.items.reduce((total, item) => total + item.qty, 0);

export function HistoryPanel({ store }: { store?: HandoverReceiptStore }) {
  const { monthKey, today, history, loading, error, load, day, setMonth, setDay } = useHandoverHistory();
  const sums = (entry: { cash: number; card: number; bank: number }) => ([["Бэлэн", entry.cash, "text-ok"], ["Карт", entry.card, "text-ink"], ["Данс, QPay", entry.bank, "text-ink"]] as const);
  return (
    <div className="flex flex-col gap-3.5 lg:gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <MonthPicker value={monthKey} today={today} onChange={setMonth} />
        {history && history.days.length > 0 && <span className="tnum text-[15px] text-ink-2">Сард {history.summary.customerCount} хүн, {history.summary.itemCount} бараа. {sums(history.summary).map(([label, value]) => `${label} ${money(value)}`).join(", ")}</span>}
      </div>
      {error && <ErrorNote onRetry={load}>{error}</ErrorNote>}
      <Stale busy={loading && history !== null}>
        {history === null ? !error && <div aria-hidden className="flex flex-col gap-3"><Skeleton className="h-[68px]" /><Skeleton className="h-[260px] rounded-[14px]" /></div>
          : history.days.length === 0 ? <Panel><Empty>Энэ сард хүлээлгэн өгсөн бараа алга.</Empty></Panel>
          : <div className="flex flex-col gap-3.5 lg:gap-5">
              <DayCards className="grid-cols-3 md:grid-cols-6" selected={day ? [day.date] : []} onPick={setDay} days={history.days.map((entry) => ({ date: entry.date, label: `${dayLabel(noonOf(entry.date))}, ${entry.customerCount} хүн`, title: entry.date === today ? "Өнөөдөр" : dayLabel(noonOf(entry.date)), note: `${entry.customerCount} хүн, ${entry.itemCount} ш` }))} />
              {day && <Day day={day} sums={sums(day)} store={store} today={today} />}
            </div>}
      </Stale>
    </div>
  );
}

function Day({ day, sums, store, today }: { day: HandoverHistoryDay; sums: readonly (readonly [string, number, string])[]; store?: HandoverReceiptStore; today: string }) {
  const toast = useToast();
  const wide = useWide();
  const print = (row: HandoverHistoryRow) => (
    <Button size="sm" variant="outline" disabled={row.items.length === 0} onClick={() => {
      try { printHistoryRow(row, store); } catch (e) { toast.error(e instanceof Error ? e.message : "Хэвлэж чадсангүй."); }
    }}><Printer className="size-[18px]" aria-hidden />Баримт хэвлэх</Button>
  );
  const who = (row: HandoverHistoryRow) => (
    <>
      <span className="block text-[16px] font-bold wrap-anywhere">{customerNameLabel(row.name)}</span>
      <span className="tnum block text-[15px] text-ink-2">{row.phone ? <a href={`tel:${row.phone}`} className="text-ink-2 no-underline hover:underline">{phoneLabel(row.phone)}</a> : "Утасгүй"}, {recentLabel(row.at).toLowerCase()}</span>
      {row.orderCodes.length > 0 && <span className="tnum block text-[14px] text-ink-2">{row.orderCodes.join(", ")}</span>}
    </>
  );
  const cell = "border-t border-line p-3 align-top";
  return (
    <>
      <Panel className="flex flex-wrap items-center justify-between gap-x-10 gap-y-3 px-4 py-4 lg:px-6">
        <h2 className="tnum m-0 text-[18px] font-bold text-secondary">{day.date === today ? "Өнөөдөр" : `${dayLabel(noonOf(day.date))}-нд`} өгсөн {day.customerCount} хүн, {day.itemCount} бараа</h2>
        <div className="flex flex-wrap gap-x-8 gap-y-2">{sums.map(([label, value, color]) => <div key={label}><div className="text-[15px] text-ink-2">{label}</div><div className={`tnum text-[20px] font-bold ${color}`}>{money(value)}</div></div>)}</div>
      </Panel>
      {wide ? (
        <Panel className="overflow-clip">
          <table className="w-full border-separate border-spacing-0 text-[15px] leading-[1.4]">
            <thead><tr className="bg-surface text-left text-[14px] text-ink-2">{["Хэрэглэгч", "Бараа", "Төлсөн", "Тоо"].map((name, i) => <th key={name} className={`p-3 font-semibold ${i === 0 ? "pl-5" : i === 3 ? "text-right" : ""}`}>{name}</th>)}<th className="pr-5"><span className="sr-only">Баримт</span></th></tr></thead>
            <tbody>{day.rows.map((row) => <tr key={`${row.customerId}-${row.at}`}><td className={`${cell} pl-5`}>{who(row)}</td><td className={`${cell} wrap-anywhere`}>{goods(row).map((text, i) => <div key={i}>{text}</div>)}</td><td className={`${cell} tnum`}>{taken(row) || <span className="text-ink-2">Урьдчилж</span>}</td><td className={`${cell} tnum text-right font-bold`}>{pieces(row)} ш</td><td className={`${cell} pr-5 text-right`}>{print(row)}</td></tr>)}</tbody>
          </table>
        </Panel>
      ) : (
        <ul className="m-0 grid list-none grid-cols-1 gap-2.5 p-0 md:grid-cols-2">{day.rows.map((row) => (
          <li key={`${row.customerId}-${row.at}`} className="flex flex-col rounded-[14px] border border-line bg-bg">
            <div className="min-w-0 flex-1 px-3.5 py-3">{who(row)}<div className="mt-2 text-[15px] leading-[1.45] wrap-anywhere">{goods(row).map((text, i) => <div key={i}>{text}</div>)}</div><div className="tnum mt-1 text-[15px] text-ink-2">{taken(row) || "Урьдчилж төлсөн"}</div></div>
            <div className="flex items-center justify-between gap-3 border-t border-line px-3.5 py-1.5"><strong className="tnum text-[18px]">{pieces(row)} ш</strong>{print(row)}</div>
          </li>
        ))}</ul>
      )}
      {(day.unknownRecords ?? []).length > 0 && <Panel title="Хуучин бүртгэл" className="overflow-clip"><ul className="m-0 list-none divide-y divide-line p-0">{day.unknownRecords!.map((row) => <li key={`${row.orderCode}-${row.at}`} className="tnum px-4 py-3 text-[15px] lg:px-6"><strong className="font-semibold">{customerNameLabel(row.name)}</strong>, {row.orderCode}. <span className="text-ink-2">{row.label}</span></li>)}</ul></Panel>}
    </>
  );
}
