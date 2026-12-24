import { useState, type ReactNode } from "react";
import { Badge, Button, Confirm, ErrorNote, Field, Input, LinkButton } from "@/components/ui";
import { adminApi, ApiError } from "@/lib/api";
import { customerNameLabel, dayLabel, money } from "@/lib/format";
import { useToast } from "@/lib/toast";
import type { SettlementPayment } from "./types";
import { PAYMENT_STATUS_LABEL, PAYMENT_STATUS_TONE } from "./view";

const whenOf = (payment: SettlementPayment) => (payment.status !== "CONFIRMED" ? `${dayLabel(payment.createdAt)}-нд бүртгэсэн`
  : payment.confirmedAt ? `${dayLabel(payment.confirmedAt)}-нд баталсан${payment.confirmedAtSource === "AUDIT" ? " (нөхсөн огноо)" : ""}` : "баталсан огноо тодорхойгүй");

type Actions = { locked: boolean; once: (action: () => Promise<unknown>) => Promise<void> };

/** Лизингийн төлөлтүүд. `actions` өгвөл дансны гүйлгээг батлах, буцаах товчтой: зөвхөн ADMIN. `footer` — лизингийн талын QPay үйлдэл. */
export function PaymentList({ payments, onOpen, actions, footer }: { payments: SettlementPayment[]; onOpen: (orderId: string) => void; actions?: Actions; footer?: (payment: SettlementPayment) => ReactNode }) {
  return <ul className="m-0 flex list-none flex-col gap-2.5 p-0 lg:gap-0">{payments.map((payment) => (
    <li key={payment.id} className="min-w-0 rounded-[14px] border border-line bg-bg p-3.5 lg:rounded-none lg:border-0 lg:border-t lg:px-5 lg:py-4 lg:first:border-t-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5"><strong className="tnum text-[19px] font-extrabold">{money(payment.amount)}</strong><Badge tone={PAYMENT_STATUS_TONE[payment.status] ?? "neutral"}>{PAYMENT_STATUS_LABEL[payment.status] ?? payment.status}</Badge></div>
      <div className="tnum mt-1 text-[15px] leading-[1.45] wrap-anywhere text-ink-2">
        {[payment.method === "QPAY" ? "QPay" : `Дансаар${payment.bankDate ? ` ${dayLabel(payment.bankDate)}-нд` : ""}`, payment.bankRef && `гүйлгээ ${payment.bankRef}`, payment.ownerName, whenOf(payment)].filter(Boolean).join(", ")}
        {payment.receiptUrl && /^https?:\/\//i.test(payment.receiptUrl) && <>, <a href={payment.receiptUrl} target="_blank" rel="noopener noreferrer" className="relative font-semibold text-secondary before:absolute before:-inset-y-3 before:inset-x-0">баримт нээх</a></>}
      </div>
      {payment.rejectedReason && <div className="mt-1 text-[15px] wrap-anywhere text-warn">Буцаасан шалтгаан: {payment.rejectedReason}</div>}
      <ul className="tnum m-0 mt-3 flex list-none flex-col gap-2.5 rounded-[12px] bg-surface p-3 text-[15px] leading-[1.45]">{payment.lines.map((line) => (
        <li key={line.settlement.id} className="flex flex-wrap items-baseline justify-between gap-x-4">
          <span className="min-w-0 flex-1 basis-56 wrap-anywhere"><LinkButton className="max-sm:-my-2.5" onClick={() => onOpen(line.settlement.orderId)}>{line.settlement.orderCode}</LinkButton> {customerNameLabel(line.settlement.customerName)}, {line.settlement.productName}</span>
          <span><strong className="font-semibold">{money(line.amount)}</strong>{line.settlement.remainingAmount > 0 && <span className="text-ink-2">, одоо үлдэгдэл {money(line.settlement.remainingAmount)}</span>}</span>
        </li>
      ))}</ul>
      {actions && payment.method === "BANK_TRANSFER" && payment.status === "PENDING" && <Decide payment={payment} {...actions} />}
      {footer?.(payment)}
    </li>
  ))}</ul>;
}

/** 2-р алхам: дансандаа орсныг харсны дараа батална. Батлах, буцаах хоёулаа асуулттай. */
function Decide({ payment, locked, once }: Actions & { payment: SettlementPayment }) {
  const toast = useToast();
  const [asking, setAsking] = useState<"confirm" | "reject" | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const run = (action: () => Promise<unknown>, done: string) => async () => {
    setError(null);
    try {
      await once(async () => { await action(); toast.success(done); });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Гүйцэтгэж чадсангүй.");
    }
  };
  const ask = (next: typeof asking) => { setError(null); setAsking(next); };
  return (
    <div className="mt-3 flex flex-col gap-3">
      {asking === "confirm" ? (
        <Confirm question={`${money(payment.amount)} дансанд орсон уу?`} yes="Тийм, батлах" busyText="Баталж байна…" onNo={() => ask(null)} onYes={run(() => adminApi.confirmLeasingBankPayment(payment.id), "Шилжүүлгийг баталлаа.")}>
          Дансны хуулга дээрээс дүн, гүйлгээний дугаарыг{payment.bankRef && ` (${payment.bankRef})`} тулгана. Баталмагц дээрх захиалгуудын өр хасагдана.
        </Confirm>
      ) : asking === "reject" ? (
        <div className="flex flex-col gap-3 rounded-[14px] border border-line bg-danger-bg p-4">
          <Field label="Яагаад буцааж байна" hint="Лизингийн ажилтанд харагдана."><Input value={reason} onChange={setReason} maxLength={300} placeholder="Жишээ: дүн зөрсөн" /></Field>
          <div className="flex flex-wrap gap-2"><Button variant="outline" onClick={() => ask(null)}>Болих</Button><Button variant="danger" busyText="Буцааж байна…" disabled={locked || reason.trim().length < 3} onClick={run(() => adminApi.rejectLeasingBankPayment(payment.id, reason.trim()), "Шилжүүлгийг буцаалаа.")}>Шилжүүлгийг буцаах</Button></div>
        </div>
      ) : <div className="flex flex-wrap gap-2"><Button disabled={locked} onClick={() => ask("confirm")}>Батлах</Button><Button variant="outline" disabled={locked} onClick={() => ask("reject")}>Буцаах</Button></div>}
      {error && <ErrorNote>{error}</ErrorNote>}
    </div>
  );
}
