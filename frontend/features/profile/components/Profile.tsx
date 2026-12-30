"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState, type MouseEvent, type ReactNode } from "react";
import { BackLink } from "@/components/layout/BackBar";
import { Button, buttonClass, LinkPending } from "@/components/ui";
import { BellIcon, BoxIcon, CardIcon, DevicesIcon, ExitIcon, NextIcon, PinIcon, UserIcon } from "@/components/ui/icons";
import { WorkspaceChooser } from "@/features/auth/components/WorkspaceChooser";
import { isOwner } from "@/lib/admin-role";
import { api } from "@/lib/api";
import { phoneLabel } from "@/lib/format";
import { workspaceHome } from "@/lib/safeNext";
import { useSession } from "@/lib/session";
import type { Me, Store } from "@/types";
import { BankAccountForm } from "./BankAccountForm";
import { AddressForm, InfoForms } from "./DetailsForms";
import { NotificationToggles } from "./NotificationToggles";
import { SignOutEverywhere } from "./SignOutEverywhere";

export const PROFILE_WRAP = "mx-auto w-full max-w-[1200px] lg:px-6";
const TITLE = "m-0 text-[20px] leading-tight font-bold text-secondary lg:text-[24px]";

const SECTIONS = [
  { id: "info", title: "Миний мэдээлэл", icon: <UserIcon />, hint: () => "Нэр, утас, и-мэйл" },
  { id: "address", title: "Хүргэлтийн хаяг", icon: <PinIcon />, hint: (me: Me) => [me.address.district, me.address.khoroo].filter(Boolean).join(", ") || "Нэмээгүй" },
  { id: "bank", title: "Буцаалт авах данс", icon: <CardIcon />, hint: (me: Me) => (me.bank?.accountNumber ? `${me.bank.name}, …${me.bank.accountNumber.slice(-4)}` : "Нэмээгүй") },
  { id: "notify", title: "Мэдэгдэл", icon: <BellIcon />, hint: () => "Төлбөр, бараа ирэх үед" },
  { id: "devices", title: "Нэвтэрсэн төхөөрөмж", icon: <DevicesIcon />, hint: () => "Бүх төхөөрөмжөөс гарах" },
] as const;
type SectionId = (typeof SECTIONS)[number]["id"];

/** Нээсэн тохиргоо URL-д байна: утасны «буцах» товч жагсаалт руу буцаана. Хуудас дахин ачаалахгүй. */
function openSection(event: MouseEvent, id: SectionId) {
  if (event.metaKey || event.ctrlKey) return;
  event.preventDefault();
  window.history.pushState(null, "", `/profile?section=${id}`);
  window.scrollTo(0, 0);
}

export function Profile({ me }: { me: Me }) {
  const [store, setStore] = useState<Store | null>(null);
  useEffect(() => {
    let alive = true;
    api.store().then((value) => { if (alive) setStore(value); }, () => undefined);
    return () => { alive = false; };
  }, []);
  const { workspace, signOut } = useSession();
  const wanted = useSearchParams().get("section");
  const section = SECTIONS.find((row) => row.id === wanted);

  return (
    <div className={`${PROFILE_WRAP} pb-8 lg:pt-11 lg:pb-20`}>
      <header className={`flex-wrap items-end justify-between gap-4 px-4 pt-[22px] pb-5 lg:flex lg:px-0 lg:pt-0 lg:pb-7 ${section ? "hidden" : "flex"}`}>
        <div className="min-w-0">
          <h1 className="m-0 text-[32px] leading-[1.1] font-extrabold tracking-[-0.03em] text-secondary wrap-break-word lg:text-[44px]">{me.name ? `Сайн уу, ${me.name}` : "Сайн уу"}</h1>
          <div className="tnum mt-1.5 text-[16px] text-ink-2 lg:text-[18px]">{phoneLabel(me.phone)}</div>
        </div>
        {workspace && (isOwner(workspace.role)
          ? <div className="w-full sm:max-w-[360px]"><WorkspaceChooser role={workspace.role} destinations={workspace.destinations} /></div>
          : <Link href={workspaceHome(workspace.role)} className={buttonClass({ variant: "outline" })}>Удирдлага<LinkPending /></Link>)}
      </header>

      <div className="lg:grid lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:items-start lg:gap-[72px]">
        {section ? (
          <section className="px-4 pb-6 lg:px-0">
            <div className="-ml-2 flex items-center gap-1 py-2.5 lg:ml-0 lg:py-0 lg:pb-5">
              <span className="lg:hidden"><BackLink href="/profile" /></span>
              <h2 className={TITLE}>{section.title}</h2>
            </div>
            <div><Section id={section.id} store={store} /></div>
          </section>
        ) : (
          <section className="px-4 pt-3 pb-3.5 lg:px-0 lg:pt-0">
            <Link href="/t" className="press relative grid grid-cols-[32px_minmax(0,1fr)_22px] items-center gap-3.5 rounded-[18px] bg-primary-soft px-4 py-[18px] text-secondary no-underline lg:px-7 lg:py-6 [&>svg]:size-8">
              <BoxIcon />
              <span className="min-w-0">
                <span className="block text-[19px] leading-[1.25] font-bold lg:text-[22px]">Миний захиалга</span>
                <span className="mt-1 block text-[15px] leading-[1.45] text-ink lg:text-[16px]">Төлбөр, ирсэн бараа, хүргэлтээ эндээс харна.</span>
              </span>
              <NextIcon />
              <LinkPending />
            </Link>
          </section>
        )}

        <section className={`border-t-8 border-surface-2 px-4 pt-[26px] pb-2 lg:block lg:border-0 lg:px-0 lg:pt-0 ${section ? "hidden" : ""}`}>
          <h2 className={`${TITLE} mb-3`}>Тохиргоо</h2>
          <nav aria-label="Тохиргоо" className="border-b border-line">
            {SECTIONS.map((row) => (
              <a
                key={row.id}
                href={`/profile?section=${row.id}`}
                aria-current={row.id === section?.id ? "page" : undefined}
                onClick={(event) => openSection(event, row.id)}
                className={`press grid min-h-16 grid-cols-[26px_minmax(0,1fr)_22px] items-center gap-3.5 border-t border-line py-2 text-ink no-underline active:bg-primary-soft ${row.id === section?.id ? "bg-primary-soft" : ""}`}
              >
                <span className="text-secondary">{row.icon}</span>
                <span className="min-w-0">
                  <span className="block text-[16px] font-semibold">{row.title}</span>
                  <span className="tnum block truncate text-[14px] text-ink-2">{row.hint(me)}</span>
                </span>
                <span className="text-ink-2"><NextIcon /></span>
              </a>
            ))}
          </nav>
          <Button full size="bar" variant="outline" onClick={signOut} busyText="Гарч байна…" className="mt-6"><ExitIcon />Гарах</Button>
        </section>
      </div>
    </div>
  );
}

function Section({ id, store }: { id: SectionId; store: Store | null }): ReactNode {
  if (id === "info") return <InfoForms />;
  if (id === "address") return <AddressForm store={store} />;
  if (id === "bank") return <BankAccountForm />;
  if (id === "notify") return <NotificationToggles />;
  return <SignOutEverywhere />;
}
