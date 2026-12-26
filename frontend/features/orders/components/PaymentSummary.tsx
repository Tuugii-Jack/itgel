"use client";

import { LeasingPaySchedule } from "@/components/LeasingPaySchedule";
import { Badge, Notice } from "@/components/ui";
import { money, recentInline } from "@/lib/format";
import { leasingPercentTag, leasingScheduleAlert } from "@/lib/leasing";
import { PAYMENT_TONE } from "@/lib/payment";
import type { AdminOrderDetail, PaymentLedger } from "@/types";

export const Sum = ({ label, value }: { label: string; value: string }) => (
  <div className="flex items-baseline justify-between gap-3"><dt className="text-ink-2">{label}</dt><dd className="tnum m-0 text-right font-semibold">{value}</dd></div>
);

/** Дүн яаж бүрдсэн: бараа, хураамж, орсон, буцаасан. */
export function PaymentLines({ order, totals, stateLabel }: { order: AdminOrderDetail; totals: PaymentLedger["totals"]; stateLabel: string }) {
  const cargoLater = !order.isLeasing && (totals.cargoFee ?? 0) === 0 && ["NEW", "CONFIRMED", "IN_BATCH", "IN_TRANSIT"].includes(order.status);
  return (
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
  );
}

/** Төлөх үлдэгдэл томоор, доор нь яаж гарсан. */
export function PaymentSummary({ order, totals, stateLabel }: { order: AdminOrderDetail; totals: PaymentLedger["totals"]; stateLabel: string }) {
  const net = totals.paidAmount - totals.refundedAmount;
  // Цуцалсан захиалгаас мөнгө нэхэхгүй: зөвхөн буцаагаагүй үлдсэн мөнгийг хэлнэ.
  const cancelled = order.status === "CANCELLED";
  const due = cancelled ? 0 : totals.dueAmount;
  const alert = leasingScheduleAlert(order.payPlan);
  return (
    <>
      <div className={`px-4 py-4 lg:px-6 ${due > 0 || (cancelled && net > 0) ? "bg-warn-bg text-warn" : due < 0 ? "bg-info-bg text-info" : "bg-ok-bg text-ok"}`}>
        <div className="text-[16px] font-semibold">{cancelled ? (net > 0 ? "Цуцалсан, буцаагаагүй үлдсэн" : "Цуцалсан, төлбөр авахгүй") : order.debtClosedAt ? "Өр хаасан" : due > 0 ? "Төлөх үлдэгдэл" : due < 0 ? "Илүү төлсөн" : "Бүрэн төлсөн"}</div>
        <div className="tnum text-[38px] leading-[1.1] font-extrabold tracking-[-0.03em] lg:text-[42px]">{money(due === 0 ? net : Math.abs(due))}</div>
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
        <PaymentLines order={order} totals={totals} stateLabel={stateLabel} />
        {order.debtCloseReason && <p className="m-0 text-[15px] text-ink-2">Хаалтын шалтгаан: {order.debtCloseReason}</p>}
      </div>
    </>
  );
}
