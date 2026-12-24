"use client";

import { useState } from "react";
import { WalletIcon } from "@/components/ui/icons";
import { forgetAttempt, readAttempt, saveAttempt, type Attempt } from "@/features/auth/attempt";
import { MessageStep } from "@/features/auth/components/MessageStep";
import { messageOf } from "@/features/auth/components/SignIn";
import { CodeStep, PhoneField } from "@/features/auth/components/steps";
import { useAuthMethods } from "@/features/auth/useAuthMethods";
import { api } from "@/lib/api";
import { money, phoneLabel } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useToast } from "@/lib/toast";
import { FormBlock } from "./FormBlock";

/** Нэвтрэх утас солих. ШИНЭ дугаараас нь батална: мессеж илгээж, эсвэл кодоор. */
export function PhoneChangeForm() {
  const { me, signIn } = useSession();
  const toast = useToast();
  const methods = useAuthMethods();
  const [resumed] = useState(() => readAttempt("CHANGE_PHONE"));
  const [attempt, setAttempt] = useState<Attempt | null>(resumed);
  const [phone, setPhone] = useState(resumed?.phone ?? "");
  const [waitSec, setWaitSec] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reset = (message: string | null = null) => {
    forgetAttempt("CHANGE_PHONE");
    setAttempt(null);
    setWaitSec(null);
    setError(message);
  };
  const changed = async () => {
    forgetAttempt("CHANGE_PHONE");
    toast.success("Нэвтрэх утас солигдлоо.");
    // Бусад төхөөрөмж гарсан, энэ хөтөч шинэ cookie авсан.
    await signIn();
  };
  const start = async () => {
    setError(null);
    try {
      if ((await api.authMethods()).customer === "verify") {
        const started = await api.startPhoneMove(phone);
        saveAttempt("CHANGE_PHONE", started);
        setAttempt(started);
      } else setWaitSec((await api.changePhone(phone)).resendAfterSec);
    } catch (e) {
      setError(messageOf(e, "Утас солиж чадсангүй."));
    }
  };

  if (attempt) {
    return (
      <FormBlock>
        <MessageStep
          key={attempt.id}
          small
          moved={attempt !== resumed}
          attempt={attempt}
          danger="Өөр хүн танаас гуйсан бол энэ мессежийг бүү илгээ. Илгээвэл таны дугаар тэр хүний бүртгэлд холбогдоно."
          back={{ label: "Болих", onClick: () => reset() }}
          finish={api.finishPhoneMove}
          onVerified={changed}
          onExpired={() => reset("Хугацаа дууслаа, мессеж ирсэнгүй. Дахин эхлүүлнэ үү.")}
          onLost={reset}
        />
      </FormBlock>
    );
  }
  if (waitSec !== null) {
    return (
      <FormBlock>
        <CodeStep
          small
          phone={phone}
          submit="Баталгаажуулах"
          back="Болих"
          waitSec={waitSec}
          error={error}
          onError={setError}
          verify={async (code) => {
            setError(null);
            try {
              await api.verifyPhoneChange(phone, code);
              await changed();
            } catch (e) {
              setError(messageOf(e, "Код буруу байна."));
            }
          }}
          resend={async () => {
            try {
              const { resendAfterSec } = await api.resendPhoneChange(phone);
              setError(null);
              return resendAfterSec;
            } catch (e) {
              setError(messageOf(e, "Код илгээж чадсангүй."));
              return null;
            }
          }}
          onBack={() => reset()}
        />
      </FormBlock>
    );
  }
  const message = methods?.customer === "verify";
  return (
    <FormBlock
      title={me?.phone ? "Нэвтрэх утас солих" : "Утас нэмэх"}
      hint={`${me?.phone ? `Одоо: ${phoneLabel(me.phone)}. ` : ""}${message ? "Шинэ дугаараасаа нэг мессеж илгээж батална." : "Шинэ дугаар руу код очно."} Баталгаажуулах хүртэл одоогийнх хэвээр.`}
    >
      <PhoneField
        label={me?.phone ? "Шинэ утас" : "Утас"}
        value={phone}
        onChange={(value) => {
          setPhone(value);
          setError(null);
        }}
        error={error}
        submit={message ? "Үргэлжлүүлэх" : "Код илгээх"}
        busyText={message ? "Бэлдэж байна…" : "Код илгээж байна…"}
        onSubmit={start}
      >
        {message && <p className="m-0 flex items-center gap-2 text-[16px] leading-[1.45]"><WalletIcon /><span>Мессежийн <strong className="tnum">{money(methods.operatorFee)}</strong> шинэ дугаараас гарна.</span></p>}
      </PhoneField>
    </FormBlock>
  );
}
