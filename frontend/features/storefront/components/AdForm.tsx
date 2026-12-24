"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { ProductImage } from "@/components/ProductImage";
import { Button, ErrorNote, Field, Input, Pressable, Select } from "@/components/ui";
import { adminApi, ApiError } from "@/lib/api";
import { assertImageUnderLimit, IMAGE_MAX_MB, prepareAdminImage } from "@/lib/imageUpload";
import type { AdminAd } from "@/types";
import { AD_TARGETS, hasImage, PENDING_IMAGE, readLink, writeLink, type AdTarget } from "../ads";

type Picked = { file: File; preview: string };

/**
 * Зар нэмэх, засах. Товч дартал сервер рүү юу ч явахгүй: зураг нь ч хөтөч дээрээ хүлээнэ. Алхам нь тасарвал бичсэн
 * зүйл, зураг хэвээр үлдэж, дахин дарахад болсон алхмаас цааш үргэлжилнэ.
 */
export function AdForm({ ad, sortOrder = 0, known = [], onSaved, onCancel }: {
  /** Засах зар. Өгөхгүй бол шинэ. */
  ad?: AdminAd;
  sortOrder?: number;
  /** Аль хэдийн байгаа зарууд: хариу нь тасарсан үүсгэлтийг эднээс ялгаж таньна. */
  known?: AdminAd[];
  onSaved: (ad: AdminAd) => void;
  onCancel?: () => void;
}) {
  const link = readLink(ad?.linkUrl ?? null);
  const [title, setTitle] = useState(ad?.title ?? "");
  const [target, setTarget] = useState<AdTarget>(link.target);
  const [other, setOther] = useState(link.other);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const files = useRef<HTMLInputElement>(null);
  const hintId = useId();
  /** Болсон алхмууд: ноорог зар, илгээгдсэн зураг. `lost` — үүсгэсэн ч хариу нь ирээгүй байж болох ноорог. */
  const done = useRef<{ id: string | null; lost: { title: string; before: Set<string> } | null; image: { file: File; url: string } | null }>({ id: ad?.id ?? null, lost: null, image: null });

  const preview = picked?.preview;
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  const pick = async (file: File) => {
    setError(null);
    try {
      const ready = await prepareAdminImage(file, { maxEdge: 2400, quality: 0.85 });
      assertImageUnderLimit(ready);
      setPicked({ file: ready, preview: URL.createObjectURL(ready) });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Зургийг уншиж чадсангүй.");
    }
  };

  /** Зураг байршуулахад зар нь бүртгэлтэй байх ёстой: эхлээд нуусан ноорог үүсгэнэ. */
  const draftId = async (linkUrl: string | null): Promise<string> => {
    if (done.current.id) return done.current.id;
    const { lost } = done.current;
    const found = lost && (await adminApi.ads()).find((row) => !lost.before.has(row.id) && !row.isActive && row.imageUrl === PENDING_IMAGE && row.title === lost.title);
    if (found) return (done.current.id = found.id);
    const name = title.trim();
    try {
      const made = await adminApi.createAd({ title: name, imageUrl: PENDING_IMAGE, linkUrl, sortOrder, isActive: false });
      return (done.current.id = made.id);
    } catch (e) {
      if (e instanceof ApiError && e.status === 0) done.current.lost = { title: name, before: new Set(known.map((row) => row.id)) };
      throw e;
    }
  };

  const save = async () => {
    const linkUrl = writeLink(target, other);
    if (linkUrl === undefined) return setError("Холбоос https:// эсвэл / тэмдгээр эхэлнэ. Жишээ: https://facebook.com/itgelshop");
    setSaving(true);
    setError(null);
    try {
      const id = await draftId(linkUrl);
      if (picked && done.current.image?.file !== picked.file) done.current.image = { file: picked.file, url: (await adminApi.uploadAdImage(id, picked.file)).publicUrl };
      // Нуусан зарыг засахад нуусан хэвээр. Шинэ зар, зураггүй үлдсэн ноорог шууд харагдана.
      const isActive = ad && hasImage(ad) ? ad.isActive : true;
      onSaved(await adminApi.updateAd(id, { title: title.trim(), linkUrl, imageUrl: picked ? done.current.image!.url : ad!.imageUrl, isActive }));
    } catch (e) {
      // Ноорогийг өөр хүн устгасан бол дараагийн удаа шинээр үүсгэнэ.
      if (!ad && e instanceof ApiError && e.status === 404) done.current = { id: null, lost: null, image: null };
      setError(e instanceof ApiError ? e.message : "Хадгалж чадсангүй.");
    } finally {
      setSaving(false);
    }
  };

  const shown = preview ?? (ad && hasImage(ad) ? ad.imageUrl : null);
  const choose = () => files.current?.click();
  return (
    <div className="flex flex-col gap-4">
      <input ref={files} type="file" accept="image/*" hidden disabled={saving} onChange={(event) => {
        const file = event.target.files?.[0];
        if (file) void pick(file);
        event.target.value = "";
      }} />
      <div>
        {shown ? (
          <>
            <ProductImage src={shown} alt="Сонгосон зураг" className="aspect-[3/1] w-full rounded-[12px]" />
            <Button size="sm" variant="outline" className="mt-2.5" disabled={saving} aria-describedby={hintId} onClick={choose}>Зураг солих</Button>
          </>
        ) : (
          <Pressable onClick={choose} aria-describedby={hintId} className="flex aspect-[3/1] min-h-[110px] w-full flex-col items-center justify-center gap-1.5 rounded-[12px] border-2 border-dashed border-muted bg-surface text-[16px] font-semibold text-secondary">
            <Plus className="size-7" aria-hidden />Зураг сонгох
          </Pressable>
        )}
        <p id={hintId} className="mt-2.5 mb-0 text-[14px] leading-[1.45] text-ink-2">Өргөн нь өндрөөсөө 3 дахин урт зураг тохиромжтой, {`${IMAGE_MAX_MB}\u00a0MB`} хүртэл.</p>
      </div>
      <Field label="Нэр"><Input value={title} onChange={setTitle} maxLength={120} placeholder="Жишээ: Зуны хямдрал" /></Field>
      <Field label="Дарахад хаашаа орох"><Select value={target} onChange={(value) => { setTarget(value as AdTarget); setError(null); }}>{AD_TARGETS.map((entry) => <option key={entry.id} value={entry.id}>{entry.label}</option>)}</Select></Field>
      {target === "other" && <Field label="Холбоосын хаяг" hint="Нэг бараа руу бол барааны хуудасны хаягийг хуулж тавина."><Input value={other} onChange={(text) => { setOther(text); setError(null); }} inputMode="text" autoCapitalize="none" spellCheck={false} placeholder="https://…" /></Field>}
      {error && <ErrorNote>{error}</ErrorNote>}
      <div className="flex flex-wrap gap-2">
        <Button className={ad ? "" : "w-full"} busyText={picked ? "Зураг илгээж байна…" : "Хадгалж байна…"} disabled={!shown} onClick={save}>{ad ? "Хадгалах" : "Нэмэх"}</Button>
        {onCancel && <Button variant="ghost" disabled={saving} onClick={onCancel}>Болих</Button>}
      </div>
    </div>
  );
}
