"use client";

import { type Dispatch, type SetStateAction } from "react";
import { Button, Field, Input } from "@/components/ui";
import { usePhoneChange } from "@/features/profile/hooks/usePhoneChange";
import { phoneLabel } from "@/lib/format";
import { smsStatusLabel } from "@/lib/smsStatus";
import { FormBlock } from "./FormBlock";

export function PhoneChangeForm({
  busy,
  setBusy,
}: {
  busy: boolean;
  setBusy: Dispatch<SetStateAction<boolean>>;
}) {
  const {
    newPhone,
    setNewPhone,
    phoneCode,
    setPhoneCode,
    phoneStep,
    setPhoneStep,
    requestPhoneChange,
    resendPhoneChange,
    confirmPhoneChange,
    phone,
    smsStatus,
  } = usePhoneChange(setBusy);

  return (
    <FormBlock title={phone ? "Нэвтрэх утас солих" : "Утас нэмэх"} hint={`${phone ? `Одоо: ${phoneLabel(phone)}. ` : ""}Шинэ дугаар руу код очно. Баталгаажуулах хүртэл одоогийнх хэвээр.`}>
      {phoneStep === "form" ? (
        <>
          <Field label={phone ? "Шинэ утас" : "Утас"}>
            <Input
              value={newPhone}
              onChange={(v) => setNewPhone(v.replace(/\D/g, "").slice(0, 8))}
              inputMode='numeric'
              placeholder='99119911'
            />
          </Field>
          <Button
            onClick={requestPhoneChange}
            loading={busy}
            disabled={newPhone.length !== 8}
          >
            Код илгээх
          </Button>
        </>
      ) : (
        <>
          <Field
            label='Баталгаажуулах код'
            hint={`${phoneLabel(newPhone)}${smsStatus ? ` · ${smsStatusLabel(smsStatus)}` : ""}`}
          >
            <Input
              value={phoneCode}
              onChange={(v) => setPhoneCode(v.replace(/\D/g, "").slice(0, 6))}
              inputMode='numeric'
              maxLength={6}
            />
          </Field>
          <div className='flex flex-wrap gap-2'>
            <Button
              onClick={confirmPhoneChange}
              loading={busy}
              disabled={phoneCode.length !== 6}
            >
              Баталгаажуулах
            </Button>
            <Button
              variant='ghost'
              onClick={resendPhoneChange}
              disabled={busy}
            >
              Дахин код авах
            </Button>
            <Button
              variant='ghost'
              onClick={() => {
                setPhoneStep("form");
                setPhoneCode("");
              }}
              disabled={busy}
            >
              Болих
            </Button>
          </div>
        </>
      )}
    </FormBlock>
  );
}
