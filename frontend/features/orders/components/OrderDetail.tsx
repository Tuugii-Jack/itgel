"use client";

import { orderName } from "@/lib/orderName";
import { InternalNumber } from "./InternalNumber";
import { useState } from "react";
import Link from "next/link";
import { Download, Printer } from "lucide-react";
import { LeasingBadge, LeasingGoodsBadge, PageHead, Panel } from "@/components/admin/shared";
import { OrderQpayCard } from "@/components/admin/OrderQpay";
import { OrderExportPanel } from "@/components/admin/OrderExportPanel";
import { SmsPreviewDialog } from "@/components/leasing/SmsPreviewDialog";
import { Badge, Button, buttonClass, ErrorNote, LinkPending, Notice, ProgressStrip, Skeleton } from "@/components/ui";
import { LeasingOrderBody } from "@/features/leasing/components/LeasingOrderBody";
import { adminApi } from "@/lib/api";
import { useAdminSession } from "@/lib/admin-session";
import { customerNameLabel, money, recentLabel } from "@/lib/format";
import { hasCustomizedSms } from "@/lib/smsEditOnce";
import { useToast } from "@/lib/toast";
import { useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import { useOrderDetail, type OrderWorkspaceApi } from "../hooks/useOrderDetail";
import { Completion } from "./Completion";
import { CopyPayLink } from "./CopyPayLink";
import { EditOrder } from "./EditOrder";
import { OrderCustomer } from "./OrderCustomer";
import { OrderHistory } from "./OrderHistory";
import { OrderItems } from "./OrderItems";
import { PaymentSummary } from "./PaymentSummary";
import { RecordPayment } from "./RecordPayment";
import { RecordRefund } from "./RecordRefund";
import { SwapItem } from "./SwapItem";
import { isGoodsPaid } from "@/lib/orderPayLine";
import { STATE_STEPS, stepOf } from "../lib/states";
import { useStatusActions } from "./StatusActions";

/** Захиалгын дэлгэрэнгүй: үндсэн админ, лизингийн портал хоёулаа. Мөнгө, бараа, түүх нэг хуудсанд. */
export function OrderDetail({
  orderId,
  onClose,
  onChanged,
  api = adminApi,
  canWrite: canWriteProp,
  workspace: workspaceProp,
  backLabel = "Захиалга",
}: {
  orderId: string;
  onClose: () => void;
  onChanged: () => void;
  api?: OrderWorkspaceApi;
  canWrite?: boolean;
  workspace?: "shop" | "leasing";
  backLabel?: string;
}) {
  const { user } = useAdminSession();
  const toast = useToast();
  // Хаягт захиалгын id-тай: хөтчийн «Буцах» засварыг хаана, өөр захиалга засвартай нээгдэхгүй.
  const [editing, setEditing] = useWorkspaceQuery("edit");
  const [swapping, setSwapping] = useWorkspaceQuery("swap");
  const [stale, setStale] = useState<string | null>(null);
  const roleAllowsRecording = user?.role === "ADMIN" && workspaceProp !== "leasing";
  const detail = useOrderDetail({ orderId, onChanged, api, canWrite: canWriteProp, workspace: workspaceProp });
  const {
    order, ledger, qpay, qpayLoading, loading, busyKey, busy, error, failure, leasingPortal, lockShopPayments, canWritePayments, canWriteStatus,
    canCancelItems, shortfall, setShortfall, exportOpen, setExportOpen, exportBusy, smsOpen, setSmsOpen, smsDefault, smsTick,
    load, run, sendPaySms, changeStatus, revertStatus, runLocalExport,
  } = detail;
  const failureOf = (key: string) => (failure?.key === key ? failure.message : undefined);
  const handover = `/workspace/shop/handover?person=${order?.customer.id ?? ""}`;
  const status = useStatusActions({
    name: order ? orderName(order) : "",
    status: order?.status ?? "NEW",
    hasHandedOverItems: Boolean(order?.items.some((item) => !item.cancelled && item.handedOverAt)),
    disabled: busy,
    busyKey,
    onChange: changeStatus,
    onRevert: revertStatus,
    handoverHref: leasingPortal ? undefined : handover,
    allowHandover: !leasingPortal,
    error: failureOf("status"),
    shortfall,
    unpaid: (order?.dueAmount ?? 0) > 0 && order?.status === "NEW",
    mayPlace: user?.role === "ADMIN",
    goodsPaid: Boolean(order && isGoodsPaid(order)),
    onShortfallClose: () => setShortfall(null),
  });
  const back = { label: backLabel, onClick: onClose };

  if (!loading && error && (!order || !ledger || order.id !== orderId)) {
    return <><PageHead title="Захиалга" back={back} /><ErrorNote onRetry={load}>{error}</ErrorNote></>;
  }
  if (loading || !order || !ledger || order.id !== orderId) return <OrderDetailSkeleton back={back} />;

  const rules = leasingPortal || order.edit?.blocked ? null : order.edit;
  const canEdit = Boolean(rules) && (!rules!.addBlocked || Object.entries(rules!.lines).some(([id, blocked]) => !blocked && order.items.some((item) => item.id === id && !item.cancelled)));
  if (rules && canEdit && editing === order.id) {
    const close = () => { setStale(null); setEditing(null); };
    return (
      <EditOrder
        // Захиалга өөрчлөгдсөн бол шинэ байдлаас нь эхэлнэ.
        key={rules.version}
        order={order}
        rules={rules}
        notice={stale}
        onClose={close}
        onSaved={async () => { toast.success("Захиалга засагдлаа."); await load(true); onChanged(); close(); window.scrollTo(0, 0); }}
        onStale={async (message) => { setStale(message); if (await load(true, true)) onChanged(); }}
      />
    );
  }

  const swaps = leasingPortal ? undefined : order.edit?.swaps, swapItem = order.items.find((item) => item.id === swapping);
  if (swaps && swapItem && !swaps[swapItem.id]) {
    const close = () => { setStale(null); setSwapping(null); };
    return (
      <SwapItem
        // Захиалга өөрчлөгдсөн бол шинэ байдлаас нь эхэлнэ.
        key={`${swapItem.id}-${order.edit!.version}`}
        order={order}
        item={swapItem}
        notice={stale}
        onClose={close}
        onSaved={async () => { toast.success("Барааг солилоо."); await load(true); onChanged(); close(); window.scrollTo(0, 0); }}
        onStale={async (message) => { setStale(message); if (await load(true, true)) onChanged(); }}
      />
    );
  }

  const { totals } = ledger;
  const canRecord = roleAllowsRecording && ledger.manualPayment?.allowed === true && !order.debtClosedAt && totals.dueAmount > 0;
  const mixed = (order.states?.length ?? 0) > 1, stillOwes = !leasingPortal && order.status !== "NEW" && order.status !== "CANCELLED" && !order.debtClosedAt && !isGoodsPaid(order);
  const kind = leasingPortal ? null : order.isLeasing ? "лизингийн захиалга" : order.isResale ? "лизингийн бэлэн борлуулалт" : null;

  return (
    <div>
      <PageHead
        title={<span className="wrap-anywhere">{orderName(order)}</span>}
        back={back}
        hint={
          <span className="tnum flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>
              <strong className="font-semibold text-ink">{customerNameLabel(order.customer.name)}</strong>, {recentLabel(order.createdAt)} захиалсан{kind ? `, ${kind}` : ""},{" "}
              {order.batch
                ? canWriteStatus && !leasingPortal
                  ? <Link href={`/workspace/shop/batches?batch=${encodeURIComponent(order.batch.id)}`} prefetch={false} className="relative font-semibold">{order.batch.name}<LinkPending /></Link>
                  : order.batch.name
                : "багцад ороогүй"}
            </span>
            {order.isLeasing && !leasingPortal && <LeasingBadge />}
            {order.isResale && <Badge tone="info">Бэлэн борлуулалт</Badge>}
            {order.debtClosedAt && <Badge tone="neutral">Өр хаасан</Badge>}
            {leasingPortal && <LeasingGoodsBadge status={order.status} dueAmount={order.dueAmount} />}
          </span>
        }
        actions={
          <>
            <Button size="sm" variant={exportOpen === "print" ? "primary" : "outline"} aria-expanded={exportOpen === "print"} onClick={() => setExportOpen(exportOpen === "print" ? null : "print")}><Printer className="size-[18px]" aria-hidden />Хэвлэх</Button>
            <Button size="sm" variant={exportOpen === "excel" ? "primary" : "outline"} aria-expanded={exportOpen === "excel"} onClick={() => setExportOpen(exportOpen === "excel" ? null : "excel")}><Download className="size-[18px]" aria-hidden />Excel</Button>
            {leasingPortal && <Link href="/workspace/leasing/itgel" prefetch={false} className={buttonClass({ size: "sm", variant: "outline" })}>Итгэлд төлөх<LinkPending /></Link>}
            {canWriteStatus ? status.buttons : !leasingPortal && order.status === "ARRIVED" && <Link href={handover} prefetch={false} className={buttonClass({ size: "sm" })}>Хүлээлгэн өгөх<LinkPending /></Link>}
          </>
        }
      />
      {canWriteStatus && status.questions}
      {exportOpen && <OrderExportPanel busy={exportBusy} excel={exportOpen === "excel"} confirmLabel={exportOpen === "excel" ? "Excel татах" : "Хэвлэх"} onConfirm={(columns) => runLocalExport(exportOpen, columns)} />}

      <div className={`mb-4 flex flex-col gap-3 lg:mb-5${leasingPortal ? " empty:hidden" : ""}`}>
        {order.status === "CANCELLED"
          ? <Notice tone="danger" title="Захиалга цуцлагдсан">{canWriteStatus ? "Андуурсан бол «Бусад үйлдэл» дотроос цуцлалтыг буцаана." : ""}</Notice>
          : !leasingPortal && <Panel className="px-4 py-4 lg:px-6 lg:py-5"><ProgressStrip label="Барааны явц" steps={STATE_STEPS} current={stepOf(order.states ?? [])} />{mixed && <p className="tnum mt-3 mb-0 text-[16px] font-semibold">{order.statusLabel}</p>}</Panel>}
        {stillOwes && <Notice tone="warn" title={`Барааны төлбөр дутуу, үлдэгдэл ${money(order.dueAmount)}`}>{order.placedByAdminAt ? `ADMIN ${recentLabel(order.placedByAdminAt)} дутуу төлбөртэй «Захиалсан»-д оруулсан. ` : ""}Бүрэн төлөх хүртэл барааг олгохгүй, жолоочид өгөхгүй.</Notice>}
        {!leasingPortal && order.completion && <Completion completion={order.completion} />}
        {stale && <Notice tone="warn" title={stale} />}
        {lockShopPayments && <Notice tone="info">Лизингийн QPay, буцаалтыг лизингийн админ хариуцна. Гараар авсан төлбөрийг зөвхөн үндсэн ADMIN энд бүртгэнэ.</Notice>}
        {order.mixedOwnership && !canWritePayments && <Notice tone="warn">Холимог эзэмшлийн хуучин захиалга. Төлөв, цуцлалт, төлбөр, нөөцийг эзэмшигч удирдана. Хуваарилсан дүн нь эзний орсон орлого биш, хуваарилаагүй үлдэгдэл тусдаа харагдана.</Notice>}
      </div>

      {leasingPortal ? <LeasingOrderBody detail={detail} order={order} ledger={ledger} api={api} onChanged={onChanged} /> : (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,626fr)_minmax(0,477fr)] lg:items-start lg:gap-5">
          <div className="flex min-w-0 flex-col gap-4 lg:order-2 lg:gap-5">
            <OrderCustomer customer={order.customer} portal="shop" />

            <section aria-label="Төлбөр" className="overflow-hidden rounded-[14px] border border-line bg-bg">
              <PaymentSummary order={order} totals={totals} stateLabel={ledger.paymentStateLabel} />
              <div className="flex flex-col gap-3 px-4 pb-5 lg:px-6">
                {qpayLoading && !qpay ? <Skeleton className="h-[54px]" /> : (
                  <OrderQpayCard orderId={order.id} qpay={qpay} disabled={busy || Boolean(order.debtClosedAt)} failure={failure} main={totals.dueAmount > 0 && order.status !== "CANCELLED"} onAction={run} readOnly={!canWritePayments || Boolean(order.debtClosedAt)} api={api} />
                )}
                {totals.dueAmount > 0 && order.status !== "CANCELLED" && <CopyPayLink code={order.code} />}
                {canWritePayments && ledger.maxRefundable > 0 && (
                  <RecordRefund
                    // Бүртгэгдмэгц шинэ маягт: дараагийн буцаалт шинэ түлхүүртэй.
                    key={`refund-${order.id}-${totals.refundedAmount}`}
                    max={ledger.maxRefundable}
                    disabled={busy}
                    error={failureOf("refund")}
                    onSubmit={(body, key) => run("refund", () => api.recordRefund(order.id, body, key), "Буцаалт бүртгэгдлээ.")}
                  />
                )}
                {(user?.role === "ADMIN" || user?.role === "OWNER") && <InternalNumber code={order.code} />}
              </div>
              {!canRecord && failureOf("payment") && <div className="border-t border-line px-4 py-4 lg:px-6"><ErrorNote>{failureOf("payment")}</ErrorNote></div>}
              {canRecord && (
                <RecordPayment
                  key={`payment-${order.id}-${totals.paidAmount}-${totals.refundedAmount}-${totals.dueAmount}`}
                  orderTitle={orderName(order)}
                  customer={order.customer.name || order.customer.phone || "Нэргүй"}
                  recipients={ledger.manualPayment?.recipients ?? []}
                  disabled={busy}
                  error={failureOf("payment")}
                  onSubmit={(body, key) => run("payment", () => api.recordPayment(order.id, body, key), "Төлбөр бүртгэгдлээ.")}
                />
              )}
            </section>
          </div>

          <div className="flex min-w-0 flex-col gap-4 lg:gap-5">
            <OrderItems
              order={order}
              canCancelItems={canCancelItems}
              busy={busy}
              failure={failure}
              swaps={swaps}
              onSwap={(itemId) => { setStale(null); setSwapping(itemId); }}
              onEdit={canEdit ? () => { setStale(null); setEditing(order.id); } : undefined}
              onCancel={(itemId, reason, refund) => run(`item:${itemId}`, () => api.cancelOrderItem(order.id, itemId, { reason, refund }), "Бараа цуцлагдлаа.")}
            />
            {order.note && <Panel title="Тэмдэглэл"><p className="m-0 px-4 py-4 text-[16px] leading-[1.5] wrap-break-word whitespace-pre-wrap lg:px-6">{order.note}</p></Panel>}
            <OrderHistory
              order={order}
              ledger={ledger}
              qpay={qpay}
              onCorrected={async () => { toast.success("Төлбөрийг залрууллаа."); await load(true); onChanged(); }}
              onStale={async () => { if (await load(true, true)) onChanged(); }}
            />
          </div>
        </div>
      )}

      {smsOpen && (
        <SmsPreviewDialog
          key={smsTick}
          title="Төлбөр сануулах SMS"
          name={order.customer.name}
          phone={order.customer.phone}
          defaultText={smsDefault}
          canEdit={!hasCustomizedSms(order.customer.id)}
          busy={busyKey === "leasing-sms"}
          error={failureOf("leasing-sms")}
          confirmLabel="Илгээх"
          onClose={() => setSmsOpen(false)}
          onConfirm={sendPaySms}
        />
      )}
    </div>
  );
}

function OrderDetailSkeleton({ back }: { back: { label: string; onClick: () => void } }) {
  return (
    <div role="status" aria-label="Ачаалж байна">
      <PageHead title={<Skeleton className="h-9 w-44" />} hint={<Skeleton className="mt-1 h-5 w-64" />} back={back} />
      <Skeleton className="mb-4 h-[86px] rounded-[14px] lg:mb-5" />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,626fr)_minmax(0,477fr)] lg:gap-5">
        <div className="flex flex-col gap-4 lg:order-2 lg:gap-5"><Skeleton className="h-[111px] rounded-[14px]" /><Skeleton className="h-[420px] rounded-[14px]" /></div>
        <div className="flex flex-col gap-4 lg:gap-5"><Skeleton className="h-[260px] rounded-[14px]" /><Skeleton className="h-[240px] rounded-[14px]" /></div>
      </div>
    </div>
  );
}
