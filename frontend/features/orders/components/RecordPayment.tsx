"use client";

import { useState } from "react";
import { Select } from "@/components/admin/shared";
import { Button, ErrorNote, Field, Input, LinkButton } from "@/components/ui";
import { money, num } from "@/lib/format";
import { parseMoneyInput } from "@/lib/moneyInput";

/** Дансаар орсон мөнгө: бичээд, тулгаж шалгаад бүртгэнэ. Зөвхөн үндсэн ADMIN; сервер мөн шалгана. */
export function RecordPayment({ orderCode, recipients, disabled, error, onSubmit }: {
  orderCode: string;
  recipients: { payeeKind: 'SHOP' | 'LEASING'; label: string; dueAmount: number }[];
  disabled: boolean;
  error?: string;
  onSubmit: (body: { amount: number; method: 'BANK_TRANSFER'; reference: string; payeeKind: 'SHOP' | 'LEASING' }) => Promise<unknown>;
}) {
  const first = recipients.find((row) => row.dueAmount > 0) ?? recipients[0];
  const [payee, setPayee] = useState<'SHOP' | 'LEASING'>(first?.payeeKind ?? 'SHOP');
  const [amount, setAmount] = useState(num(first?.dueAmount ?? 0));
  const [reference, setReference] = useState('');
  const [review, setReview] = useState(false);
  const [running, setRunning] = useState(false);
  const recipient = recipients.find((row) => row.payeeKind === payee);
  const parsed = parseMoneyInput(amount, recipient?.dueAmount ?? 0);
  const valid = parsed !== null && reference.trim().length > 0 && reference.trim().length <= 120;
  const submit = async () => {
    if (!valid || parsed === null) return;
    setRunning(true);
    try { await onSubmit({ amount: parsed, method: 'BANK_TRANSFER', reference: reference.trim(), payeeKind: payee }); }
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
        <h3 className="m-0 text-[18px] font-bold text-secondary">Дансаар орсон бол</h3>
        <p className="mt-1 mb-0 text-[15px] leading-[1.45] text-ink-2">Зөвхөн үндсэн админ бүртгэнэ. QPay-ээр орсныг энд давхар бүртгэхгүй.</p>
      </div>
      {review ? (
        <>
          <dl className="m-0 flex flex-col gap-2 rounded-[14px] border border-primary-muted bg-primary-soft p-4 text-[16px]">
            <div className="flex justify-between gap-3"><dt className="text-ink-2">Захиалга</dt><dd className="tnum m-0 font-semibold">{orderCode}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-ink-2">Хүлээн авагч</dt><dd className="m-0 text-right font-semibold">{recipient?.label}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-ink-2">Гүйлгээ</dt><dd className="m-0 text-right font-semibold wrap-anywhere">{reference.trim()}</dd></div>
            <div className="tnum text-[27px] font-extrabold tracking-[-0.03em] text-secondary">{parsed !== null ? money(parsed) : "—"}</div>
          </dl>
          <p className="m-0 text-[15px] leading-[1.5]">Дансандаа энэ мөнгө орсныг харсан уу?</p>
          {error && <ErrorNote>{error}</ErrorNote>}
          <Button data-go="" full size="bar" disabled={disabled && !running} busyText="Бүртгэж байна…" onClick={submit}>Тийм, бүртгэх</Button>
          <Button variant="outline" full disabled={running} onClick={() => setReview(false)}>Буцаж засах</Button>
        </>
      ) : (
        <>
          {recipients.length > 1
            ? <Field label="Мөнгө орсон хүлээн авагч"><Select value={payee} onChange={(value) => { const next = recipients.find((row) => row.payeeKind === value); if (next) { setPayee(next.payeeKind); setAmount(num(next.dueAmount)); } }} options={recipients.map((row) => ({ value: row.payeeKind, label: row.label }))} className="w-full" /></Field>
            : <div className="text-[15px] text-ink-2">{recipient?.label}</div>}
          <Field label="Орсон дүн" hint={`Үлдэгдэл ${money(recipient?.dueAmount ?? 0)}`}><Input value={amount} onChange={setAmount} inputMode="numeric" className="tnum text-[20px]! font-bold" aria-invalid={amount.length > 0 && parsed === null} /></Field>
          {parsed !== (recipient?.dueAmount ?? 0) && <LinkButton onClick={() => setAmount(num(recipient?.dueAmount ?? 0))} className="min-h-11 self-start text-[15px]">Үлдэгдэл дүнг оруулах</LinkButton>}
          <Field label="Банкны гүйлгээний дугаар" hint="Банкны нэр ба давтагдашгүй дугаар. Гүйлгээний тайлбар биш."><Input value={reference} onChange={setReference} maxLength={120} placeholder="Жишээ: Хаан 240112" /></Field>
          <Button data-go="" variant="outline" full size="bar" disabled={!valid} onClick={() => setReview(true)}>Үргэлжлүүлэх</Button>
        </>
      )}
    </form>
  );
}
