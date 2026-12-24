"use client";

import { useState } from "react";
import { CalendarDays, Clock, MoreHorizontal, Printer } from "lucide-react";
import { DayCards, MonthPicker } from "@/components/admin/DayPick";
import { SearchField } from "@/components/admin/SearchField";
import { DELIVERY_STATUS_LABEL, PageHead, Panel, Select } from "@/components/admin/shared";
import { Button, Empty, ErrorNote, IconButton, LinkButton, Notice, Pressable, Skeleton, Stale, Tabs } from "@/components/ui";
import { isFullAdmin } from "@/lib/admin-role";
import { useAdminSession } from "@/lib/admin-session";
import { dayLabel, fromCount, weekdayShort } from "@/lib/format";
import { placeTitle, placeZone } from "@/lib/locations";
import { dayAfter, noonOf } from "@/lib/month";
import { printDeliveries } from "@/lib/printing/printDeliveries";
import { useWide } from "@/lib/useWide";
import { updateWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import { useDeliveries } from "../hooks/useDeliveries";
import { courierNames, printable } from "../utils";
import { DayCalendar } from "./DayCalendar";
import { COURIERS, DeliveryRows } from "./DeliveryRows";

const FULL_WEEKDAY: Record<string, string> = { Да: "Даваа", Мя: "Мягмар", Лх: "Лхагва", Пү: "Пүрэв", Ба: "Баасан", Бя: "Бямба", Ня: "Ням" };

/** «6-аас 2 хүргэсэн». Олон бол хэсэг бүр хэд хэдэн хүргэлтийг төлөөлнө. */
function CountStrip({ done, total, stale }: { done: number; total: number; /** Өмнөх өдрийнх: шинэ тоо иртэл бүдэг. */ stale: boolean }) {
  const parts = Math.min(12, total);
  const filled = Math.floor((done / total) * parts);
  return (
    <div className={`mb-3.5 flex items-center gap-3 lg:hidden ${stale ? "opacity-60" : ""}`}>
      <div aria-hidden className="flex flex-1 gap-[3px]">{Array.from({ length: parts }, (_, i) => <span key={i} className={`h-3 flex-1 [clip-path:polygon(6px_0,100%_0,calc(100%-6px)_100%,0_100%)] ${i < filled ? "bg-ok" : "bg-line"}`} />)}</div>
      <span className="tnum text-[15px] font-bold text-secondary">{fromCount(total)} {done} хүргэсэн</span>
    </div>
  );
}

export function DeliveriesPage() {
  const { user } = useAdminSession();
  const canWrite = isFullAdmin(user?.role);
  const wide = useWide();
  const page = useDeliveries();
  const { past, today, days, status, zone, districts, q, history, monthDays, monthKey, list, loading, error, fresh, rows, base, groups, zones, visible } = page;
  const filtered = Boolean(status || zone || q || days.length > 1 || (days[0] && !past && days[0] !== today));
  const [tools, setTools] = useState(false);
  const [calendar, setCalendar] = useState(false);

  const day = days[0] ?? today;
  const done = rows.filter((row) => row.status === "DELIVERED").length;
  const when = days.length > 1 ? `${days.length} өдөр` : dayLabel(noonOf(day));
  const printRows = printable(visible);
  const printAll = () => printDeliveries(printRows, { ...(past ? { day } : { days }), ...(districts.length === 1 && { district: districts[0] }) });
  const canPrint = fresh && printRows.length > 0;
  const count = (own: typeof rows) => (!fresh ? undefined : wide || status === "DELIVERED" || past ? own.length : own.filter((row) => row.status !== "DELIVERED").length);
  const tab = districts.length === 0 ? "" : districts.length === 1 ? districts[0]! : null;
  const setDistricts = (next: string[]) => updateWorkspaceQuery({ district: next.join(",") || null });
  // Сонгосон өдөр нь эхний зургаад багтахгүй бол түүнийг тойруулж харуулна.
  const from = dayAfter(day >= dayAfter(today, -2) && day <= dayAfter(today, 3) ? today : day, -2);
  const strip = Array.from({ length: 6 }, (_, i) => dayAfter(from, i)).map((date) => {
    const stats = monthDays.get(date);
    const known = date.startsWith(monthKey) && history !== null;
    const note = !known ? undefined : !stats ? "Хүргэлтгүй" : date < today ? (stats.delivered < stats.total ? `${fromCount(stats.total)} ${stats.delivered} хүргэсэн` : `${stats.delivered} хүргэсэн`) : `${stats.total} хүргэлт`;
    return { date, label: `${dayLabel(noonOf(date))}${note ? `, ${note}` : ""}`, title: `${date === today ? "Өнөөдөр" : weekdayShort(noonOf(date))}, ${Number(date.slice(8))}`, note };
  });

  const filters = (
    <>
      <SearchField value={q} onChange={(value) => updateWorkspaceQuery({ q: value || null }, true)} placeholder="Код, нэр, утас, хаяг, хүргэх хүн" className="min-w-0 basis-full lg:flex-1 lg:basis-60" />
      <Select value={status} onChange={(value) => updateWorkspaceQuery({ status: value || null })} placeholder="Бүх төлөв" options={[{ value: "OPEN", label: "Хүргээгүй" }, ...(["PENDING", "ASSIGNED", "DELIVERED"] as const).map((value) => ({ value, label: DELIVERY_STATUS_LABEL[value] }))]} className="flex-1 max-lg:min-w-[45%]! lg:flex-none" />
      <Select value={zone} onChange={(value) => updateWorkspaceQuery({ zone: value || null, district: null })} placeholder="Хот, аймаг" options={(["city", "aimag"] as const).map((value) => ({ value, label: `${value === "city" ? "Хот" : "Аймаг"}${fresh && !zone ? ` ${base.filter((row) => placeZone(row.district) === value).length}` : ""}` }))} className="flex-1 max-lg:min-w-[45%]! lg:flex-none" />
      {(q || status || zone || districts.length > 0) && <Button size="sm" variant="ghost" onClick={() => updateWorkspaceQuery({ q: null, status: null, zone: null, district: null })}>Шүүлт цэвэрлэх</Button>}
    </>
  );
  const calendarButton = <Button size="sm" variant={calendar ? "primary" : "outline"} aria-expanded={calendar} onClick={() => setCalendar(!calendar)}><CalendarDays className="size-[18px]" aria-hidden />Өдөр сонгох</Button>;
  const historyButton = <Button size="sm" variant="outline" onClick={() => updateWorkspaceQuery({ tab: "history", days: null, month: null, district: null, q: null, status: null, zone: null })}><Clock className="size-[18px]" aria-hidden />Түүх</Button>;

  // Нэг дүүргийг сонгоод «Хэвлэх» дарвал зөвхөн тэр дүүрэг хэвлэгдэнэ.
  const placeTabs = (groups.length > 0 || districts.length > 0) && <Tabs label="Дүүрэг" className="max-lg:-mx-4 max-lg:mb-3.5 max-lg:px-4 lg:px-3" value={tab} onChange={(next) => setDistricts(next ? [next] : [])} items={[{ id: "", label: "Бүгд", count: count(base) }, ...groups.map((group) => ({ id: group.district, label: group.title, count: count(group.rows) })), ...districts.filter((name) => !groups.some((group) => group.district === name)).map((name) => ({ id: name, label: placeTitle(name), count: fresh ? 0 : undefined }))]} />;
  const listing = (
    <>
      {error && <div className="mb-3 lg:m-4"><ErrorNote onRetry={page.load}>{error}</ErrorNote></div>}
      <Stale busy={list !== null && !fresh && !error}>
        {list === null ? !error && (loading || page.historyLoading ? <div aria-hidden className="flex flex-col gap-3 lg:gap-0">{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-[230px] rounded-[14px] lg:m-3 lg:h-[52px]" />)}</div> : null)
          : visible.length === 0 ? <Empty>{past ? "Энэ өдөр хүргэлт алга." : "Сонгосон өдөр, шүүлтэд хүргэлт алга."}</Empty>
          : <DeliveryRows rows={visible} listKey={list.key} canWrite={canWrite} locked={!fresh} showDay={days.length > 1} drafts={page.drafts} failures={page.failures} onDraft={page.draft} onSave={page.save} />}
      </Stale>
    </>
  );

  return (
    <div>
      <datalist id={COURIERS}>{courierNames(history, rows).map((name) => <option key={name} value={name} />)}</datalist>
      {past ? (
        <>
          <PageHead title="Хүргэлтийн түүх" back={{ label: "Хүргэлт", onClick: () => updateWorkspaceQuery({ tab: null, days: null, month: null, district: null }) }} actions={<Button size="sm" variant="outline" disabled={!fresh || visible.length === 0} onClick={() => printDeliveries(visible, { day, ...(districts.length === 1 && { district: districts[0] }) })}><Printer className="size-[18px]" aria-hidden />Өдрийг хэвлэх</Button>} />
          <History {...page} day={day} print={(own, courier) => printDeliveries(own, { day, courier })} />
          <div className="mt-3.5 lg:mt-5 lg:overflow-clip lg:rounded-[14px] lg:border lg:border-line lg:bg-bg">{placeTabs}{listing}</div>
        </>
      ) : (
        <>
          <PageHead
            title="Хүргэлт"
            hint={<>
              <span className="tnum lg:hidden">{when}{days.length === 1 && `, ${FULL_WEEKDAY[weekdayShort(noonOf(day))]}`}</span>
              <span className="tnum max-lg:hidden">{when}. {fresh && (!status || status === "OPEN") ? `${rows.length} хүргэлтээс ${done} нь хүргэгдсэн.` : ""}</span>
            </>}
            actions={<>
              <span className="hidden gap-2 lg:flex">{calendarButton}{historyButton}</span>
              <Button size="sm" variant="outline" disabled={!canPrint} onClick={printAll}><Printer className="size-[18px]" aria-hidden />{wide ? "Хэвлэж өгөх" : "Хэвлэх"}</Button>
              <IconButton label="Бусад үйлдэл" aria-expanded={tools} onClick={() => setTools(!tools)} className={`border lg:hidden ${tools || filtered ? "border-secondary bg-primary-soft" : "border-[#d6d3d1] bg-bg"}`}><MoreHorizontal className="size-6" aria-hidden /></IconButton>
            </>}
          />
          {(wide || tools) && <DayCards className="mb-3.5 grid-cols-3 md:grid-cols-6 lg:mb-5" days={strip} selected={days} onPick={(date) => page.setDays([date])} />}
          {tools && !wide && <div className="mb-3.5 flex flex-wrap gap-2">{filters}{calendarButton}{historyButton}</div>}
          {calendar && (wide || tools) && <div className="mb-3.5 flex flex-col gap-3.5 lg:mb-5"><DayCalendar {...page} />{groups.length > 1 && <Districts zones={zones} districts={districts} onChange={setDistricts} />}</div>}
          {/* Ачаалж дуусахад доорх жагсаалт үсрэхгүйн тулд зай нь урьдчилж авагдана. */}
          {list === null && !error && <Skeleton className="mb-3.5 h-[22px] lg:hidden" />}
          {rows.length > 0 && !status && <CountStrip done={done} total={rows.length} stale={!fresh} />}
          <div className="lg:overflow-clip lg:rounded-[14px] lg:border lg:border-line lg:bg-bg">
            {list === null && !error && <Skeleton className="mb-3.5 h-11 lg:m-3 lg:h-7" />}
            {placeTabs}
            {wide && <div className="flex flex-wrap items-center gap-2.5 px-5 py-3">{filters}</div>}
            {listing}
          </div>
          {canWrite && <div className="mt-3.5 lg:mt-5"><Notice tone="brand">«Хүргэсэн» гэж дарахад захиалга хүлээлгэн өгсөн болно. Жагсаалтыг хэвлээд хүргэлтийн хүнд өгч болно.</Notice></div>}
        </>
      )}
    </div>
  );
}

/** Хэд хэдэн дүүргийг зэрэг сонгож нэг жагсаалтаар хэвлэнэ. */
function Districts({ zones, districts, onChange }: { zones: ReturnType<typeof useDeliveries>["zones"]; districts: string[]; onChange: (next: string[]) => void }) {
  const all = zones.flatMap((entry) => entry.groups).map((group) => group.district);
  return (
    <Panel className="p-3.5 lg:p-5">
      <div className="mb-2.5 flex items-center justify-between gap-3"><h2 className="m-0 text-[17px] font-bold text-secondary">Хэд хэдэн дүүрэг</h2><LinkButton className="text-[15px]" onClick={() => onChange(districts.length === all.length ? [] : all)}>{districts.length === all.length ? "Арилгах" : "Бүгдийг сонгох"}</LinkButton></div>
      {zones.map((entry) => (
        <div key={entry.zone} className="mb-3 last:mb-0">
          <div className="mb-1.5 text-[15px] text-ink-2">{entry.label}</div>
          <div className="flex flex-wrap gap-2">{entry.groups.map((group) => {
            const on = districts.includes(group.district);
            return <Pressable key={group.district} aria-pressed={on} onClick={() => onChange(on ? districts.filter((name) => name !== group.district) : [...districts, group.district])} className={`tnum min-h-11 rounded-full border-2 px-[15px] text-[15px] font-semibold ${on ? "border-secondary bg-primary-soft" : "border-line bg-bg active:bg-primary-soft"}`}>{group.title} {group.rows.length}</Pressable>;
          })}</div>
        </div>
      ))}
    </Panel>
  );
}

function History({ history, historyLoading, historyError, loadHistory, monthDays, monthKey, today, setDays, day, rows, fresh, print }: ReturnType<typeof useDeliveries> & { day: string; print: (rows: ReturnType<typeof useDeliveries>["rows"], courier?: string) => void }) {
  const open = monthDays.get(day);
  const list = [...monthDays.values()];
  const NONE = "Хуваарилаагүй";
  const byCourier = new Map<string, typeof rows>();
  for (const row of rows) byCourier.set(row.courierName?.trim() || NONE, [...(byCourier.get(row.courierName?.trim() || NONE) ?? []), row]);
  return (
    <div className="flex flex-col gap-3.5 lg:gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <MonthPicker value={monthKey} today={today} onChange={(next) => updateWorkspaceQuery({ month: next === today.slice(0, 7) ? null : next, days: null })} />
        {list.length > 0 && history && <span className="tnum text-[15px] text-ink-2">Сард {history.summary.total} хүргэлт, {history.summary.delivered} хүргэсэн, {history.summary.assigned} хуваарилсан, {history.summary.pending} хүлээгдэж буй</span>}
      </div>
      {historyError && <ErrorNote onRetry={loadHistory}>{historyError}</ErrorNote>}
      <Stale busy={historyLoading && history !== null}>
        {history === null ? !historyError && <Skeleton className="h-[68px]" /> : list.length === 0 ? !historyLoading && <Panel><Empty>Энэ сард хүргэлт байхгүй.</Empty></Panel>
          : <DayCards className="grid-cols-2 md:grid-cols-4 xl:grid-cols-6" selected={[day]} onPick={(date) => setDays([date])} days={list.map((entry) => ({ date: entry.date, label: `${dayLabel(noonOf(entry.date))}, ${entry.total} хүргэлт`, title: entry.date === today ? "Өнөөдөр" : dayLabel(noonOf(entry.date)), note: <><span className="block">{fromCount(entry.total)} {entry.delivered} хүргэсэн</span><span className="block truncate text-[14px]">{entry.districts.map((place) => placeTitle(place.name)).join(", ")}</span></> }))} />}
      </Stale>
      {open && fresh && byCourier.size > 0 && (
        <Panel title={`${dayLabel(noonOf(day))}, хүргэх хүнээр`} aside={`${fromCount(open.total)} ${open.delivered} хүргэсэн`}>
          <ul className="m-0 list-none divide-y divide-line p-0">{[...byCourier.entries()].sort((a, b) => a[0].localeCompare(b[0], "mn")).map(([name, own]) => (
            <li key={name} className="flex items-center justify-between gap-3 px-4 py-2 lg:px-6"><span className="tnum min-w-0 text-[15px] wrap-anywhere"><strong className="text-[16px]">{name}</strong> <span className="text-ink-2">{fromCount(own.length)} {own.filter((row) => row.status === "DELIVERED").length} хүргэсэн</span></span><Button size="sm" variant="outline" onClick={() => print(own, name === NONE ? undefined : name)}><Printer className="size-[18px]" aria-hidden />Хэвлэх</Button></li>
          ))}</ul>
        </Panel>
      )}
    </div>
  );
}
