"use client";

import type { ReactNode } from "react";
import { Badge, Pressable, type Tone } from "@/components/ui";
import { leasingGoodsArrived } from "@/lib/leasing";
import type { BatchStage, DeliveryStatus, OrderStatus, ProductStatus } from "@/types";

export const ORDER_STATUS_TONE: Record<OrderStatus, Tone> = {
  NEW: "neutral",
  CONFIRMED: "info",
  IN_BATCH: "info",
  IN_TRANSIT: "info",
  ARRIVED: "ok",
  HANDED_OVER: "ok",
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

export function PageHead({
  title,
  hint,
  actions,
}: {
  title: string;
  hint?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="workspace-pagehead mb-5 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="m-0 text-[22px] font-medium tracking-tight">{title}</h1>
        {hint && (typeof hint === "string" && hint.length > 140
          ? <details className="mt-1 max-w-[760px] text-[13px] text-ink-2"><summary className="cursor-pointer">Ашиглах заавар</summary><div className="mt-2 leading-relaxed">{hint}</div></details>
          : <div className="mt-1 text-[13px] text-ink-2">{hint}</div>)}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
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
}: {
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  placeholder?: string;
  className?: string;
}) {
  return (
    <select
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
      <table className="w-full border-collapse text-[14px]">{children}</table>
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
      className={`whitespace-nowrap border-b border-line bg-surface p-3 text-left text-[13px] font-normal text-ink-2 ${className}`}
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
