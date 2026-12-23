"use client";

import { AskButton, Card } from "@/components/ui";
import { useSession } from "@/lib/session";

/** Утсаа гээсэн, өөр хүний төхөөрөмж дээр нэвтэрсэн үед. */
export function SignOutEverywhere() {
  const { signOutEverywhere } = useSession();

  return (
    <Card className='flex flex-col gap-3 p-4 lg:gap-4 lg:p-6'>
      <div className='text-[15px] font-medium'>Нэвтэрсэн төхөөрөмжүүд</div>
      <p className='m-0 text-[14px] text-ink-2'>
        Утсаа гээсэн эсвэл өөр хүний төхөөрөмж дээр нэвтэрсэн бол бүгдээс нь гарна уу.
      </p>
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
    </Card>
  );
}
