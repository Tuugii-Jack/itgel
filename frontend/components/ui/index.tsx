"use client";

import type { ReactNode } from "react";
import { Slant, type Tone } from "./slant";

/*
 * Дизайн системийн үндсэн элементүүд. Дүрэм: docs/DESIGN.md.
 * Сүүдэр, градиент хэрэглэхгүй. Дарах талбар 44px-ээс багагүй.
 * Энгийн `<button>`-ыг зөвхөн энэ хавтсанд бичнэ: хүлээх төлөв, давхар даралт нэг газар шийдэгдэнэ.
 */

export { ChoiceCard, ChoiceGroup, Stepper, Tabs, type TabItem } from "./choice";
export { ActionBar, AskButton, Confirm, ErrorNote, Notice, Skeleton, Stale } from "./feedback";
export { Field, Input, Select, Textarea, Toggle } from "./field";
export { BottomNav, countText, LinkPending, type BottomNavItem } from "./nav";
export { Button, buttonClass, IconButton, LinkButton, Pressable, Spinner } from "./press";
export { Badge, ProgressStrip, Slant, type Tone } from "./slant";

export function Card({
  children,
  className = "",
  surface = false,
  bottomBar,
}: {
  children: ReactNode;
  className?: string;
  surface?: boolean;
  /** Дэлгэцийн доод талд тогтдог карт: мэдэгдэл түүнийг халхлахгүй. */
  bottomBar?: boolean;
}) {
  return (
    <div
      data-bottom-bar={bottomBar || undefined}
      className={`rounded-[14px] border border-line ${surface ? "bg-surface" : "bg-bg"} ${className}`}
    >
      {children}
    </div>
  );
}

/** Зүүн талд шошго, баруун талд утга — картын мэдээллийн мөр. */
export function Row({
  label,
  value,
  tone,
}: {
  label: string;
  value: ReactNode;
  tone?: Tone;
}) {
  const colors: Record<Tone, string> = {
    neutral: "text-ink",
    brand: "text-secondary",
    ok: "text-ok",
    warn: "text-warn",
    info: "text-info",
    danger: "text-danger",
  };
  return (
    <div className='flex items-baseline justify-between gap-2 text-[15px]'>
      <span className='shrink-0 text-ink-2'>{label}</span>
      <span className={`tnum text-right ${colors[tone ?? "neutral"]}`}>
        {value}
      </span>
    </div>
  );
}

export function Divider({ className = "" }: { className?: string }) {
  return <div className={`h-px bg-line ${className}`} />;
}

/** Хоосон жагсаалт, олдоогүй, алдааны хуудас. `title` өгвөл бүтэн дэлгэцийн хэлбэртэй гарна. */
export function Empty({ children, title, icon }: { children?: ReactNode; title?: string; icon?: ReactNode }) {
  return (
    <div className='flex flex-col items-center gap-3 px-6 py-12 text-center text-[16px] text-ink-2'>
      {icon && <Slant className='mb-3 h-[92px] w-[116px] bg-primary-soft text-secondary [&>svg]:size-11'>{icon}</Slant>}
      {title && <h1 className='m-0 text-[28px] leading-[1.15] font-extrabold tracking-[-0.03em] text-secondary'>{title}</h1>}
      {children}
    </div>
  );
}

/** Барааны зураггүй үед — нимгэн шугаман placeholder. */
export function ImagePlaceholder({ className = "" }: { className?: string }) {
  return (
    <div className={`flex items-center justify-center bg-surface ${className}`}>
      <svg viewBox='0 0 100 100' className='h-1/2 w-1/2' aria-hidden>
        <g
          fill='none'
          stroke='#A8A29E'
          strokeWidth='1.4'
          strokeLinecap='round'
          strokeLinejoin='round'
        >
          <rect x='18' y='26' width='64' height='48' rx='4' />
          <path d='M18 60 L36 44 L52 60 L62 52 L82 68' />
          <circle cx='62' cy='40' r='5' />
        </g>
      </svg>
    </div>
  );
}
