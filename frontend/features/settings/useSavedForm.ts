import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/api";
import { deferEffect } from "@/lib/deferEffect";
import { withoutSaved } from "./form";

/** Зөвхөн энэ хүний өөрчилсөн талбарууд үлдэж, бусад нь серверийнхээр харагдана. `problem` — илгээж болохгүй утга. */
export type Changes<Body, Section extends string> = { body: Body; sections: Section[]; problem: string | null };

/**
 * Тохиргооны маягт: уншина, өөрчилсөн талбарыг л хадгална. Хэсэг солиход бичсэн зүйл хэвээр. `load`, `send`, `changesOf` тогтмол
 * функц байна.
 */
export function useSavedForm<Saved, Edits extends object, Body, Section extends string>(load: () => Promise<Saved>, send: (body: Body) => Promise<Saved>, changesOf: (saved: Saved, edits: Partial<Edits>) => Changes<Body, Section>) {
  const [saved, setSaved] = useState<Saved | null>(null);
  const [edits, setEdits] = useState<Partial<Edits>>({});
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const requests = useRef(0);

  const reload = useCallback(async () => {
    const request = ++requests.current;
    setLoadError(null);
    try {
      const data = await load();
      if (request === requests.current) setSaved(data);
    } catch (e) {
      if (request === requests.current) setLoadError(e instanceof ApiError ? e.message : "Ачаалж чадсангүй.");
    }
  }, [load]);
  useEffect(() => deferEffect(() => { void reload(); }), [reload]);

  const changes = saved ? changesOf(saved, edits) : null;
  const dirty = Boolean(changes && changes.sections.length > 0);
  const patch = (next: Partial<Edits>) => {
    setError(null);
    setEdits((prev) => ({ ...prev, ...next }));
  };
  const save = async () => {
    if (!changes || saving) return;
    if (changes.problem) return setError(changes.problem);
    setSaving(true);
    setError(null);
    try {
      const updated = await send(changes.body);
      requests.current++;
      setSaved(updated);
      setEdits((now) => withoutSaved(now, edits));
      return true;
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Хадгалж чадсангүй.");
    } finally {
      setSaving(false);
    }
  };
  const revert = async () => {
    setEdits({});
    setError(null);
    await reload();
  };
  return { saved, edits, changes, dirty, error, loadError, saving, patch, save, revert, reload };
}
