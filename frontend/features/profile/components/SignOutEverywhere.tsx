"use client";

import { AskButton } from "@/components/ui";
import { useSession } from "@/lib/session";
import { FormBlock } from "./FormBlock";

/** Утсаа гээсэн, өөр хүний төхөөрөмж дээр нэвтэрсэн үед. */
export function SignOutEverywhere() {
  const { signOutEverywhere } = useSession();

  return (
    <FormBlock hint='Утсаа гээсэн эсвэл өөр хүний төхөөрөмж дээр нэвтэрсэн бол бүгдээс нь гарна уу.'>
      {/* Амжилттай бол энэ хэсэг дэлгэцээс алга болно; амжилтгүй бол дахин дарж болно. */}
      <AskButton
        variant='outline'
        question='Бүх төхөөрөмжөөс гарах уу?'
        detail='Энэ төхөөрөмж дээр ч дахин нэвтрэх шаардлагатай болно.'
        yes='Тийм, гарах'
        busyText='Гарч байна…'
        onYes={signOutEverywhere}
      >
        Бүх төхөөрөмжөөс гарах
      </AskButton>
    </FormBlock>
  );
}
