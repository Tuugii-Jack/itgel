"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { buttonClass } from "@/components/ui";
import type { StoreContact } from "@/features/catalog/sections";
import { phoneLabel } from "@/lib/format";
import { trimTrailingSlash } from "@/lib/pathname";
import { MAP_URL, REFUND_DAYS } from "@/lib/shopFacts";
import { telHref } from "./ShopHeader";

/** Компьютерт бүх хуудсанд, утсанд зөвхөн нүүрэнд. */
export function ShopFooter({ store }: { store: StoreContact | null }) {
  const home = trimTrailingSlash(usePathname()) === "/";
  if (!store) return null;
  const { address, workHours, phone, facebookUrl } = store;
  return (
    <footer className={`bg-primary-soft ${home ? "" : "hidden md:block"}`}>
      <div className="mx-auto grid max-w-[1200px] gap-[18px] px-5 pt-8 pb-9 text-[16px] leading-[1.5] md:grid-cols-2 md:gap-x-10 md:gap-y-7 md:px-6 md:py-11 lg:grid-cols-4">
        <Fact label="Хаяг">
          {address}
          <a href={MAP_URL} target="_blank" rel="noreferrer" className="mt-1 block w-fit py-1 font-medium text-secondary underline underline-offset-3">
            Газрын зураг
          </a>
        </Fact>
        <Fact label="Ажлын цаг">{workHours}</Fact>
        <Fact label="Буцаалт">{REFUND_DAYS}</Fact>
        <div className="flex gap-2.5 md:hidden">
          <a href={telHref(phone)} className={`${buttonClass({ full: true })} flex-1`}>Залгах</a>
          {facebookUrl && (
            <a href={facebookUrl} target="_blank" rel="noreferrer" className={`${buttonClass({ variant: "outline", full: true })} flex-1`}>Facebook</a>
          )}
        </div>
        <div className="hidden md:block">
          <Fact label="Холбоо барих">
            <a href={telHref(phone)} className="tnum block w-fit text-[24px] font-bold text-secondary no-underline">{phoneLabel(phone)}</a>
            {facebookUrl && (
              <a href={facebookUrl} target="_blank" rel="noreferrer" className="mt-1 block w-fit break-all py-1 text-secondary underline underline-offset-3">
                {facebookUrl.replace(/^https?:\/\/(www\.)?/, "")}
              </a>
            )}
          </Fact>
        </div>
      </div>
    </footer>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="mb-0.5 text-[14px] text-ink-2">{label}</div>
      {children}
    </div>
  );
}
