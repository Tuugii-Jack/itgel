"use client";

import Link from "next/link";
import { Download, SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import { PageHead, Panel } from "@/components/admin/shared";
import { SearchField } from "@/components/admin/SearchField";
import { Stats } from "@/components/admin/Stats";
import { Button, Empty, ErrorNote, Field, Input, LinkPending, Select, Skeleton, Stale, Tabs } from "@/components/ui";
import { OrderDetail } from "@/features/orders/components/OrderDetail";
import { isFullAdmin } from "@/lib/admin-role";
import { useAdminSession } from "@/lib/admin-session";
import { adminApi } from "@/lib/api";
import { dayLabel, money, num } from "@/lib/format";
import { noonOf } from "@/lib/month";
import { downloadReportCsv } from "@/lib/reportCsv";
import { useDeferredReload } from "@/lib/useDeferredReload";
import { updateWorkspaceQuery, useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import { DISPLAY_STATUS_OPTIONS } from "../types";
import { BankPayment } from "./BankPayment";
import { MissingOwners } from "./MissingOwners";
import { PaymentList } from "./PaymentList";
import { UnpaidList } from "./UnpaidList";
import { RESULT_OPTIONS, useShopSettlements, type SettleTab } from "./useShopSettlements";

const openOrder = (id: string) => updateWorkspaceQuery({ order: id });
const CLEAR = { q: null, status: null, from: null, to: null, result: null };

/** Лизингийн тооцоо: лизингээр зарсан барааны үнийг лизингээс авна. Дансны орлогыг зөвхөн ADMIN, хоёр алхмаар бүртгэнэ. */
export function SettlementsPage() {
  const { user } = useAdminSession();
  const canBank = user?.role === "ADMIN";
  const page = useShopSettlements(canBank);
  const { today, tab, day, from, to, status, result, q, owner, summary, pending, operators, options, extras, lines, history } = page;
  const [orderId] = useWorkspaceQuery("order");
  const [filtering, setFiltering] = useState(Boolean(from || to || status || day !== today));
  const orderChanged = useDeferredReload(() => Promise.all([page.reload(), extras.reload()]).then(() => undefined), !orderId);
  const set = (values: Record<string, string | null>) => updateWorkspaceQuery(values);

  const rows = lines.list?.rows ?? [];
  const totals = lines.list?.totals;
  const list = tab === "" ? lines : history;
  const filtered = tab === "" ? Boolean(q || status || from || to) : tab === "history" && Boolean(result || from || to);
  const on = day === today ? "Өнөөдөр" : `${dayLabel(noonOf(day))}-нд`;
  const numbers = summary.data;
  const csv = () => downloadReportCsv("itgel-settlements.csv", ["Захиалга", "Хэрэглэгч", "Бараа", "Ширхэг", "Нийт", "Орсон", "Үлдэгдэл", "Төлөв"], rows.map((line) => [line.orderCode, line.customerName, line.productName, line.qty, line.amount, line.paidAmount, line.remainingAmount, line.statusLabel]));

  return (
    <>
      {orderId && <OrderDetail orderId={orderId} api={adminApi} canWrite={isFullAdmin(user?.role)} workspace="shop" backLabel="Лизингийн тооцоо" onClose={() => updateWorkspaceQuery({ order: null })} onChanged={orderChanged} />}
      {/* Захиалга нээлттэй байхад ч үлдэнэ: сонголт, бичиж байсан зүйл арилахгүй. */}
      <div hidden={Boolean(orderId)}>
        <PageHead
          title="Лизингийн тооцоо"
          hint="Лизингээр зарсан барааны үнийг лизингээс авна."
          back={{ label: "Цэс", href: "/workspace/shop/menu", phone: true }}
          actions={tab === "" && <Button size="sm" variant="outline" disabled={!lines.fresh || rows.length === 0} onClick={csv}><Download className="size-[18px]" aria-hidden />CSV татах</Button>}
        />
        <div className="flex flex-col gap-3.5 lg:gap-5">
          {summary.error && <ErrorNote onRetry={summary.reload}>{summary.error}</ErrorNote>}
          {numbers ? (
            <Stale busy={!summary.fresh && !summary.error}><Stats label="Тооцооны нийлбэр" items={[
              { label: "Нийт авах", value: money(numbers.totalUnpaidRemaining), tone: numbers.totalUnpaidRemaining > 0 ? "warn" : undefined },
              { label: `${on} үүссэн`, value: money(numbers.createdOnDayAmount), note: numbers.createdOnDayOrders > 0 ? `${numbers.createdOnDayOrders} захиалга` : undefined },
              { label: `${on} төлсөн`, value: money(numbers.paidOnDayAmount), note: [numbers.paidOnDayCount > 0 && `${numbers.paidOnDayCount} гүйлгээ`, numbers.paidUnknownCount && `${numbers.paidUnknownCount} нь огноогүй`].filter(Boolean).join(", ") || undefined },
              { label: "Баталгаа хүлээж байгаа", value: money(numbers.pendingBankAmount), note: numbers.pendingQpayAmount ? `QPay ${money(numbers.pendingQpayAmount)}` : undefined },
            ]} /></Stale>
          ) : !summary.error && <Skeleton className="h-[170px] rounded-[14px] lg:h-[96px]" />}

          {extras.error && <ErrorNote onRetry={extras.reload}>{extras.error}</ErrorNote>}
          {extras.data && extras.data.missing.orderCount > 0 && operators.data && (
            <MissingOwners key={extras.data.missing.orders.map((order) => order.id).join()} missing={extras.data.missing} operators={operators.data} onOpen={openOrder} onAssigned={() => Promise.all([extras.reload(), page.reload()])} />
          )}

          <div className="lg:overflow-clip lg:rounded-[14px] lg:border lg:border-line lg:bg-bg">
            <Tabs className="max-lg:-mx-4 max-lg:mb-3.5 max-lg:px-4 lg:px-3" label="Тооцооны хэсэг" value={tab} onChange={(next: SettleTab) => { set({ tab: next || null }); if (next === "pending" && pending.fresh) void pending.reload(); }} items={[
              { id: "", label: "Авах", count: tab === "" && lines.fresh ? totals?.count : numbers?.totalUnpaidCount },
              { id: "pending", label: "Баталгаа хүлээж байгаа", count: pending.data?.length },
              { id: "history", label: "Түүх" },
            ]} />
            <div className="flex flex-col gap-3 pb-3.5 lg:px-5 lg:py-3.5">
              <div className="flex flex-wrap items-end gap-2.5">
                {tab === "" && <SearchField value={q} onChange={(value) => updateWorkspaceQuery({ q: value || null }, true)} placeholder="Захиалга, хэрэглэгч, бараа" className="min-w-0 flex-1 basis-60" />}
                <div className="min-w-0 flex-1 basis-48 lg:max-w-[260px]"><Field label="Хариуцагч"><Select value={owner} onChange={(value) => set({ owner: value || null })}>
                  <option value="">{canBank && tab === "" ? "Хариуцагч сонгоно уу" : "Бүх хариуцагч"}</option>
                  {operators.data?.map((operator) => <option key={operator.id} value={operator.id}>{operator.name}{operator.isActive ? "" : ", идэвхгүй"}</option>)}
                </Select></Field></div>
                {tab === "history" && <div className="min-w-0 flex-1 basis-40 lg:max-w-[200px]"><Field label="Төлөв"><Select value={result} onChange={(value) => set({ result: value || null })}>{RESULT_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</Select></Field></div>}
                <Button variant="outline" aria-expanded={filtering} className={`min-h-[52px]! ${from || to || (tab === "" && status) || day !== today ? "border-secondary!" : ""}`} onClick={() => setFiltering(!filtering)}><SlidersHorizontal className="size-5" aria-hidden />{tab === "" ? "Огноо, төлөв" : "Огноо"}</Button>
              </div>
              {filtering && (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <Field label="Дээрх тооны өдөр"><Input type="date" value={day} onChange={(value) => set({ day: value && value !== today ? value : null })} /></Field>
                  {tab !== "pending" && <><Field label="Эхлэх"><Input type="date" value={from} onChange={(value) => set({ from: value || null })} /></Field><Field label="Дуусах"><Input type="date" value={to} onChange={(value) => set({ to: value || null })} /></Field></>}
                  {tab === "" && <Field label="Төлөв"><Select value={status} onChange={(value) => set({ status: value || null })}>{DISPLAY_STATUS_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</Select></Field>}
                </div>
              )}
              {operators.error && <ErrorNote onRetry={operators.reload}>{operators.error}</ErrorNote>}
              {options.error && <ErrorNote onRetry={options.reload}>{options.error}</ErrorNote>}
              {tab !== "pending" && (
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 text-[15px] text-ink-2">
                  <span className="tnum">{!list.fresh ? (list.error ? "" : "Уншиж байна…") : tab === "" ? `${num(totals!.count)} мөр, үлдэгдэл ${money(totals!.remainingAmount)}${rows.length < totals!.count ? `, ${num(rows.length)} нь харагдаж байна` : ""}` : `${num(history.list!.totals.count)} төлөлт`}</span>
                  {filtered && <Button size="sm" variant="ghost" onClick={() => set(CLEAR)}>Шүүлт цэвэрлэх</Button>}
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
                  {lines.list === null ? !lines.error && <Rows /> : rows.length === 0 ? <Empty>{filtered || owner ? "Шүүлтэд тохирох тооцоо алга." : "Авах үлдэгдэл алга."}</Empty> : <UnpaidList page={page} lines={rows} onOpen={openOrder} />}
                </Stale>
                {lines.fresh && lines.list?.nextCursor && <More loading={lines.moreLoading} onClick={lines.loadMore}>Дараагийн мөрүүд</More>}
              </>}
              {tab === "pending" && <>
                {pending.error && <div className="mb-3 lg:m-4"><ErrorNote onRetry={pending.reload}>{pending.error}</ErrorNote></div>}
                <Stale busy={pending.data !== null && !pending.fresh && !pending.error}>
                  {pending.data === null ? !pending.error && <Rows /> : pending.data.length === 0 ? <Empty>Баталгаа хүлээж байгаа төлбөр алга.</Empty> : <PaymentList payments={pending.data} onOpen={openOrder} actions={canBank ? { locked: !pending.fresh, once: page.once } : undefined} />}
                </Stale>
              </>}
              {tab === "history" && <>
                {history.error && <div className="mb-3 lg:m-4"><ErrorNote onRetry={history.reload}>{history.error}</ErrorNote></div>}
                <Stale busy={history.list !== null && !history.fresh && !history.error}>
                  {history.list === null ? !history.error && <Rows /> : history.list.rows.length === 0 ? <Empty>Энэ шүүлтээр төлөлт алга.</Empty> : <PaymentList payments={history.list.rows} onOpen={openOrder} />}
                </Stale>
                {history.fresh && history.list?.nextCursor && <More loading={history.moreLoading} onClick={history.loadMore}>Дараагийн түүх</More>}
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

const Rows = () => <div aria-hidden className="flex flex-col gap-2.5 lg:gap-0">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-[190px] rounded-[14px] lg:m-3 lg:h-[52px]" />)}</div>;

function More({ children, loading, onClick }: { children: string; loading: boolean; onClick: () => Promise<void> }) {
  return <div className="flex justify-center pt-4 lg:border-t lg:border-line lg:py-4"><Button variant="outline" loading={loading} onClick={onClick}>{children}</Button></div>;
}
