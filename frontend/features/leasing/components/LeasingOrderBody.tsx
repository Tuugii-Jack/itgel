"use client";

import { Panel } from "@/components/admin/shared";
import { STATE_STEPS, stepOf } from "@/features/orders/lib/states";
import { OrderQpayCard } from "@/components/admin/OrderQpay";
import { Section } from "@/components/admin/Section";
import { Button, ErrorNote, ProgressStrip, Skeleton } from "@/components/ui";
import { MessageIcon } from "@/components/ui/icons";
import { CopyPayLink } from "@/features/orders/components/CopyPayLink";
import { OrderCustomer } from "@/features/orders/components/OrderCustomer";
import { OrderHistory } from "@/features/orders/components/OrderHistory";
import { OrderItems } from "@/features/orders/components/OrderItems";
import { PaymentLines, Sum } from "@/features/orders/components/PaymentSummary";
import { RecordRefund } from "@/features/orders/components/RecordRefund";
import { ORDER_FLOW } from "@/features/orders/components/StatusActions";
import type { OrderWorkspaceApi, useOrderDetail } from "@/features/orders/hooks/useOrderDetail";
import { money, recentInline } from "@/lib/format";
import { leasingGoodsArrived, leasingPercentTag } from "@/lib/leasing";
import { PAY_TEXT } from "@/lib/orderPayLine";
import type { AdminOrderDetail, PaymentLedger } from "@/types";
import { nowDue, paidOf } from "../goods";
import { LeasingReadyTransfer } from "./LeasingReadyTransfer";
import { LeasingSchedule } from "./LeasingSchedule";
import { PaidBar } from "./PaidBar";

