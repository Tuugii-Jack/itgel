"use client";

import { LeasingPaySchedule } from "@/components/LeasingPaySchedule";
import { Badge, Button, ErrorNote, Notice } from "@/components/ui";
import { money, recentInline } from "@/lib/format";
import { leasingGoodsArrived, leasingPercentTag, leasingScheduleAlert } from "@/lib/leasing";
import { PAYMENT_TONE } from "@/lib/payment";
import type { AdminOrderDetail, PaymentLedger } from "@/types";

const Sum = ({ label, value }: { label: string; value: string }) => (
  <div className="flex items-baseline justify-between gap-3"><dt className="text-ink-2">{label}</dt><dd className="tnum m-0 text-right font-semibold">{value}</dd></div>
);

/** Төлөх үлдэгдэл томоор, доор нь яаж гарсан. */
export function PaymentSummary({ order, totals, stateLabel, leasingPortal, canSms, busy, busyKey, smsOpen, smsError, onOpenPaySms }: {
  order: AdminOrderDetail;
  totals: PaymentLedger["totals"];
  stateLabel: string;
  leasingPortal: boolean;
  canSms: boolean;
  busy: boolean;
  busyKey: string | null;
  smsOpen: boolean;
  smsError?: string;
  onOpenPaySms: () => void;
}) {
  const due = totals.dueAmount;
  const late = due > 0 && leasingPortal && leasingGoodsArrived(order.status);
  const alert = leasingScheduleAlert(order.payPlan);
  const cargoLater = !order.isLeasing && (totals.cargoFee ?? 0) === 0 && ["NEW", "CONFIRMED", "IN_BATCH", "IN_TRANSIT"].includes(order.status);
  return (
    <>
      <div className={`px-4 py-4 lg:px-6 ${late ? "bg-danger-bg text-danger" : due > 0 ? "bg-warn-bg text-warn" : due < 0 ? "bg-info-bg text-info" : "bg-ok-bg text-ok"}`}>
        <div className="text-[16px] font-semibold">{order.debtClosedAt ? "Өр хаасан" : due > 0 ? "Төлөх үлдэгдэл" : due < 0 ? "Илүү төлсөн" : "Бүрэн төлсөн"}</div>
        <div className="tnum text-[38px] leading-[1.1] font-extrabold tracking-[-0.03em] lg:text-[42px]">{money(due === 0 ? totals.paidAmount - totals.refundedAmount : Math.abs(due))}</div>
        {order.paymentClaimedAt && due > 0 && <p className="tnum mt-1.5 mb-0 text-[15px] font-semibold text-info">Хэрэглэгч {recentInline(order.paymentClaimedAt)} шилжүүлсэн гэж мэдэгдсэн. Энэ нь төлбөр орсны баталгаа биш.</p>}
        {order.debtClosedAt && <p className="mt-1.5 mb-0 text-[15px] text-ink-2">Хаасан дүн нь төлсөн мөнгө биш.</p>}
      </div>
      <div className="flex flex-col gap-3 px-4 py-4 text-[16px] lg:px-6">
        {order.isLeasing && (
          <>
            {alert === "overdue" && <Notice tone="danger">Хуваарьт төлөлт хоцорсон, өнөөдөр төлөгдөөгүй.</Notice>}
            {alert === "due_today" && <Notice tone="warn">Өнөөдрийн хуваарьт төлөлт төлөгдөөгүй байна.</Notice>}
            <dl className="m-0 flex flex-col gap-2.5">
              <Sum label={`Шимтгэл${leasingPercentTag(order.leasingFee ?? 0, order.subtotal)}`} value={`${money(order.leasingFee ?? 0)}, ${order.leasingFeePaid ? "төлсөн" : "төлөөгүй"}`} />
              <Sum label="Үндсэн төлбөр" value={`${money(order.leasingPrincipalPaid ?? 0)} / ${money(order.subtotal)}`} />
            </dl>
            {order.payPlan && <LeasingPaySchedule plan={order.payPlan} compact />}
          </>
        )}
        <dl className="m-0 flex flex-col gap-2.5">
          <Sum label="Барааны дүн" value={money(totals.subtotal)} />
          {totals.deliveryFee > 0 && <Sum label="Хүргэлт" value={money(totals.deliveryFee)} />}
          {(totals.cargoFee ?? 0) > 0 ? <Sum label="Карго" value={money(totals.cargoFee)} /> : cargoLater && <Sum label="Карго" value="Ирсний дараа бодогдоно" />}
          {(totals.storageFee ?? 0) > 0 && <Sum label="Агуулахын хураамж" value={money(totals.storageFee)} />}
          {totals.total !== totals.subtotal && <Sum label="Нийт" value={money(totals.total)} />}
          <Sum label={order.attributedMoney ? "Хуваарилсан дүн" : "Орсон"} value={money(totals.paidAmount)} />
          {order.attributedMoney && (totals.unallocatedPaid ?? 0) > 0 && <Sum label="Хуваарилаагүй" value={money(totals.unallocatedPaid ?? 0)} />}
          {totals.refundedAmount > 0 && <Sum label={order.attributedMoney ? "Хуваарилсан буцаалт" : "Буцаасан"} value={`−${money(totals.refundedAmount)}`} />}
          {order.attributedMoney && (totals.unallocatedRefunded ?? 0) > 0 && <Sum label="Хуваарилаагүй буцаалт" value={`−${money(totals.unallocatedRefunded ?? 0)}`} />}
          {(order.writtenOffAmount ?? 0) > 0 && <Sum label="Өрийн хаалт" value={money(order.writtenOffAmount ?? 0)} />}
          {order.paymentState !== "UNPAID" && order.paymentState !== "PAID" && <div className="flex items-center justify-between gap-3"><dt className="text-ink-2">Төлбөрийн төлөв</dt><dd className="m-0"><Badge tone={PAYMENT_TONE[order.paymentState]}>{stateLabel}</Badge></dd></div>}
        </dl>
        {canSms && <Button size="sm" variant="outline" onClick={onOpenPaySms} loading={busyKey === "leasing-sms" && !smsOpen} disabled={busy || !order.customer.phone || order.dueAmount <= 0 || Boolean(order.debtClosedAt)}>Төлбөр сануулах SMS</Button>}
        {smsError && !smsOpen && <ErrorNote>{smsError}</ErrorNote>}
        {order.debtCloseReason && <p className="m-0 text-[15px] text-ink-2">Хаалтын шалтгаан: {order.debtCloseReason}</p>}
      </div>
    </>
  );
}
