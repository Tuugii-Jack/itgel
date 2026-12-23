"use client";

import type { ReactNode } from "react";

export function FulfilmentField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="text-[14px] text-ink-2">{label}</div>
      {children}
    </div>
  );
}

export function FulfilmentRow({ label, value, ok }: { label: string; value: string; ok?: boolean }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="text-ink-2">{label}</span>
      <span className={ok ? "text-ok" : ""}>{value}</span>
    </div>
  );
}
