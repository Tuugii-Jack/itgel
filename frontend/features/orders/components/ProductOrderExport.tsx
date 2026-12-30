"use client";

import { Panel } from "@/components/admin/shared";
import { Button, ErrorNote } from "@/components/ui";
import type { ProductPrintOptions } from "@/lib/printing/roundPrint";

export type ExportMode = "print" | "excel";

/** Хэвлэх, Excel-ийн өмнө юу орохыг сонгоно. */
export function ProductOrderExport({ mode, options, onChange, onExport, disabled, error, scopeLabel }: {
  mode: ExportMode;
  options: ProductPrintOptions;
  onChange: (options: ProductPrintOptions) => void;
  onExport: (mode: ExportMode) => unknown;
  disabled?: boolean;
  error?: string | null;
  scopeLabel: string;
}) {
  const box = (label: string, checked: boolean, set: (value: boolean) => ProductPrintOptions, off = false) => (
    <label className={`flex min-h-11 items-center gap-2.5 text-[16px] ${off ? "text-ink-2" : "cursor-pointer"}`}><input type="checkbox" checked={checked} disabled={off} onChange={(event) => onChange(set(event.target.checked))} className="size-5 accent-secondary" />{label}</label>
  );
  const { customers, phone, code, amounts } = options;
  return (
    <Panel title={mode === "excel" ? "Excel-д юу орох вэ" : "Юуг хэвлэх вэ"} className="mb-3.5 lg:mb-5">
      <div className="px-4 py-3 lg:px-6">
        <div className="flex flex-wrap gap-x-6">
          {box("Худалдан авагчид", customers, (value) => ({ ...options, customers: value, phone: value && phone, code: value && code }))}
          {box("Утас", phone, (value) => ({ ...options, phone: value }), !customers)}
          {mode === "excel" && box("Дотоод дугаар", code, (value) => ({ ...options, code: value }), !customers)}
          {box("Нэгж үнэ", amounts, (value) => ({ ...options, amounts: value }))}
        </div>
        <p className="mt-1 mb-3 text-[15px] text-ink-2">{scopeLabel}</p>
        {error && <div className="mb-3"><ErrorNote>{error}</ErrorNote></div>}
        <Button size="sm" disabled={disabled} busyText={mode === "excel" ? "Бэлдэж байна…" : "Хэвлэхэд бэлдэж байна…"} onClick={() => onExport(mode)}>{mode === "excel" ? "Excel татах" : "Сонгосныг хэвлэх"}</Button>
      </div>
    </Panel>
  );
}