/** Лизингийн порталын нэг захиалга. Толгой, үйлдлийн товч нь `OrderDetail`-д, мөнгөний үйлдэл бүр `useOrderDetail`-ээр явна. */
export function LeasingOrderBody({ detail, order, ledger, api, onChanged }: { detail: ReturnType<typeof useOrderDetail>; order: AdminOrderDetail; ledger: PaymentLedger; api: OrderWorkspaceApi; onChanged: () => void }) {
  const { qpay, qpayLoading, busy, failure, canWritePayments, canWriteStatus, canCancelItems, load, run, openPaySms, smsOpen } = detail;
  const { totals } = ledger;
  const due = totals.dueAmount;
  const failureOf = (key: string) => (failure?.key === key ? failure.message : undefined);
  const closed = Boolean(order.debtClosedAt);
  const cancelled = order.status === "CANCELLED";
  const kept = totals.paidAmount - totals.refundedAmount;
  const next = nowDue(order);
  // Цуцалсан захиалгад төлбөр нэхэхгүй. Сервер бэлэн борлуулалтад хуваарийн сануулга илгээдэггүй.
  const canSms = order.isLeasing === true && due > 0 && !closed && !cancelled;
  const canTransfer = !canWriteStatus && order.isLeasing === true && !order.isResale;
  const canRefund = canWritePayments && ledger.maxRefundable > 0;
  const tone = cancelled ? (kept > 0 ? "danger" : "neutral") : due > 0 ? (leasingGoodsArrived(order.status) ? "danger" : "warn") : due < 0 ? "info" : "ok";
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,669fr)_minmax(0,434fr)] lg:items-start lg:gap-5">
      <div className="flex min-w-0 flex-col gap-4 lg:order-2 lg:gap-5">
        <OrderCustomer customer={order.customer} portal="leasing" />
        <section aria-label="Төлбөр" className="rounded-[14px] border border-line bg-bg px-4 py-4 lg:px-6 lg:pt-5 lg:pb-[22px]">
          <div className={`text-[16px] font-semibold ${PAY_TEXT[tone]}`}>{cancelled ? (kept > 0 ? "Цуцлагдсан, буцаагаагүй мөнгө" : "Цуцлагдсан, мөнгө үлдээгүй") : closed ? "Өр хаасан" : due > 0 ? "Үлдсэн" : due < 0 ? "Илүү төлсөн" : "Бүрэн төлсөн"}</div>
          <div className={`tnum text-[38px] leading-[1.1] font-extrabold tracking-[-0.03em] lg:text-[42px] ${PAY_TEXT[tone]}`}>{money(cancelled || due === 0 ? kept : Math.abs(due))}</div>
          {!cancelled && <>
            <PaidBar paid={paidOf(order)} total={order.subtotal} className="mt-4 h-3" />
            <p className="tnum mt-2 mb-0 text-[16px]">{order.isLeasing ? "Үндсэн " : ""}{money(order.subtotal)}-өөс {money(paidOf(order))} төлсөн</p>
          </>}
          {order.isLeasing && next.amount !== null && <p className={`tnum mt-1 mb-0 text-[16px] font-semibold ${PAY_TEXT[next.tone]}`}>Одоо төлөх {money(next.amount)}, {next.label.toLowerCase()}</p>}
          {order.paymentClaimedAt && due > 0 && <p className="tnum mt-1.5 mb-0 text-[15px] font-semibold text-info">Хэрэглэгч {recentInline(order.paymentClaimedAt)} шилжүүлсэн гэж мэдэгдсэн. Энэ нь төлбөр орсны баталгаа биш.</p>}
          {closed && <p className="mt-1.5 mb-0 text-[15px] text-ink-2">Хаасан дүн нь төлсөн мөнгө биш.{order.debtCloseReason ? ` Шалтгаан: ${order.debtCloseReason}` : ""}</p>}
          <div className="mt-4 flex flex-col gap-2">
            {canSms && <Button size="bar" full disabled={busy || !order.customer.phone} busyText="Бэлдэж байна…" onClick={openPaySms}><MessageIcon />SMS сануулах</Button>}
            {canSms && !order.customer.phone && <p className="m-0 text-[15px] text-ink-2">Утасгүй тул SMS илгээх боломжгүй.</p>}
            {failureOf("leasing-sms") && !smsOpen && <ErrorNote>{failureOf("leasing-sms")}</ErrorNote>}
            {qpayLoading && !qpay ? <Skeleton className="h-[54px]" /> : <OrderQpayCard orderId={order.id} qpay={qpay} disabled={busy || closed} failure={failure} main={due > 0 && !canSms && !cancelled} onAction={run} readOnly={!canWritePayments || closed} api={api} />}
            {due > 0 && !cancelled && <CopyPayLink code={order.code} />}
          </div>
          {order.isLeasing && !cancelled && <p className="mt-3 mb-0 text-[15px] leading-[1.45] text-ink-2">Хэрэглэгч лизингийн QPay-ээр төлнө. Каргог Итгэлийн QPay-ээр тусад нь төлнө.</p>}
        </section>
      </div>

      <div className="flex min-w-0 flex-col gap-4 lg:gap-5">
        {order.isLeasing && order.payPlan && !cancelled && <LeasingSchedule plan={order.payPlan} fee={order.leasingFee ?? 0} subtotal={order.subtotal} />}
        <OrderItems
          order={order}
          canCancelItems={canCancelItems}
          busy={busy}
          failure={failure}
          onCancel={(itemId, reason, refund) => run(`item:${itemId}`, () => api.cancelOrderItem(order.id, itemId, { reason, refund }), "Бараа цуцлагдлаа.")}
        />
        {!cancelled && <Panel className="px-4 py-4 lg:px-6 lg:py-5"><ProgressStrip label="Барааны явц" steps={STATE_STEPS} current={stepOf(order.states ?? [])} /></Panel>}
        {(canTransfer || canRefund) && (
          <Section
            title={canTransfer ? "Хэрэглэгч авахгүй болсон бол" : "Мөнгө буцаасан бол"}
            hint={canTransfer ? "Барааг бэлэн бараа болгож өөр хүнд зарна. Төлсөн мөнгөний буцаалтыг тусад нь бүртгэнэ." : "Банкнаасаа буцаасны дараа энд бүртгэнэ. Систем мөнгө шилжүүлэхгүй."}
          >
            <div className="flex flex-wrap gap-2 [&>[role=alert]]:w-full [&>form]:w-full [&>form]:pt-2">
              {canTransfer && <LeasingReadyTransfer key={order.id} order={order} onDone={() => { onChanged(); return load(true); }} />}
              {canRefund && (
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
          </Section>
        )}
        <Panel title="Дүнгийн задаргаа">
          <div className="flex flex-col gap-2.5 px-4 py-4 text-[16px] lg:px-6">
            {order.isLeasing && <dl className="m-0"><Sum label={`Шимтгэл${leasingPercentTag(order.leasingFee ?? 0, order.subtotal)}`} value={`${money(order.leasingFee ?? 0)}, ${order.leasingFeePaid ? "төлсөн" : "төлөөгүй"}`} /></dl>}
            <PaymentLines order={order} totals={totals} stateLabel={ledger.paymentStateLabel} />
          </div>
        </Panel>
        {order.note && <Panel title="Тэмдэглэл"><p className="m-0 px-4 py-4 text-[16px] leading-[1.5] wrap-break-word whitespace-pre-wrap lg:px-6">{order.note}</p></Panel>}
        <OrderHistory order={order} ledger={ledger} qpay={qpay} />
      </div>
    </div>
  );
}
