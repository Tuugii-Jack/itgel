"use client";

import Link, { useLinkStatus } from "next/link";
import type { ReactNode } from "react";

/** `Link` дотор тавина. Дарсан холбоос хуудас солигдтол тэмдэглэгдэнэ. Эцэг нь `relative` байна. */
export function LinkPending() {
  const { pending } = useLinkStatus();
  return <span aria-hidden data-on={pending || undefined} className="link-pending" />;
}

export type BottomNavItem = {
  href: string;
  label: string;
  icon: ReactNode;
  current: boolean;
  count?: number;
  /** Дэлгэц уншигчид: «3 бараа ирсэн». */
  countLabel?: string;
  urgent?: boolean;
  /** Өгвөл урьдчилж татна. Хуудас бүрд дөрвөн хуудас татахгүйн тулд анхнаасаа татдаггүй. */
  prefetch?: boolean;
};

/** Дугуй тэмдэг дотор: 99-өөс их бол «99+». */
export const countText = (count: number): string => (count > 99 ? "99+" : String(count));

/** Утасны доод цэс: дэлгүүр 4, админ 5, лизинг 5 товч. Админд хажуугийн цэс гарах хүртэл (`tablet`) таблетад ч үлдэнэ. */
export function BottomNav({ items, tablet }: { items: readonly BottomNavItem[]; tablet?: boolean }) {
  return (
    <nav
      data-bottom-bar
      aria-label="Үндсэн цэс"
      className={`bottom-nav fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-bg pb-[env(safe-area-inset-bottom)] ${tablet ? "lg:hidden" : "md:hidden"}`}
    >
      {items.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          prefetch={item.prefetch ? undefined : false}
          aria-current={item.current ? "page" : undefined}
          className={`press relative flex h-16 min-w-0 flex-1 flex-col items-center justify-center gap-[3px] text-[12px] no-underline
            ${item.current ? "font-bold text-secondary [&_svg]:fill-primary" : "font-medium text-ink-2"}`}
        >
          {item.icon}
          {item.label}
          {Boolean(item.count) && (
            <span key={item.count} {...(item.countLabel && { role: "img", "aria-label": item.countLabel })} className={`cart-bump tnum absolute top-2 left-[calc(50%+6px)] h-5 min-w-5 rounded-full px-1 text-center text-[12px] leading-5 font-bold text-white ${item.urgent ? "bg-danger" : "bg-secondary"}`}>
              {countText(item.count!)}
            </span>
          )}
          <LinkPending />
        </Link>
      ))}
    </nav>
  );
}
