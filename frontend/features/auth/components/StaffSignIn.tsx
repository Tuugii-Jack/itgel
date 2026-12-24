"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Skeleton } from "@/components/ui";
import { api, clearRequestCache, readSession, startSession } from "@/lib/api";
import { profileLoginPath, safeNextPath, workspaceHome } from "@/lib/safeNext";
import { useAuthMethods } from "../useAuthMethods";
import { messageOf } from "./SignIn";
import { CodeStep, PhoneField, StepTitle } from "./steps";

const wanted = () => safeNextPath(new URLSearchParams(window.location.search).get("next"));

/**
 * Ажилтан кодоор нэвтэрнэ. Код зөвхөн бүртгэлтэй дугаарт явна, харин хариу нь ижил тул дугаар ажилтных эсэхийг
 * энд хэлэхгүй.
 */
export function StaffSignIn() {
  const router = useRouter();
  const methods = useAuthMethods();
  const [phone, setPhone] = useState("");
  const [waitSec, setWaitSec] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (readSession("admin")) router.replace(wanted() ?? "/workspace");
    // Кодын горимд ажилтан, хэрэглэгч хоёулаа дэлгүүрийн профайлаар нэвтэрнэ.
    else if (methods?.customer === "code") window.location.replace(profileLoginPath(wanted() ?? "/workspace"));
  }, [methods, router]);

  const requestCode = async (): Promise<number | null> => {
    try {
      const { resendAfterSec } = await api.sendStaffOtp(phone);
      setError(null);
      return resendAfterSec;
    } catch (e) {
      setError(messageOf(e, "Код авч чадсангүй."));
      return null;
    }
  };

  // Горим нь тодрохоос өмнө маягт зурахгүй: JS ачаалахаас өмнө бичсэн дугаар алга болно, кодын горимд хуудас солигдоно.
  if (methods === undefined || methods?.customer === "code") {
    return <div role="status" aria-label="Ачаалж байна" className="flex flex-col gap-4"><Skeleton className="h-8 w-52" /><Skeleton className="h-5 w-full" /><Skeleton className="mt-4 h-[66px] w-full" /><Skeleton className="h-[58px] w-full" /></div>;
  }
  if (waitSec !== null) {
    return (
      <CodeStep
        phone={phone}
        hint="Ирэхгүй бол дугаараа шалгана уу."
        waitSec={waitSec}
        error={error}
        onError={setError}
        verify={async (code) => {
          setError(null);
          try {
            const { workspace } = await api.verifyStaffOtp(phone, code);
            startSession("admin");
            clearRequestCache();
            router.replace(wanted() ?? workspaceHome(workspace.user.role));
          } catch (e) {
            setError(messageOf(e, "Код шалгаж чадсангүй."));
          }
        }}
        resend={requestCode}
        onBack={() => {
          setError(null);
          setWaitSec(null);
        }}
      />
    );
  }
  return (
    <div className="flex flex-col gap-6">
      <StepTitle title="Админ нэвтрэх">Бүртгэлтэй ажилтны утсанд код очно.</StepTitle>
      <PhoneField
        value={phone}
        onChange={(value) => {
          setPhone(value);
          setError(null);
        }}
        error={error}
        submit="Код авах"
        busyText="Код илгээж байна…"
        onSubmit={async () => setWaitSec(await requestCode())}
      />
    </div>
  );
}
