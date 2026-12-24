"use client";

import { CalendarDays, Download, ListFilter } from "lucide-react";
import { useState } from "react";
import { PageHead } from "@/components/admin/shared";
import { SearchField } from "@/components/admin/SearchField";
import { ProductImage } from "@/components/ProductImage";
import { Button, Empty, ErrorNote, Skeleton, Stale, Tabs } from "@/components/ui";
import { money, num } from "@/lib/format";
import { downloadReportCsv } from "@/lib/reportCsv";
import { useWide } from "@/lib/useWide";
import { updateWorkspaceQuery, useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import type { RevenueReport } from "@/types";
import { MAX_PRODUCTS, useReport, type Period, type ReportRow } from "../hooks/useReport";
import { SalesChart } from "./SalesChart";

const PERIODS: { value: Period; label: string }[] = [{ value: "3m", label: "Сүүлийн 3 сар" }, { value: "6m", label: "Сүүлийн 6 сар" }, { value: "1y", label: "Сүүлийн 1 жил" }];
type View = "" | "sold" | "returned";
const idsOf = (raw: string) => [...new Set(raw.split(",").filter(Boolean))].sort().slice(0, MAX_PRODUCTS);
const active = (row: ReportRow) => row.soldQty > 0 || row.returnedQty > 0;

export function ReportsPage() {
  const [periodRaw] = useWorkspaceQuery("period");
  const [viewRaw] = useWorkspaceQuery("view");
  const [q] = useWorkspaceQuery("q", "", true);
  const [picked] = useWorkspaceQuery("products");
  const period: Period = PERIODS.find((entry) => entry.value === periodRaw)?.value ?? "6m";
  const view: View = viewRaw === "sold" || viewRaw === "returned" ? viewRaw : "";
  const ids = idsOf(picked);
  const selected: ReadonlySet<string> = new Set(ids);
  const { catalog, rowsFresh, rowsError, retryRows, revenue, revenueFresh, revenueError, retryRevenue } = useReport(period, ids.join(","));
  const [filtering, setFiltering] = useState(false);

  const needle = q.trim().toLowerCase();
  const matches = (row: ReportRow) => !needle || row.name.toLowerCase().includes(needle) || (row.category ?? "").toLowerCase().includes(needle);
  const rows = (catalog ?? []).filter((row) => (selected.size === 0 || selected.has(row.productId)) && matches(row)
    && (view === "sold" ? row.soldQty > 0 : view === "returned" ? row.returnedQty > 0 : selected.size > 0 || active(row)));
  const filters = [selected.size > 0 && `${selected.size} бараа сонгосон`, view === "sold" ? "зөвхөн зарагдсан" : view === "returned" && "зөвхөн буцаалттай", needle && `«${q.trim()}» хайсан`].filter(Boolean).join(", ");

  const csv = () => downloadReportCsv(`itgel-report-${period}.csv`,
    ["Бараа", "Ангилал", "Зарсан ширхэг", "Борлуулалт", "Буцаасан ширхэг", "Буцаалтын дүн", "Цэвэр ширхэг", "Цэвэр дүн"],
    rows.map((row) => [row.name, row.category, row.soldQty, row.soldAmount, row.returnedQty, row.returnedAmount, row.netQty, row.netAmount]));

  return (
    <div>
      <PageHead
        title="Тайлан"
        hint="Зөвхөн зарсан үнэ. Өртөг, карго ороогүй."
        back={{ label: "Цэс", href: "/workspace/shop/menu", phone: true }}
        actions={<>
          <span className="relative">
            <CalendarDays className="pointer-events-none absolute top-1/2 left-3.5 size-[18px] -translate-y-1/2" aria-hidden />
            <select aria-label="Хугацаа" value={period} onChange={(event) => updateWorkspaceQuery({ period: event.target.value === "6m" ? null : event.target.value })} className="press h-11 cursor-pointer appearance-none rounded-[10px] border border-[#d6d3d1] bg-bg pr-4 pl-10 text-[15px] font-semibold">
              {PERIODS.map((entry) => <option key={entry.value} value={entry.value}>{entry.label}</option>)}
            </select>
          </span>
          <Button size="sm" variant="outline" aria-expanded={filtering} className={filters ? "border-secondary!" : ""} onClick={() => setFiltering(!filtering)}><ListFilter className="size-[18px]" aria-hidden />Бараагаар шүүх</Button>
          <Button size="sm" variant="outline" disabled={!rowsFresh || rows.length === 0} onClick={csv}><Download className="size-[18px]" aria-hidden />CSV татах</Button>
        </>}
      />

      {filtering && catalog && <ProductFilter catalog={catalog} selected={selected} view={view} q={q} matches={matches} />}
      {filters && (
        <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2 text-[15px] text-ink-2 lg:mb-5">
          <span className="min-w-0 wrap-anywhere">Шүүлт: {filters}</span>
          <Button size="sm" variant="ghost" onClick={() => updateWorkspaceQuery({ products: null, view: null, q: null })}>Шүүлт цэвэрлэх</Button>
        </div>
      )}

      <div className="flex flex-col gap-3.5 lg:gap-5">
        {revenueError && <ErrorNote onRetry={retryRevenue}>{revenueError}</ErrorNote>}
        {revenue ? (
          <Stale busy={!revenueFresh && !revenueError}><div className="flex flex-col gap-3.5 lg:gap-5"><Totals totals={revenue.totals} /><SalesChart key={revenue.period} series={revenue.series} /></div></Stale>
        ) : !revenueError && <><Skeleton className="h-[188px] rounded-[14px] lg:h-[116px]" /><Skeleton className="h-[430px] rounded-[14px] lg:h-[410px]" /></>}

        {rowsError && <ErrorNote onRetry={retryRows}>{rowsError}</ErrorNote>}
        {catalog ? <Stale busy={!rowsFresh && !rowsError}><Products title={view === "returned" ? "Буцаалттай бараа" : "Их зарагдсан бараа"} rows={rows} empty={filters ? "Шүүлтэд тохирох бараа алга." : "Энэ хугацаанд зарсан, буцаасан бараа алга."} /></Stale>
          : !rowsError && <Skeleton className="h-[480px] rounded-[14px]" />}
      </div>
    </div>
  );
}

function Totals({ totals }: { totals: RevenueReport["totals"] }) {
  const facts = [[`Зарсан, ${num(totals.soldQty)} ш`, money(totals.sold)], [`Буцаалт, ${num(totals.returnedQty)} ш`, money(totals.returned)], ["Захиалга", num(totals.orders)]];
  return (
    <section aria-label="Нийлбэр" className="flex flex-col gap-3 rounded-[14px] border border-line bg-bg p-4 lg:flex-row lg:flex-wrap lg:gap-x-14 lg:gap-y-3.5 lg:px-6 lg:py-[22px]">
      <div className="min-w-0">
        <div className="text-[15px] text-ink-2">Цэвэр борлуулалт</div>
        <div className="tnum text-[clamp(26px,8.7vw,34px)] leading-[1.15] font-extrabold tracking-[-0.035em] text-secondary lg:text-[44px]">{money(totals.net)}</div>
      </div>
      <dl className="m-0 flex flex-col gap-2 lg:flex-row lg:flex-wrap lg:items-end lg:gap-x-12 lg:gap-y-3.5">
        {facts.map(([label, value]) => (
          <div key={label} className="tnum flex justify-between gap-3 lg:block"><dt className="text-[16px] text-ink-2 lg:text-[15px]">{label}</dt><dd className="m-0 text-[16px] font-semibold lg:text-[26px] lg:leading-tight lg:font-extrabold lg:tracking-[-0.02em]">{value}</dd></div>
        ))}
      </dl>
    </section>
  );
}

function ProductFilter({ catalog, selected, view, q, matches }: { catalog: ReportRow[]; selected: ReadonlySet<string>; view: View; q: string; matches: (row: ReportRow) => boolean }) {
  // Хайгаагүй бол зарагдсан, буцаасан нь л. Сонгосон нь үргэлж дээр.
  const searching = q.trim() !== "" || !catalog.some(active);
  const list = [...catalog.filter((row) => selected.has(row.productId)), ...catalog.filter((row) => !selected.has(row.productId) && matches(row) && (searching || active(row)))];
  const save = (ids: Iterable<string>) => updateWorkspaceQuery({ products: [...ids].sort().join(",") || null }, true);
  const toggle = (id: string) => {
    // Дараалан хурдан чагтлахад өмнөх чагт нь хараахан зурагдаагүй байж болно: хаягаас нь уншина.
    const next = new Set(idsOf(new URLSearchParams(window.location.search).get("products") ?? ""));
    if (!next.delete(id)) next.add(id);
    save(next);
  };
  const full = selected.size >= MAX_PRODUCTS;
  return (
    <section aria-label="Бараагаар шүүх" className="mb-3.5 rounded-[14px] border border-line bg-bg p-4 lg:mb-5 lg:px-6 lg:py-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <SearchField value={q} onChange={(value) => updateWorkspaceQuery({ q: value || null }, true)} placeholder="Бараа, ангилал хайх" className="lg:w-[360px]" />
        <Tabs chips label="Барааны шүүлт" value={view} onChange={(next) => updateWorkspaceQuery({ view: next || null })} items={[{ id: "", label: "Бүгд" }, { id: "sold", label: "Зарагдсан" }, { id: "returned", label: "Буцаалт" }]} />
        {(selected.size > 0 || catalog.length <= MAX_PRODUCTS) && <Button size="sm" variant="ghost" className="lg:ml-auto" onClick={() => save(selected.size > 0 ? [] : catalog.map((row) => row.productId))}>{selected.size > 0 ? "Сонголт арилгах" : "Бүгдийг сонгох"}</Button>}
      </div>
      <p className="mt-3 mb-2 text-[15px] text-ink-2">{full ? `Нэг удаад ${MAX_PRODUCTS} хүртэл бараа сонгоно.` : selected.size > 0 ? `${selected.size} бараа сонгосон.` : "Сонгоогүй бол бүх бараа тооцогдоно."}</p>
      {list.length === 0 ? <p className="m-0 text-[15px] text-ink-2">Бараа олдсонгүй.</p> : (
        <ul className="m-0 -mx-2 grid max-h-[320px] list-none grid-cols-1 overflow-y-auto p-0 md:grid-cols-2 xl:grid-cols-3">{list.map((row) => (
          <li key={row.productId} className="min-w-0"><label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-[10px] px-2 py-1.5 hover:bg-surface has-disabled:cursor-default">
            <input type="checkbox" checked={selected.has(row.productId)} disabled={full && !selected.has(row.productId)} onChange={() => toggle(row.productId)} className="size-5 shrink-0 accent-secondary" />
            <span className="min-w-0"><span className="block truncate text-[15px] font-semibold">{row.name}</span><span className="tnum block text-[14px] text-ink-2">{num(row.soldQty)} зарсан{row.returnedQty > 0 && `, ${num(row.returnedQty)} буцаалт`}</span></span>
          </label></li>
        ))}</ul>
      )}
    </section>
  );
}

const about = (row: ReportRow) => [row.category, row.sellPrice > 0 && money(row.sellPrice)].filter(Boolean).join(", ");

function Products({ title, rows, empty }: { title: string; rows: ReportRow[]; empty: string }) {
  const wide = useWide();
  const heading = <h2 className="m-0 text-[19px] leading-tight font-bold text-secondary max-lg:mb-3 lg:px-6 lg:py-[18px] lg:text-[20px]">{title}</h2>;
  if (!wide) {
    return (
      <section aria-label={title}>
        {heading}
        {rows.length === 0 ? <Empty>{empty}</Empty> : (
          <ul className="m-0 grid list-none grid-cols-1 gap-2.5 p-0 md:grid-cols-2">{rows.map((row) => (
            <li key={row.productId} className="flex min-w-0 flex-col rounded-[14px] border border-line bg-bg">
              <div className="flex-1 p-3.5">
                <div className="flex items-center gap-3">
                  <ProductImage src={row.image} alt="" className="size-14 shrink-0 rounded-[9px]" />
                  <div className="min-w-0"><div className="text-[17px] leading-[1.3] font-bold wrap-anywhere">{row.name}</div><div className="tnum mt-0.5 text-[15px] text-ink-2">{num(row.soldQty)} ширхэг</div><div className="tnum text-[14px] text-ink-2 empty:hidden">{about(row)}</div></div>
                </div>
                <dl className="tnum mt-2.5 mb-0 flex flex-col gap-1.5 text-[15px]">
                  <div className="flex justify-between gap-3"><dt className="text-ink-2">Буцаалт{row.returnedQty > 0 && `, ${num(row.returnedQty)} ш`}</dt><dd className="m-0 font-semibold">{money(row.returnedAmount)}</dd></div>
                  <div className="flex justify-between gap-3"><dt className="text-ink-2">Цэвэр</dt><dd className="m-0 font-semibold">{money(row.netAmount)}</dd></div>
                </dl>
              </div>
              <div className="tnum border-t border-line px-3.5 py-2.5"><strong className="block text-[18px] leading-tight font-extrabold">{money(row.soldAmount)}</strong><span className="text-[14px] font-semibold text-ink-2">Зарсан дүн</span></div>
            </li>
          ))}</ul>
        )}
      </section>
    );
  }
  const most = Math.max(1, ...rows.map((row) => row.soldAmount));
  const cell = "border-t border-line px-3 py-3 align-middle";
  const head = "bg-surface px-3 py-[11px] text-[14px] font-semibold text-ink-2";
  return (
    <section aria-label={title} className="overflow-clip rounded-[14px] border border-line bg-bg">
      {heading}
      {rows.length === 0 ? <Empty>{empty}</Empty> : (
        <table className="tnum w-full table-fixed border-separate border-spacing-0 text-[16px] leading-[1.4]">
          <thead><tr><th className={`${head} pl-5 text-left`}>Бараа</th><th className={`${head} w-[10%] text-right`}>Зарсан, ш</th><th className={`${head} w-[29%] text-left`}>Зарсан дүн</th><th className={`${head} w-[14%] text-right`}>Буцаалт</th><th className={`${head} w-[15%] pr-5 text-right`}>Цэвэр</th></tr></thead>
          <tbody>{rows.map((row) => (
            <tr key={row.productId} className="hover:bg-surface">
              <td className={`${cell} pl-5`}><span className="flex items-center gap-3"><ProductImage src={row.image} alt="" className="size-[46px] shrink-0 rounded-[8px]" /><span className="min-w-0"><span className="block font-semibold wrap-anywhere">{row.name}</span><span className="block text-[14px] text-ink-2 empty:hidden">{about(row)}</span></span></span></td>
              <td className={`${cell} text-right`}>{num(row.soldQty)}</td>
              <td className={cell}><span className="flex items-center gap-3"><span aria-hidden className="min-w-0 flex-1 max-w-[180px]"><span className="block h-3.5 rounded-r-[4px] bg-primary-dark" style={{ width: `${(row.soldAmount / most) * 100}%` }} /></span><span className="shrink-0 font-bold">{money(row.soldAmount)}</span></span></td>
              <td className={`${cell} text-right`}>{row.returnedQty > 0 ? <>{money(row.returnedAmount)}<span className="block text-[14px] text-ink-2">{num(row.returnedQty)} ш</span></> : "0₮"}</td>
              <td className={`${cell} pr-5 text-right font-bold`}>{money(row.netAmount)}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
    </section>
  );
}
