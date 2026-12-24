"use client";

import { useState, type ReactNode } from "react";
import { PageHead } from "@/components/admin/shared";
import { Confirm, Input, Pressable } from "@/components/ui";
import { num } from "@/lib/format";
import { parseMoneyInput } from "@/lib/moneyInput";
import { useWide } from "@/lib/useWide";

/** Маягтын нэг хэсэг: гарчиг, тайлбар, баруун талд тоо эсвэл товч. */
export function Section({ title, hint, aside, children, className = "" }: { title: string; hint?: string; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`min-w-0 rounded-[14px] border border-line bg-bg p-4 lg:px-6 lg:pt-5 lg:pb-[22px] ${className}`}>
      <div className="mb-3.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h2 className="m-0 text-[20px] leading-[1.3] font-bold tracking-[-0.015em] text-secondary">{title}</h2>
          {hint && <p className="mt-1 mb-0 text-[15px] leading-[1.45] text-ink-2">{hint}</p>}
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** Маягтын толгой. Хадгалаагүй зүйлтэй буцвал эхлээд асууна. */
export function FormHead({ title, hint, back, dirty, busy, onClose, actions }: { title: string; hint?: ReactNode; back: string; dirty: boolean; busy: boolean; onClose: () => void; actions?: ReactNode }) {
  const wide = useWide();
  const [asking, setAsking] = useState(false);
  const leave = () => {
    if (busy) return;
    if (dirty) setAsking(true); else onClose();
  };
  return (
    <>
      <PageHead title={title} hint={hint} back={{ label: back, onClick: leave }} actions={wide && actions} />
      {!wide && actions && <div className="-mt-1 mb-3.5">{actions}</div>}
      {asking && <div className="mb-4"><Confirm question="Хадгалахгүй гарах уу?" yes="Тийм, гарах" no="Үгүй, үлдэх" busyText="Гарч байна…" onNo={() => setAsking(false)} onYes={onClose}>Бичсэн зүйл чинь хадгалагдаагүй байна.</Confirm></div>}
    </>
  );
}

/** Хоёр талтай сэлгүүр: «Урьдчилсан захиалга» | «Бэлэн бараа». */
export function KindSwitch({ ready, onChange, disabled }: { ready: boolean; onChange: (ready: boolean) => void; disabled?: boolean }) {
  return (
    <div role="group" aria-label="Гаргалтын төрөл" className="grid w-full grid-cols-2 overflow-hidden rounded-[11px] border border-[#d6d3d1] bg-bg lg:w-auto">
      {[false, true].map((value) => (
        <Pressable key={String(value)} aria-pressed={ready === value} disabled={disabled} onClick={() => onChange(value)} className={`min-h-[50px] px-2 text-[15px] font-semibold lg:px-5 lg:text-[16px] ${ready === value ? "bg-secondary-soft text-secondary" : "bg-bg text-ink active:bg-primary-soft"}`}>
          {value ? "Бэлэн бараа" : <>Урьдчилсан<span className="max-lg:sr-only"> захиалга</span></>}
        </Pressable>
      ))}
    </div>
  );
}

/** Мөнгөний талбар. Бичиж байхад бичсэнээр нь, гарахад «285,000» болж уншигдана. */
export function MoneyInput({ value, onChange, className, ...rest }: { value: string; onChange: (value: string) => void; className?: string; placeholder?: string; "aria-label"?: string }) {
  const [typing, setTyping] = useState(false);
  const amount = parseMoneyInput(value);
  return (
    <span className="block" onFocus={() => setTyping(true)} onBlur={() => setTyping(false)}>
      <Input {...rest} value={!typing && amount !== null ? num(amount) : value} onChange={onChange} inputMode="numeric" autoComplete="off" aria-invalid={Boolean(value.trim()) && amount === null} className={`tnum font-bold ${className ?? ""}`} />
    </span>
  );
}
