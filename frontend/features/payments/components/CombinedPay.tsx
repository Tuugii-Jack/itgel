import type { ReactNode } from "react";
import { money } from "@/lib/format";
import { orderNames } from "@/lib/orderName";
import type { PublicOrder, Store } from "@/types";
import { useCombinedQpay } from "../hooks/useCombinedQpay";
import { isCollecting, shopDueOf } from "../lib/payParts";
import { PayHead, PayView, waitingText } from "./QpayPay";

/** Дэлгүүрийн дансны бүх төлбөр нэг QR-аар: сагсны хуваагдсан захиалгууд, эсвэл ирсэн барааны карго, хураамж. */
export function CombinedPay({ orders, store, footer, onPaid, stopped, onCheck }: {
  orders: PublicOrder[]; store: Store; footer?: ReactNode; onPaid: () => void; stopped?: boolean; onCheck?: () => void;
}) {
  const parts = orders.map((order) => ({ code: order.code, amount: shopDueOf(order) })), names = orderNames(orders);
  const pay = useCombinedQpay({ codes: parts.map((part) => part.code).join(","), amountKey: parts.map((part) => `${part.code}:${part.amount}`).join("|"), ready: store.qpay?.ready ?? false, onPaid });
  const amountOf = (part: (typeof parts)[number]) => pay.invoice?.shares.find((share) => share.code === part.code)?.amount ?? part.amount;
  const collecting = orders.every(isCollecting), contact = orders.find((order) => order.contact?.kind !== "LEASING")?.contact;
  const cancels = orders.some((order) => order.status === "NEW" && order.paidAmount - order.refundedAmount <= 0);
  return (
    <PayView
      head={<PayHead label={collecting ? "Карго, хураамж" : "Төлөх дүн"} amount={pay.invoice?.amount ?? parts.reduce((sum, part) => sum + part.amount, 0)}>{orders.length} захиалга, нэг QR-аар</PayHead>}
      ready={store.qpay?.ready ?? false}
      phone={contact?.phone ?? store.phone}
      chatUrl={contact?.chatUrl ?? null}
      invoice={pay.invoice}
      error={pay.error}
      stale={pay.stale}
      onRenew={() => pay.issue()}
      waiting={waitingText({ notYet: pay.notYet, stopped, cancelHours: cancels ? store.unpaidCancelHours : 0 })}
      onCheck={async () => { onCheck?.(); await pay.verify("user"); }}
      footer={footer}
    >
      <ul className="tnum m-0 list-none border-b border-line p-0 text-[16px]">
        {parts.map((part) => (
          <li key={part.code} className="flex items-baseline justify-between gap-4 border-t border-line py-3">
            <span className="min-w-0 wrap-anywhere">{names.get(part.code)}</span>
            <strong className="shrink-0">{money(amountOf(part))}</strong>
          </li>
        ))}
      </ul>
    </PayView>
  );
}
