import { SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import { SearchField } from "@/components/admin/SearchField";
import { Stats } from "@/components/admin/Stats";
import { Button, ErrorNote, Field, Input, Select, Skeleton, Stale } from "@/components/ui";
import { dayLabel, money, num } from "@/lib/format";
import { noonOf } from "@/lib/month";
import { downloadReportCsv } from "@/lib/reportCsv";
import { updateWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import { DISPLAY_STATUS_OPTIONS, type SettlementLine } from "./types";
import { RESULT_OPTIONS, type useSettlementLists } from "./useSettlements";

type Lists = ReturnType<typeof useSettlementLists>;
const set = (values: Record<string, string | null>) => updateWorkspaceQuery(values);

/** Тооцооны нийлбэр: нийт үлдэгдэл, сонгосон өдрийн үүссэн, төлсөн. `total`, `waiting` — үндсэн админ «авна», лизинг «төлнө». */
export function SettlementStats({ page, total, waiting }: { page: Lists; total: string; waiting: string }) {
  const { summary, day, today } = page;
  const numbers = summary.data;
  const on = day === today ? "Өнөөдөр" : `${dayLabel(noonOf(day))}-нд`;
  return (
    <>
      {summary.error && <ErrorNote onRetry={summary.reload}>{summary.error}</ErrorNote>}
      {numbers ? (
        <Stale busy={!summary.fresh && !summary.error}><Stats label="Тооцооны нийлбэр" items={[
          { label: total, value: money(numbers.totalUnpaidRemaining), tone: numbers.totalUnpaidRemaining > 0 ? "warn" : undefined },
          { label: `${on} үүссэн`, value: money(numbers.createdOnDayAmount), note: numbers.createdOnDayOrders > 0 ? `${numbers.createdOnDayOrders} захиалга` : undefined },
          { label: `${on} төлсөн`, value: money(numbers.paidOnDayAmount), note: [numbers.paidOnDayCount > 0 && `${numbers.paidOnDayCount} гүйлгээ`, numbers.paidUnknownCount && `${numbers.paidUnknownCount} нь огноогүй`].filter(Boolean).join(", ") || undefined },
          { label: waiting, value: money(numbers.pendingBankAmount), note: numbers.pendingQpayAmount ? `QPay ${money(numbers.pendingQpayAmount)}` : undefined },
        ]} /></Stale>
      ) : !summary.error && <Skeleton className="h-[170px] rounded-[14px] lg:h-[96px]" />}
    </>
  );
}

/** Хайлт, хариуцагч, төлөв, огноо. `noOwner` — хариуцагч сонгоогүй үеийн бичвэр. Өгөхгүй бол хариуцагчийн сонголт гарахгүй. */
export function SettlementFilters({ page, noOwner, dayText }: { page: Lists; noOwner?: string; dayText: string }) {
  const { today, tab, day, from, to, status, result, q, owner, operators } = page;
  const [filtering, setFiltering] = useState(Boolean(from || to || status || day !== today));
  return (
    <>
      <div className="flex flex-wrap items-end gap-2.5">
        {tab === "" && <SearchField value={q} onChange={(value) => updateWorkspaceQuery({ q: value || null }, true)} placeholder="Захиалга, хэрэглэгч, бараа" className={`min-w-0 flex-1 ${noOwner ? "basis-60" : "basis-44"}`} />}
        {noOwner && <div className="min-w-0 flex-1 basis-48 lg:max-w-[260px]"><Field label="Хариуцагч"><Select value={owner} onChange={(value) => set({ owner: value || null })}>
          <option value="">{noOwner}</option>
          {operators.data?.map((operator) => <option key={operator.id} value={operator.id}>{operator.name}{operator.isActive ? "" : ", идэвхгүй"}</option>)}
        </Select></Field></div>}
        {tab === "history" && <div className="min-w-0 flex-1 basis-40 lg:max-w-[200px]"><Field label="Төлөв"><Select value={result} onChange={(value) => set({ result: value || null })}>{RESULT_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</Select></Field></div>}
        <Button variant="outline" aria-expanded={filtering} className={`min-h-[52px]! ${from || to || (tab === "" && status) || day !== today ? "border-secondary!" : ""}`} onClick={() => setFiltering(!filtering)}><SlidersHorizontal className="size-5" aria-hidden /><span className={noOwner || tab !== "" ? "" : "max-sm:sr-only"}>{tab === "" ? "Огноо, төлөв" : "Огноо"}</span></Button>
      </div>
      {filtering && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label={dayText}><Input type="date" value={day} onChange={(value) => set({ day: value && value !== today ? value : null })} /></Field>
          {tab !== "pending" && <><Field label="Эхлэх"><Input type="date" value={from} onChange={(value) => set({ from: value || null })} /></Field><Field label="Дуусах"><Input type="date" value={to} onChange={(value) => set({ to: value || null })} /></Field></>}
          {tab === "" && <Field label="Төлөв"><Select value={status} onChange={(value) => set({ status: value || null })}>{DISPLAY_STATUS_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</Select></Field>}
        </div>
      )}
    </>
  );
}

/** Нээлттэй жагсаалтын шүүлт идэвхтэй эсэх. */
export const isFiltered = ({ tab, q, status, from, to, result }: Lists): boolean => (tab === "" ? Boolean(q || status || from || to) : tab === "history" && Boolean(result || from || to));
export const clearFilters = () => set({ q: null, status: null, from: null, to: null, result: null });

/** «12 мөр, үлдэгдэл 1,042,000₮, 50 нь харагдаж байна» */
export function countText({ tab, lines, history }: Lists): string {
  const list = tab === "" ? lines : history;
  if (!list.fresh) return list.error ? "" : "Уншиж байна…";
  if (tab !== "") return `${num(history.list!.totals.count)} төлөлт`;
  const { rows, totals } = lines.list!;
  return `${num(totals.count)} мөр, үлдэгдэл ${money(totals.remainingAmount)}${rows.length < totals.count ? `, ${num(rows.length)} нь харагдаж байна` : ""}`;
}

export const downloadLines = (rows: SettlementLine[]) => downloadReportCsv("itgel-settlements.csv", ["Захиалга", "Хэрэглэгч", "Бараа", "Ширхэг", "Нийт", "Орсон", "Үлдэгдэл", "Төлөв"], rows.map((line) => [line.orderCode, line.customerName, line.productName, line.qty, line.amount, line.paidAmount, line.remainingAmount, line.statusLabel]));

export const ListSkeleton = () => <div aria-hidden className="flex flex-col gap-2.5 lg:gap-0">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-[190px] rounded-[14px] lg:m-3 lg:h-[52px]" />)}</div>;

export function MoreRows({ children, loading, onClick }: { children: string; loading: boolean; onClick: () => Promise<void> }) {
  return <div className="flex justify-center pt-4 lg:border-t lg:border-line lg:py-4"><Button variant="outline" loading={loading} onClick={onClick}>{children}</Button></div>;
}
