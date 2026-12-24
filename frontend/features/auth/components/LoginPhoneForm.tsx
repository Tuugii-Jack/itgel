"use client";

import { useEffect, useState } from "react";
import { Button, Confirm, ErrorNote, Field, Input, LinkButton } from "@/components/ui";
import { CheckIcon } from "@/components/ui/icons";
import { adminApi, ApiError } from "@/lib/api";
import { phoneLabel } from "@/lib/format";
import { MN_PHONE_RE, parseMnPhone } from "@/lib/phone";
import { smsStatusLabel } from "@/lib/smsStatus";
import { useToast } from "@/lib/toast";

export function LoginPhoneList({ phones }: { phones: string[] }) {
  if (phones.length === 0) return <p className="m-0 border-t border-line pt-3.5 text-[16px] text-ink-2">Бүртгэлтэй дугаар алга.</p>;
  return (
    <ul className="m-0 list-none p-0">
      {phones.map((phone) => (
        <li key={phone} className="flex min-h-16 items-center justify-between gap-2.5 border-t border-line">
          <div><div className="tnum text-[20px] leading-snug font-bold">{phoneLabel(phone)}</div><div className="text-[15px] text-ink-2">Баталгаажсан</div></div>
          <span className="text-ok"><CheckIcon /></span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Нэвтрэх дугаар нэмэх: асууна, код илгээнэ, кодоор баталгаажуулна. Хуучин дугаар солигдохгүй. `admin` өгвөл өөр
 * ажилтанд, үгүй бол өөрт нь нэмнэ.
 */
export function LoginPhoneForm({ admin, onAdded }: { admin?: { id: string; name: string }; onAdded: (phones: string[]) => void }) {
  const toast = useToast();
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"phone" | "ask" | "code">("phone");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const [smsStatus, setSmsStatus] = useState("queued");

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  const run = async (work: () => Promise<void>, fallback: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : fallback);
    } finally {
      setBusy(false);
    }
  };
  const send = () => run(async () => {
    try {
      const result = await adminApi.issueLoginPhoneOtp(phone, admin?.id);
      setCooldown(result.resendAfterSec);
      setSmsStatus(result.smsStatus ?? "queued");
      setCode("");
      setStep("code");
    } catch (e) {
      setStep((now) => (now === "ask" ? "phone" : now));
      throw e;
    }
  }, "Код илгээж чадсангүй.");
  const added = (phones?: string[]) => {
    toast.success("Нэвтрэх дугаар нэмэгдлээ.");
    setStep("phone");
    setCode("");
    setPhone("");
    onAdded(phones?.length ? phones : [phone]);
  };
  const verify = () => run(async () => {
    try {
      added((await adminApi.verifyLoginPhone(phone, code, admin?.id)).loginPhones);
    } catch (e) {
      // Хариу нь замдаа тасарсан ч дугаар нэмэгдсэн байж болно: код нэг л удаа хүчинтэй тул дахин оруулахад болохгүй.
      const mine = !admin && e instanceof ApiError && e.status === 0 ? await adminApi.me().catch(() => null) : null;
      if (!mine?.loginPhones?.includes(phone)) throw e;
      added(mine.loginPhones);
    }
  }, "Код шалгаж чадсангүй.");

  const wrong = Boolean(error);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-2.5">
        <div className="min-w-0 flex-1 basis-[220px]">
          <Field label="Шинэ дугаар">
            <Input type="tel" inputMode="numeric" autoComplete="off" value={phone} disabled={busy || step === "code"} placeholder="8 оронтой" className="tnum text-[20px]! font-bold" aria-invalid={wrong && step !== "code"}
              onChange={(text) => { setPhone(parseMnPhone(text)); setError(null); setStep("phone"); }} />
          </Field>
        </div>
        {step !== "code" && <Button className="min-h-[52px]!" disabled={busy || step === "ask" || !MN_PHONE_RE.test(phone)} onClick={() => setStep("ask")}>Код авах</Button>}
      </div>
      {step === "ask" && (
        <Confirm question={`${phoneLabel(phone)} дугаарыг нэмэх үү?`} yes="Тийм, код илгээх" busyText="Код илгээж байна…" onNo={() => setStep("phone")} onYes={send}>
          Энэ дугаар руу SMS-ээр код очно. Нэмсний дараа {admin ? `${admin.name} энэ дугаараар админд нэвтэрнэ.` : "та энэ дугаараар бас нэвтэрнэ."}
        </Confirm>
      )}
      {step === "code" && (
        <div className="flex flex-col gap-2 border-t border-line pt-4">
          <div className="flex flex-wrap items-end gap-2.5">
            <div className="min-w-0 flex-1 basis-[220px]">
              <Field label="SMS-ээр ирсэн 6 оронтой код">
                <Input inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus value={code} disabled={busy} placeholder="••••••" className="tnum text-[20px]! font-bold" aria-invalid={wrong}
                  onChange={(text) => { setCode(text.replace(/\D/g, "").slice(0, 6)); setError(null); }} />
              </Field>
            </div>
            <Button className="min-h-[52px]!" busyText="Шалгаж байна…" disabled={code.length !== 6} onClick={verify}>Баталгаажуулах</Button>
          </div>
          <span className="text-[14px] text-ink-2">{smsStatusLabel(smsStatus)}.</span>
        </div>
      )}
      {error && <ErrorNote>{error}</ErrorNote>}
      {step === "code" && (
        <div className="flex flex-wrap gap-x-6">
          <LinkButton className="min-h-11 text-[15px]" disabled={cooldown > 0 || busy} onClick={send}>{cooldown > 0 ? `Код дахин авах, ${cooldown} сек` : "Код дахин авах"}</LinkButton>
          <LinkButton className="min-h-11 text-[15px]" disabled={busy} onClick={() => { setStep("phone"); setError(null); setCode(""); }}>Дугаар засах</LinkButton>
        </div>
      )}
    </div>
  );
}
