"use client";

import type { KeyboardEventHandler, ReactNode, Ref } from "react";
import { Pressable } from "./press";

export function Field({
  label,
  hint,
  children,
}: {
  label?: string;
  hint?: string;
  children: ReactNode;
}) {
  const normalizedHint = hint?.trim();
  const visibleHint =
    normalizedHint && normalizedHint !== "Заавал биш"
      ? normalizedHint
      : undefined;

  return (
    <label className='flex min-w-0 flex-col gap-1.5'>
      {label && <span className='text-[16px] font-semibold'>{label}</span>}
      {children}
      {visibleHint && (
        <span className='text-[14px] text-ink-2'>{visibleHint}</span>
      )}
    </label>
  );
}

export function Input({
  value,
  onChange,
  placeholder,
  type = "text",
  inputMode,
  maxLength,
  disabled,
  className = "",
  autoFocus,
  onKeyDown,
  id,
  name,
  autoComplete,
  enterKeyHint,
  autoCapitalize,
  spellCheck,
  pattern,
  required,
  inputRef,
  "aria-invalid": ariaInvalid,
  "aria-describedby": ariaDescribedBy,
  "aria-label": ariaLabel,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: string;
  inputMode?: "numeric" | "text" | "tel" | "email" | "decimal";
  maxLength?: number;
  disabled?: boolean;
  className?: string;
  autoFocus?: boolean;
  onKeyDown?: KeyboardEventHandler<HTMLInputElement>;
  id?: string;
  name?: string;
  autoComplete?: string;
  enterKeyHint?: "enter" | "done" | "go" | "next" | "previous" | "search" | "send";
  autoCapitalize?: string;
  spellCheck?: boolean;
  pattern?: string;
  required?: boolean;
  inputRef?: Ref<HTMLInputElement>;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
  "aria-label"?: string;
}) {
  return (
    <input
      ref={inputRef}
      id={id}
      name={name}
      type={type}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      inputMode={inputMode}
      maxLength={maxLength}
      disabled={disabled}
      autoFocus={autoFocus}
      autoComplete={autoComplete}
      enterKeyHint={enterKeyHint}
      autoCapitalize={autoCapitalize}
      spellCheck={spellCheck}
      pattern={pattern}
      required={required}
      onKeyDown={onKeyDown}
      aria-invalid={ariaInvalid || undefined}
      aria-describedby={ariaDescribedBy}
      aria-label={ariaLabel}
      className={`h-[52px] w-full rounded-[12px] border border-muted bg-bg px-3.5 text-[16px] placeholder:text-ink-2/80 disabled:bg-surface-2 ${className}`}
    />
  );
}

/** Урт жагсаалтаас нэгийг сонгох: дүүрэг, аймаг, банк. Утсанд системийн өөрийнх нь сонгогч нээгдэнэ. */
export function Select({ value, onChange, disabled, children }: { value: string; onChange: (value: string) => void; disabled?: boolean; children: ReactNode }) {
  return (
    <select
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
      className="h-[52px] w-full rounded-[12px] border border-muted bg-bg px-3 text-[16px] disabled:bg-surface-2"
    >
      {children}
    </select>
  );
}

export function Textarea({
  value,
  onChange,
  placeholder,
  rows = 3,
  resize = "none",
  className = "",
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  rows?: number;
  resize?: "none" | "y" | "both";
  className?: string;
}) {
  const resizeClass =
    resize === "y" ? "resize-y" : resize === "both" ? "resize" : "resize-none";
  return (
    <textarea
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      rows={rows}
      className={`w-full rounded-[12px] border border-muted bg-bg p-3.5 text-[16px] leading-[1.5] placeholder:text-ink-2/80 ${resizeClass} ${className}`}
    />
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  hint,
  disabled,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  hint?: ReactNode;
  disabled?: boolean;
}) {
  return (
    <div className='flex items-center justify-between gap-3 py-1'>
      <div className='min-w-0'>
        <div className='text-[16px]'>{label}</div>
        {hint && <div className='text-[14px] text-ink-2'>{hint}</div>}
      </div>
      <Pressable
        role='switch'
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`h-7 w-12 shrink-0 rounded-full border before:absolute before:-inset-2.5 disabled:opacity-50
          ${checked ? "border-secondary bg-secondary" : "border-muted bg-surface-2"}`}
      >
        <span className={`absolute top-[3px] size-5 rounded-full border border-muted bg-white transition-[left] ${checked ? "left-[23px]" : "left-[3px]"}`} />
      </Pressable>
    </div>
  );
}
