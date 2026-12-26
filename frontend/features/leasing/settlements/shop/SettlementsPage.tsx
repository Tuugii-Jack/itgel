"use client";

import Link from "next/link";
import { Download } from "lucide-react";
import { PageHead, Panel } from "@/components/admin/shared";
import { Button, Empty, ErrorNote, LinkPending, Stale, Tabs } from "@/components/ui";
import { OrderDetail } from "@/features/orders/components/OrderDetail";
import { isFullAdmin } from "@/lib/admin-role";
import { useAdminSession } from "@/lib/admin-session";
import { adminApi } from "@/lib/api";
import { money } from "@/lib/format";
import { useDeferredReload } from "@/lib/useDeferredReload";
import { updateWorkspaceQuery, useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import { clearFilters, countText, downloadLines, isFiltered, ListSkeleton, MoreRows, SettlementFilters, SettlementStats } from "../parts";
import { PaymentList } from "../PaymentList";
import { UnpaidList } from "../UnpaidList";
import type { SettleTab } from "../useSettlements";
import { BankPayment } from "./BankPayment";
import { MissingOwners } from "./MissingOwners";
import { useShopSettlements } from "./useShopSettlements";

const openOrder = (id: string) => updateWorkspaceQuery({ order: id });

/** Лизингийн тооцоо: лизингээр зарсан барааны үнийг лизингээс авна. Дансны орлогыг зөвхөн ADMIN, хоёр алхмаар бүртгэнэ. */
export function SettlementsPage() {
  const { user } = useAdminSession();
  const canBank = user?.role === "ADMIN";
  const page = useShopSettlements(canBank);
  const { tab, owner, summary, pending, operators, options, extras, lines, history } = page;
  const [orderId] = useWorkspaceQuery("order");
  const orderChanged = useDeferredReload(() => Promise.all([page.reload(), extras.reload()]).then(() => undefined), !orderId);

  const rows = lines.list?.rows ?? [];
  const filtered = isFiltered(page);

  return (
    <>
      {orderId && <OrderDetail orderId={orderId} api={adminApi} canWrite={isFullAdmin(user?.role)} workspace="shop" backLabel="Лизингийн тооцоо" onClose={() => updateWorkspaceQuery({ order: null })} onChanged={orderChanged} />}
      {/* Захиалга нээлттэй байхад ч үлдэнэ: сонголт, бичиж байсан зүйл арилахгүй. */}
      <div hidden={Boolean(orderId)}>
        <PageHead
          title="Лизингийн тооцоо"
          hint="Лизингээр зарсан барааны үнийг лизингээс авна."
          back={{ label: "Цэс", href: "/workspace/shop/menu", phone: true }}
          actions={tab === "" && <Button size="sm" variant="outline" disabled={!lines.fresh || rows.length === 0} onClick={() => downloadLines(rows)}><Download className="size-[18px]" aria-hidden />CSV татах</Button>}
        />
        <div className="flex flex-col gap-3.5 lg:gap-5">
          <SettlementStats page={page} total="Нийт авах" waiting="Баталгаа хүлээж байгаа" />

          {extras.error && <ErrorNote onRetry={extras.reload}>{extras.error}</ErrorNote>}
          {extras.data && extras.data.missing.orderCount > 0 && operators.data && (
            <MissingOwners key={extras.data.missing.orders.map((order) => order.id).join()} missing={extras.data.missing} operators={operators.data} onOpen={openOrder} onAssigned={() => Promise.all([extras.reload(), page.reload()])} />
          )}

          <div className="lg:overflow-clip lg:rounded-[14px] lg:border lg:border-line lg:bg-bg">
            <Tabs className="max-lg:-mx-4 max-lg:mb-3.5 max-lg:px-4 lg:px-3" label="Тооцооны хэсэг" value={tab} onChange={(next: SettleTab) => { updateWorkspaceQuery({ tab: next || null }); if (next === "pending" && pending.fresh) void pending.reload(); }} items={[
              { id: "", label: "Авах", count: tab === "" && lines.fresh ? lines.list?.totals.count : summary.data?.totalUnpaidCount },
              { id: "pending", label: "Баталгаа хүлээж байгаа", count: pending.data?.length },
              { id: "history", label: "Түүх" },
            ]} />
            <div className="flex flex-col gap-3 pb-3.5 lg:px-5 lg:py-3.5">
              <SettlementFilters page={page} noOwner={canBank && tab === "" ? "Хариуцагч сонгоно уу" : "Бүх хариуцагч"} dayText="Дээрх тооны өдөр" />
              {operators.error && <ErrorNote onRetry={operators.reload}>{operators.error}</ErrorNote>}
              {options.error && <ErrorNote onRetry={options.reload}>{options.error}</ErrorNote>}
              {tab !== "pending" && (
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 text-[15px] text-ink-2">
                  <span className="tnum">{countText(page)}</span>
                  {filtered && <Button size="sm" variant="ghost" onClick={clearFilters}>Шүүлт цэвэрлэх</Button>}
                </div>
              )}
              {canBank && tab === "" && (page.canSelect ? (
                <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" disabled={!page.canPick || rows.length === 0} onClick={page.pickAll}>Харагдаж байгааг сонгох</Button>{page.selected.size > 0 && <Button size="sm" variant="ghost" onClick={page.clear}>Сонголт цэвэрлэх</Button>}</div>
              ) : !owner && <p className="m-0 text-[15px] leading-[1.45] text-ink-2">Лизингээс дансаар орсон мөнгийг бүртгэхдээ хариуцагчаа сонгоод тооцоогоо чагтална. QPay-ээр төлснийг энд давхар бүртгэхгүй.</p>)}
            </div>

            <div className="lg:border-t lg:border-line">
              {tab === "" && <>
                {lines.error && <div className="mb-3 lg:m-4"><ErrorNote onRetry={lines.reload}>{lines.error}</ErrorNote></div>}
                <Stale busy={lines.list !== null && !lines.fresh && !lines.error}>
                  {lines.list === null ? !lines.error && <ListSkeleton /> : rows.length === 0 ? <Empty>{filtered || owner ? "Шүүлтэд тохирох тооцоо алга." : "Авах үлдэгдэл алга."}</Empty> : <UnpaidList page={page} lines={rows} onOpen={openOrder} />}
                </Stale>
                {lines.fresh && lines.list?.nextCursor && <MoreRows loading={lines.moreLoading} onClick={lines.loadMore}>Дараагийн мөрүүд</MoreRows>}
              </>}
              {tab === "pending" && <>
                {pending.error && <div className="mb-3 lg:m-4"><ErrorNote onRetry={pending.reload}>{pending.error}</ErrorNote></div>}
                <Stale busy={pending.data !== null && !pending.fresh && !pending.error}>
                  {pending.data === null ? !pending.error && <ListSkeleton /> : pending.data.length === 0 ? <Empty>Баталгаа хүлээж байгаа төлбөр алга.</Empty> : <PaymentList payments={pending.data} onOpen={openOrder} actions={canBank ? { locked: !pending.fresh, once: page.once } : undefined} />}
                </Stale>
              </>}
              {tab === "history" && <>
                {history.error && <div className="mb-3 lg:m-4"><ErrorNote onRetry={history.reload}>{history.error}</ErrorNote></div>}
                <Stale busy={history.list !== null && !history.fresh && !history.error}>
                  {history.list === null ? !history.error && <ListSkeleton /> : history.list.rows.length === 0 ? <Empty>Энэ шүүлтээр төлөлт алга.</Empty> : <PaymentList payments={history.list.rows} onOpen={openOrder} />}
                </Stale>
                {history.fresh && history.list?.nextCursor && <MoreRows loading={history.moreLoading} onClick={history.loadMore}>Дараагийн түүх</MoreRows>}
              </>}
            </div>
            {tab === "" && page.canSelect && <BankPayment page={page} />}
          </div>

          {extras.data && extras.data.exceptions.length > 0 && (
            <Panel title="Мөнгөний зөрүү, хоцорсон төлбөр" aside={<Link href="/workspace/shop/payment-alerts" prefetch={false} className="relative inline-flex min-h-11 items-center font-semibold text-secondary">Шалгах төлбөр нээх<LinkPending /></Link>} className="overflow-clip">
              <ul className="tnum m-0 list-none p-0 text-[15px] leading-[1.45]">{extras.data.exceptions.map((row) => <li key={row.id} className="border-t border-line px-4 py-3 wrap-anywhere first:border-t-0 lg:px-6"><strong className="font-semibold">{row.label}, {money(row.amount)}</strong><span className="block text-ink-2 empty:hidden">{[row.qpayInvoiceId && `нэхэмжлэл ${row.qpayInvoiceId}`, row.reference && `гүйлгээ ${row.reference}`, row.note].filter(Boolean).join(", ")}</span></li>)}</ul>
            </Panel>
          )}
          {extras.data && extras.data.holds.count > 0 && <Panel title="Төлөөгүй бэлэн захиалгын нөөц"><p className="m-0 px-4 py-4 text-[15px] leading-[1.45] text-ink-2 lg:px-6">{extras.data.holds.unpaidCancelHours} цаг өнгөрсөн, төлөөгүй {extras.data.holds.count} мөр бараа нөөц барьж байна. Энд зөвхөн харагдана.</p></Panel>}
        </div>
      </div>
    </>
  );
}
