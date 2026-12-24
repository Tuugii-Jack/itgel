"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { Badge, Button, LinkPending, Pressable, type Tone } from "@/components/ui";
import { PhoneIcon } from "@/components/ui/icons";
import { customerNameLabel } from "@/lib/format";
import { leasingGoodsArrived } from "@/lib/leasing";
import type { BatchStage, DeliveryStatus, OrderStatus, ProductStatus } from "@/types";

export const ORDER_STATUS_TONE: Record<OrderStatus, Tone> = {
  NEW: "brand",
  CONFIRMED: "info",
  IN_BATCH: "info",
  IN_TRANSIT: "info",
  ARRIVED: "ok",
  HANDED_OVER: "neutral",
  CANCELLED: "danger",
};

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  NEW: "Шинэ",
  CONFIRMED: "Баталгаажсан",
  IN_BATCH: "Багцад орсон",
  IN_TRANSIT: "Зам дээр",
  ARRIVED: "Агуулахад ирсэн",
  HANDED_OVER: "Хүлээлгэн өгсөн",
  CANCELLED: "Цуцлагдсан",
};

export const BATCH_STAGE_LABEL: Record<BatchStage, string> = {
  COLLECTING: "Цуглуулж байна",
  CLOSED: "Хаагдсан",
  AT_SUPPLIER: "Нийлүүлэгч дээр",
  IN_TRANSIT: "Зам дээр",
  AT_WAREHOUSE: "Агуулахад",
  DONE: "Дууссан",
};

export const DELIVERY_STATUS_LABEL: Record<DeliveryStatus, string> = {
  PENDING: "Хүлээгдэж буй",
  ASSIGNED: "Жолооч хуваарилсан",
  DELIVERED: "Хүргэсэн",
};

export const PRODUCT_STATUS_LABEL: Record<ProductStatus, string> = {
  ACTIVE: "Идэвхтэй",
  HIDDEN: "Нуусан",
  DRAFT: "Ноорог",
  CLOSED: "Хаагдсан",
  SOLD_OUT: "Дууссан",
  ARCHIVED: "Архивласан",
};

export const PRODUCT_STATUS_TONE: Record<ProductStatus, Tone> = {
  ACTIVE: "ok",
  HIDDEN: "neutral",
  DRAFT: "neutral",
  CLOSED: "warn",
  SOLD_OUT: "danger",
  ARCHIVED: "neutral",
};

export function ProductStatusBadge({ status }: { status: ProductStatus }) {
  return <Badge tone={PRODUCT_STATUS_TONE[status]}>{PRODUCT_STATUS_LABEL[status]}</Badge>;
}

export function OrderBadge({ status }: { status: OrderStatus }) {
  return <Badge tone={ORDER_STATUS_TONE[status]}>{ORDER_STATUS_LABEL[status]}</Badge>;
}

export function LeasingBadge() {
  return <Badge tone="info">Лизинг</Badge>;
}

/** Лизинг портал — барааны статус биш, ирсэн/ирээгүй + төлбөр. */
export function LeasingGoodsBadge({
  status,
  dueAmount,
}: {
  status: OrderStatus;
  dueAmount: number;
}) {
  if (status === "CANCELLED") {
    return <Badge tone="danger">Цуцлагдсан</Badge>;
  }
  if (!leasingGoodsArrived(status)) {
    return <Badge tone="neutral">Ирээгүй</Badge>;
  }
  if (dueAmount > 0) {
    return <Badge tone="danger">Ирсэн · төлөөгүй</Badge>;
  }
  return <Badge tone="ok">Ирсэн · төлсөн</Badge>;
}

export function LeasingPayBadge({
  overdue,
  dueToday,
}: {
  overdue?: boolean;
  dueToday?: boolean;
}) {
  if (overdue) return <Badge tone="danger">Хуваарь хоцорсон</Badge>;
  if (dueToday) return <Badge tone="warn">Өнөөдөр төлөгдөөгүй</Badge>;
  return null;
}

