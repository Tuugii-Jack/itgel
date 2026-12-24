"use client";

import { type Dispatch, type SetStateAction } from "react";
import { Button, Field, Input } from "@/components/ui";
import { useEmailChange } from "@/features/profile/hooks/useEmailChange";
import { FormBlock } from "./FormBlock";

export function EmailChangeForm({
  busy,
  setBusy,
}: {
  busy: boolean;
  setBusy: Dispatch<SetStateAction<boolean>>;
}) {
  const {
    newEmail,
    setNewEmail,
    emailCode,
    setEmailCode,
    emailStep,
    setEmailStep,
    requestEmailChange,
    confirmEmailChange,
    email,
  } = useEmailChange(setBusy);

  return (
    <FormBlock title={email ? "И-мэйл солих" : "И-мэйл нэмэх"} hint={email ? `Одоо: ${email}` : "Заавал биш. Захиалгын мэдэгдэл энд бас очно."}>
      {emailStep === "form" ? (
        <>
          <Field label={email ? "Шинэ и-мэйл" : "И-мэйл"}>
            <Input value={newEmail} onChange={setNewEmail} type='email' autoComplete='email' />
          </Field>
          <Button
            onClick={requestEmailChange}
            loading={busy}
            disabled={!newEmail.trim()}
          >
            Код илгээх
          </Button>
        </>
      ) : (
        <>
          <Field label='Баталгаажуулах код'>
            <Input
              value={emailCode}
              onChange={(v) => setEmailCode(v.replace(/\D/g, "").slice(0, 6))}
              inputMode='numeric'
              maxLength={6}
            />
          </Field>
          <div className='flex gap-2'>
            <Button
              onClick={confirmEmailChange}
              loading={busy}
              disabled={emailCode.length !== 6}
            >
              Баталгаажуулах
            </Button>
            <Button
              variant='ghost'
              onClick={() => setEmailStep("form")}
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
