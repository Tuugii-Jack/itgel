"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Bell, Plus } from "lucide-react";
import { PageHead } from "@/components/admin/shared";
import { Button, Confirm, Empty, ErrorNote, Field, Input, Skeleton, Stale } from "@/components/ui";
import { adminApi, ApiError } from "@/lib/api";
import { deferEffect } from "@/lib/deferEffect";
import { useToast } from "@/lib/toast";
import type { AdminCategory } from "@/types";
import { REPLY_LOST, replyLost } from "../createOnce";

/** Серверийн хязгаар. */
const NAME_MAX = 60;
const message = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

export function CategoriesPage() {
  const toast = useToast();
  const [rows, setRows] = useState<AdminCategory[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requests = useRef(0);

  const load = useCallback(async (): Promise<AdminCategory[] | null> => {
    const request = ++requests.current;
    setLoading(true);
    setError(null);
    try {
      const data = await adminApi.categories();
      if (request !== requests.current) return null;
      setRows(data);
      return data;
    } catch (e) {
      if (request === requests.current) setError(message(e, "Ачаалж чадсангүй."));
      return null;
    } finally {
      if (request === requests.current) setLoading(false);
    }
  }, []);
  useEffect(() => deferEffect(() => { void load(); }), [load]);

  return (
    <div>
      <PageHead title="Ангилал" back={{ label: "Цэс", href: "/workspace/shop/menu", phone: true }} />
      <NewCategory rows={rows} load={load} />
      {error && <div className="mb-3.5"><ErrorNote onRetry={load}>{error}</ErrorNote></div>}
      <Stale busy={rows !== null && loading && !error}>
        {rows === null ? !error && <Skeleton className="h-[420px] rounded-[14px]" />
          : rows.length === 0 ? <Empty>Ангилал алга. Дээрээс нэмнэ үү.</Empty>
          : (
            <section className="overflow-clip rounded-[14px] border border-line bg-bg">
              <h2 className="tnum m-0 px-3.5 py-[18px] text-[18px] leading-[1.3] font-bold text-secondary lg:px-5">{rows.length} ангилал</h2>
              <ul className="m-0 list-none p-0">{rows.map((row) => <CategoryRow key={row.id} row={row} toastDone={toast.success} load={load} />)}</ul>
            </section>
          )}
      </Stale>
      <div className="mt-3.5 flex items-start gap-3 rounded-[14px] border border-primary-muted bg-primary-soft px-4 py-3.5 text-[16px] leading-[1.45] text-secondary lg:mt-5 lg:px-5">
        <Bell className="mt-0.5 size-5 shrink-0" aria-hidden />
        <div><p className="m-0">Бараатай ангиллыг устгаж болохгүй. Эхлээд бараагаа өөр ангилалд шилжүүлнэ.</p><p className="mt-1 mb-0 text-[15px]">Нуусан ангилал дэлгүүрийн шүүлтүүрт харагдахгүй. Бараа нь хэвээр зарагдана.</p></div>
      </div>
    </div>
  );
}

function NewCategory({ rows, load }: { rows: AdminCategory[] | null; load: () => Promise<AdminCategory[] | null> }) {
  const toast = useToast();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const locked = useRef(false);
  /** Хариу нь ирээгүй оролдлогын нэр: дахин илгээхээс өмнө үүссэн эсэхийг жагсаалтаас шалгана. */
  const lost = useRef<string | null>(null);
  const text = name.trim();

  const create = async () => {
    if (locked.current || !text || !rows) return;
    locked.current = true;
    setSaving(true);
    setError(null);
    try {
      const known = new Set(rows.map((row) => row.id));
      const list = lost.current === text ? await adminApi.categories() : null;
      if (!list?.some((row) => row.name === text && !known.has(row.id))) await adminApi.createCategory({ name: text, sortOrder: rows.length });
      lost.current = null;
      setName("");
      toast.success("Ангилал нэмэгдлээ.");
      await load();
    } catch (e) {
      if (replyLost(e)) lost.current = text;
      setError(replyLost(e) ? REPLY_LOST : message(e, "Нэмж чадсангүй."));
    } finally {
      locked.current = false;
      setSaving(false);
    }
  };

  return (
    <section className="mb-3.5 rounded-[14px] border border-line bg-bg p-4 lg:mb-5 lg:px-6 lg:pt-5 lg:pb-[22px]">
      <div className="flex flex-wrap items-end gap-2.5">
        <div className="min-w-0 flex-1 basis-60"><Field label="Шинэ ангилал"><Input value={name} onChange={(value) => { setName(value); setError(null); }} placeholder="Ангиллын нэр" maxLength={NAME_MAX} autoComplete="off" enterKeyHint="done" onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing) void create(); }} /></Field></div>
        <Button size="sm" className="min-h-[52px]!" loading={saving} busyText="Нэмж байна…" disabled={!text || !rows} onClick={create}><Plus className="size-5" aria-hidden />Нэмэх</Button>
      </div>
      {error && <div className="mt-3"><ErrorNote>{error}</ErrorNote></div>}
    </section>
  );
}

