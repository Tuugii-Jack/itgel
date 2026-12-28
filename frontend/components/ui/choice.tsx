"use client";

import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { Pressable } from "./press";

const PICKED = "border-secondary bg-primary-soft";
const UNPICKED = "border-[#d6d3d1] bg-bg active:bg-primary-soft";

/** Тайлбартай том сонголт: төлбөрийн хэлбэр, авах арга, байршил. */
export function ChoiceCard({
  selected,
  onSelect,
  title,
  icon,
  right,
  children,
  disabled,
}: {
  selected: boolean;
  onSelect: () => void;
  title: ReactNode;
  /** Өгөхгүй бол радио дугуй гарна. */
  icon?: ReactNode;
  right?: ReactNode;
  children?: ReactNode;
  disabled?: boolean;
}) {
  return (
    <Pressable
      aria-pressed={selected}
      disabled={disabled}
      onClick={onSelect}
      className={`flex w-full gap-3 rounded-[14px] border-2 p-4 text-left disabled:opacity-60 ${selected ? PICKED : UNPICKED}`}
    >
      {icon ? <span className="text-secondary [&>svg]:size-7">{icon}</span> : (
        <span className="mt-0.5 flex size-[22px] shrink-0 items-center justify-center rounded-full border-2 border-secondary bg-bg">
          {selected && <span className="size-3 rounded-full bg-secondary" />}
        </span>
      )}
      <span className="min-w-0 flex-1 text-[15px] leading-[1.4] text-ink-2">
        <span className="flex items-baseline justify-between gap-3">
          <span className="text-[17px] font-semibold text-ink">{title}</span>
          {right}
        </span>
        {children}
      </span>
    </Pressable>
  );
}

/** Өнгө, хэмжээ шиг богино сонголт. Dropdown биш. */
export function ChoiceGroup({
  options,
  value,
  onChange,
  columns,
}: {
  /** `quiet` — тайлбар нь анхааруулга биш: саараар. */
  options: { value: string; label: string; disabled?: boolean; note?: string; quiet?: boolean }[];
  value: string | null;
  onChange: (value: string) => void;
  columns?: number;
}) {
  return (
    <div
      className={columns ? "grid gap-2" : "flex flex-wrap gap-2"}
      style={columns ? { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` } : undefined}
    >
      {options.map((option) => {
        const active = option.value === value && !option.disabled;
        return (
          <Pressable
            key={option.value}
            aria-pressed={active}
            disabled={option.disabled}
            onClick={() => onChange(option.value)}
            className={`flex min-h-12 min-w-12 flex-col items-center justify-center rounded-[12px] border-2 px-3.5 py-1.5 text-[16px] leading-tight font-semibold
              ${option.disabled ? "border-line bg-surface text-ink-2" : active ? PICKED : UNPICKED}`}
          >
            <span>{option.label}</span>
            {option.note && <span className={`text-[13px] font-medium ${option.disabled && !option.quiet ? "text-danger" : "text-ink-2"}`}>{option.note}</span>}
          </Pressable>
        );
      })}
    </div>
  );
}

export type TabItem<T extends string = string> = { id: T; label: ReactNode; count?: number };

/**
 * Таб, шүүлтүүр. Утсанд гүйдэг товчнууд, компьютерт таб. `chips` — компьютерт ч товч хэвээр.
 * Сонголтыг дуудагч URL-д хадгална.
 */
export function Tabs<T extends string>({
  items,
  value,
  onChange,
  label,
  chips,
  fit,
  className = "",
}: {
  items: readonly TabItem<T>[];
  value: T | null;
  onChange: (value: T) => void;
  label: string;
  chips?: boolean;
  /** Утсанд бүгд нэг мөрөнд бүтнээрээ: гүйлгэхгүй. */
  fit?: boolean;
  className?: string;
}) {
  const nav = useRef<HTMLElement>(null);
  // Утсанд гүйдэг мөр: URL-аас нээсэн сонголт дэлгэцийн гадна үлдэхгүй. Хуудас өөрөө хөдлөхгүй.
  useEffect(() => {
    const row = nav.current, on = row?.querySelector('[aria-pressed="true"]');
    if (!row || !on || row.scrollWidth <= row.clientWidth) return;
    const a = row.getBoundingClientRect(), b = on.getBoundingClientRect();
    if (b.left < a.left || b.right > a.right) row.scrollLeft += b.left - a.left - (a.width - b.width) / 2;
  }, [value]);
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    const all = [...(event.currentTarget.parentElement?.children ?? [])] as HTMLElement[];
    const at = all.indexOf(event.currentTarget);
    const next = event.key === "Home" ? 0 : event.key === "End" ? all.length - 1 : step ? (at + step + all.length) % all.length : -1;
    if (next < 0) return;
    event.preventDefault();
    onChange(items[next]!.id);
    all[next]!.focus();
  };
  return (
    <nav
      ref={nav}
      aria-label={label}
      className={`no-scrollbar flex overflow-x-auto ${fit ? "gap-1.5 md:gap-2" : "gap-2"} ${chips ? "" : "md:gap-0.5 md:border-b md:border-line"} ${className}`}
    >
      {items.map((item) => {
        const on = item.id === value;
        return (
          <Pressable
            key={item.id}
            aria-pressed={on}
            onKeyDown={onKeyDown}
            onClick={() => onChange(item.id)}
            className={`flex min-h-11 shrink-0 items-center rounded-full border font-semibold whitespace-nowrap ${fit ? "flex-auto justify-center gap-1 px-1.5 text-[14px] md:flex-none md:gap-1.5 md:px-[15px] md:text-[15px]" : "gap-1.5 px-[15px] text-[15px]"}
              ${on ? "border-primary bg-primary text-secondary" : "border-[#d6d3d1] bg-bg text-ink active:bg-primary-soft"}
              ${chips ? "" : `md:min-h-[52px] md:rounded-none md:border-0 md:bg-transparent md:px-3 ${on ? "md:shadow-[inset_0_-3px_0_var(--color-secondary)]" : "md:text-ink-2 md:hover:text-secondary"}`}`}
          >
            {item.label}
            {item.count != null && <span className="tnum">{item.count}</span>}
          </Pressable>
        );
      })}
    </nav>
  );
}

/** Тоо ширхэг: барааны хуудас, сагс. */
export function Stepper({ qty, max, onChange, label = "Тоо ширхэг", compact }: { qty: number; max: number; onChange: (qty: number) => void; label?: string; compact?: boolean }) {
  const key = `grid ${compact ? "size-11" : "size-12"} place-items-center text-[24px] leading-none font-semibold text-secondary active:bg-primary-soft disabled:text-muted`;
  return (
    <div role="group" aria-label={label} className="inline-flex shrink-0 items-center overflow-hidden rounded-[12px] border border-[#d6d3d1] bg-bg">
      <Pressable aria-label="Хасах" disabled={qty <= 1} onClick={() => onChange(qty - 1)} className={key}>−</Pressable>
      <span aria-live="polite" className={`tnum text-center font-bold ${compact ? "min-w-7 text-[16px]" : "min-w-10 text-[18px]"}`}>{qty}</span>
      <Pressable aria-label="Нэмэх" disabled={qty >= max} onClick={() => onChange(qty + 1)} className={key}>+</Pressable>
    </div>
  );
}
