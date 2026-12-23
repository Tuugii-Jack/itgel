"use client";

import { useState } from "react";
import { Button, buttonClass, ErrorNote, Skeleton } from "@/components/ui";
import { PhoneIcon, WalletIcon } from "@/components/ui/icons";
import { api, ApiError, clearSessionClientState } from "@/lib/api";
import { money, phoneLabel } from "@/lib/format";
import { useSession } from "@/lib/session";
import { knownStoreContact } from "@/lib/storeContact";
import { useToast } from "@/lib/toast";
import type { WorkspaceGrant } from "../api";
import { forgetAttempt, readAttempt, saveAttempt, type Attempt } from "../attempt";
import { useAuthMethods } from "../useAuthMethods";
import { MessageStep } from "./MessageStep";
import { CodeStep, PhoneField, StepTitle } from "./steps";

type Step =
  | { at: "phone" }
  | { at: "message"; attempt: Attempt }
  | { at: "expired" }
  | { at: "down" }
  | { at: "code"; waitSec: number }
  | { at: "name"; workspace: WorkspaceGrant | null };

export const messageOf = (error: unknown, fallback: string): string => (error instanceof ApiError ? error.message : fallback);

/**
 * Хэрэглэгчийн нэвтрэлт. Арга нь серверээс: өөрөө мессеж илгээх, эсвэл кодоор. Анх удаа, бүртгэлтэй гэж салгахгүй:
 * нэргүй хүнээс л нэрийг нь асууна.
 */
export function SignIn({ onDone, small }: { onDone?: (workspace: WorkspaceGrant | null) => void; /** Сагс дотор: гарчиг жижиг. */ small?: boolean }) {
  const { signIn } = useSession();
  const toast = useToast();
  const methods = useAuthMethods();
  // Мессеж апп руу гарахад хаагдсан хуудас дахин нээгдэхэд үргэлжилнэ.
  const [resumed] = useState(() => readAttempt("LOGIN"));
  const [step, setStep] = useState<Step>(resumed ? { at: "message", attempt: resumed } : { at: "phone" });
  const [phone, setPhone] = useState(resumed?.phone ?? "");
  const [error, setError] = useState<string | null>(null);

  const go = (next: Step) => {
    setError(null);
    setStep(next);
  };
  const finish = async (workspace: WorkspaceGrant | null) => {
    await signIn(workspace);
    toast.success("Амжилттай нэвтэрлээ.");
    onDone?.(workspace);
  };
  const signedIn = async (customer: { name: string | null }, workspace: WorkspaceGrant | null) => {
    if (customer.name?.trim()) return finish(workspace);
    // Cookie аль хэдийн шинэ хүнийх. Нэрээ бичиж дуустал өмнөх хүний тэмдэг үлдэх ёсгүй.
    clearSessionClientState();
    go({ at: "name", workspace });
  };

  const sendCode = async () => {
    try {
      const sent = await api.sendOtp(phone);
      go({ at: "code", waitSec: sent.resendAfterSec });
    } catch (e) {
      setError(messageOf(e, "Код илгээж чадсангүй."));
    }
  };
  const startMessage = async () => {
    try {
      const attempt = await api.startPhoneLogin(phone);
      saveAttempt("LOGIN", attempt);
      go({ at: "message", attempt });
    } catch (e) {
      if (e instanceof ApiError && e.code === "VERIFY_UNAVAILABLE") go({ at: "down" });
      else setError(messageOf(e, "Эхлүүлж чадсангүй."));
    }
  };
  const start = async () => {
    setError(null);
    try {
      // Арга нь хараахан ирээгүй бол энд хүлээнэ.
      return (await api.authMethods()).customer === "verify" ? startMessage() : sendCode();
    } catch (e) {
      setError(messageOf(e, "Эхлүүлж чадсангүй."));
    }
  };
  const restart = (message?: string) => {
    forgetAttempt("LOGIN");
    go({ at: "phone" });
    if (message) setError(message);
  };
  const byCode = methods?.codeFallback ? sendCode : undefined;

  if (step.at === "message") {
    return (
      <MessageStep
        key={step.attempt.id}
        attempt={step.attempt}
        small={small}
        moved={step.attempt !== resumed}
        danger="Өөр хүн танаас гуйсан бол энэ мессежийг бүү илгээ. Илгээвэл тэр хүн таны нэрээр нэвтэрнэ."
        back={{ label: "Дугаар солих", onClick: () => restart() }}
        code={byCode}
        finish={api.finishPhoneLogin}
        onVerified={({ customer }) => {
          forgetAttempt("LOGIN");
          return signedIn(customer, null);
        }}
        onExpired={() => {
          forgetAttempt("LOGIN");
          go({ at: "expired" });
        }}
        onLost={restart}
      />
    );
  }
  if (step.at === "code") {
    return (
      <CodeStep
        phone={phone}
        small={small}
        waitSec={step.waitSec}
        error={error}
        onError={setError}
        verify={async (code) => {
          setError(null);
          try {
            const { customer, workspace } = await api.verifyOtp(phone, code);
            await signedIn(customer, workspace);
          } catch (e) {
            setError(codeError(e));
          }
        }}
        resend={sendCode}
        onBack={() => go({ at: "phone" })}
      />
    );
  }
  if (step.at === "name") return <NameStep small={small} onSaved={() => finish(step.workspace)} />;
  if (step.at === "expired" || step.at === "down") {
    const down = step.at === "down";
    const shopPhone = knownStoreContact()?.phone;
    return (
      <div className="flex max-w-[480px] flex-col gap-5">
        <StepTitle title={down ? "Одоо нэвтрэх боломжгүй байна" : "Хугацаа дууслаа"} small={small} focus>
          {down ? "Мессежийн үйлчилгээ түр ажиллахгүй байна. Сагс тань хэвээр байгаа." : "5 минутын дотор мессеж ирсэнгүй. Шинэ мессежээр дахин оролдоно уу."}
        </StepTitle>
        {error && <ErrorNote>{error}</ErrorNote>}
        <Button size="lg" full busyText="Бэлдэж байна…" onClick={start}>{down ? "Дахин оролдох" : "Шинэ мессеж авах"}</Button>
        {byCode && <Button size="lg" variant="outline" full busyText="Код илгээж байна…" onClick={byCode}>Кодоор нэвтрэх</Button>}
        {down && shopPhone && <a href={`tel:${shopPhone.replace(/\D/g, "")}`} className={`${buttonClass({ size: "lg", variant: "outline", full: true })} tnum`}><PhoneIcon />{phoneLabel(shopPhone)}</a>}
      </div>
    );
  }

  const message = methods?.customer === "verify";
  return (
    <div className="flex max-w-[480px] flex-col gap-6">
      <StepTitle title="Утсаараа нэвтрэх" small={small}>
        {methods === undefined ? <Skeleton className={small ? "h-[45px] w-full" : "h-[51px] w-full lg:h-[51px]"} /> : !methods ? "Дугаараа бичээд үргэлжлүүлнэ үү." : message ? "Нууц үг, код хэрэггүй. Утаснаасаа нэг мессеж илгээгээд нэвтэрнэ." : "Нууц үг хэрэггүй. Утсанд тань 6 оронтой код очно."}
      </StepTitle>
      <PhoneField
        value={phone}
        onChange={(value) => {
          setPhone(value);
          setError(null);
        }}
        error={error}
        submit={methods && !message ? "Код авах" : "Үргэлжлүүлэх"}
        busyText={message ? "Бэлдэж байна…" : "Код илгээж байна…"}
        onSubmit={start}
      >
        {methods === undefined && <Skeleton className="h-6 w-4/5" />}
        {message && <p className="m-0 flex items-center gap-2 text-[16px] leading-[1.45]"><WalletIcon /><span>Мессежийн <strong className="tnum">{money(methods.operatorFee)}</strong> таны утаснаас гарна.</span></p>}
      </PhoneField>
      {error && byCode && <Button size="lg" variant="outline" full busyText="Код илгээж байна…" onClick={byCode}>Кодоор нэвтрэх</Button>}
    </div>
  );
}