function CategoryRow({ row, toastDone, load }: { row: AdminCategory; toastDone: (message: string) => void; load: () => Promise<AdminCategory[] | null> }) {
  const [name, setName] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const locked = useRef(false);

  /** Нэг мөрөнд нэг л үйлдэл явна. */
  const run = async (work: () => Promise<unknown>, done: string, failed: string) => {
    if (locked.current) return;
    locked.current = true;
    setSaving(true);
    setError(null);
    try {
      await work();
      setName(null);
      setAsking(false);
      toastDone(done);
      await load();
    } catch (e) {
      setError(message(e, failed));
    } finally {
      locked.current = false;
      setSaving(false);
    }
  };
  const rename = () => {
    const next = name?.trim();
    if (!next) return;
    if (next === row.name) return setName(null);
    return run(() => adminApi.updateCategory(row.id, { name: next }), "Нэр хадгалагдлаа.", "Хадгалж чадсангүй.");
  };

  return (
    <li className="border-t border-line px-3.5 py-3 lg:px-5">
      {name !== null ? (
        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-0 flex-1 basis-56"><Input value={name} onChange={setName} aria-label={`${row.name}: шинэ нэр`} maxLength={NAME_MAX} autoFocus autoComplete="off" enterKeyHint="done" onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing) void rename(); if (event.key === "Escape") setName(null); }} /></div>
          <Button size="sm" loading={saving} busyText="Хадгалж байна…" disabled={!name.trim()} onClick={rename}>Хадгалах</Button>
          <Button size="sm" variant="ghost" disabled={saving} onClick={() => { setName(null); setError(null); }}>Болих</Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="min-w-0 flex-1 basis-52">
            <div className="text-[17px] leading-[1.35] font-semibold wrap-anywhere">{row.name}</div>
            <div className="tnum text-[15px] text-ink-2">{row.productCount > 0 ? `${row.productCount} бараа` : "Бараагүй"}{!row.isActive && ", дэлгүүрт харагдахгүй"}</div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Button size="sm" variant="outline" disabled={saving} aria-label={`${row.name}: нэр засах`} onClick={() => { setName(row.name); setAsking(false); setError(null); }}>Нэр засах</Button>
            <Button size="sm" variant="ghost" disabled={saving} aria-label={`${row.name}: ${row.isActive ? "нуух" : "харуулах"}`} busyText="Хадгалж байна…" onClick={() => run(() => adminApi.updateCategory(row.id, { isActive: !row.isActive }), row.isActive ? "Ангиллыг нуулаа." : "Ангилал дэлгүүрт харагдана.", "Хадгалж чадсангүй.")}>{row.isActive ? "Нуух" : "Харуулах"}</Button>
            {row.productCount === 0 && <Button size="sm" variant="danger" disabled={saving} aria-label={`${row.name}: устгах`} aria-expanded={asking} onClick={() => { setAsking(!asking); setError(null); }}>Устгах</Button>}
          </div>
        </div>
      )}
      {asking && <div className="mt-3"><Confirm question={`«${row.name}» ангиллыг устгах уу?`} yes="Тийм, устгах" danger busyText="Устгаж байна…" onNo={() => setAsking(false)} onYes={() => run(() => adminApi.deleteCategory(row.id), "Ангилал устлаа.", "Устгаж чадсангүй.")}>Дотор нь бараа алга.</Confirm></div>}
      {error && <div className="mt-3"><ErrorNote>{error}</ErrorNote></div>}
    </li>
  );
}
