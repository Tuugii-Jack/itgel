"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { countText, LinkPending } from "@/components/ui";
import { BagIcon, PhoneIcon, TruckIcon, UserIcon } from "@/components/ui/icons";
import type { StoreContact } from "@/features/catalog/sections";
import { arrivedLabel, useArrivedCount } from "@/lib/arrivedCount";
import { useCartCount } from "@/lib/cartCount";
import { phoneLabel } from "@/lib/format";
import { trimTrailingSlash } from "@/lib/pathname";
import { useSession } from "@/lib/session";

export const telHref = (phone: string) => `tel:${phone.replace(/\D/g, "")}`;

/** Утсанд энэ хуудсууд өөрийн буцах товчтой толгойтой. */
const ownMobileBar = (path: string) => /^\/(order|cart|profile|t|p\/.*|t\/.*|success\/.*)$/.test(path);

export function ShopHeader({ store }: { store: StoreContact | null }) {
  const { me } = useSession();
  const count = useCartCount(), arrived = useArrivedCount();
  const path = trimTrailingSlash(usePathname());
  const phone = store?.phone;
  /** «Миний захиалга», ирсэн барааны төлбөр. Тэр үед «Сагс» онцлогдохгүй. */
  const inOrders = path === "/t" || path.startsWith("/t/");

  return (
    <header className={`bg-bg md:border-b md:border-line ${ownMobileBar(path) ? "hidden md:block" : ""}`}>
      <div className="mx-auto flex max-w-[1200px] items-center justify-between gap-1 px-4 py-3 md:min-h-[84px] md:justify-start md:px-6 lg:gap-3">
        <Link href="/" className="relative flex min-h-11 shrink-0 items-center gap-2.5 text-secondary no-underline md:mr-2 lg:mr-5">
          <Image src="/logo.webp" alt="" width={62} height={42} priority unoptimized className="h-[34px] w-auto md:h-[42px]" />
          <span className="text-[23px] font-extrabold tracking-[-0.02em] md:text-[28px]">Итгэл</span>
          <LinkPending />
        </Link>

        <nav aria-label="Барааны төрөл" className="hidden gap-1 md:flex">
          <HeaderLink href="/order" current={path === "/order"}>Захиалгын бараа</HeaderLink>
          <HeaderLink href="/#ready" prefetch={false}>Бэлэн бараа</HeaderLink>
        </nav>

        <div className="flex items-center gap-1 md:ml-auto">
          {phone && (
            <a
              href={telHref(phone)}
              className="press flex min-h-11 items-center gap-2 rounded-full bg-primary-soft px-3.5 font-semibold text-secondary no-underline md:hidden lg:flex lg:min-h-12 lg:rounded-[12px] lg:bg-transparent lg:hover:bg-primary-soft"
            >
              <PhoneIcon />
              <span className="tnum">{phoneLabel(phone)}</span>
            </a>
          )}
          <HeaderLink href="/t" prefetch={false} current={inOrders} className="hidden md:flex">
            <TruckIcon />
            <span className="max-xl:sr-only">Миний захиалга</span>
            {arrived > 0 && <span key={arrived} role="img" aria-label={arrivedLabel(arrived)} className="cart-bump tnum min-w-6 rounded-full bg-danger px-1.5 text-center text-[14px] leading-6 text-white">{countText(arrived)}</span>}
          </HeaderLink>
          <HeaderLink href="/profile" prefetch={false} current={path === "/profile"} className="hidden md:flex">
            <UserIcon />
            <span className="max-w-[84px] truncate lg:max-w-[140px]">{me?.name?.trim() || "Профайл"}</span>
          </HeaderLink>
          <HeaderLink href="/cart" prefetch={count > 0 ? undefined : false} current={path === "/cart"} className={`hidden md:flex ${inOrders ? "" : "bg-primary-soft"}`}>
            <BagIcon />
            Сагс
            {count > 0 && (
              <span key={count} className="cart-bump tnum min-w-6 rounded-full bg-primary px-1.5 text-center text-[14px] leading-6">{count}</span>
            )}
          </HeaderLink>
        </div>
      </div>
    </header>
  );
}

function HeaderLink({ href, current, prefetch, className = "flex", children }: {
  href: string;
  current?: boolean;
  prefetch?: false;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      prefetch={prefetch}
      aria-current={current ? "page" : undefined}
      className={`press relative min-h-12 items-center gap-2 rounded-[12px] px-3 font-semibold whitespace-nowrap text-secondary no-underline hover:bg-primary-soft active:bg-primary-muted lg:px-4 ${current ? "bg-primary-soft" : ""} ${className}`}
    >
      {children}
      <LinkPending />
    </Link>
  );
}