function NameStep({ small, onSaved }: { small?: boolean; onSaved: () => Promise<void> }) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setError(null);
    try {
      await api.updateMe({ name: name.trim() });
      await onSaved();
    } catch (e) {
      setError(messageOf(e, "Нэр хадгалж чадсангүй."));
    }
  };
  return (
    <div className="flex max-w-[480px] flex-col gap-6">
      <StepTitle title="Таныг хэн гэдэг вэ" small={small}>Захиалгыг энэ нэрээр бүртгэнэ.</StepTitle>
      <form
        noValidate
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          event.currentTarget.querySelector("button")?.click();
        }}
      >
        <label htmlFor="auth-name" className="text-[17px] font-semibold">Нэр</label>
        <input id="auth-name" autoFocus autoComplete="name" enterKeyHint="done" value={name} onChange={(event) => { setName(event.target.value); setError(null); }} placeholder="Жишээ: Болор" className="h-[66px] w-full rounded-[14px] border-2 border-muted bg-bg px-[18px] text-[22px] font-semibold placeholder:text-ink-2/80" />
        {error && <ErrorNote>{error}</ErrorNote>}
        <Button size="lg" full busyText="Хадгалж байна…" disabled={!name.trim()} onClick={save}>Үргэлжлүүлэх</Button>
      </form>
    </div>
  );
}

function codeError(error: unknown): string {
  if (!(error instanceof ApiError)) return "Код шалгаж чадсангүй.";
  // Сүлжээ, серверийн саатлыг кодын хугацаа дууссантай андуурахгүй.
  if (error.code === "NETWORK" || error.code === "TIMEOUT" || error.status === 429) return error.message;
  if (error.status === 401) return "Код буруу байна.";
  if (error.message.includes("хугацаа")) return "Кодны хугацаа дууссан байна. Шинэ код авна уу.";
  return error.message.includes("олдсонгүй") ? "Код олдсонгүй. Дахин илгээнэ үү." : error.message;
}
