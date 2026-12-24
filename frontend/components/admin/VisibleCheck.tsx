"use client";
import { CheckIcon } from "@/components/ui/icons";
import { Pressable } from "@/components/ui";

/** Дэлгүүрт харуулах эсэх чагт. Шууд үйлчилдэг тул сервер баталтал хуучин утга нь үлдэж, дарсан чагт өөрөө хүлээнэ. */
export function VisibleCheck({ checked, label, onChange, disabled }: { checked: boolean; label: string; onChange: () => Promise<unknown>; disabled?: boolean }) {
  return (
    <Pressable role="checkbox" aria-checked={checked} disabled={disabled} onClick={onChange} className="flex min-h-11 items-center gap-2.5 rounded-[10px] text-left text-[15px] leading-tight font-semibold disabled:text-ink-2">
      <span aria-hidden className={`grid size-6 shrink-0 place-items-center rounded-[4px] border ${checked ? "border-secondary bg-secondary text-white" : "border-muted bg-bg"}`}>{checked && <CheckIcon />}</span>
      {label}
    </Pressable>
  );
}
