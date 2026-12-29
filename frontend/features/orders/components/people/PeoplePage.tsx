"use client";

import Link from "next/link";
import { useState } from "react";
import { MoreHorizontal, Plus } from "lucide-react";
import { OrderExportPanel } from "@/components/admin/OrderExportPanel";
import { SearchField } from "@/components/admin/SearchField";
import { PageHead } from "@/components/admin/shared";
import { Button, buttonClass, Empty, ErrorNote, IconButton, LinkPending, Skeleton, Stale, Tabs } from "@/components/ui";
import { canViewReports, isFullAdmin } from "@/lib/admin-role";
import { useAdminSession } from "@/lib/admin-session";
import { adminApi } from "@/lib/api";
import { downloadOrdersExcel, printOrders, type OrderExportSelection } from "@/lib/printing/orderExport";
import { useToast } from "@/lib/toast";
import { updateWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import type { PeopleSub, PeopleTab } from "@/types";
import type { People, PeopleFilters } from "../../hooks/usePeople";
import { EMPTY_TEXT, PEOPLE_TABS, SUB_LABEL, SUBS_OF, TAB_LABEL } from "../../lib/people";
import { PeopleList } from "./PeopleList";

type ExportMode = "print" | "excel";
const LIMIT = 500;

/** «Захиалга»: Захиалсан, Ирсэн, Олгосон. Нэг хүн нэг мөр, цэс бүрд зөвхөн тэр төлөвийн бараа. Төлөөгүй, цуцлагдсан нь «…» цэсэнд. */
export function PeoplePage({ filters, search, people, onOpen }: { filters: PeopleFilters; search: string; people: People; onOpen: (id: string) => void }) {
  const { tab, sub, q } = filters, { list, loading, fresh, moreLoading, error, load, loadMore, counts, subs } = people;
  const { user } = useAdminSession();
  const toast = useToast();
  const [more, setMore] = useState(false);
  const [exporting, setExporting] = useState<ExportMode | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const canWrite = isFullAdmin(user?.role), rows = list?.rows ?? [];
  const elsewhere = PEOPLE_TABS.filter((id) => id !== tab && (counts?.[id] ?? 0) > 0);

  const runExport = async (columns: OrderExportSelection) => {
    if (!exporting) return;
    setExportError(null);
    try {
      const { data } = await adminApi.exportOrders({ tab, sub: sub ?? undefined, q: q || undefined, limit: LIMIT });
      if (data.length === 0) return setExportError("Хэвлэх, татах захиалга олдсонгүй.");
      if (exporting === "excel") downloadOrdersExcel(data, undefined, columns);
      else printOrders(data, columns);
      toast.success(`${data.length} захиалга ${exporting === "excel" ? "Excel-д татагдлаа" : "хэвлэхэд бэлэн"}.${data.length === LIMIT ? " Нэг удаад 500 хүртэл: шүүж хэсэглэнэ үү." : ""}`);
    } catch (e) {
      setExportError(e instanceof Error ? e.message : "Гүйцэтгэж чадсангүй.");
    }
  };
  const show = (mode: ExportMode) => { setExportError(null); setExporting(exporting === mode ? null : mode); };
  const other = (href: string, label: string) => <Link href={`/workspace/shop?${href}${q ? `&q=${encodeURIComponent(q)}` : ""}`} prefetch={false} className={buttonClass({ size: "sm", variant: "outline" })}>{label}<LinkPending /></Link>;

  return (
    <div>
      <PageHead
        title="Захиалга"
        actions={<>
          {canWrite && <Link href="/workspace/shop/orders/new" prefetch={false} className={`${buttonClass({ size: "sm" })} lg:hidden`}><Plus className="size-5" aria-hidden />Нэмэх<LinkPending /></Link>}
          <IconButton label="Бусад захиалга, үйлдэл" aria-expanded={more} onClick={() => setMore(!more)} className={`size-12! border ${more ? "border-secondary bg-primary-soft" : "border-[#d6d3d1] bg-bg"}`}><MoreHorizontal className="size-6" aria-hidden /></IconButton>
        </>}
      />
      {more && (
        <div role="group" aria-label="Бусад захиалга, үйлдэл" className="mb-4 flex flex-wrap gap-2 rounded-[14px] border border-line bg-bg p-3.5">
          {other("status=NEW", "Төлөөгүй")}
          {canViewReports(user?.role) && other("claimed=1", "Төлбөр шалгах")}
          {other("stage=cancelled", "Цуцлагдсан")}
          {other("deleted=1", "Устсан")}
          {other("list=1", canWrite ? "Олноор цуцлах, багцлах" : "Бүх захиалга")}
          <Button size="sm" variant={exporting === "excel" ? "primary" : "outline"} aria-expanded={exporting === "excel"} onClick={() => show("excel")}>Excel</Button>
          <Button size="sm" variant={exporting === "print" ? "primary" : "outline"} aria-expanded={exporting === "print"} onClick={() => show("print")}>Хэвлэх</Button>
        </div>
      )}
      {exporting && (
        <>
          <p className="mt-0 mb-2 text-[15px] text-ink-2">«{TAB_LABEL[tab]}{sub ? `, ${SUB_LABEL[sub].toLowerCase()}` : ""}» бараатай захиалгууд{q && ", хайлтын дагуу"}.</p>
          <OrderExportPanel excel={exporting === "excel"} confirmLabel={exporting === "excel" ? "Excel татах" : "Хэвлэх"} onConfirm={runExport} />
          {exportError && <div className="mb-4"><ErrorNote>{exportError}</ErrorNote></div>}
        </>
      )}
      <SearchField value={search} onChange={(value) => updateWorkspaceQuery({ q: value || null }, true)} placeholder="Нэр, утас, бараа" className="mb-3.5 lg:max-w-[420px]" />

      <div className="lg:overflow-clip lg:rounded-[14px] lg:border lg:border-line lg:bg-bg">
        <Tabs<PeopleTab> fit label="Захиалгын цэс" className="max-lg:mb-3 lg:px-3" value={tab} onChange={(next) => updateWorkspaceQuery({ tab: next === "ordered" ? null : next, sub: null })} items={PEOPLE_TABS.map((id) => ({ id, label: TAB_LABEL[id], count: counts?.[id] }))} />
        {SUBS_OF[tab].length > 0 && <Tabs<PeopleSub | ""> chips label="Дэд шүүлт" className="max-lg:-mx-4 max-lg:mb-3.5 max-lg:px-4 lg:border-b lg:border-line lg:px-5 lg:py-3" value={sub ?? ""} onChange={(next) => updateWorkspaceQuery({ sub: next || null })} items={[{ id: "", label: "Бүгд" }, ...SUBS_OF[tab].map((id) => ({ id, label: SUB_LABEL[id], count: subs?.[id] }))]} />}
        {error && <div className="mb-3 lg:m-4"><ErrorNote onRetry={load}>{error}</ErrorNote></div>}
        <Stale busy={list !== null && (loading || !fresh) && !error}>
          {list === null ? !error && <div aria-hidden className="flex flex-col gap-2.5 lg:gap-0">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-[228px] rounded-[14px] lg:m-3 lg:h-[56px]" />)}</div>
            : rows.length > 0 ? <PeopleList rows={rows} tab={tab} onOpen={onOpen} />
            : (
              <Empty>
                {q ? `Хайсан хүн, бараа «${TAB_LABEL[tab]}» цэсэнд алга.` : EMPTY_TEXT[tab]}
                {q && <span className="mt-1 flex flex-wrap justify-center gap-2">
                  {elsewhere.map((id) => <Button key={id} size="sm" variant="outline" onClick={() => updateWorkspaceQuery({ tab: id === "ordered" ? null : id, sub: null })}>{TAB_LABEL[id]}, {counts![id]}</Button>)}
                  {other("list=1", "Төлөөгүй, цуцлагдсанаас хайх")}
                </span>}
              </Empty>
            )}
        </Stale>
        {list && fresh && list.page < list.pages && <div className="flex justify-center pt-4 lg:border-t lg:border-line lg:py-4"><Button variant="outline" onClick={loadMore} loading={moreLoading}>Цааш үзэх, {list.total - rows.length} үлдсэн</Button></div>}
      </div>
    </div>
  );
}
