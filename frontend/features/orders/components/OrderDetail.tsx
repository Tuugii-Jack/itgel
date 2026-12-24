"use client";

import Link from "next/link";
import { Download, Printer } from "lucide-react";
import { LeasingBadge, LeasingGoodsBadge, ORDER_STATUS_LABEL, PageHead, Panel } from "@/components/admin/shared";
import { OrderQpayCard } from "@/components/admin/OrderQpay";
import { OrderExportPanel } from "@/components/admin/OrderExportPanel";
import { LeasingReadyTransfer } from "@/components/leasing/LeasingReadyTransfer";
import { SmsPreviewDialog } from "@/components/leasing/SmsPreviewDialog";
import { Badge, Button, buttonClass, ErrorNote, LinkPending, Notice, ProgressStrip, Skeleton } from "@/components/ui";
import { PhoneIcon } from "@/components/ui/icons";
import { adminApi } from "@/lib/api";
import { useAdminSession } from "@/lib/admin-session";
import { useToast } from "@/lib/toast";
import { customerNameLabel, phoneLabel, recentLabel } from "@/lib/format";
import { hasCustomizedSms } from "@/lib/smsEditOnce";
import { useOrderDetail, type OrderWorkspaceApi } from "../hooks/useOrderDetail";
import { OrderHistory } from "./OrderHistory";
import { OrderItems } from "./OrderItems";
import { PaymentSummary } from "./PaymentSummary";
import { RecordPayment } from "./RecordPayment";
import { RecordRefund } from "./RecordRefund";
import { ORDER_FLOW, useStatusActions } from "./StatusActions";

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
  const roleAllowsBank = user?.role === "ADMIN" && workspaceProp !== "leasing";
  const toast = useToast();
  const detail = useOrderDetail({ orderId, onChanged, api, canWrite: canWriteProp, workspace: workspaceProp });
  const {
    order, ledger, qpay, qpayLoading, loading, busyKey, busy, error, failure, leasingPortal, lockShopPayments, canWritePayments, canWriteStatus,
    canCancelItems, shortfall, setShortfall, exportOpen, setExportOpen, exportBusy, smsOpen, setSmsOpen, smsDefault, smsTick,
    load, run, openPaySms, sendPaySms, changeStatus, revertStatus, runLocalExport,
  } = detail;
  const failureOf = (key: string) => (failure?.key === key ? failure.message : undefined);
  const handover = `/workspace/shop/handover?code=${encodeURIComponent(order?.code ?? "")}`;
  const status = useStatusActions({
    code: order?.code ?? "",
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
    onShortfallClose: () => setShortfall(null),
  });
  const back = { label: backLabel, onClick: onClose };

  if (!loading && error && (!order || !ledger || order.id !== orderId)) {
    return <><PageHead title="Захиалга" back={back} /><ErrorNote onRetry={load}>{error}</ErrorNote></>;
  }
  if (loading || !order || !ledger || order.id !== orderId) return <OrderDetailSkeleton back={back} />;

  const { totals } = ledger;
  const canRecordBank = roleAllowsBank && ledger.manualPayment?.allowed === true && !order.debtClosedAt && totals.dueAmount > 0;
  const step = ORDER_FLOW.indexOf(order.status);
  const kind = order.isLeasing ? "лизингийн захиалга" : order.isResale ? "лизингийн бэлэн борлуулалт" : null;

  return (
    <div>
      <PageHead
        title={order.code}
        back={back}
        hint={
          <span className="tnum flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>
              {recentLabel(order.createdAt)} захиалсан{kind ? `, ${kind}` : ""},{" "}
              {order.batch
                ? canWriteStatus && !leasingPortal
                  ? <Link href={`/workspace/shop/batches?batch=${encodeURIComponent(order.batch.id)}`} prefetch={false} className="relative font-semibold">{order.batch.name}<LinkPending /></Link>
                  : order.batch.name
                : "багцад ороогүй"}
            </span>
            {order.isLeasing && <LeasingBadge />}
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
      {exportOpen && <OrderExportPanel busy={exportBusy} confirmLabel={exportOpen === "excel" ? "Excel татах" : "Хэвлэх"} onConfirm={(columns) => runLocalExport(exportOpen, columns)} />}

      <div className="mb-4 flex flex-col gap-3 lg:mb-5">
        {order.status === "CANCELLED"
          ? <Notice tone="danger" title="Захиалга цуцлагдсан">{canWriteStatus ? "Андуурсан бол «Бусад үйлдэл» дотроос цуцлалтыг буцаана." : ""}</Notice>
          : <Panel className="px-4 py-4 lg:px-6 lg:py-5"><ProgressStrip label="Захиалгын явц" steps={ORDER_FLOW.map((key) => ORDER_STATUS_LABEL[key])} current={step} /></Panel>}
        {lockShopPayments && <Notice tone="info">Лизингийн QPay, буцаалтыг лизингийн админ хариуцна. Дансаар орсон мөнгийг зөвхөн үндсэн ADMIN энд бүртгэнэ.</Notice>}
        {order.mixedOwnership && !canWritePayments && <Notice tone="warn">Холимог эзэмшлийн хуучин захиалга. Төлөв, цуцлалт, төлбөр, нөөцийг эзэмшигч удирдана. Хуваарилсан дүн нь баталгаажсан эзний орлого биш, хуваарилаагүй үлдэгдэл тусдаа харагдана.</Notice>}
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,626fr)_minmax(0,477fr)] lg:items-start lg:gap-5">
        <div className="flex min-w-0 flex-col gap-4 lg:order-2 lg:gap-5">
          <Panel className="flex items-center justify-between gap-3 px-4 py-4 lg:px-6">
            <div className="min-w-0">
              <Link href={`/workspace/${leasingPortal ? "leasing" : "shop"}/customers?id=${encodeURIComponent(order.customer.id)}`} prefetch={false} className="relative -my-2 inline-flex min-h-11 max-w-full items-center text-[20px] wrap-anywhere font-bold text-secondary no-underline hover:underline">{customerNameLabel(order.customer.name)}<LinkPending /></Link>
              <div className="tnum text-[17px] tracking-[0.02em]">{phoneLabel(order.customer.phone)}</div>
              {order.customer.email && <div className="text-[15px] wrap-anywhere text-ink-2">{order.customer.email}</div>}
            </div>
            {order.customer.phone && <a href={`tel:${order.customer.phone}`} className="press flex min-h-12 shrink-0 items-center gap-2 rounded-[12px] border border-primary-muted bg-primary-soft px-4 text-[15px] font-semibold text-secondary no-underline active:bg-primary-muted"><PhoneIcon />Залгах</a>}
          </Panel>

          <section aria-label="Төлбөр" className="overflow-hidden rounded-[14px] border border-line bg-bg">
            <PaymentSummary
              order={order}
              totals={totals}
              stateLabel={ledger.paymentStateLabel}
              leasingPortal={leasingPortal}
              canSms={leasingPortal && (order.isLeasing || (canWritePayments && order.dueAmount > 0))}
              busy={busy}
              busyKey={busyKey}
              smsOpen={smsOpen}
              smsError={failureOf("leasing-sms")}
              onOpenPaySms={openPaySms}
            />
            <div className="flex flex-col gap-3 px-4 pb-5 lg:px-6">
              {qpayLoading && !qpay ? <Skeleton className="h-[54px]" /> : (
                <OrderQpayCard orderId={order.id} qpay={qpay} disabled={busy || Boolean(order.debtClosedAt)} failure={failure} main={totals.dueAmount > 0} onAction={run} readOnly={!canWritePayments || Boolean(order.debtClosedAt)} api={api} />
              )}
              {totals.dueAmount > 0 && (
                <Button
                  variant="outline"
                  onClick={() => navigator.clipboard.writeText(`${window.location.origin}/t/${encodeURIComponent(order.code)}`).then(() => toast.success("Төлбөрийн холбоос хууллаа."), () => toast.error("Холбоос хуулж чадсангүй."))}
                >
                  Төлбөрийн холбоос хуулах
                </Button>
              )}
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
            </div>
            {canRecordBank && (
              <RecordPayment
                key={`payment-${order.id}-${totals.paidAmount}-${totals.refundedAmount}-${totals.dueAmount}`}
                orderCode={order.code}
                recipients={ledger.manualPayment?.recipients ?? []}
                disabled={busy}
                error={failureOf("payment")}
                onSubmit={(body) => run("payment", () => api.recordPayment(order.id, body), "Төлбөр бүртгэгдлээ.")}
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
            onCancel={(itemId, reason, refund) => run(`item:${itemId}`, () => api.cancelOrderItem(order.id, itemId, { reason, refund }), "Бараа цуцлагдлаа.")}
          />
          {leasingPortal && !canWriteStatus && <LeasingReadyTransfer order={order} onDone={() => { void load(true); onChanged(); }} />}
          {order.note && <Panel title="Тэмдэглэл"><p className="m-0 px-4 py-4 text-[16px] leading-[1.5] wrap-break-word whitespace-pre-wrap lg:px-6">{order.note}</p></Panel>}
          <OrderHistory order={order} ledger={ledger} qpay={qpay} />
        </div>
      </div>

      {smsOpen && (
        <SmsPreviewDialog
          key={smsTick}
          title="Төлбөр сануулах SMS"
          name={order.customer.name}
          phone={order.customer.phone}
          defaultText={smsDefault}
          canEdit={!hasCustomizedSms(order.customer.id)}
          busy={busyKey === "leasing-sms"}
          confirmLabel="Илгээх"
          onClose={() => { if (busyKey !== "leasing-sms") setSmsOpen(false); }}
          onConfirm={(text) => void sendPaySms(text)}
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
