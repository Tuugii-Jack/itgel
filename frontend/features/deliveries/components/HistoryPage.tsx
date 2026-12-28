"use client";

import { Printer } from "lucide-react";
import { DayCards, MonthPicker } from "@/components/admin/DayPick";
import { PageHead, Panel } from "@/components/admin/shared";
import { Button, Empty, ErrorNote, Skeleton, Stale, Tabs } from "@/components/ui";
import { dayLabel, fromCount } from "@/lib/format";
import { placeTitle } from "@/lib/locations";
import { noonOf } from "@/lib/month";
import { printDeliveries } from "@/lib/printing/printDeliveries";
import { updateWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import { useDeliveryHistory } from "../hooks/useDeliveryHistory";
import { groupByCourier } from "../utils";
import { DeliveryRows } from "./DeliveryRows";

/** Өдрөөр нь түүх: зөвхөн харах, хэвлэх. Хүргэгдээгүй нь гурван шатны жагсаалтад байгаа. */
export function HistoryPage() {
  const page = useDeliveryHistory();
  const { day, district, list, loading, error, fresh, groups, rows, visible } = page;
  const setDistrict = (next: string) => updateWorkspaceQuery({ district: next || null });
  return (
    <div>
      <PageHead title="Хүргэлтийн түүх" back={{ label: "Хүргэлт", onClick: () => updateWorkspaceQuery({ tab: null, days: null, month: null, district: null }) }} actions={<Button size="sm" variant="outline" disabled={!fresh || visible.length === 0} onClick={() => printDeliveries(visible, { day, ...(district && { district }) })}><Printer className="size-[18px]" aria-hidden />Өдрийг хэвлэх</Button>} />
      <History {...page} print={(own) => printDeliveries(own, { day })} />
      <div className="mt-3.5 lg:mt-5 lg:overflow-clip lg:rounded-[14px] lg:border lg:border-line lg:bg-bg">
        {(groups.length > 0 || district) && <Tabs label="Дүүрэг" className="max-lg:-mx-4 max-lg:mb-3.5 max-lg:px-4 lg:px-3" value={district} onChange={setDistrict} items={[{ id: "", label: "Бүгд", count: fresh ? rows.length : undefined }, ...groups.map((group) => ({ id: group.district, label: group.title, count: fresh ? group.rows.length : undefined })), ...(district && !groups.some((group) => group.district === district) ? [{ id: district, label: placeTitle(district), count: fresh ? 0 : undefined }] : [])]} />}
        {error && <div className="mb-3 lg:m-4"><ErrorNote onRetry={page.load}>{error}</ErrorNote></div>}
        <Stale busy={list !== null && !fresh && !error}>
          {list === null ? !error && (loading || page.historyLoading ? <div aria-hidden className="flex flex-col gap-3 lg:gap-0">{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-[230px] rounded-[14px] lg:m-3 lg:h-[52px]" />)}</div> : null)
            : visible.length === 0 ? <Empty>Энэ өдөр хүргэлт алга.</Empty>
            : <DeliveryRows rows={visible} />}
        </Stale>
      </div>
    </div>
  );
}

function History({ history, historyLoading, historyError, loadHistory, monthDays, monthKey, today, day, rows, fresh, print }: ReturnType<typeof useDeliveryHistory> & { print: (rows: ReturnType<typeof useDeliveryHistory>["rows"]) => void }) {
  const open = monthDays.get(day);
  const list = [...monthDays.values()];
  const byCourier = groupByCourier(rows);
  return (
    <div className="flex flex-col gap-3.5 lg:gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <MonthPicker value={monthKey} today={today} onChange={(next) => updateWorkspaceQuery({ month: next === today.slice(0, 7) ? null : next, days: null })} />
        {list.length > 0 && history && <span className="tnum text-[15px] text-ink-2">Сард {history.summary.total} хүргэлт, {history.summary.delivered} хүргэсэн, {history.summary.assigned} хуваарилсан, {history.summary.pending} хүлээгдэж буй</span>}
      </div>
      {historyError && <ErrorNote onRetry={loadHistory}>{historyError}</ErrorNote>}
      <Stale busy={historyLoading && history !== null}>
        {history === null ? !historyError && <Skeleton className="h-[68px]" /> : list.length === 0 ? !historyLoading && <Panel><Empty>Энэ сард хүргэлт байхгүй.</Empty></Panel>
          : <DayCards className="grid-cols-2 md:grid-cols-4 xl:grid-cols-6" selected={[day]} onPick={(date) => updateWorkspaceQuery({ days: date, district: null })} days={list.map((entry) => ({ date: entry.date, label: `${dayLabel(noonOf(entry.date))}, ${entry.total} хүргэлт`, title: entry.date === today ? "Өнөөдөр" : dayLabel(noonOf(entry.date)), note: <><span className="block">{fromCount(entry.total)} {entry.delivered} хүргэсэн</span><span className="block truncate text-[14px]">{entry.districts.map((place) => placeTitle(place.name)).join(", ")}</span></> }))} />}
      </Stale>
      {open && fresh && byCourier.length > 0 && (
        <Panel title={`${dayLabel(noonOf(day))}, хүргэгчээр`} aside={`${fromCount(open.total)} ${open.delivered} хүргэсэн`}>
          <ul className="m-0 list-none divide-y divide-line p-0">{byCourier.map(({ key, name, rows: own }) => (
            <li key={key} className="flex items-center justify-between gap-3 px-4 py-2 lg:px-6"><span className="tnum min-w-0 text-[15px] wrap-anywhere"><strong className="text-[16px]">{name}</strong> <span className="text-ink-2">{fromCount(own.length)} {own.filter((row) => row.status === "DELIVERED").length} хүргэсэн</span></span><Button size="sm" variant="outline" onClick={() => print(own)}><Printer className="size-[18px]" aria-hidden />Хэвлэх</Button></li>
          ))}</ul>
        </Panel>
      )}
    </div>
  );
}
