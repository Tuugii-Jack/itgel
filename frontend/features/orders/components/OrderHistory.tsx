"use client";

import { Panel } from "@/components/admin/shared";
import { money, recentLabel } from "@/lib/format";
import { changeText } from "../lib/orderEdit";
import { swapFacts } from "../lib/swap";
import type { AdminOrderDetail, AdminOrderQpay, Payment, PaymentLedger } from "@/types";
import { CorrectPayment } from "./CorrectPayment";

const METHOD_LABEL: Record<string, string> = { BANK_TRANSFER: "дансаар", QPAY: "QPay", CASH: "бэлэн", CARD: "карт", OTHER: "бусад", LEASING: "лизинг" };
type Event = { id: string; at: string; title: string; detail?: string; lines?: string[]; tone?: string; payment?: Payment };

/** Захиалгад болсон бүхэн нэг дор: явц, төлбөр, буцаалт, засвар, хэрэглэгчийн мэдэгдэл, QPay нэхэмжлэл. Шинэ нь дээр. */
function eventsOf(order: AdminOrderDetail, ledger: PaymentLedger, qpay: AdminOrderQpay | null): Event[] {
  const events: Event[] = [
    ...order.timeline.filter((step) => step.at && step.status !== "pending").map((step) => ({ id: `step:${step.key}`, at: step.at!, title: step.label })),
    ...ledger.payments.map((row) => ({
      id: row.id,
      at: row.createdAt,
      title: `${row.correctsId ? "Залруулга" : row.kind === "PAYMENT" ? "Орлого" : "Буцаалт"} ${row.signedAmount > 0 ? "+" : ""}${money(row.signedAmount)}, ${METHOD_LABEL[row.method] ?? row.method}`,
      detail: [row.payeeKind && (row.payeeKind === "SHOP" ? "Итгэл" : "Лизинг"), row.reference, row.note].filter(Boolean).join(", "),
      lines: [...(row.corrected ? ["Буруу бүртгэсэн, залруулсан"] : []), ...(row.by ? [`${row.correctsId ? "Залруулсан" : "Бүртгэсэн"}: ${row.by}`] : [])],
      tone: row.correctsId || row.corrected ? "text-ink-2" : row.kind === "PAYMENT" ? "text-ok" : "text-danger",
      payment: row,
    })),
  ];
  for (const edit of order.edits ?? []) {
    events.push({
      id: edit.id,
      at: edit.at,
      title: edit.swap ? "Бараа сольсон" : "Захиалга зассан",
      lines: [
        ...edit.changes.map(changeText),
        ...(edit.swap ? swapFacts(edit.swap) : []),
        edit.totalFrom === edit.totalTo ? `Нийт дүн хэвээр, ${money(edit.totalTo)}` : `Нийт ${money(edit.totalFrom)} → ${money(edit.totalTo)}`,
        ...(edit.reason ? [`${edit.swap ? "Тэмдэглэл" : "Шалтгаан"}: ${edit.reason}`] : []),
        `${edit.swap ? "Сольсон" : "Зассан"}: ${edit.by ?? "ажилтан"}`,
      ],
    });
  }
  if (order.paymentClaimedAt) events.push({ id: "claim", at: order.paymentClaimedAt, title: "Хэрэглэгч мөнгө шилжүүлсэн гэж мэдэгдсэн", detail: "Энэ нь төлбөр орсны баталгаа биш" });
  const invoiceAt = qpay?.invoiceAt ?? order.qpayInvoiceAt;
  if (invoiceAt) events.push({ id: "invoice", at: invoiceAt, title: "QPay нэхэмжлэл үүссэн" });
  return events.sort((a, b) => b.at.localeCompare(a.at));
}

export function OrderHistory({ order, ledger, qpay, onCorrected, onStale }: {
  order: AdminOrderDetail; ledger: PaymentLedger; qpay: AdminOrderQpay | null;
  /** Өгөөгүй бол зөвхөн харна. Сервер эрхийг мөн шалгана (`correctable`). */
  onCorrected?: () => Promise<unknown>; onStale?: () => Promise<unknown>;
}) {
  return (
    <Panel title="Түүх">
      <ol className="m-0 list-none divide-y divide-line p-0">
        {eventsOf(order, ledger, qpay).map((event) => (
          <li key={event.id} className="grid gap-x-4 gap-y-1 px-4 py-3 text-[15px] sm:grid-cols-[130px_minmax(0,1fr)] lg:px-6">
            <time dateTime={event.at} className="tnum text-ink-2">{recentLabel(event.at)}</time>
            <div className="min-w-0"><div className={`tnum font-semibold ${event.tone ?? ""}`}>{event.title}</div>{event.detail && <div className="tnum wrap-anywhere text-ink-2">{event.detail}</div>}{event.lines?.map((line, i) => <div key={i} className="tnum wrap-anywhere text-ink-2">{line}</div>)}{event.payment?.correctable && onCorrected && onStale && <CorrectPayment orderId={order.id} payment={event.payment} onSaved={onCorrected} onStale={onStale} />}</div>
          </li>
        ))}
      </ol>
    </Panel>
  );
}
