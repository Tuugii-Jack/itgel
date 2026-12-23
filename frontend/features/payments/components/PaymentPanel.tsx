"use client";

import { useState, type ReactNode } from "react";
import { money } from "@/lib/format";
import { orderAccruesStorage } from "@/lib/fulfilment";
import {
  DEFAULT_LEASING_TERMS_BODY, DEFAULT_LEASING_TERMS_TITLE, fillLeasingCopy, leasingFeeCaption, leasingFeeHold, leasingFeePercentOf, leasingPercentTag,
} from "@/lib/leasing";
import { selectionValues } from "@/lib/options";
import type { PublicOrder, Store } from "@/types";
import { PaySchedule } from "./PaySchedule";
import { QpayPay } from "./QpayPay";

/**
 * Захиалгын төлбөр: QPay, лизингийн шимтгэл, хуваарьт төлөлт, карго. Лизингийн мөнгө лизингийн QPay-ээр,
 * карго, дэлгүүрийн бараа Итгэлийн QPay-ээр орно: хоёр данс тусдаа.
 */
export function PaymentPanel({ order, store, detailed, footer, onClaimed, onPayAttempt, stopped, onCheck }: {
  order: PublicOrder;
  store: Store;
  /** Төлбөрийн хуудсанд бараа, дүн, хуваарийг хамт харуулна. Явцын хуудсанд тусдаа хэсэгтэй. */
  detailed?: boolean;
  /** Хамгийн доорх товч: QR-ын дараа гарна. */
  footer?: ReactNode;
  onClaimed?: () => void;
  /** Банк, QR, шалгах — хэрэглэгч өөрөө эхэлсэн оролдлого. */
  onPayAttempt?: () => void;
  stopped?: boolean;
  onCheck?: () => void;
}) {
  const leasing = Boolean(order.isLeasing);
  const feeHold = leasingFeeHold(order);
  const cargoDue = order.unpaidCargoFee ?? 0;
  const leasingAccount = order.payeeKind === "LEASING" || leasing;
  const shopReady = store.qpay?.ready ?? false;
  const ready = leasingAccount ? (store.leasingQpay?.ready ?? false) : shopReady;
  const owesLeasing = !leasing || !order.leasingFeePaid || (order.leasingPrincipalDue ?? 0) > 0 || cargoDue <= 0;
  const owesCargo = Boolean(leasing && order.leasingFeePaid && cargoDue > 0 && !feeHold);
  const shared = { order, store, footer, onPaid: onClaimed, onPayAttempt, stopped, onCheck };

  return (
    <div className="flex flex-col gap-9">
      {owesLeasing && (
        <QpayPay {...shared} ready={ready} label={labelOf(order, feeHold)}>
          {detailed && <Items order={order} />}
          {detailed && <Amounts order={order} />}
          {leasingAccount && !leasing && <p className="m-0 text-[15px] leading-[1.5] text-ink-2">Энэ барааны мөнгө лизингийн дансанд орно.</p>}
          {feeHold && <Terms order={order} store={store} />}
          {detailed && order.payPlan && <PaySchedule plan={order.payPlan} />}
        </QpayPay>
      )}
      {owesCargo && (
        <QpayPay {...shared} ready={shopReady} purpose="CARGO" label="Каргоны төлбөр">
          <p className="m-0 text-[15px] leading-[1.5] text-ink-2">Карго Итгэлийн дансанд орно. Лизингийн төлбөрт тооцогдохгүй.</p>
        </QpayPay>
      )}
    </div>
  );
}

function labelOf(order: PublicOrder, feeHold: boolean): string {
  if (feeHold) return `Одоо төлөх шимтгэл${leasingPercentTag(order.leasingFee ?? 0, order.subtotal)}`;
  if (!order.isLeasing || (order.leasingPrincipalDue ?? 0) <= 0) return "Төлөх дүн";
  if (order.payPlan?.overdue) return "Хугацаа хэтэрсэн төлөлт";
  return order.payPlan?.dueToday ? "Өнөөдөр төлөх" : "Дараагийн төлөлт";
}

function Items({ order }: { order: PublicOrder }) {
  return (
    <ul className="m-0 flex list-none flex-col gap-3 p-0">
      {order.items.filter((item) => !item.cancelled).map((item) => (
        <li key={item.id} className="flex items-baseline justify-between gap-4">
          <span className="min-w-0">
            <span className="block text-[16px] leading-[1.3] font-semibold wrap-break-word">{item.name}</span>
            <span className="text-[14px] text-ink-2">{[selectionValues(item.selections, item.size, item.color), `${item.qty} ширхэг`].filter(Boolean).join(", ")}</span>
          </span>
          <span className="tnum shrink-0 text-[16px] font-bold">{money(item.total)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Төлөх дүн яаж гарсныг хэлэх мөрүүд. Зөвхөн барааны үнэ бол давтахгүй. */
function Amounts({ order }: { order: PublicOrder }) {
  const paid = order.paidAmount - order.refundedAmount;
  const rows: [string, ReactNode][] = [];
  const fee = order.leasingFee ?? 0;
  const storage = orderAccruesStorage(order) ? (order.storageFee ?? 0) : 0;
  if (order.isLeasing) {
    if (!order.leasingFeePaid) rows.push(["Дараа хувааж төлөх барааны үнэ", money(order.subtotal)]);
    else rows.push([leasingFeeCaption(fee, order.subtotal), `${money(fee)}, төлсөн`], ["Барааны үнээс үлдсэн", money(order.leasingPrincipalDue ?? 0)]);
  } else if (paid > 0 || storage > 0 || (order.cargoFee ?? 0) > 0) rows.push(["Барааны үнэ", money(order.subtotal)]);
  if (storage > 0) rows.push(["Агуулахын хураамж", money(storage)]);
  if ((order.cargoFee ?? 0) > 0) rows.push(["Карго", order.isLeasing && (order.unpaidCargoFee ?? 0) <= 0 ? `${money(order.cargoFee)}, төлсөн` : money(order.cargoFee)]);
  if (!order.isLeasing && paid > 0) rows.push(["Төлсөн", money(paid)]);
  if (rows.length === 0) return null;
  return (
    <dl className="tnum m-0 flex flex-col gap-2.5 text-[16px]">
      {rows.map(([label, value]) => (
        <div key={label} className="flex items-baseline justify-between gap-4"><dt className="text-ink-2">{label}</dt><dd className="m-0 text-right font-semibold">{value}</dd></div>
      ))}
    </dl>
  );
}

/** Лизингийн нөхцөл: админы бичсэн бичвэр. Урт тул нээж уншина. */
function Terms({ order, store }: { order: PublicOrder; store: Store }) {
  const [open, setOpen] = useState(true);
  const fee = order.leasingFee ?? 0;
  const body = fillLeasingCopy(store.leasing?.termsBody?.trim() || DEFAULT_LEASING_TERMS_BODY, { percent: leasingFeePercentOf(fee, order.subtotal), fee, feeText: money(fee) });
  return (
    <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)} className="rounded-[16px] bg-surface px-4 py-1 text-[15px] leading-[1.55]">
      <summary className="press flex min-h-11 items-center text-[16px] font-semibold text-secondary">{store.leasing?.termsTitle?.trim() || DEFAULT_LEASING_TERMS_TITLE}</summary>
      <p className="mt-0 mb-3 whitespace-pre-line text-ink-2">{body}</p>
    </details>
  );
}
