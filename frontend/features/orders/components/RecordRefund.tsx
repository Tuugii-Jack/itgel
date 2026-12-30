"use client";

import { useState } from "react";
import { Button, Confirm, ErrorNote, Field, Input, LinkButton } from "@/components/ui";
import { money } from "@/lib/format";
import { parseMoneyInput } from "@/lib/moneyInput";
import { orderAttempts } from "@/lib/orderAttempt";
import type { PaymentMethod } from "@/types";

/** Дэвтэрт буцаалт бүртгэнэ. Систем мөнгө шилжүүлэхгүй. */
export function RecordRefund({ max, disabled, error, onSubmit }: {
  max: number;
  disabled: boolean;
  error?: string;
  /** `key` — нэг маягтын нэг түлхүүр: хариу нь тасраад дахин дарахад сервер хоёр дахь буцаалт бүртгэхгүй. */
  onSubmit: (body: { amount: number; method: PaymentMethod; note?: string }, key: string) => Promise<boolean>;
}) {
  const [step, setStep] = useState<"closed" | "form" | "ask">("closed");
  const [amount, setAmount] = useState(String(max));
  const [note, setNote] = useState("");
  const [attempts] = useState(orderAttempts);
  const parsed = parseMoneyInput(amount, max);

  if (step === "closed") return <>{error && <ErrorNote>{error}</ErrorNote>}<Button variant="outline" disabled={disabled} onClick={() => { setAmount(String(max)); setStep("form"); }}>Буцаалт бүртгэх</Button></>;
  return (
    <form className="flex flex-col gap-3" onSubmit={(event) => { event.preventDefault(); if (step === "form" && parsed !== null) setStep("ask"); }}>
      <h3 className="m-0 text-[18px] font-bold text-secondary">Буцаалт бүртгэх</h3>
      <Field label="Буцаасан дүн" hint={`Ихдээ ${money(max)}`}><Input value={amount} onChange={setAmount} inputMode="numeric" disabled={step === "ask"} aria-invalid={parsed === null && amount.length > 0} /></Field>
      {parsed === null && amount.length > 0 && <div className="flex flex-wrap items-center justify-between gap-2 text-[15px] text-danger">Бүхэл төгрөгөөр, {money(max)}-өөс ихгүй бичнэ.<LinkButton onClick={() => setAmount(String(max))} className="min-h-11">Дээд дүн</LinkButton></div>}
      <Field label="Шалтгаан (заавал биш)"><Input value={note} onChange={setNote} disabled={step === "ask"} /></Field>
      {step === "ask" && parsed !== null ? (
        <Confirm question={`${money(parsed)} буцаасныг бүртгэх үү?`} yes="Тийм, бүртгэх" busyText="Бүртгэж байна…" danger onNo={() => setStep("form")} onYes={async () => { const body = { amount: parsed, method: "BANK_TRANSFER" as const, note: note.trim() || undefined }; await onSubmit(body, attempts.keyFor(body)); }}>
          Систем мөнгө шилжүүлэхгүй. Банкнаасаа өөрөө буцаасны дараа бүртгэнэ.
        </Confirm>
      ) : (
        <div className="flex flex-wrap gap-2"><Button variant="danger" type="submit" disabled={disabled || parsed === null}>Үргэлжлүүлэх</Button><Button variant="ghost" onClick={() => setStep("closed")}>Болих</Button></div>
      )}
      {error && <ErrorNote>{error}</ErrorNote>}
    </form>
  );
}
