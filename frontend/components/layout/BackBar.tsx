"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { MouseEvent } from "react";
import { LinkPending } from "@/components/ui";
import { BackIcon } from "@/components/ui/icons";

/**
 * Утасны буцах товч. Дэлгүүр дотроос ирсэн бол өмнөх хуудас руу, гүйлгэсэн байрлалтай нь буцаана.
 * Фэйсбүүкээс шууд орсон хүн `href` руу очно: сайтаас гаргахгүй.
 */
export function BackLink({ href = "/", className = "" }: { href?: string; className?: string }) {
  const router = useRouter();
  const goBack = (event: MouseEvent) => {
    const { navigation } = window as { navigation?: { canGoBack: boolean } };
    if (!navigation?.canGoBack || event.metaKey || event.ctrlKey) return;
    event.preventDefault();
    router.back();
  };
  return (
    <Link href={href} prefetch={false} aria-label="Буцах" onClick={goBack} className={`press relative grid size-11 shrink-0 place-items-center rounded-full text-secondary active:bg-primary-soft ${className}`}>
      <BackIcon />
      <LinkPending />
    </Link>
  );
}

export function BackBar({ title, href }: { title: string; href?: string }) {
  return (
    <div className="flex items-center gap-1 py-2.5 pr-4 pl-2 text-[17px] font-bold text-secondary md:hidden">
      <BackLink href={href} />
      {title}
    </div>
  );
}
