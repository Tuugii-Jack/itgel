"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CalendarDays, Download, Printer } from "lucide-react";
import { RoundBuyers } from "@/components/admin/RoundBuyers";
import { SearchField } from "@/components/admin/SearchField";
import { PageHead } from "@/components/admin/shared";
import { Button, Empty, ErrorNote, LinkButton, Pressable, Skeleton, Stale, Tabs } from "@/components/ui";
import { isFullAdmin } from "@/lib/admin-role";
import { useAdminSession } from "@/lib/admin-session";
import { adminApi, ApiError } from "@/lib/api";
import { deferEffect } from "@/lib/deferEffect";
import { money } from "@/lib/format";
import { DEFAULT_PRODUCT_PRINT, downloadProductOrdersExcel, printProductOrders, productExcelFilename, roundOrdersToPrintProduct, rowToPrintProduct } from "@/lib/printing/roundPrint";
import { useDeferredReload } from "@/lib/useDeferredReload";
import { updateWorkspaceQuery, useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import type { OrdersByProductDate, OrdersByProductRow, RoundOrders, RoundState, ShipResult } from "@/types";
import { piecesOf, ROUND_TABS, roundTabOf, splitRows, TAB_LABEL, type RoundTab, type ShipRow } from "../lib/ship";
import { mapProductOrderExport, productOrderDateFilters } from "../productOrderView";
import { OrderDetail } from "./OrderDetail";
import { ProductOrderCard } from "./ProductOrderCard";
import { ProductOrderExport, type ExportMode } from "./ProductOrderExport";
import { ShipForm } from "./ShipForm";
import { AskShip, PickBar, Shipped } from "./ShipPanels";

const TITLE: Record<RoundTab, string> = { all: "Бараагаар захиалга", waiting: "Замд гараагүй бараа", open: "Захиалга авч байгаа бараа", transit: "Замд яваа бараа" };
const DATE_LABEL: Record<RoundTab, string> = { all: "Хаагдах огноо", open: "Хаагдах огноо", waiting: "Хаагдсан огноо", transit: "Хаагдсан огноо" };
const NONE: ReadonlySet<string> = new Set();
const SEARCH_WAIT_MS = 300;
type List = { scope: string; rows: OrdersByProductRow[]; page: number; pages: number; total: number; counts: Record<RoundState, number> | null };
const countsOf = (meta: unknown) => (meta as { counts?: Record<RoundState, number> } | undefined)?.counts ?? null;
const message = (e: unknown) => (e instanceof ApiError ? e.message : "Ачаалж чадсангүй.");

export function ByProductPage() {
  const [stateRaw] = useWorkspaceQuery("state");
  const [closedRaw] = useWorkspaceQuery("closed");
  const tab = roundTabOf(stateRaw, closedRaw);
  const [yearRaw] = useWorkspaceQuery("year");
  const [monthRaw] = useWorkspaceQuery("month");
  const [daysRaw] = useWorkspaceQuery("days");
  const { year, month, days } = useMemo(() => productOrderDateFilters(yearRaw, monthRaw, daysRaw), [yearRaw, monthRaw, daysRaw]);
  const [search] = useWorkspaceQuery("q", "", true);
  const [roundId, setRoundId] = useWorkspaceQuery("round");
  const [orderId, setOrderId] = useWorkspaceQuery("order");
  const visible = !roundId && !orderId;
  const scope = JSON.stringify([tab, year, month, days.join(","), search.trim().slice(0, 80)]);

  const [list, setList] = useState<List | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [buyers, setBuyers] = useState<Readonly<Record<string, RoundOrders>>>({});
  const requests = useRef(0);
  const last = useRef<string | null>(null);
  const loaded = useRef<string | null>(null);

  const fetchPage = useCallback((page: number) => {
    const [wanted, onYear, onMonth, onDays, q] = JSON.parse(scope) as [RoundTab, number | null, number | null, string, string];
    return adminApi.ordersByProduct({ state: wanted === "all" ? undefined : wanted, year: onYear ?? undefined, month: onMonth ?? undefined, days: onDays || undefined, q: q || undefined, page, pageSize: 50 });
  }, [scope]);
  const load = useCallback(async () => {
    const request = ++requests.current;
    setLoading(true);
    setError(null);
    try {
      const { data, meta } = await fetchPage(1);
      if (request !== requests.current) return;
      loaded.current = scope;
      setList({ scope, rows: data, page: meta?.page ?? 1, pages: meta?.pages ?? 1, total: meta?.total ?? data.length, counts: countsOf(meta) });
    } catch (e) {
      if (request === requests.current) setError(message(e));
    } finally {
      if (request === requests.current) setLoading(false);
    }
  }, [fetchPage, scope]);
  useEffect(() => {
    if (!visible) return;
    if (loaded.current === scope) {
      last.current = scope;
      return;
    }
    const current = requests;
    const typing = last.current !== null && JSON.parse(last.current)[4] !== JSON.parse(scope)[4];
    last.current = scope;
    const timer = setTimeout(load, typing ? SEARCH_WAIT_MS : 0);
    // Хаясан хүсэлт «ачаалж байна»-г арилгахгүй: буцаж ирэхэд жагсаалт түгжээтэй үлдэнэ.
    return () => { clearTimeout(timer); current.current++; setLoading(false); };
  }, [load, scope, visible]);

  /** Захиалга өөрчлөгдвөл татсан худалдан авагчид хуучирна. */
  const reloadLater = useDeferredReload(load, visible);
  const changed = () => {
    setBuyers({});
    reloadLater();
  };
  const loadBuyers = useCallback(async (id: string) => {
    const data = await adminApi.roundOrders(id);
    setBuyers((all) => ({ ...all, [id]: data }));
    return data;
  }, []);
  const scroll = useRef(0);
  const openRound = useCallback((id: string) => {
    scroll.current = window.scrollY;
    setRoundId(id);
  }, [setRoundId]);
  useEffect(() => { window.scrollTo(0, visible ? scroll.current : 0); }, [visible, roundId, orderId]);

  // Жагсаалт дэлгэрэнгүйн ард хэвээр үлдэнэ: дэлгэсэн карт, гүйлгэсэн байрлал буцахад яг байрандаа.
  return (
    <>
      {orderId ? <OrderDetail orderId={orderId} workspace="shop" backLabel={roundId ? "Худалдан авагчид" : "Бараагаар"} onClose={() => setOrderId(null)} onChanged={changed} />
        : roundId && <RoundBuyers roundId={roundId} initial={buyers[roundId]} backLabel="Бараагаар" onClose={() => setRoundId(null)} onOpenOrder={setOrderId} />}
      <div hidden={!visible}><Products list={list} loading={loading} error={error} setError={setError} load={load} fetchPage={fetchPage} setList={setList} requests={requests} fresh={list?.scope === scope && !loading} filters={{ tab, year, month, days, search }} buyers={buyers} loadBuyers={loadBuyers} openRound={openRound} onShipped={() => { setBuyers({}); return load(); }} /></div>
    </>
  );
}

function Products({ list, loading, error, setError, load, fetchPage, setList, requests, fresh, filters, buyers, loadBuyers, openRound, onShipped }: {
  list: List | null; loading: boolean; error: string | null; setError: (error: string | null) => void; load: () => Promise<void>;
  fetchPage: (page: number) => ReturnType<typeof adminApi.ordersByProduct>; setList: (list: List) => void; requests: { readonly current: number };
  fresh: boolean; filters: { tab: RoundTab; year: number | null; month: number | null; days: number[]; search: string };
  buyers: Readonly<Record<string, RoundOrders>>; loadBuyers: (id: string) => Promise<RoundOrders>; openRound: (id: string) => void;
  /** Бараа хэсгээ сольсон: тоо, жагсаалт шинээр. */
  onShipped: () => Promise<void>;
}) {
  const { tab, year, month, days, search } = filters;
  const rows = list?.rows ?? [];
  const [mode, setMode] = useState<ExportMode | null>(null);
  const [options, setOptions] = useState(DEFAULT_PRODUCT_PRINT);
  const [exportError, setExportError] = useState<string | null>(null);
  const [dates, setDates] = useState(year !== null);
  const { user } = useAdminSession();
  const canShip = isFullAdmin(user?.role);
  /** Сонголт яг энэ шүүлтийнх: солигдвол хоосорно. */
  const [picks, setPicks] = useState<{ scope: string; ids: ReadonlySet<string> }>({ scope: "", ids: new Set() });
  const scope = list?.scope ?? "", picked = fresh && picks.scope === scope ? picks.ids : NONE;
  const chosen = rows.filter((row) => picked.has(row.roundId)), scoped = chosen.length > 0 ? chosen : rows, { ready, blocked } = splitRows(chosen);
  const pick = useCallback((id: string) => setPicks((now) => { const next = new Set(now.scope === scope ? now.ids : []); if (!next.delete(id)) next.add(id); return { scope, ids: next }; }), [scope]);
  const pickAll = (on: boolean) => setPicks({ scope, ids: new Set(on ? rows.map((row) => row.roundId) : []) });
  /** Дөнгөж хэвлэсэн, Excel-д авсан бараа, яг тэр тоогоороо. */
  const [printed, setPrinted] = useState<{ mode: ExportMode; rows: ShipRow[] } | null>(null);
  const [shipping, setShipping] = useState<{ rows: ShipRow[]; printed: ExportMode | null } | null>(null);
  const [shipped, setShipped] = useState<ShipResult | null>(null);

  const loadMore = async () => {
    if (!list || !fresh) return;
    const request = requests.current;
    setError(null);
    try {
      const { data, meta } = await fetchPage(list.page + 1);
      if (request !== requests.current) return;
      const seen = new Set(list.rows.map((row) => row.roundId));
      setList({ ...list, rows: [...list.rows, ...data.filter((row) => !seen.has(row.roundId))], page: list.page + 1, pages: meta?.pages ?? list.pages, total: meta?.total ?? list.total, counts: countsOf(meta) ?? list.counts });
    } catch (e) {
      if (request === requests.current) setError(message(e));
    }
  };
  /** Амжилттай бол true. Дараа нь яг хэвлэсэн тоог нь санаж, замд болгох эсэхийг асууна. */
  const print = async (wanted: ExportMode, goods: OrdersByProductRow[]): Promise<boolean> => {
    setExportError(null);
    setPrinted(null);
    const hint = year === null ? "" : month === null ? `${year} он` : `${year} оны ${month}-р сар${days.length > 0 ? `ын ${days.join(", ")}` : ""}`;
    try {
      const products = options.customers ? (await mapProductOrderExport(goods, (row) => adminApi.roundOrders(row.roundId))).map(roundOrdersToPrintProduct) : goods.map(rowToPrintProduct);
      if (wanted === "excel") downloadProductOrdersExcel(products, options, { filename: productExcelFilename(TITLE[tab]) });
      else printProductOrders(products, options, { title: TITLE[tab], hint: hint || undefined });
      // Худалдан авагчтай хэвлэхэд тоо нь жагсаалтынхаас шинэ байж болно: цаасан дээрхийг нь авна.
      setPrinted({ mode: wanted, rows: goods.map((row, i) => ({ ...row, qty: products[i]!.qty, byVariant: products[i]!.byVariant.map((one) => ({ ...one, selections: one.selections ?? {} })) })) });
      return true;
    } catch (e) {
      setExportError(e instanceof ApiError ? e.message : wanted === "excel" ? "Excel татаж чадсангүй." : "Хэвлэж чадсангүй.");
      return false;
    }
  };
  const runExport = (wanted: ExportMode) => (fresh && scoped.length > 0 ? print(wanted, scoped) : undefined);
  const openShip = (goods: ShipRow[], mode: ExportMode | null) => { setPrinted(null); setShipped(null); setShipping({ rows: goods, printed: mode }); };
  /** Тоо зөрсөн: тэр бараануудыг шинээр татаж, хэвлэсэн байсан бол дахин хэвлэнэ. Ачаалсан хуудас бүрээс хайна. */
  const refresh = async (from: NonNullable<typeof shipping>) => {
    const wanted = new Set(from.rows.map((row) => row.roundId)), pages = await Promise.all(Array.from({ length: list?.page ?? 1 }, (_, i) => fetchPage(i + 1)));
    const now = pages.flatMap((page) => page.data).filter((row) => wanted.has(row.roundId));
    setShipping(null);
    void onShipped();
    if (now.length === 0) return setExportError("Сонгосон бараа энэ шүүлтэд алга болсон. Жагсаалтаа шалгана уу.");
    if (from.printed) await print(from.printed, now);
    else openShip(splitRows(now).ready, null);
  };
  const exporter = (wanted: ExportMode, icon: ReactNode, label: string) => <Button size="sm" variant={mode === wanted ? "primary" : "outline"} aria-expanded={mode === wanted} disabled={!fresh || rows.length === 0} onClick={() => { setExportError(null); setMode(mode === wanted ? null : wanted); }}>{icon}{label}{chosen.length > 0 && `, ${chosen.length}`}</Button>;
  const clear = () => updateWorkspaceQuery({ year: null, month: null, days: null, q: null });

  return (
    <div>
      <PageHead title="Бараагаар" hint="Барааны нийт тоо, өнгө хэмжээ, хэн авсныг нэг дор." back={{ label: "Захиалга", href: "/workspace/shop", phone: true }} actions={<>{exporter("print", <Printer className="size-[18px]" aria-hidden />, "Хэвлэх")}{exporter("excel", <Download className="size-[18px]" aria-hidden />, "Excel")}</>} />
      {mode && <ProductOrderExport mode={mode} options={options} onChange={setOptions} onExport={runExport} disabled={!fresh || rows.length === 0} error={exportError} scopeLabel={chosen.length > 0 ? `Сонгосон ${chosen.length} бараа, ${piecesOf(chosen)} ширхэг орно.` : `Дэлгэцэд гарсан ${rows.length} бараа орно.${list && list.total > rows.length ? ` Үлдсэн ${list.total - rows.length} нь «Цааш үзэх» дарсны дараа орно.` : ""}`} />}

      {printed && canShip && splitRows(printed.rows).ready.length > 0 && <AskShip printed={printed} onYes={() => openShip(splitRows(printed.rows).ready, printed.mode)} onNo={() => setPrinted(null)} />}
      {shipped && <Shipped result={shipped} onUndone={onShipped} onClose={() => setShipped(null)} />}

      <div className="mb-3.5 flex flex-col lg:mb-5 lg:rounded-[14px] lg:border lg:border-line lg:bg-bg">
        <div className="flex flex-wrap gap-2 max-lg:mb-3 lg:order-2 lg:px-5 lg:py-3">
          <SearchField value={search} onChange={(value) => updateWorkspaceQuery({ q: value || null }, true)} maxLength={80} placeholder="Барааны нэр" className="min-w-0 flex-1 basis-60" />
          <Button variant="outline" aria-expanded={dates} className={`min-h-[52px]! ${year !== null ? "border-secondary!" : ""}`} onClick={() => setDates(!dates)}><CalendarDays className="size-5" aria-hidden />{DATE_LABEL[tab]}</Button>
        </div>
        {dates && <DateFilter tab={tab} year={year} month={month} days={days} />}
        <Tabs className="max-lg:-mx-4 max-lg:px-4 lg:order-1 lg:px-3" label="Гаргалтын шүүлт" value={tab} onChange={(value) => updateWorkspaceQuery({ state: value === "waiting" ? null : value, closed: null, year: null, month: null, days: null })} items={ROUND_TABS.map((id) => ({ id, label: TAB_LABEL[id], count: id === "all" ? (tab === "all" && fresh ? list?.total : undefined) : list?.counts?.[id] }))} />
      </div>

      {error && <div className="mb-3.5"><ErrorNote onRetry={load}>{error}</ErrorNote></div>}
      <Stale busy={list !== null && !fresh && !error}>
        {list === null ? !error && <div aria-hidden className="flex flex-col gap-3.5">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-[230px] rounded-[14px] lg:h-[212px]" />)}</div>
          : rows.length === 0 ? <Empty>Энэ шүүлтээр захиалгатай бараа алга.{(search || year !== null) && <Button size="sm" variant="outline" onClick={clear}>Хайлт, огноог цэвэрлэх</Button>}</Empty>
          : <>
              <div className="tnum mb-2.5 flex flex-wrap items-center justify-between gap-2 text-[15px] text-ink-2"><span>{rows.length < list.total ? `${list.total} барааны ${rows.length}: ` : ""}{rows.reduce((sum, row) => sum + row.qty, 0)} ш, барааны дүн {money(rows.reduce((sum, row) => sum + row.revenue, 0))}. Орсон төлбөр биш.</span>{(search || year !== null) && <LinkButton onClick={clear}>Шүүлт цэвэрлэх</LinkButton>}</div>
              <PickBar rows={rows} chosen={chosen} ready={ready} blocked={blocked} locked={!fresh} canShip={canShip} onAll={pickAll} onShip={() => openShip(ready, null)} />
              <ul className={`m-0 flex list-none flex-col gap-3.5 p-0 ${chosen.length > 0 ? "max-lg:pb-24" : ""}`}>{rows.map((row) => <ProductOrderCard key={row.roundId} row={row} picked={picked.has(row.roundId)} locked={!fresh} onPick={pick} buyers={buyers[row.roundId]} onBuyers={loadBuyers} onOpen={openRound} />)}</ul>
              {list.page < list.pages && <div className="flex justify-center pt-4"><Button variant="outline" disabled={!fresh || loading} onClick={loadMore}>{`Цааш үзэх, ${Math.max(0, list.total - rows.length)} үлдсэн`}</Button></div>}
            </>}
      </Stale>
      {shipping && (
        <ShipForm
          rows={shipping.rows}
          printed={shipping.printed !== null}
          onClose={() => setShipping(null)}
          onStale={onShipped}
          onRefresh={() => refresh(shipping)}
          onDone={(result) => { setShipping(null); setPicks({ scope: "", ids: NONE }); setShipped(result); window.scrollTo({ top: 0 }); return onShipped(); }}
        />
      )}
    </div>
  );
}

/** Хаагдах он, сар, өдөр. Бэлэн бараа огноогүй тул огноо сонгоход харагдахгүй. */
function DateFilter({ tab, year, month, days }: { tab: RoundTab; year: number | null; month: number | null; days: number[] }) {
  const [dates, setDates] = useState<{ tab: RoundTab; rows: OrdersByProductDate[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    setFailed(false);
    try {
      setDates({ tab, rows: await adminApi.ordersByProductDates(tab === "all" ? undefined : tab) });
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
    <section aria-label={DATE_LABEL[tab]} className="flex flex-col gap-3 rounded-[14px] border border-line bg-bg p-3.5 max-lg:mb-3 lg:order-3 lg:rounded-none lg:border-0 lg:border-t lg:bg-transparent lg:px-5 lg:py-4">
      {failed ? <ErrorNote onRetry={load}>Огнооны сонголт ачаалсангүй.</ErrorNote> : rows === null ? <Skeleton className="h-[74px]" /> : years.length === 0 ? <p className="m-0 text-[15px] text-ink-2">Огноотой бараа алга.</p> : <>
        {group("Он", years.map((value) => chip(value, year === value, () => updateWorkspaceQuery({ year: year === value ? null : String(value), month: null, days: null }), value)))}
        {months.length > 0 && group("Сар", months.map((value) => chip(value, month === value, () => updateWorkspaceQuery({ month: month === value ? null : String(value), days: null }), `${value}-р сар`)))}
        {options.length > 0 && group(<><span>Өдөр, хажууд нь барааны тоо</span><LinkButton onClick={() => setDays(every ? [] : options.map((date) => date.day))}>{every ? "Өдрүүдийг арилгах" : "Бүх өдрийг сонгох"}</LinkButton></>, options.map((date) => chip(date.day, days.includes(date.day), () => setDays(days.includes(date.day) ? days.filter((day) => day !== date.day) : [...days, date.day]), <>{date.day} <span className="font-normal">({date.count})</span></>)))}
      </>}
    </section>
  );
}
