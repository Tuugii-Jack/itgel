"use client";

import { customerNameLabel } from "@/lib/format";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Download, MoreHorizontal, Plus, Printer, Trash2 } from "lucide-react";
import { OrderExportPanel } from "@/components/admin/OrderExportPanel";
import { SearchField } from "@/components/admin/SearchField";
import { ORDER_STATUS_LABEL, PageHead, Select } from "@/components/admin/shared";
import { Button, buttonClass, Confirm, Empty, ErrorNote, IconButton, LinkPending, Skeleton, Stale, Tabs, type TabItem } from "@/components/ui";
import { canViewReports, isFullAdmin } from "@/lib/admin-role";
import { useAdminSession } from "@/lib/admin-session";
import { adminApi, ApiError } from "@/lib/api";
import { downloadOrdersExcel, printOrders, type OrderExportSelection } from "@/lib/printing/orderExport";
import { useToast } from "@/lib/toast";
import { useDeferredReload } from "@/lib/useDeferredReload";
import { updateWorkspaceQuery, useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import type { AdminOrderRow, OrderStatus } from "@/types";
import { orderQuery, useOrderList } from "../hooks/useOrderList";
import { STAGE_LABEL, stageOf, stageParam, type OrderStage } from "../lib/stage";
import { usePeople } from "../hooks/usePeople";
import { orderPlace } from "../lib/orderPlace";
import { subOf, tabOf } from "../lib/people";
import { OrderDetail } from "./OrderDetail";
import { PeoplePage } from "./people/PeoplePage";
import { PersonPage } from "./people/PersonPage";
import { OrdersList } from "./OrdersList";

type Tab = "all" | "claimed" | OrderStatus;
type ExportMode = "print" | "excel";
/** Шүүлтээ бүгдийг арилгасан ч захиалгаар харах жагсаалтдаа үлдэнэ. */
const STAY = { list: "1" };
const CLEAR = { stage: null, status: null, claimed: null, deleted: null };

export function OrdersPage() {
  const query = useSearchParams();
  const openId = query.get("order") ?? "", person = query.get("person") ?? "", place = orderPlace((key) => query.get(key)), byOrder = place.view !== "people";
  const shown = openId ? "order" : person ? "person" : byOrder ? "list" : "people";
  /** Жагсаалт бүр өөрийн гүйлгэсэн байрлалтай: дэлгэрэнгүйгээс буцахад хэвээр. */
  const scroll = useRef<Record<string, number>>({});
  const keep = useCallback(() => { scroll.current[shown] = window.scrollY; }, [shown]);
  useEffect(() => {
    window.scrollTo(0, scroll.current[shown] ?? 0);
    if (shown === "people") delete scroll.current.person;
  }, [shown]);
  const openOrder = useCallback((id: string, swapItem?: string) => { keep(); updateWorkspaceQuery({ order: id, swap: swapItem ?? null }); }, [keep]);
  const openPerson = useCallback((id: string) => { keep(); updateWorkspaceQuery({ person: id }); }, [keep]);
  const page = useOrdersState(shown === "list");
  const from = place.view === "people" ? place.from : undefined;
  // Хуучин холбоос: шинэ цэс шууд нээгдэж, хаяг нь дагаж солигдоно. «Буцах» хуучин хаяг руу эргүүлэхгүй.
  useEffect(() => {
    if (from) updateWorkspaceQuery({ status: null, stage: null, tab: from.tab === "ordered" ? null : from.tab, sub: from.sub }, true);
  }, [from]);
  const tab = from?.tab ?? tabOf(query.get("tab") ?? ""), search = query.get("q") ?? "";
  const filters = { tab, sub: from ? from.sub : subOf(tab, query.get("sub") ?? ""), q: search.trim() };
  const people = usePeople(filters, shown === "people");
  const changed = () => { page.markChanged(); people.markChanged(); };
  if (openId) return <OrderDetail orderId={openId} workspace="shop" backLabel={person ? "Хүний хуудас" : "Захиалга"} onClose={() => updateWorkspaceQuery({ order: null, edit: null, swap: null })} onChanged={changed} />;
  if (person) return <PersonPage key={person} id={person} onBack={() => updateWorkspaceQuery({ person: null })} onOpenOrder={openOrder} onChanged={changed} />;
  if (byOrder) return <List {...page} plain={place.view !== "list"} onOpen={openOrder} onPeopleChanged={people.markChanged} />;
  return <PeoplePage filters={filters} search={search} people={people} onOpen={openPerson} />;
}

/** Жагсаалтын төлөв дэлгэрэнгүй нээлттэй байхад ч хадгалагдана. */
function useOrdersState(visible: boolean) {
  const { user } = useAdminSession();
  const [status] = useWorkspaceQuery("status");
  const [batch] = useWorkspaceQuery("batch");
  const [claimed] = useWorkspaceQuery("claimed");
  const [deleted] = useWorkspaceQuery("deleted");
  const [search] = useWorkspaceQuery("q", "", true);
  const [wanted] = useWorkspaceQuery("stage");
  const asked = { status, batch, claimed: claimed === "1", deleted: deleted === "1", q: search.trim() };
  const filters = { ...asked, stage: stageOf({ ...asked, stage: wanted }) };
  const data = useOrderList(filters, { withSummary: canViewReports(user?.role), visible });
  return { ...data, filters, search, role: user?.role, canWrite: isFullAdmin(user?.role), full: canViewReports(user?.role), markChanged: useDeferredReload(data.reload, visible) };
}

function List({ plain, list, loading, fresh, moreLoading, error, summary, batches, selected, pick, toggle, load, reload, loadMore, filters, search, role, canWrite, full, onOpen, onPeopleChanged }: ReturnType<typeof useOrdersState> & { /** «Төлөөгүй», «Цуцлагдсан»: таб, шүүлт, олноор үйлдэлгүй. */ plain: boolean; onOpen: (id: string) => void; onPeopleChanged: () => void }) {
  const toast = useToast();
  const [exportOpen, setExportOpen] = useState<ExportMode | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [tools, setTools] = useState(false);
  const [picking, setPicking] = useState(false);
  const { deleted, stage } = filters;
  const rows = list?.rows ?? [];
  // Хуучин «Багцад» холбоос «Захиалсан» руу.
  const tab: Tab = filters.claimed ? "claimed" : ((filters.status === "IN_BATCH" ? "CONFIRMED" : filters.status || "all") as Tab);

  // Сервер зөвхөн эдгээр тоог өгдөг. Нээлттэй табын тоо жагсаалтаасаа ирнэ.
  const counts: Partial<Record<Tab, number>> = summary ? { NEW: summary.newOrders, claimed: summary.paymentClaims, IN_TRANSIT: summary.inTransit, ARRIVED: summary.arrived } : {};
  const tabs: TabItem<Tab>[] = ([["all", "Бүгд"], ["NEW", ORDER_STATUS_LABEL.NEW], ...(full ? [["claimed", "Төлбөр шалгах"]] : []), ["CONFIRMED", ORDER_STATUS_LABEL.CONFIRMED], ["IN_TRANSIT", ORDER_STATUS_LABEL.IN_TRANSIT], ["ARRIVED", ORDER_STATUS_LABEL.ARRIVED], ...(stage === "all" ? [["HANDED_OVER", ORDER_STATUS_LABEL.HANDED_OVER], ["CANCELLED", ORDER_STATUS_LABEL.CANCELLED]] : [["HANDED_OVER", "Олгосон, төлбөр дутуу"]])] as [Tab, string][])
    .map(([id, label]) => ({ id, label, count: id === tab && fresh ? list?.total : counts[id] }));

  const stages: TabItem<OrderStage>[] = (["all", "active", "done", "cancelled"] as const).filter((id) => id !== "all" || stage === "all")
    .map((id) => ({ id, label: STAGE_LABEL[id], count: id === stage && fresh && (tab === "all" || stage === "cancelled") ? list?.total : undefined }));
  const { batch, q } = filters;
  const setStage = (next: OrderStage) => updateWorkspaceQuery({ ...STAY, stage: stageParam(next, { status: "", batch, q }), status: null, claimed: null });
  const setTab = (next: Tab) => {
    const status = next === "all" || next === "claimed" ? "" : next;
    updateWorkspaceQuery({ ...STAY, stage: stageParam(stage, { status, batch, q }), status: status || null, claimed: next === "claimed" ? "1" : null });
  };

  const runExport = async (columns: OrderExportSelection) => {
    if (!exportOpen) return;
    setExportError(null);
    try {
      const { data } = await adminApi.exportOrders(selected.size > 0 ? { ids: [...selected].join(",") } : { ...orderQuery(filters), limit: 500 });
      if (data.length === 0) return setExportError("Хэвлэх, татах захиалга олдсонгүй.");
      if (exportOpen === "excel") downloadOrdersExcel(data, undefined, columns);
      else printOrders(data, columns);
      toast.success(exportOpen === "excel" ? `${data.length} захиалга Excel-д татагдлаа.` : `${data.length} захиалга хэвлэхэд бэлэн.`);
    } catch (e) {
      setExportError(e instanceof Error ? e.message : "Гүйцэтгэж чадсангүй.");
    }
  };
  const showExport = (mode: ExportMode) => {
    setExportError(null);
    setExportOpen(exportOpen === mode ? null : mode);
  };
  const amount = selected.size > 0 ? ` (${selected.size})` : "";

  const files = (
    <>
      <Button size="sm" variant={exportOpen === "print" ? "primary" : "outline"} aria-expanded={exportOpen === "print"} onClick={() => showExport("print")}><Printer className="size-[18px]" aria-hidden />Хэвлэх{amount}</Button>
      <Button size="sm" variant={exportOpen === "excel" ? "primary" : "outline"} aria-expanded={exportOpen === "excel"} onClick={() => showExport("excel")}><Download className="size-[18px]" aria-hidden />Excel{amount}</Button>
    </>
  );
  const toolbar = (
    <>
      {!deleted && <Select value={filters.batch} onChange={(value) => updateWorkspaceQuery({ ...STAY, batch: value || null })} placeholder="Бүх багц" options={batches.map((row) => ({ value: row.id, label: row.name }))} className="max-lg:basis-full lg:max-w-[180px] lg:border-[#d6d3d1] lg:font-semibold" />}
      <Button size="sm" variant={deleted ? "primary" : "outline"} aria-pressed={deleted} onClick={() => updateWorkspaceQuery({ ...STAY, ...CLEAR, batch: null, deleted: deleted ? null : "1" })}><Trash2 className="size-[18px]" aria-hidden />Устсан</Button>
      {files}
    </>
  );

  return (
    <div>
      <PageHead
        title={deleted ? "Устсан захиалга" : filters.claimed ? "Төлбөр шалгах" : tab === "NEW" ? "Төлөөгүй захиалга" : stage === "cancelled" ? "Цуцлагдсан захиалга" : "Захиалга бүрээр"}
        back={{ label: "Захиалга", onClick: () => updateWorkspaceQuery({ ...CLEAR, batch: null, list: null }) }}
        hint={deleted ? "10 хоног хадгалаад бүрмөсөн устгана. Төлбөр эсвэл QPay нэхэмжлэлтэй захиалга устахгүй." : undefined}
        actions={plain ? <div className="flex flex-wrap gap-2">{files}</div> : <>
          <div className="hidden flex-wrap gap-2 lg:flex">{toolbar}</div>
          {canWrite && !deleted && <Link href="/workspace/shop/orders/new" prefetch={false} className={`${buttonClass({ size: "sm" })} lg:hidden`}><Plus className="size-5" aria-hidden />Нэмэх<LinkPending /></Link>}
        </>}
      />
      <div className="mb-3.5 flex gap-2 lg:max-w-[420px]">
        <SearchField value={search} onChange={(value) => updateWorkspaceQuery({ q: value || null }, true)} placeholder="Нэр, утас, и-мэйл" className="flex-1" />
        {!plain && <IconButton label="Бусад үйлдэл" aria-expanded={tools} onClick={() => setTools(!tools)} className={`size-12! shrink-0 border lg:hidden ${tools || filters.batch || deleted ? "border-secondary bg-primary-soft" : "border-[#d6d3d1] bg-bg"}`}><MoreHorizontal className="size-6" aria-hidden /></IconButton>}
      </div>
      {!plain && tools && <div className="mb-3.5 flex flex-wrap gap-2 lg:hidden">{toolbar}{canWrite && !deleted && <Button size="sm" variant={picking ? "primary" : "outline"} aria-pressed={picking} onClick={() => { setPicking(!picking); pick(() => new Set()); }}>Сонгох</Button>}</div>}

      {exportOpen && (
        <>
          <OrderExportPanel excel={exportOpen === "excel"} confirmLabel={`${exportOpen === "excel" ? "Excel татах" : "Хэвлэх"}${amount}`} onConfirm={runExport} />
          {exportError && <div className="mb-4"><ErrorNote>{exportError}</ErrorNote></div>}
        </>
      )}

      <div className="lg:overflow-clip lg:rounded-[14px] lg:border lg:border-line lg:bg-bg">
        {!plain && !deleted && <Tabs label="Хэсэг" className="max-lg:-mx-4 max-lg:mb-3 max-lg:px-4 lg:px-3" items={stages} value={stage} onChange={setStage} />}
        {!plain && !deleted && (stage === "active" || stage === "all") && <Tabs label="Төлөв" chips className="max-lg:-mx-4 max-lg:mb-3.5 max-lg:px-4 lg:border-b lg:border-line lg:px-5 lg:py-3" items={tabs} value={tab} onChange={setTab} />}
        {!plain && (filters.q || filters.batch) && (
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 text-[15px] text-ink-2 lg:border-b lg:border-line lg:px-5 lg:py-1.5">
            <span className="tnum">{fresh ? `${list!.total} захиалга олдсон` : "Хайж байна…"}</span>
            <Button size="sm" variant="ghost" onClick={() => updateWorkspaceQuery({ ...STAY, q: null, batch: null })}>Шүүлт цэвэрлэх</Button>
          </div>
        )}
        {!plain && canWrite && !deleted && <BulkBar rows={rows} selected={selected} fresh={fresh} batches={batches} pick={pick} reload={() => { onPeopleChanged(); return reload(); }} />}
        {error && <div className="mb-3 lg:m-4"><ErrorNote onRetry={load}>{error}</ErrorNote></div>}
        <Stale busy={list !== null && (loading || !fresh) && !error}>
          {list === null ? !error && <div aria-hidden className="flex flex-col gap-2.5 lg:gap-0">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-[131px] rounded-[14px] lg:m-3 lg:h-[53px]" />)}</div>
            : rows.length === 0 ? <Empty>{stage === "done" && !filters.q && !filters.batch ? "Дууссан захиалга алга. Бүх бараа нь очиж, төлбөр нь бүрэн болмогц энд өөрөө гарна." : "Захиалга олдсонгүй."}</Empty>
            : <OrdersList orders={rows} selected={selected} deleted={deleted} locked={!fresh} picking={{ allowed: !plain && canWrite && !deleted, onPhone: picking }} onToggle={toggle} onToggleAll={(checked) => pick(() => new Set(checked ? rows.map((row) => row.id) : []))} onOpen={onOpen} onUnpaidChanged={role === "ADMIN" && tab === "NEW" ? () => { onPeopleChanged(); return reload(); } : undefined} />}
        </Stale>
        {list && fresh && list.page < list.pages && <div className="flex justify-center pt-4 lg:py-4"><Button variant="outline" onClick={loadMore} loading={moreLoading}>Цааш үзэх, {list.total - rows.length} үлдсэн</Button></div>}
      </div>
    </div>
  );
}

/** Сонгосон захиалгуудын үйлдэл. Шүүлт солигдмогц сонголт хоосорч самбар алга болно. */
function BulkBar({ rows, selected, fresh, batches, pick, reload }: Pick<ReturnType<typeof useOrdersState>, "selected" | "fresh" | "batches" | "pick" | "reload"> & { rows: AdminOrderRow[] }) {
  const toast = useToast();
  /** Асуулт яг энэ сонголтод хамаарна: сонголт солигдвол өөрөө хаагдана. */
  const [askingFor, setAskingFor] = useState<string | null>(null);
  const [running, setRunning] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const ids = [...selected];
  const chosen = ids.join();
  const asking = askingFor === chosen;
  const latest = useRef(reload);
  useEffect(() => { latest.current = reload; }, [reload]);

  /** Нэг үйлдэл явж байхад өөр үйлдэл, өөр сонголт эхлэхгүй. */
  const run = async (action: () => Promise<string[]>) => {
    if (inFlight.current || !fresh || ids.length === 0) return;
    inFlight.current = true;
    setRunning(ids.length);
    setError(null);
    try {
      const failed = await action();
      await latest.current();
      // Болоогүй нь сонгоотой үлдэнэ: шалтгаан нь товчныхоо дэргэд.
      pick(() => new Set(failed));
      setAskingFor(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Гүйцэтгэж чадсангүй.");
    } finally {
      inFlight.current = false;
      setRunning(0);
    }
  };
  const move = (target: OrderStatus) => run(async () => {
    const result = await adminApi.bulkOrderStatus(ids, target);
    if (result.succeeded > 0) toast.success(`${result.succeeded} захиалга ${ORDER_STATUS_LABEL[target].toLowerCase()} боллоо.`);
    if (result.failed.length > 0) setError(result.failed.map((row) => `${[row.name && customerNameLabel(row.name), row.title ?? "Захиалга"].filter(Boolean).join(", ")}: ${row.message}`).join(" "));
    return result.failed.map((row) => row.id);
  });
  const addToBatch = (batchId: string) => run(async () => {
    await adminApi.updateBatchOrders(batchId, { add: ids });
    toast.success(`${ids.length} захиалга багцад нэмэгдлээ.`);
    return [];
  });

  if (selected.size === 0 && !running) return error ? <div className="mb-3 lg:m-4"><ErrorNote>{error}</ErrorNote></div> : null;
  return (
    <div data-bottom-bar role="region" aria-label="Сонгосон захиалга" className="z-20 flex flex-wrap items-center gap-2.5 bg-primary-soft px-5 py-3 max-lg:fixed max-lg:inset-x-3 max-lg:bottom-[calc(4.75rem+env(safe-area-inset-bottom))] max-lg:rounded-[14px] max-lg:border max-lg:border-secondary max-lg:px-4 lg:sticky lg:top-[75px] lg:border-b lg:border-line">
      <span className="tnum mr-auto text-[16px] font-bold text-secondary">{running || selected.size} захиалга сонгосон</span>
      {asking ? (
        <Confirm question={`${selected.size} захиалгыг цуцлах уу?`} yes="Тийм, цуцлах" busyText="Цуцалж байна…" danger onNo={() => setAskingFor(null)} onYes={() => move("CANCELLED")}>
          <span className="tnum">{rows.filter((row) => selected.has(row.id)).map((row) => `${customerNameLabel(row.customer.name)}, ${row.title}`).join("; ")}. Төлсөн мөнгөний буцаалтыг захиалга тус бүрээс шалгана.</span>
        </Confirm>
      ) : (
        <>
          <Select value="" onChange={(id) => { if (id) void addToBatch(id); }} disabled={running > 0} placeholder="Багцад нэмэх" options={batches.filter((row) => row.stage === "IN_TRANSIT").map((row) => ({ value: row.id, label: row.name }))} className="border-[#d6d3d1] font-semibold" />
          <Button size="sm" variant="danger" disabled={running > 0} onClick={() => setAskingFor(chosen)}>Цуцлах</Button>
          <Button size="sm" variant="ghost" disabled={running > 0} onClick={() => { setError(null); pick(() => new Set()); }}>Болих</Button>
        </>
      )}
      {error && <div className="w-full"><ErrorNote>{error}</ErrorNote></div>}
    </div>
  );
}
