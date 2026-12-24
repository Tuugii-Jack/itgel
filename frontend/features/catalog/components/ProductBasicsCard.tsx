"use client";

import { Section } from "@/components/admin/Section";
import { Field, Input, Select, Textarea } from "@/components/ui";
import type { AdminCategory } from "@/types";
import { NAME_MAX } from "../productDraft";

/** Нэр, ангилал, тайлбар. Дэлгүүр, лизинг хоёр хамт хэрэглэнэ. */
export function ProductBasicsCard({ name, onName, description, onDescription, categoryId, onCategory, categories, descriptionRows = 5, title = "Нэр, ангилал" }: {
  name: string;
  onName: (value: string) => void;
  description: string;
  onDescription: (value: string) => void;
  categoryId: string;
  onCategory: (value: string) => void;
  categories: AdminCategory[];
  descriptionRows?: number;
  title?: string;
}) {
  return (
    <Section title={title}>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(210px,100%),1fr))] gap-[18px]">
        <Field label="Барааны нэр"><Input value={name} onChange={onName} maxLength={NAME_MAX} autoComplete="off" /></Field>
        <Field label="Ангилал">
          <Select value={categoryId} onChange={onCategory}>
            {(!categoryId || !categories.some((row) => row.id === categoryId)) && <option value={categoryId}>{categoryId ? "Устсан ангилал" : "Ангилал сонгох"}</option>}
            {categories.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
          </Select>
        </Field>
      </div>
      <div className="mt-[18px]"><Field label="Тайлбар"><Textarea value={description} onChange={onDescription} rows={descriptionRows} resize="y" className="max-h-[70vh]" /></Field></div>
    </Section>
  );
}
