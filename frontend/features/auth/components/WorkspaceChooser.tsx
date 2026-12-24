"use client";

import Link from "next/link";
import { LinkPending } from "@/components/ui";
import { HomeIcon, NextIcon, StoreIcon, WalletIcon } from "@/components/ui/icons";
import { workspaceSectionsFor } from "@/lib/admin-role";

const ROW = "press relative grid min-h-[58px] grid-cols-[26px_minmax(0,1fr)_22px] items-center gap-3.5 rounded-[14px] border border-[#d6d3d1] bg-bg px-4 text-[17px] font-bold text-secondary no-underline active:bg-primary-soft";

export function WorkspaceChooser({ role, destinations }: { role?: string | null; destinations?: string[] | null }) {
  return (
    <nav aria-label="Хэсэг сонгох" className="flex flex-col gap-2.5">
      {workspaceSectionsFor(role, destinations).map((section) => (
        <Link key={section.id} href={section.href} className={ROW}>
          {section.id === "leasing" ? <WalletIcon /> : section.id === "store" ? <HomeIcon /> : <StoreIcon />}
          {section.label}
          <NextIcon />
          <LinkPending />
        </Link>
      ))}
    </nav>
  );
}
