import { money } from "@/lib/format";
import { orderAccruesStorage } from "@/lib/fulfilment";
import { leasingFeeCaption } from "@/lib/leasing";
import type { PublicOrder } from "@/types";

/** Захиалгын мөнгө: барааны үнэ, шимтгэл, карго, хураамж, төлсөн, үлдэгдэл. */
export function OrderMoney({ order }: { order: PublicOrder }) {
  const storage = orderAccruesStorage(order) ? (order.storageFee ?? 0) : 0;
  const cargo = order.cargoFee ?? 0;
  const paid = order.paidAmount - order.refundedAmount;
  const cancelled = order.status === "CANCELLED";
  return (
    <dl className="tnum m-0 flex flex-col gap-2.5 text-[16px]">
      <Line label="Барааны үнэ" value={money(order.subtotal)} />
      {order.isLeasing && (order.leasingFee ?? 0) > 0 && <Line label={leasingFeeCaption(order.leasingFee ?? 0, order.subtotal)} value={`${money(order.leasingFee ?? 0)}${order.leasingFeePaid ? "" : ", төлөөгүй"}`} />}
      {storage > 0 && <Line label="Агуулахын хураамж" value={money(storage)} />}
      {cargo > 0 ? <Line label="Карго" value={money(cargo)} /> : !cancelled && order.status !== "HANDED_OVER" && <Line label="Карго" value={order.status === "ARRIVED" ? "Тооцоогүй байна" : "Ирсний дараа бодогдоно"} />}
      {order.refundedAmount > 0 && <Line label="Буцаасан" value={money(order.refundedAmount)} />}
      {paid > 0 && <Line label="Төлсөн" value={money(paid)} tone="text-ok" />}
      {order.dueAmount > 0 && !cancelled && <Line label={paid > 0 ? "Үлдэгдэл" : "Төлөх"} value={money(order.dueAmount)} tone="text-warn" />}
    </dl>
  );
}

const Line = ({ label, value, tone = "" }: { label: string; value: string; tone?: string }) => (
  <div className="flex items-baseline justify-between gap-4">
    <dt className="min-w-0 text-ink-2 wrap-break-word">{label}</dt>
    <dd className={`m-0 shrink-0 text-right font-semibold ${tone}`}>{value}</dd>
  </div>
);
