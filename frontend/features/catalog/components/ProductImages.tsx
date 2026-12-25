"use client";

import { useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Plus, X } from "lucide-react";
import { Section } from "@/components/admin/Section";
import { Confirm, ErrorNote, IconButton, Pressable, Spinner } from "@/components/ui";
import { IMAGE_SIZE_HINT } from "@/lib/imageUpload";
import { useWide } from "@/lib/useWide";
import type { useProductImages } from "../hooks/useProductImages";
import { IMAGE_COUNT_MAX } from "../productDraft";

const TILE = "@container group relative aspect-square min-w-0 overflow-hidden rounded-[12px]";
const ROUND = "rounded-full! bg-bg! text-ink!";

/** Барааны зургууд. Компьютерт чирж, утсанд сумаар дарааллыг нь солино. */
export function ProductImages({ gallery, locked, usedBy }: { gallery: ReturnType<typeof useProductImages>; locked: boolean; /** Энэ зурагтай сонголтын утгууд. */ usedBy: (url: string) => string[] }) {
  const { images, pending, uploading, error } = gallery;
  const wide = useWide();
  const input = useRef<HTMLInputElement>(null);
  const [dragged, setDragged] = useState<number | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const busy = locked || uploading;
  const waiting = pending.filter((item) => !item.bad).length;
  const full = images.length + pending.length >= IMAGE_COUNT_MAX;

  return (
    <Section title="Зураг" hint={`${wide ? "Чирж" : "Сумаар"} дарааллыг нь солино. Эхнийх нь нүүр зураг болно.`} aside={<span className="tnum text-[16px] text-ink-2">{images.length} / {IMAGE_COUNT_MAX}</span>}>
      <ul aria-label="Барааны зургууд" className="m-0 grid list-none grid-cols-2 gap-3 p-0 sm:grid-cols-[repeat(auto-fill,minmax(150px,1fr))]">
        {images.map((url, i) => (
          <li
            key={`${url}-${i}`} draggable={!busy}
            onDragStart={(event) => { setDragged(i); event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", String(i)); }}
            onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = "move"; }}
            onDrop={(event) => { event.preventDefault(); if (dragged !== null && !busy) void gallery.move(dragged, i); setDragged(null); }}
            onDragEnd={() => setDragged(null)}
            className={`${TILE} ${busy ? "" : "cursor-grab active:cursor-grabbing"} ${i === 0 ? "border-[3px] border-secondary" : "border border-line"} ${dragged === i || removing === url ? "opacity-50" : ""}`}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={url} alt={`${i + 1}-р зураг`} className="pointer-events-none size-full bg-surface object-cover" />
            {i === 0 && <span className="absolute bottom-0 left-0 bg-secondary px-2.5 py-1 text-[14px] font-semibold text-white">Нүүр<span className="@max-[160px]:sr-only"> зураг</span></span>}
            <span className="absolute top-1 right-1"><IconButton label={`${i + 1}-р зургийг хасах`} disabled={busy} onClick={() => setRemoving(url)} className={ROUND}><X className="size-5" aria-hidden /></IconButton></span>
            {images.length > 1 && (
              <span className="absolute right-1 bottom-1 flex gap-1 transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-focus-within:opacity-100 [@media(hover:hover)]:group-hover:opacity-100">
                {i > 0 && <IconButton label={`${i + 1}-р зургийг урагш`} disabled={busy} onClick={() => gallery.move(i, i - 1)} className={ROUND}><ChevronLeft className="size-5" aria-hidden /></IconButton>}
                {i < images.length - 1 && <IconButton label={`${i + 1}-р зургийг хойш`} disabled={busy} onClick={() => gallery.move(i, i + 1)} className={ROUND}><ChevronRight className="size-5" aria-hidden /></IconButton>}
              </span>
            )}
          </li>
        ))}
        {pending.map((item) => (
          <li key={item.key} className={`${TILE} border border-dashed ${item.bad ? "border-danger" : "border-muted"} bg-surface`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {!item.bad && <img src={item.preview} alt="" className="size-full object-cover opacity-40" />}
            <span className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 overflow-hidden p-2 text-center text-[14px] leading-[1.3] font-semibold text-ink">
              {uploading && !item.bad && <Spinner className="text-secondary" />}
              <span className="wrap-anywhere">{item.bad ? `Орсонгүй. ${item.bad}` : uploading ? "Орж байна…" : "Ороогүй"}</span>
            </span>
            {!uploading && <span className="absolute top-1 right-1"><IconButton label={`${item.name} файлыг болих`} onClick={() => gallery.drop(item.key)} className={ROUND}><X className="size-5" aria-hidden /></IconButton></span>}
          </li>
        ))}
        {!full && (
          <li className="min-w-0">
            <Pressable disabled={busy} onClick={() => input.current?.click()} className="flex aspect-square w-full flex-col items-center justify-center gap-1.5 rounded-[12px] border-2 border-dashed border-muted bg-surface text-[15px] font-semibold text-secondary active:bg-primary-soft disabled:opacity-50"><Plus className="size-6" aria-hidden />Зураг нэмэх</Pressable>
          </li>
        )}
      </ul>
      <input
        ref={input} type="file" accept="image/*" multiple className="hidden" aria-label="Зургийн файл" disabled={busy || full}
        onChange={(event) => { if (event.target.files?.length) void gallery.add(event.target.files); event.target.value = ""; }}
      />
      <p className="mt-3 mb-0 text-[15px] text-ink-2">Хэд хэдэн зураг зэрэг сонгож болно. {IMAGE_SIZE_HINT}</p>
      {removing !== null && images.includes(removing) && (
        <div className="mt-3"><Confirm question={`${images.indexOf(removing) + 1}-р зургийг хасах уу?`} yes="Тийм, хасах" danger busyText="Хасаж байна…" onNo={() => setRemoving(null)} onYes={async () => { await gallery.remove(removing); setRemoving(null); }}>Дэлгүүрээс шууд алга болно.{usedBy(removing).length > 0 && ` ${usedBy(removing).map((value) => `«${value}»`).join(", ")} зураггүй болно.`}</Confirm></div>
      )}
      {error && <div className="mt-3"><ErrorNote onRetry={busy ? undefined : gallery.retry}>{waiting > 0 && images.length > 0 ? `${waiting} зураг ороогүй байна, орсон нь хэвээр. ` : ""}{error}</ErrorNote></div>}
    </Section>
  );
}
