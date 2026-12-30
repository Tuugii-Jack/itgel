"use client";

import { useEffect, useRef, useState } from "react";
import { adminApi, ApiError } from "@/lib/api";
import { assertImageUnderLimit, prepareAdminImage } from "@/lib/imageUpload";
import { IMAGE_COUNT_MAX } from "../productDraft";

/** `bad` — энэ файл өөрөө орохгүй: дахин оролдоход нэмэргүй. */
export type PendingImage = { key: number; name: string; preview: string; file: File; bad?: string };
const isImage = (file: File) => file.type.startsWith("image/") || /\.(jpe?g|png|webp|gif|avif|heic|bmp)$/i.test(file.name);
/** Сервер энэ файлыг өөрийг нь хүлээж аваагүй. Сүлжээ, эрх, ачааллын алдаа биш. */
const refusesFile = (e: unknown) => e instanceof ApiError && [400, 413, 415, 422].includes(e.status);

/**
 * Барааны зургууд. Орсон зураг бүр тэр дороо жагсаалтад орно, үлдсэн файл нь дараалалд хүлээнэ: сүлжээ тасарвал «Дахин
 * оролдох» зөвхөн ороогүйг нь илгээнэ. Дарааллыг нэг нэгээр хадгална: хоцорсон хүсэлт шинийг дарж бичихгүй.
 * `api` — лизинг өөрийн замаараа оруулна.
 */
export function useProductImages(initial: string[], ensureId: () => Promise<string>, api: Pick<typeof adminApi, "saveImages" | "uploadImage"> = adminApi) {
  const [images, setImages] = useState(initial);
  const [pending, setPending] = useState<PendingImage[]>([]);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(initial);
  const queue = useRef<PendingImage[]>([]);
  const saved = useRef(initial);
  const saving = useRef<Promise<void> | null>(null);
  const running = useRef(false);
  const nextKey = useRef(1);

  useEffect(() => {
    const files = queue;
    return () => files.current.forEach((item) => URL.revokeObjectURL(item.preview));
  }, []);

  const show = (next: string[]) => { latest.current = next; setImages(next); };
  const line = (next: PendingImage[]) => { queue.current = next; setPending(next); };

  const send = async () => {
    const next = latest.current;
    await api.saveImages(await ensureId(), next);
    saved.current = next;
  };
  /** Нэг удаад нэг хүсэлт. Явж байх хооронд өөрчлөгдсөн бол дуусмагц сүүлийнхийг нь илгээнэ. */
  const persist = async () => {
    while (latest.current !== saved.current) {
      saving.current ??= send().finally(() => { saving.current = null; });
      await saving.current;
    }
  };

  /** Орсон зургийн хаягууд, файлын `key`-ээр. */
  const upload = async (): Promise<ReadonlyMap<number, string>> => {
    const done = new Map<number, string>();
    if (running.current) return done;
    running.current = true;
    setUploading(true);
    setError(null);
    let failure: string | null = null;
    try {
      const id = await ensureId();
      for (const item of queue.current.filter((entry) => !entry.bad)) {
        try {
          const file = await prepareAdminImage(item.file).then((ready) => { assertImageUnderLimit(ready); return ready; }).catch((e: unknown) => { throw new BadFile(e instanceof Error ? e.message : "Зургийг уншиж чадсангүй."); });
          const { publicUrl } = await api.uploadImage(id, file);
          show([...latest.current, publicUrl]);
          done.set(item.key, publicUrl);
          URL.revokeObjectURL(item.preview);
          line(queue.current.filter((entry) => entry !== item));
        } catch (e) {
          if (!(e instanceof BadFile) && !refusesFile(e)) throw e;
          line(queue.current.map((entry) => (entry === item ? { ...entry, bad: (e as Error).message } : entry)));
        }
      }
    } catch (e) {
      failure = e instanceof Error ? e.message : "Зураг оруулж чадсангүй.";
    }
    // Хагас орсон ч орсныг нь бараанд нь холбож үлдээнэ.
    try {
      await persist();
    } catch (e) {
      failure ??= e instanceof Error ? e.message : "Зургийн жагсаалт хадгалагдсангүй.";
    }
    setError(failure);
    running.current = false;
    setUploading(false);
    return done;
  };

  /** Энэ удаа сонгосон файлуудаас орсон зургийн хаягууд. */
  const add = async (files: FileList | File[]): Promise<string[]> => {
    const all = Array.from(files), pictures = all.filter(isImage);
    const room = IMAGE_COUNT_MAX - latest.current.length - queue.current.length;
    if (pictures.length === 0 || room <= 0) {
      setError(pictures.length === 0 ? "Зөвхөн зургийн файл сонгоно уу." : `Нэг бараанд дээд тал нь ${IMAGE_COUNT_MAX} зураг орно.`);
      return [];
    }
    const items = pictures.slice(0, room).map((file) => ({ key: nextKey.current++, name: file.name, file, preview: URL.createObjectURL(file) }));
    line([...queue.current, ...items]);
    const left = pictures.length - room, done = await upload();
    if (left > 0) setError((old) => old ?? `Дээд тал нь ${IMAGE_COUNT_MAX} зураг тул ${left} зураг орсонгүй.`);
    return items.flatMap(({ key }) => done.get(key) ?? []);
  };

  const change = async (next: string[]) => {
    show(next);
    setError(null);
    try {
      await persist();
    } catch (e) {
      setError(`Зургийн өөрчлөлт хадгалагдсангүй. ${e instanceof Error ? e.message : ""}`.trim());
    }
  };

  return {
    images, pending, uploading, error,
    add,
    /** Ороогүй зураг, хадгалагдаагүй дарааллыг л дахин илгээнэ. */
    retry: upload,
    drop: (key: number) => { line(queue.current.filter((item) => item.key !== key)); setError(null); },
    move: (from: number, to: number) => {
      if (from === to || running.current || !latest.current[from] || to < 0 || to >= latest.current.length) return;
      const next = [...latest.current];
      next.splice(to, 0, ...next.splice(from, 1));
      return change(next);
    },
    remove: (url: string) => (running.current ? undefined : change(latest.current.filter((image) => image !== url))),
    /** Барааг хадгалахаас өмнө явж буй дарааллын хүсэлтийг дуусгана. */
    settled: () => (saving.current ?? Promise.resolve()).catch(() => undefined).then(() => latest.current),
    /** Маягт өөрөө бүх зургийг илгээж хадгалсан. */
    markSaved: (list: string[]) => { saved.current = list; },
  };
}

class BadFile extends Error {}
