"use client";

import { useState } from "react";
import { Button, Card } from "@/components/ui";
import { useSession } from "@/lib/session";

/** Утсаа гээсэн, өөр хүний төхөөрөмж дээр нэвтэрсэн үед. */
export function SignOutEverywhere() {
  const { signOutEverywhere } = useSession();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);

  const confirm = async () => {
    setBusy(true);
    await signOutEverywhere();
    // Амжилттай бол энэ хэсэг дэлгэцээс алга болно; амжилтгүй бол дахин дарж болно.
    setBusy(false);
  };

  return (
    <Card className='flex flex-col gap-3 p-4 lg:gap-4 lg:p-6'>
      <div className='text-[15px] font-medium'>Нэвтэрсэн төхөөрөмжүүд</div>
      {asking ? (
        <>
          <p className='m-0 text-[14px]'>
            Бүх төхөөрөмжөөс гарах уу? Энэ төхөөрөмж дээр ч дахин нэвтрэх шаардлагатай болно.
          </p>
          <div className='flex gap-2'>
            <Button onClick={() => void confirm()} loading={busy}>
              Тийм, гарах
            </Button>
            <Button variant='ghost' onClick={() => setAsking(false)} disabled={busy}>
              Болих
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className='m-0 text-[13px] text-muted'>
            Утсаа гээсэн эсвэл өөр хүний төхөөрөмж дээр нэвтэрсэн бол бүгдээс нь гарна уу.
          </p>
          <Button variant='outline' onClick={() => setAsking(true)}>
            Бүх төхөөрөмжөөс гарах
          </Button>
        </>
      )}
    </Card>
  );
}
