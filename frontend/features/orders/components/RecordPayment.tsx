"use client";

import { useState } from "react";
import { Select } from "@/components/admin/shared";
import { Button, ErrorNote, Field } from "@/components/ui";
import { orderAttempts } from "@/lib/orderAttempt";
import { useSettled } from "@/lib/useSettled";
import type { ManualPaymentBody } from "@/types";
import { manualPayBody, manualPayReady, NO_PAYMENT, type ManualDraft } from "../lib/manualPay";
import { ManualPayFields, ManualPayReview } from "./ManualPay";

/** Карт, бэлэн, дансаар авсан мөнгө: бичээд, тулгаж шалгаад бүртгэнэ. Зөвхөн үндсэн ADMIN; сервер мөн шалгана. */
export function RecordPayment({ orderTitle, customer, recipients, disabled, error, onSubmit }: {
  orderTitle: string;
  customer: string;
  recipients: { payeeKind: 'SHOP' | 'LEASING'; label: string; dueAmount: number }[];
  disabled: boolean;
  error?: string;
  /** `key` — нэг маягтын нэг түлхүүр: хариу нь тасраад дахин дарахад сервер хоёр дахь төлбөр бүртгэхгүй. */
  onSubmit: (body: ManualPaymentBody, key: string) => Promise<unknown>;
}) {
  const open = recipients.filter((row) => row.dueAmount > 0);
  const [payee, setPayee] = useState<'SHOP' | 'LEASING'>((open[0] ?? recipients[0])?.payeeKind ?? 'SHOP');
  const [typed, setDraft] = useState<ManualDraft>(NO_PAYMENT);
  const [review, setReview] = useState(false);
  const [running, setRunning] = useState(false);
  const [attempts] = useState(orderAttempts);
  const settled = useSettled(review);
  const recipient = recipients.find((row) => row.payeeKind === payee), due = recipient?.dueAmount ?? 0;
  const bankOnly = payee === 'LEASING', draft: ManualDraft = bankOnly ? { ...typed, method: 'BANK_TRANSFER' } : typed;
  const ready = manualPayReady(draft, due);
  const submit = async () => {
    if (!ready) return;
    const body = { ...manualPayBody(draft, due), payeeKind: payee };
    setRunning(true);
    try { await onSubmit(body, attempts.keyFor(body)); }
    finally { setRunning(false); }
  };
  return (
    <form
      className="flex flex-col gap-3.5 border-t border-line px-4 py-5 lg:px-6"
      onSubmit={(event) => {
        event.preventDefault();
        event.currentTarget.querySelector<HTMLButtonElement>("[data-go]")?.click();
      }}
    >
      <div>
        <h3 className="m-0 text-[18px] font-bold text-secondary">Төлбөр бүртгэх</h3>
        <p className="mt-1 mb-0 text-[15px] leading-[1.45] text-ink-2">QPay-ээр орсныг энд давхар бүртгэхгүй. Нээлттэй QR байвал эхлээд хаагдана.</p>
      </div>
      {error && <ErrorNote>{error}</ErrorNote>}
      {review ? (
        <>
          <ManualPayReview draft={draft} due={due} customer={customer} orderTitle={orderTitle} payee={recipient?.label} />
          <Button data-go="" full size="bar" disabled={!settled || (disabled && !running)} busyText="Бүртгэж байна…" onClick={submit}>Тийм, бүртгэх</Button>
          <Button variant="outline" full disabled={running} onClick={() => setReview(false)}>Буцаж засах</Button>
        </>
      ) : (
        <>
          {recipients.length > 1
            ? <Field label="Мөнгө орсон хүлээн авагч"><Select value={payee} onChange={(value) => { const next = recipients.find((row) => row.payeeKind === value); if (next) { setPayee(next.payeeKind); setDraft(NO_PAYMENT); } }} options={recipients.map((row) => ({ value: row.payeeKind, label: row.label }))} className="w-full" /></Field>
            : <div className="text-[15px] text-ink-2">{recipient?.label}</div>}
          <ManualPayFields draft={draft} due={due} bankOnly={bankOnly} onChange={(patch) => setDraft((old) => ({ ...old, ...patch, ...(patch.method && patch.method !== old.method && { reference: "" }) }))} />
          <Button data-go="" variant="outline" full size="bar" disabled={!ready} onClick={() => setReview(true)}>Үргэлжлүүлэх</Button>
        </>
      )}
    </form>
  );
}
