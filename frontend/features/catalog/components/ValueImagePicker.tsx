"use client";

import { useRef } from "react";
import { Check, Plus } from "lucide-react";
import { WorkspaceDialog } from "@/components/admin/WorkspaceDialog";
import { ProductImage } from "@/components/ProductImage";
import { Button, ErrorNote, Pressable, Spinner } from "@/components/ui";
import type { ProductOption } from "@/types";
import type { useProductImages } from "../hooks/useProductImages";
import { valueImage, valuesWith } from "../optionImages";
import { IMAGE_COUNT_MAX } from "../productDraft";

/**
 * Нэг утгад зураг сонгоно. Утсанд доороос гарч, товчнууд нь эрхий хурууны дор байна. Сонгосны дараа хаагдахгүй:
 * «Дараагийнх» дарж олон кодыг дараалан холбоно.
 */
export function ValueImagePicker({ option, value, options, gallery, onPick, onMove, onClose }: {
  option: ProductOption;
  value: string;
  options: readonly ProductOption[];
  gallery: ReturnType<typeof useProductImages>;
  onPick: (value: string, url: string | null) => void;
  onMove: (value: string) => void;
  onClose: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const { images, uploading, error } = gallery;
  const linked = valueImage(option, value, images);
  const next = option.values[option.values.indexOf(value) + 1];
  const upload = async (files: FileList) => {
    const [url] = await gallery.add(files);
    if (url) onPick(value, url);
  };
  return (
    <WorkspaceDialog open title={`${option.name || "Төрөл"}: ${value}`} onClose={onClose} className="max-w-[560px] max-sm:mb-0 max-sm:w-full max-sm:max-w-none max-sm:rounded-b-none">
      <div className="p-4">
        <ul aria-label={`${value}: зураг сонгох`} className="m-0 grid list-none grid-cols-3 gap-2.5 p-0 sm:grid-cols-4">
          {images.map((url, i) => {
            const on = url === linked, others = valuesWith(options, url).filter((name) => name !== value);
            return (
              <li key={url} className="min-w-0">
                <Pressable
                  aria-pressed={on} aria-label={`${i + 1}-р зураг${others.length > 0 ? `, ${others.join(", ")}` : ""}`} onClick={() => onPick(value, url)}
                  className={`relative block aspect-square w-full overflow-hidden rounded-[12px] border-[3px] ${on ? "border-secondary" : "border-transparent hover:border-primary-muted"}`}
                >
                  <ProductImage src={url} alt="" sizes="180px" className="size-full" />
                  {others.length > 0 && <span className="absolute inset-x-0 bottom-0 truncate bg-secondary/85 px-1.5 py-0.5 text-[13px] font-semibold text-white">{others.join(", ")}</span>}
                  {on && <span className="absolute top-1 right-1 grid size-7 place-items-center rounded-full bg-secondary text-white"><Check className="size-[18px]" aria-hidden /></span>}
                </Pressable>
              </li>
            );
          })}
          {images.length < IMAGE_COUNT_MAX && (
            <li className="min-w-0">
              <Pressable disabled={uploading} onClick={() => input.current?.click()} className="flex aspect-square w-full flex-col items-center justify-center gap-1 rounded-[12px] border-2 border-dashed border-muted bg-surface text-[15px] font-semibold text-secondary">
                {uploading ? <Spinner className="text-secondary" /> : <Plus className="size-6" aria-hidden />}
                {uploading ? "Орж байна…" : "Шинэ зураг"}
              </Pressable>
            </li>
          )}
        </ul>
        <input ref={input} type="file" accept="image/*" className="hidden" aria-label={`${value}: зургийн файл`} disabled={uploading} onChange={(event) => { if (event.target.files?.length) void upload(event.target.files); event.target.value = ""; }} />
        {error && <div className="mt-3"><ErrorNote>{error}</ErrorNote></div>}
      </div>
      <div className="sticky bottom-0 flex flex-wrap gap-2 border-t border-line bg-bg px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
        {linked && <Button variant="ghost" onClick={() => onPick(value, null)}>Зураггүй болгох</Button>}
        {next !== undefined && <Button variant="outline" onClick={() => onMove(next)} className="min-w-0 flex-1 wrap-anywhere">Дараагийнх: {next}</Button>}
        <Button onClick={onClose} className="flex-1">Болсон</Button>
      </div>
    </WorkspaceDialog>
  );
}
