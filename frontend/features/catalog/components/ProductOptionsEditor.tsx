"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { Section } from "@/components/admin/Section";
import { Button, Input, LinkButton } from "@/components/ui";
import { OPTION_PRESETS } from "@/lib/options";
import type { ProductOption } from "@/types";
import { ChipEditor } from "./ChipEditor";

/** Барааны сонголт: өнгө, хэмжээ, урт. Дэлгүүр, лизинг хоёр хамт хэрэглэнэ. `onTyped(i, text)` — нэмээгүй бичвэр. */
export function ProductOptionsEditor({ options, onChange, onTyped }: { options: ProductOption[]; onChange: (options: ProductOption[]) => void; onTyped?: (index: number, text: string) => void }) {
  const [adding, setAdding] = useState(false);
  /** Нэрийг нь бичиж байгаа төрөл. */
  const [naming, setNaming] = useState<number | null>(null);
  const left = OPTION_PRESETS.filter((preset) => !options.some((option) => option.name === preset));
  const add = (name: string) => {
    onChange([...options, { name, values: [] }]);
    setAdding(false);
    setNaming(name ? null : options.length);
  };
  const patch = (index: number, next: Partial<ProductOption>) => onChange(options.map((option, i) => (i === index ? { ...option, ...next } : option)));
  const remove = (index: number) => {
    options.slice(index).forEach((_, i) => onTyped?.(index + i, ""));
    setNaming(null);
    onChange(options.filter((_, i) => i !== index));
  };

  return (
    <Section title="Өнгө, хэмжээ" hint="Сонголтгүй бараа бол хоосон үлдээнэ." aside={<Button size="sm" variant="soft" aria-expanded={adding} onClick={() => setAdding(!adding)}><Plus className="size-5" aria-hidden />Төрөл нэмэх</Button>}>
      {adding && (
        <div className="mb-3.5 flex flex-wrap gap-2 rounded-[12px] bg-surface p-3">
          {left.map((preset) => <Button key={preset} size="sm" variant="outline" onClick={() => add(preset)}>{preset}</Button>)}
          <Button size="sm" variant="outline" onClick={() => add("")}>Өөр төрөл</Button>
        </div>
      )}
      {options.map((option, index) => (
        <div key={index} className="border-t border-line py-3.5 last:pb-0">
          <div className="flex flex-wrap items-center justify-between gap-x-2.5 gap-y-1">
            {naming === index || !option.name
              ? <Input value={option.name} onChange={(name) => { setNaming(index); patch(index, { name }); }} placeholder="Төрлийн нэр, жишээ нь Урт" aria-label="Төрлийн нэр" autoFocus={naming === index} className="h-11! max-w-[280px] flex-1" onKeyDown={(event) => { if (event.key === "Enter" && option.name.trim()) { event.preventDefault(); setNaming(null); } }} />
              : <strong className="min-w-0 flex-1 text-[17px] wrap-anywhere">{option.name}</strong>}
            <span className="flex items-center gap-1">
              {naming === index ? option.name.trim() && <Button size="sm" variant="ghost" onClick={() => setNaming(null)}>Болсон</Button> : option.name && <LinkButton className="px-1 text-[15px]" aria-label={`${option.name} төрлийн нэр засах`} onClick={() => setNaming(index)}>Нэр засах</LinkButton>}
              <Button size="sm" variant="ghost" aria-label={`${option.name || "Нэргүй"} төрлийг хасах`} onClick={() => remove(index)}>Хасах</Button>
            </span>
          </div>
          <ChipEditor values={option.values} onChange={(values) => patch(index, { values })} label={option.name || "Төрөл"} onTyped={onTyped && ((text) => onTyped(index, text))} />
        </div>
      ))}
      {options.length > 0 && <p className="mt-3 mb-0 text-[15px] text-ink-2">Олон утгыг таслалаар зэрэг бичиж болно: S, M, L.</p>}
    </Section>
  );
}
