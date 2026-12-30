"use client";

import { useEffect, useRef, useState } from "react";
import { ImagePlus, X } from "lucide-react";
import { ProductImage } from "@/components/ProductImage";
import { appendOptionValues } from "@/lib/adminWorkflow";
import { Button, Input, Pressable } from "@/components/ui";

/** Товшилт дууссаны дараа талбарыг хаана: тэр дор нь хаавал мөр агшиж, дарж байгаа товч хурууны доороос хөдөлнө. */
const CLOSE_MS = 250;

/**
 * Сонголтын утгууд: «120 см», «Хар». Таслалаар олныг нэг дор бичнэ. `onTyped` — «Нэмэх» дараагүй бичвэр.
 * Утга бүрийн зүүн талд зургийн нүд, нэр дээр нь дарж засна.
 */
export function ChipEditor({ values, onChange, label, onTyped, imageOf, onImage, onRename, onRenaming }: {
  values: string[];
  onChange: (values: string[]) => void;
  label: string;
  onTyped?: (text: string) => void;
  imageOf: (value: string) => string | null;
  onImage: (value: string) => void;
  onRename: (from: string, to: string) => void;
  /** Бичиж байгаа нэр. `null` — дууссан, болсон. */
  onRenaming: (edit: { from: string; to: string } | null) => void;
}) {
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState<{ value: string; text: string } | null>(null);
  const [taken, setTaken] = useState<string | null>(null);
  const type = (text: string) => { setDraft(text); onTyped?.(text); };
  const add = () => {
    if (!draft.trim()) return;
    const next = appendOptionValues(values, draft);
    if (next.length > values.length) onChange(next);
    type("");
  };
  const closing = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(closing.current), []);
  const rename = (value: string, text: string) => { setEditing({ value, text }); onRenaming({ from: value, to: text }); };
  const stop = () => { clearTimeout(closing.current); setEditing(null); onRenaming(null); };
  const edit = (value: string) => { stop(); setTaken(null); setEditing({ value, text: value }); };
  const finish = () => {
    if (!editing) return;
    const to = editing.text.trim();
    stop();
    if (!to || to === editing.value) return;
    if (values.includes(to)) setTaken(to);
    else onRename(editing.value, to);
  };
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      {values.map((value) => {
        const image = imageOf(value);
        return (
          <span key={value} className="inline-flex min-h-12 max-w-full items-center overflow-hidden rounded-[10px] bg-surface-2 text-[16px] font-semibold">
            <Pressable aria-label={`${value}: зураг ${image ? "солих" : "холбох"}`} onClick={() => onImage(value)} className={`grid size-12 shrink-0 place-items-center self-stretch text-ink-2 ${image ? "" : "border-r border-line"}`}>
              {image ? <ProductImage src={image} alt="" sizes="48px" className="size-12" /> : <ImagePlus className="size-5" aria-hidden />}
            </Pressable>
            {editing?.value === value ? (
              <span onFocus={() => clearTimeout(closing.current)} onBlur={() => { closing.current = setTimeout(finish, CLOSE_MS); }} className="px-1">
                <Input value={editing.text} onChange={(text) => rename(value, text)} aria-label={`${value}: шинэ нэр`} autoFocus enterKeyHint="done" autoComplete="off" className="h-10! w-[150px]!" onKeyDown={(event) => {
                  if (event.key === "Escape") stop();
                  if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
                  event.preventDefault();
                  finish();
                }} />
              </span>
            ) : <Pressable aria-label={`${value}: нэр засах`} onClick={() => edit(value)} className="min-h-12 min-w-0 pl-3 text-left wrap-anywhere">{value}</Pressable>}
            <Pressable aria-label={`${value} хасах`} onClick={() => onChange(values.filter((entry) => entry !== value))} className="grid size-11 shrink-0 place-items-center text-ink-2"><X className="size-[18px]" aria-hidden /></Pressable>
          </span>
        );
      })}
      <span className="flex items-center gap-2">
        <Input value={draft} onChange={type} placeholder="Нэмэх" aria-label={`${label}: шинэ утга`} enterKeyHint="done" autoComplete="off" className="h-11! w-[132px]!" onKeyDown={(event) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
          event.preventDefault();
          add();
        }} />
        {draft.trim() && <Button size="sm" variant="soft" onClick={add}>Нэмэх</Button>}
      </span>
      {taken && <p role="alert" className="m-0 w-full text-[15px] font-medium text-danger">«{taken}» аль хэдийн байна.</p>}
    </div>
  );
}
