"use client";

import { Download } from "lucide-react";
import { useState } from "react";
import { PageHead, Panel } from "@/components/admin/shared";
import { Empty, ErrorNote, LinkButton, Skeleton, Stale, Tabs } from "@/components/ui";
import { OrderDetail } from "@/features/orders/components/OrderDetail";
import { canWriteLeasingMoney, isOwner } from "@/lib/admin-role";
import { useAdminSession } from "@/lib/admin-session";
import { leasingApi } from "@/lib/api";
import { useDeferredReload } from "@/lib/useDeferredReload";
import { updateWorkspaceQuery, useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import { clearFilters, countText, downloadLines, isFiltered, ListSkeleton, MoreRows, SettlementFilters, SettlementStats } from "../parts";
import { PaymentList } from "../PaymentList";
import type { SettlementPayment } from "../types";
import type { SettleTab } from "../useSettlements";
import { InvoiceActions, InvoiceCode, InvoicePanel } from "./Invoice";
import { PayList } from "./PayList";
import { PayPanel } from "./PayPanel";
import { useItgel } from "./useItgel";

const openOrder = (id: string) => updateWorkspaceQuery({ order: id });

/** Лизингийн портал: лизингээр зарсан барааны үнийг Итгэлд QPay-ээр төлнө. Дансны орлогыг зөвхөн үндсэн ADMIN бүртгэдэг (`shop/`). */
export function ItgelPage() {
  const { user } = useAdminSession();
  const owner = isOwner(user?.role);
  const page = useItgel(canWriteLeasingMoney(user?.role), owner);
  const { tab, summary, pending, operators, lines, history, active } = page;
  const [orderId] = useWorkspaceQuery("order");
  const orderChanged = useDeferredReload(page.reload, !orderId);
  // Ачаалахад нээлттэй байсан нэхэмжлэл рүү хуудас үсрэхгүй: зөвхөн сая үүсгэсэн, сонгож нээсэн рүү.
  // Жагсаалт ирэхээс өмнө төлсөн бол эхний нэхэмжлэл нь аль хэдийн сая үүсгэснийх.
  const [atOpen, setAtOpen] = useState<string | null | undefined>(undefined);
  if (atOpen === undefined && (pending.data || page.acted)) setAtOpen(page.acted ? null : active?.id ?? null);

  const rows = lines.list?.rows ?? [];
  const filtered = isFiltered(page);
  const footer = (payment: SettlementPayment) => {
    if (payment.method !== "QPAY") return <p className="mt-3 mb-0 text-[15px] leading-[1.45] text-ink-2">Үндсэн админ дансаа шалгаж байна.</p>;
    if (!page.mayPay) return null;
    const open = active?.id === payment.id;
    return <div className="mt-3 flex max-w-[460px] flex-col gap-3">{open && <InvoiceCode invoice={active.invoice} />}<InvoiceActions page={page} active={open ? active : { id: payment.id, amount: payment.amount, invoice: payment.invoice }} /></div>;
  };

  return (
    <>
      {orderId && <OrderDetail orderId={orderId} api={leasingApi} canWrite={canWriteLeasingMoney(user?.role)} workspace="leasing" backLabel="Итгэлд төлөх" onClose={() => updateWorkspaceQuery({ order: null })} onChanged={orderChanged} />}
      {/* Захиалга нээлттэй байхад ч үлдэнэ: сонголт арилахгүй. */}
      <div hidden={Boolean(orderId)} className="@container">
        <PageHead title="Итгэлд төлөх" hint="Лизингээр зарсан барааны үнийг дэлгүүрт төлнө." back={{ label: "Цэс", href: "/workspace/leasing/menu", phone: true }} />
        <div className="flex flex-col gap-3.5 lg:gap-5">
          <div className="lg:rounded-[14px] lg:border lg:border-line lg:bg-bg">
            <Tabs className="max-lg:-mx-4 max-lg:mb-3.5 max-lg:px-4 lg:px-3" label="Тооцооны хэсэг" value={tab} onChange={(next: SettleTab) => { updateWorkspaceQuery({ tab: next || null }); if (next === "pending" && pending.fresh) void pending.reload(); }} items={[
              { id: "", label: "Төлөх", count: tab === "" && lines.fresh ? lines.list?.totals.count : summary.data?.totalUnpaidCount },
              { id: "pending", label: "Хүлээгдэж байгаа", count: pending.data?.length },
              { id: "history", label: "Төлсөн" },
            ]} />
            <fieldset disabled={page.busy} className="m-0 flex min-w-0 flex-col gap-3 border-0 p-0 lg:px-5 lg:py-3.5">
              <SettlementFilters page={page} noOwner={owner ? (tab === "" ? "Хариуцагч сонгоно уу" : "Бүх хариуцагч") : undefined} dayText="Доорх тооны өдөр" />
              {operators.error && <ErrorNote onRetry={operators.reload}>{operators.error}</ErrorNote>}
              {owner && !page.mayPay && <p className="m-0 text-[15px] leading-[1.45] text-ink-2">Төлөхийн тулд эхлээд хариуцагчаа сонгоно. Өөр хүний өрийг нэг төлбөрт нийлүүлэхгүй.</p>}
            </fieldset>
          </div>

          {page.closedNote && <ErrorNote>{page.closedNote}</ErrorNote>}
          {/* Нээлттэй нэхэмжлэл уншигдаагүйг мэдэхгүй өнгөрвөл дахин төлж болзошгүй. */}
          {tab === "" && pending.error && <ErrorNote onRetry={pending.reload}>{pending.error}</ErrorNote>}
          {tab === "" && (
            <div className="flex flex-col gap-3.5 lg:grid lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] lg:grid-rows-[auto_1fr] lg:gap-5">
              {active && <InvoicePanel key={active.id} page={page} active={active} jump={atOpen !== undefined && active.id !== atOpen} className="lg:col-start-2" />}
              <Panel className="min-w-0 self-start overflow-clip lg:col-start-1 lg:row-span-2 lg:row-start-1">
                <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 border-b border-line px-3.5 py-3 text-[15px] text-ink-2 lg:px-5">
                  <span className="tnum">{countText(page)}</span>
                  <span className="flex flex-wrap items-center gap-x-5 gap-y-1">
                    {page.canSelect && <LinkButton className="max-sm:-my-2.5" disabled={!page.canPick || rows.length === 0} onClick={page.pickAll}>Бүгдийг сонгох</LinkButton>}
                    {page.selected.size > 0 && <LinkButton className="max-sm:-my-2.5" disabled={page.busy} onClick={page.clear}>Цэвэрлэх</LinkButton>}
                    {filtered && <LinkButton className="max-sm:-my-2.5" onClick={clearFilters}>Шүүлт цэвэрлэх</LinkButton>}
                    <LinkButton className="max-sm:-my-2.5" disabled={!lines.fresh || rows.length === 0} onClick={() => downloadLines(rows)}><span className="inline-flex items-center gap-1.5"><Download className="size-[18px]" aria-hidden />CSV</span></LinkButton>
                  </span>
                </div>
                {lines.error && <div className="p-3.5 lg:px-5"><ErrorNote onRetry={lines.reload}>{lines.error}</ErrorNote></div>}
                <Stale busy={lines.list !== null && !lines.fresh && !lines.error}>
                  {lines.list === null ? !lines.error && <div aria-hidden className="flex flex-col gap-3 p-3.5 lg:px-5">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-[58px]" />)}</div>
                    : rows.length === 0 ? <Empty>{filtered || page.owner ? "Шүүлтэд тохирох тооцоо алга." : "Төлөх үлдэгдэл алга."}</Empty> : <PayList page={page} lines={rows} onOpen={openOrder} />}
                </Stale>
                {lines.fresh && lines.list?.nextCursor && <div className="border-t border-line pb-4 lg:border-t-0 lg:pb-0"><MoreRows loading={lines.moreLoading} onClick={lines.loadMore}>Дараагийн мөрүүд</MoreRows></div>}
              </Panel>
              <PayPanel page={page} className="lg:sticky lg:top-[95px] lg:col-start-2 lg:self-start" />
            </div>
          )}
          {tab === "pending" && (
            <div className="lg:overflow-clip lg:rounded-[14px] lg:border lg:border-line lg:bg-bg">
              {pending.error && <div className="mb-3 lg:m-4"><ErrorNote onRetry={pending.reload}>{pending.error}</ErrorNote></div>}
              <Stale busy={pending.data !== null && !pending.fresh && !pending.error}>
                {pending.data === null ? !pending.error && <ListSkeleton /> : pending.data.length === 0 ? <Empty>Хүлээгдэж байгаа төлбөр алга.</Empty> : <PaymentList payments={pending.data} onOpen={openOrder} footer={footer} />}
              </Stale>
            </div>
          )}
          {tab === "history" && (
            <div className="lg:overflow-clip lg:rounded-[14px] lg:border lg:border-line lg:bg-bg">
              <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-1 text-[15px] text-ink-2 max-lg:mb-3 lg:border-b lg:border-line lg:px-5 lg:py-3"><span className="tnum">{countText(page)}</span>{filtered && <LinkButton className="max-sm:-my-2.5" onClick={clearFilters}>Шүүлт цэвэрлэх</LinkButton>}</div>
              {history.error && <div className="mb-3 lg:m-4"><ErrorNote onRetry={history.reload}>{history.error}</ErrorNote></div>}
              <Stale busy={history.list !== null && !history.fresh && !history.error}>
                {history.list === null ? !history.error && <ListSkeleton /> : history.list.rows.length === 0 ? <Empty>Энэ шүүлтээр төлөлт алга.</Empty> : <PaymentList payments={history.list.rows} onOpen={openOrder} />}
              </Stale>
              {history.fresh && history.list?.nextCursor && <MoreRows loading={history.moreLoading} onClick={history.loadMore}>Дараагийн түүх</MoreRows>}
            </div>
          )}
          <SettlementStats page={page} total="Нийт төлөх" waiting="Дансны баталгаа хүлээж байгаа" />
        </div>
      </div>
    </>
  );
}
