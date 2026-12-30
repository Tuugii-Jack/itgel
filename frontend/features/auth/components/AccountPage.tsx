"use client";

import { useState } from "react";
import { Section } from "@/components/admin/Section";
import { PageHead } from "@/components/admin/shared";
import { AskButton } from "@/components/ui";
import { ExitIcon } from "@/components/ui/icons";
import { useAdminSession } from "@/lib/admin-session";
import type { WorkspacePortal } from "@/lib/workspaceNavigation";
import { LoginPhoneForm, LoginPhoneList } from "./LoginPhoneForm";

/** Нэвтрэх утас: үндсэн админ, туслах, лизинг гурвуулаа нэг хуудас. */
export function AccountPage({ portal }: { portal: WorkspacePortal }) {
  const { user, signOut } = useAdminSession();
  const [added, setAdded] = useState<string[] | null>(null);
  const phones = added ?? user?.loginPhones ?? [];
  return (
    <div>
      <PageHead title="Нэвтрэх утас" back={{ label: "Цэс", href: `/workspace/${portal}/menu`, phone: true }} />
      <div className="grid items-start gap-3.5 lg:grid-cols-[minmax(0,1.54fr)_minmax(0,1fr)] lg:gap-5">
        <div className="flex min-w-0 flex-col gap-3.5 lg:gap-5">
          <Section title="Миний дугаарууд"><LoginPhoneList phones={phones} /></Section>
          <Section title="Дугаар нэмэх" hint="Хуучин дугаар хэвээр үлдэнэ."><LoginPhoneForm onAdded={setAdded} /></Section>
        </div>
        <Section title="Аюулгүй байдал">
          <p className="mt-0 mb-3.5 text-[16px] leading-normal">Утсаа алдсан, эсвэл өөр төхөөрөмж дээр нээлттэй үлдээсэн бол бүгдээс гарна.</p>
          <AskButton full variant="danger" className="min-h-[50px]!" question="Бүх төхөөрөмжөөс гарах уу?" detail="Энэ төхөөрөмжөөс ч гарна. Дараа нь утсан дээрээ код авч дахин нэвтэрнэ." yes="Тийм, гарах" danger busyText="Гарч байна…" onYes={signOut}><ExitIcon />Бүх төхөөрөмжөөс гарах</AskButton>
        </Section>
      </div>
    </div>
  );
}
