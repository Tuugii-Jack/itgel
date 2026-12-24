"use client";

import { useEffect, useRef } from "react";
import { DayCards, MonthPicker } from "@/components/admin/DayPick";
import { PageHead } from "@/components/admin/shared";
import { Stats } from "@/components/admin/Stats";
import { Empty, ErrorNote, Skeleton, Stale, Tabs } from "@/components/ui";
import { adminApi } from "@/lib/api";
import { dayLabel, money, num } from "@/lib/format";
import { noonOf, parseDays } from "@/lib/month";
import { useMonthQuery } from "@/lib/useMonthQuery";
import { updateWorkspaceQuery, useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import { useKeyed } from "../hooks/useKeyed";
import { ArchiveCustomerView, ArchiveProductView } from "./ArchiveDetail";
import { ArchiveOrders } from "./ArchiveOrders";
import { ArchiveSearchList } from "./ArchiveSearchList";

export type ArchiveTab = "" | "product" | "customer";

/**
 * Архив: ажлын дэлгэцүүдээс тусдаа, юу ч алдагдахгүй түүх. Ажлын жагсаалтууд устгасныг нуудаг бол энд эсрэгээр:
 * устгасан бараа, цуцалсан захиалга ч харагдана, зөвхөн тэмдэглэгдэнэ.
 */
export function ArchivePage() {
  const [tabRaw] = useWorkspaceQuery("tab");
  const [item] = useWorkspaceQuery("item");
  const tab: ArchiveTab = tabRaw === "product" || tabRaw === "customer" ? tabRaw : "";
  const month = useMonthQuery();
  const scroll = useRef(0);
  const opened = tab !== "" && item !== "";
  useEffect(() => { window.scrollTo(0, opened ? 0 : scroll.current); }, [opened]);
  const back = { label: "Архив", onClick: () => updateWorkspaceQuery({ item: null }) };
  if (opened) return tab === "product" ? <ArchiveProductView key={item} id={item} back={back} /> : <ArchiveCustomerView key={item} id={item} back={back} />;

  return (
    <div>
      <PageHead
        title="Архив"
        hint="Цуцлагдсан захиалга, устгасан бараа ч энд үлдэнэ."
        back={{ label: "Цэс", href: "/workspace/shop/menu", phone: true }}
        actions={tab === "" && <MonthPicker value={month.key} today={month.today} onChange={(next) => updateWorkspaceQuery({ month: next === month.today.slice(0, 7) ? null : next, day: null })} />}
      />
      <Tabs className="mb-3.5 max-lg:-mx-4 max-lg:px-4 lg:mb-5 lg:rounded-[14px] lg:border lg:bg-bg lg:px-3" label="Архив харах арга" value={tab} onChange={(next) => updateWorkspaceQuery({ tab: next || null, q: null, item: null })} items={[{ id: "", label: "Өдрөөр" }, { id: "product", label: "Бараагаар" }, { id: "customer", label: "Хэрэглэгчээр" }]} />
      {tab === "" ? <ByDay month={month.key} /> : <ArchiveSearchList key={tab} tab={tab} onOpen={(id) => { scroll.current = window.scrollY; updateWorkspaceQuery({ item: id }); }} />}
    </div>
  );
}

const fetchMonth = (key: string) => adminApi.archiveCalendar(Number(key.slice(0, 4)), Number(key.slice(5)));
const fetchDay = (key: string) => adminApi.archiveDay(key);

function ByDay({ month }: { month: string }) {
  const [dayRaw] = useWorkspaceQuery("day");
  const day = parseDays(dayRaw).find((date) => date.startsWith(month)) ?? null;
  const calendar = useKeyed(month, fetchMonth);
  const found = useKeyed(day, fetchDay);
  const cards = [...(calendar.data?.days ?? [])].sort((a, b) => b.date.localeCompare(a.date)).map((row) => {
    const name = dayLabel(noonOf(row.date));
    return {
      date: row.date,
      label: `${name}, ${row.orders} захиалга`,
      title: <><span className="block font-normal text-ink-2">{name}</span><span className="tnum block text-[18px] leading-[1.35] font-bold lg:text-[19px]">{num(row.orders)} захиалга</span></>,
      note: <span className="tnum text-ink">{money(row.revenue)}</span>,
    };
  });

  // Утсанд өдрүүд дэлгэц дүүрэн: сонгосон өдрийн захиалга доор нь далдлагдаж үлдэхгүй.
  const result = useRef<HTMLDivElement>(null);
  const byHand = useRef(false);
  useEffect(() => {
    if (byHand.current && day && result.current && result.current.getBoundingClientRect().top > window.innerHeight * 0.7) result.current.scrollIntoView({ block: "start" });
    byHand.current = false;
  }, [day]);

  return (
    <div className="flex flex-col gap-5 lg:gap-6">
      {calendar.error && <ErrorNote onRetry={calendar.retry}>{calendar.error}</ErrorNote>}
      {calendar.data ? (
        <Stale busy={!calendar.fresh && !calendar.error}>
          {cards.length === 0 ? <Empty>Энэ сард захиалга байхгүй.</Empty>
            : <DayCards align="left" className="grid-cols-[repeat(auto-fill,minmax(150px,1fr))] lg:grid-cols-5" days={cards} selected={day ? [day] : []} disabled={!calendar.fresh} onPick={(date) => { byHand.current = true; updateWorkspaceQuery({ day: date }); }} />}
        </Stale>
      ) : !calendar.error && <div aria-hidden className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2 lg:grid-cols-5">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-[92px] rounded-[12px]" />)}</div>}

      {day && (
        <div ref={result} className="scroll-mt-4 lg:scroll-mt-24">
          {found.error && <div className="mb-3.5"><ErrorNote onRetry={found.retry}>{found.error}</ErrorNote></div>}
          {found.data ? (
            <Stale busy={!found.fresh && !found.error} className={found.fresh ? "" : "pointer-events-none"}>
              <Stats label="Өдрийн нийлбэр" className="mb-3.5 lg:mb-5" items={[
                { label: "Захиалга", value: found.data.summary.orderCount, note: found.data.summary.cancelledCount > 0 ? `Цуцалсан, устгасан ${found.data.summary.cancelledCount}` : undefined },
                { label: "Хэрэглэгч", value: found.data.summary.customerCount },
                { label: "Нийт ширхэг", value: num(found.data.summary.qty) },
                { label: "Дүн", value: money(found.data.summary.revenue) },
              ]} />
              <ArchiveOrders title={`${dayLabel(noonOf(found.data.date))}-нд хийсэн захиалга`} orders={found.data.orders} />
            </Stale>
          ) : !found.error && <div aria-hidden className="flex flex-col gap-3.5"><Skeleton className="h-[148px] rounded-[14px] lg:h-[96px]" /><Skeleton className="h-[320px] rounded-[14px]" /></div>}
        </div>
      )}
    </div>
  );
}