/** Хуудасны толгой. `back` — эцэг хуудас руу буцах холбоос, эсвэл товч. */
export function PageHead({ title, hint, actions, back }: {
  title: ReactNode;
  hint?: ReactNode;
  actions?: ReactNode;
  /** `phone` — компьютерт хажуугийн цэс нь байгаа тул зөвхөн утас, таблетад. */
  back?: { label: string; href?: string; onClick?: () => void; phone?: boolean };
}) {
  const backLook = `${back?.phone ? "lg:hidden" : ""} press relative inline-flex min-h-11 items-center gap-1.5 text-[15px] font-semibold text-secondary no-underline`;
  const backText = <><ChevronLeft className="-ml-1.5 size-6 lg:size-5" aria-hidden />{back?.label}</>;
  return (
    <div className="workspace-pagehead mb-4 lg:mb-6">
      {back && (back.href ? <Link href={back.href} prefetch={false} className={backLook}>{backText}<LinkPending /></Link> : <Pressable onClick={back.onClick} className={backLook}>{backText}</Pressable>)}
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          <h1 className="m-0 text-[27px] leading-[1.15] font-extrabold tracking-[-0.03em] text-secondary lg:text-[32px]">{title}</h1>
          {hint && (typeof hint === "string" && hint.length > 140
            ? <details className="mt-1 max-w-[760px] text-[15px] text-ink-2"><summary className="flex min-h-11 cursor-pointer items-center">Ашиглах заавар</summary><div className="mt-1 leading-relaxed">{hint}</div></details>
            : <div className="mt-1 text-[15px] leading-[1.45] text-ink-2 lg:text-[16px]">{hint}</div>)}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}

/** Гарчигтай хэсэг: админы хуудсын үндсэн карт. */
export function Panel({ title, aside, children, className = "", id }: { title?: ReactNode; aside?: ReactNode; children: ReactNode; className?: string; id?: string }) {
  return (
    <section id={id} className={`rounded-[14px] border border-line bg-bg ${className}`}>
      {title && <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3.5 lg:px-6"><h2 className="m-0 text-[19px] leading-tight font-bold text-secondary lg:text-[20px]">{title}</h2>{aside && <span className="tnum text-[15px] text-ink-2">{aside}</span>}</div>}
      {children}
    </section>
  );
}

/** Хэрэглэгч рүү залгах. Утасгүй бол гарахгүй. `text` — нэртэй том товч. */
export function CallButton({ name, phone, text, className = "" }: { name: string | null; phone: string | null; text?: boolean; className?: string }) {
  if (!phone) return null;
  return (
    <a href={`tel:${phone}`} aria-label={`${customerNameLabel(name)} руу залгах`} className={`press flex min-h-12 min-w-12 shrink-0 items-center justify-center gap-2 rounded-[12px] border border-primary-muted bg-primary-soft text-[15px] font-semibold text-secondary no-underline active:bg-primary-muted ${text ? "px-4" : ""} ${className}`}>
      <PhoneIcon />{text && "Залгах"}
    </a>
  );
}

/** Хуудаслалт: өмнөх, дараах. */
export function Pager({ page, pages, onPage, busy }: { page: number; pages: number; onPage: (page: number) => void; busy?: boolean }) {
  if (pages <= 1) return null;
  return (
    <div className="mt-3 flex items-center justify-end gap-3">
      <span className="tnum text-[15px] text-ink-2">{page} / {pages} хуудас</span>
      <Button size="sm" variant="outline" disabled={busy || page <= 1} onClick={() => onPage(page - 1)}>Өмнөх</Button>
      <Button size="sm" variant="outline" disabled={busy || page >= pages} onClick={() => onPage(page + 1)}>Дараах</Button>
    </div>
  );
}

/** Тоо том, шошго жижиг — метрик карт. */
export function Metric({
  label,
  value,
  sub,
  tone,
  onClick,
  active,
}: {
  label: string;
  value: string | number;
  sub?: string;
  tone?: Tone;
  onClick?: () => void;
  active?: boolean;
}) {
  const colors: Record<Tone, string> = {
    neutral: "text-ink",
    brand: "text-secondary",
    ok: "text-ok",
    warn: "text-warn",
    info: "text-info",
    danger: "text-danger",
  };
  const className = `rounded-[12px] border p-4 text-left ${
    active ? "border-ink bg-surface" : "border-line bg-bg"
  } ${onClick ? "cursor-pointer hover:border-ink/30" : ""}`;
  const inner = (
    <>
      <div className="text-[13px] text-ink-2">{label}</div>
      <div className={`tnum mt-1 text-[24px] font-medium ${colors[tone ?? "neutral"]}`}>
        {value}
      </div>
      {sub && <div className="mt-0.5 text-[12px] text-muted">{sub}</div>}
    </>
  );
  if (onClick) {
    return (
      <Pressable onClick={onClick} className={className}>
        {inner}
      </Pressable>
    );
  }
  return <div className={className}>{inner}</div>;
}

export function Select({
  value,
  onChange,
  options,
  placeholder,
  className = "",
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  placeholder?: string;
  className?: string;
  disabled?: boolean;
}) {
  return (
    <select
      disabled={disabled}
      aria-label={placeholder}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={`h-11 max-w-full min-w-0 rounded-[10px] border border-muted bg-bg px-3 text-[15px] ${className}`}
    >
      {placeholder && <option value="">{placeholder}</option>}
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

export function Table({ children }: { children: ReactNode }) {
  return (
    <div className="workspace-table max-h-[72dvh] overflow-auto rounded-[12px] border border-line bg-bg">
      <table className="w-full border-collapse text-[15px]">{children}</table>
    </div>
  );
}

export function Th({
  children,
  className = "",
}: {
  children?: ReactNode;
  className?: string;
}) {
  return (
    <th
      className={`whitespace-nowrap border-b border-line bg-surface p-3 text-left text-[14px] font-semibold text-ink-2 ${className}`}
    >
      {children}
    </th>
  );
}

export function Td({
  children,
  className = "",
  colSpan,
  onClick,
}: {
  children: ReactNode;
  className?: string;
  colSpan?: number;
  onClick?: (e: React.MouseEvent<HTMLTableCellElement>) => void;
}) {
  return (
    <td colSpan={colSpan} className={`border-b border-line p-3 align-top ${className}`} onClick={onClick}>
      {children}
    </td>
  );
}
