"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { appendOptionValues } from "@/lib/adminWorkflow";
import { Button, Input, Pressable } from "@/components/ui";

/** Сонголтын утгууд: «120 см», «Хар». Таслалаар олныг нэг дор бичнэ. `onTyped` — «Нэмэх» дараагүй бичвэр. */
export function ChipEditor({ values, onChange, label, onTyped }: { values: string[]; onChange: (values: string[]) => void; label: string; onTyped?: (text: string) => void }) {
  const [draft, setDraft] = useState("");
  const type = (text: string) => { setDraft(text); onTyped?.(text); };
  const add = () => {
    if (!draft.trim()) return;
    const next = appendOptionValues(values, draft);
    if (next.length > values.length) onChange(next);
    type("");
  };
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      {values.map((value) => (
        <span key={value} className="inline-flex min-h-11 max-w-full items-center rounded-[10px] bg-surface-2 pl-3.5 text-[16px] font-semibold">
          <span className="min-w-0 wrap-anywhere">{value}</span>
          <Pressable aria-label={`${value} хасах`} onClick={() => onChange(values.filter((entry) => entry !== value))} className="grid size-11 shrink-0 place-items-center text-ink-2"><X className="size-[18px]" aria-hidden /></Pressable>
        </span>
      ))}
      <span className="flex items-center gap-2">
        <Input value={draft} onChange={type} placeholder="Нэмэх" aria-label={`${label}: шинэ утга`} enterKeyHint="done" autoComplete="off" className="h-11! w-[132px]!" onKeyDown={(event) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
          event.preventDefault();
          add();
        }} />
        {draft.trim() && <Button size="sm" variant="soft" onClick={add}>Нэмэх</Button>}
      </span>
    </div>
  );
}
