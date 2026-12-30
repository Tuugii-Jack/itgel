"use client";

import { useState } from "react";
import { Button, Confirm, ErrorNote, Field, Input, LinkButton, Notice } from "@/components/ui";
import { adminApi, ApiError } from "@/lib/api";
import { money } from "@/lib/format";
import { orderAttempts, orderReplyLost } from "@/lib/orderAttempt";
import { useSettled } from "@/lib/useSettled";
import type { CorrectionPreview, Payment } from "@/types";
import { correctionWarnings, METHOD_BY } from "../lib/manualPay";

const messageOf = (error: unknown) => (error instanceof ApiError ? error.message : "Гүйцэтгэж чадсангүй.");

/** «Буруу бүртгэсэн»: төлбөрийг устгахгүй, эсрэг мөр нэмнэ. Юу болохыг эхлээд сервер хэлнэ. */
export function CorrectPayment({ orderId, payment, onSaved, onStale }: { orderId: string; payment: Payment; onSaved: () => Promise<unknown>; onStale: () => Promise<unknown> }) {
  const [effect, setEffect] = useState<CorrectionPreview | null>(null);
  const [reason, setReason] = useState("");
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempts] = useState(orderAttempts);
  const settled = useSettled(asking);
  const look = async () => {
    setError(null);
    try { setEffect(await adminApi.previewCorrection(orderId, payment.id)); }
    catch (e) { setError(messageOf(e)); }
  };
  const save = async () => {
    if (!effect) return;
    const body = { reason: reason.trim(), seen: { dueAfter: effect.dueAfter, handedQty: effect.handedQty, courierQty: effect.courierQty, settled: effect.settled, toCart: effect.toCart } };
    setError(null);
    try {
      await adminApi.correctPayment(orderId, payment.id, body, attempts.keyFor([payment.id, body.reason]));
      await onSaved();
    } catch (e) {
      setError(messageOf(e));
      setAsking(false);
      // Захиалга энэ хооронд өөрчлөгдсөн, эсвэл хариу нь тасарсан: одоогийн байдлыг нь дахин харуулна.
      const code = e instanceof ApiError ? (e.details as { code?: string } | undefined)?.code : undefined;
      if (code === "CORRECTION_CHANGED") setEffect(await adminApi.previewCorrection(orderId, payment.id).catch(() => null));
      if (code === "ALREADY_CORRECTED" || orderReplyLost(e)) await onStale();
    }
  };

  if (!effect) return <div className="flex flex-col items-start gap-2"><Button size="sm" variant="ghost" className="-ml-3" busyText="Шалгаж байна…" onClick={look}>Буруу бүртгэсэн</Button>{error && <ErrorNote>{error}</ErrorNote>}</div>;
  const warnings = correctionWarnings(effect), owes = effect.dueAfter > 0;
  return (
    <form className="mt-2 flex flex-col gap-3 rounded-[14px] border border-line p-4" onSubmit={(event) => { event.preventDefault(); if (reason.trim()) setAsking(true); }}>
      <h4 className="m-0 text-[17px] font-bold text-secondary">Буруу бүртгэснийг залруулах</h4>
      <dl className="tnum m-0 flex flex-col gap-2 text-[16px]">
        <div className="flex justify-between gap-3"><dt className="text-ink-2">Төлсөн</dt><dd className="m-0 font-semibold">{money(effect.paidAmount)} → {money(effect.paidAmount - effect.amount)}</dd></div>
        <div className="flex justify-between gap-3"><dt className="text-ink-2">Үлдэгдэл</dt><dd className="m-0 font-semibold">{money(Math.max(0, effect.dueAmount))} → {money(Math.max(0, effect.dueAfter))}</dd></div>
      </dl>
      {warnings.length > 0 && <Notice tone="warn" title={owes ? `${money(effect.dueAfter)} үлдэгдэл үүснэ` : "Анхаарах зүйл"}>{warnings.join(" ")}</Notice>}
      <Field label="Шалтгаан"><Input value={reason} onChange={setReason} maxLength={300} disabled={asking} placeholder="Жишээ: өөр захиалгынх байсан" /></Field>
      {error && <ErrorNote>{error}</ErrorNote>}
      {asking ? (
        <Confirm question={`${money(effect.amount)} ${METHOD_BY[effect.method]} авсан гэдгийг залруулах уу?`} yes="Тийм, залруулах" busyText="Залруулж байна…" danger disabled={!settled} onNo={() => setAsking(false)} onYes={save}>
          Мөнгө буцаасан гэж бүртгэхгүй. Мөнгө бодитоор буцаасан бол «Буцаалт бүртгэх» ашиглана.
        </Confirm>
      ) : (
        <div className="flex flex-wrap items-center gap-2"><Button variant="danger" type="submit" disabled={!reason.trim()}>Үргэлжлүүлэх</Button><LinkButton className="min-h-11 px-3" onClick={() => { setEffect(null); setError(null); }}>Болих</LinkButton></div>
      )}
    </form>
  );
}
