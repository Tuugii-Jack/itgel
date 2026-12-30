"use client";

import type { ReactNode } from "react";
import { Field, Input, LinkButton, Tabs } from "@/components/ui";
import { money, num } from "@/lib/format";
import { MANUAL_METHODS, METHOD_BY, METHOD_LABEL, parsedAmount, type ManualDraft } from "../lib/manualPay";

/** Гараар авсан төлбөр: арга, дүн, дугаар. Арга анхдагчгүй: андуурч сонгохгүй. */
export function ManualPayFields({ draft, due, bankOnly, onChange }: { draft: ManualDraft; due: number; /** Лизингийн хэсэг. */ bankOnly?: boolean; onChange: (patch: Partial<ManualDraft>) => void }) {
  const parsed = parsedAmount(draft, due), typed = draft.amount ?? num(due);
  return (
    <>
      <div>
        <div className="mb-2 text-[16px] font-semibold">Яаж авсан бэ?</div>
        {bankOnly
          ? <p className="m-0 text-[15px] text-ink-2">Лизингийн төлбөрийг зөвхөн дансаар бүртгэнэ.</p>
          : <Tabs label="Төлбөрийн арга" chips className="flex-wrap" value={draft.method} onChange={(method) => onChange({ method })} items={MANUAL_METHODS.map((id) => ({ id, label: METHOD_LABEL[id] }))} />}
      </div>
      <Field label="Орсон дүн" hint={`Үлдэгдэл ${money(due)}`}><Input value={typed} onChange={(amount) => onChange({ amount })} inputMode="numeric" className="tnum text-[20px]! font-bold" aria-invalid={typed.length > 0 && parsed === null} /></Field>
      {parsed !== due && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-[15px]">
          {parsed === null && typed.length > 0 && <span className="text-danger">{money(due)}-өөс ихгүй, бүхэл төгрөгөөр бичнэ.</span>}
          <LinkButton onClick={() => onChange({ amount: null })} className="min-h-11 text-[15px]">Үлдэгдэл дүнг оруулах</LinkButton>
        </div>
      )}
      {draft.method === "BANK_TRANSFER" && <Field label="Банкны гүйлгээний дугаар" hint="Банкны нэр ба давтагдашгүй дугаар. Гүйлгээний тайлбар биш."><Input value={draft.reference} onChange={(reference) => onChange({ reference })} maxLength={120} placeholder="Жишээ: Хаан 240112" autoComplete="off" /></Field>}
      {draft.method === "CARD" && <Field label="Баримтын дугаар (заавал биш)"><Input value={draft.reference} onChange={(reference) => onChange({ reference })} maxLength={120} autoComplete="off" /></Field>}
    </>
  );
}

const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex justify-between gap-3"><dt className="shrink-0 text-ink-2">{label}</dt><dd className="tnum m-0 text-right font-semibold wrap-anywhere">{children}</dd></div>
);

/** Бүртгэхийн өмнө: хэний, хэдэн төгрөг, яаж. */
export function ManualPayReview({ draft, due, customer, orderTitle, payee }: { draft: ManualDraft; due: number; customer: string; orderTitle?: string; payee?: string }) {
  const amount = parsedAmount(draft, due) ?? 0;
  if (!draft.method) return null;
  return (
    <>
      <p className="m-0 text-[20px] leading-[1.35] font-bold text-secondary">{money(amount)} {METHOD_BY[draft.method]} авсан уу?</p>
      <dl className="m-0 flex flex-col gap-2 rounded-[14px] border border-primary-muted bg-primary-soft p-4 text-[16px]">
        <Fact label="Хэрэглэгч">{customer}</Fact>
        {orderTitle && <Fact label="Захиалга">{orderTitle}</Fact>}
        {payee && <Fact label="Хүлээн авагч">{payee}</Fact>}
        <Fact label="Арга">{METHOD_LABEL[draft.method]}</Fact>
        {draft.method !== "CASH" && draft.reference.trim() && <Fact label={draft.method === "CARD" ? "Баримт" : "Гүйлгээ"}>{draft.reference.trim()}</Fact>}
        <Fact label="Үлдэх">{money(due - amount)}</Fact>
      </dl>
    </>
  );
}
