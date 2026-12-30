"use client";

import { useEffect, useRef, useState } from "react";
import { SearchField } from "@/components/admin/SearchField";
import { ProductImage } from "@/components/ProductImage";
import { Button, Empty, ErrorNote, Input, Pressable, Skeleton, Stale } from "@/components/ui";
import { parseWholeQuantity } from "@/lib/adminWorkflow";
import { adminApi, ApiError } from "@/lib/api";
import { dayLabel, money } from "@/lib/format";
import { optionValueMissing } from "@/lib/options";
import { hasStarted, startsText } from "@/lib/starting";
import type { AdminProduct } from "@/types";
import { freeOf, MAX_LINES, MAX_QTY, type RoundRow } from "../lib/orderLines";

const messageOf = (error: unknown, fallback: string) => (error instanceof ApiError ? error.message : fallback);

/** Захиалгад оруулах барааг хайж сонгоно. `verb` — товчны үг. */
export function RoundPicker({ full = false, verb = "Нэмэх", onPick }: { full?: boolean; verb?: string; onPick: (row: RoundRow) => void }) {
  const [query, setQuery] = useState("");
  const [products, setProducts] = useState<AdminProduct[] | null>(null);
  const [page, setPage] = useState({ page: 1, pages: 1 });
  const [loading, setLoading] = useState(true);
  const [moreLoading, setMoreLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  /** Жагсаалт ирсэн цаг: эхлээгүй барааг ялгахад. */
  const [at, setAt] = useState(0);
  const requests = useRef(0);
  const text = query.trim();
  const fetchPage = (next: number) => adminApi.products({ q: text || undefined, page: next > 1 ? next : undefined, pageSize: 100, sort: "name" });
  useEffect(() => {
    const counter = requests;
    const request = ++counter.current;
    const timer = setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const { data, meta } = await adminApi.products({ q: text || undefined, pageSize: 100, sort: "name" });
        if (request !== counter.current) return;
        setProducts(data);
        setAt(Date.now());
        setPage({ page: 1, pages: meta?.pages ?? 1 });
      } catch (e) {
        if (request === counter.current) setError(messageOf(e, "Бараа ачаалж чадсангүй."));
      } finally {
        if (request === counter.current) setLoading(false);
      }
    }, 250);
    return () => { clearTimeout(timer); counter.current++; };
  }, [text, attempt]);
  const more = async () => {
    const request = requests.current;
    setMoreLoading(true);
    setError(null);
    try {
      const { data } = await fetchPage(page.page + 1);
      if (request !== requests.current) return;
      setProducts((rows) => [...(rows ?? []), ...data.filter((row) => !rows?.some((other) => other.id === row.id))]);
      setPage({ ...page, page: page.page + 1 });
    } catch (e) {
      if (request === requests.current) setError(messageOf(e, "Ачаалж чадсангүй."));
    } finally {
      setMoreLoading(false);
    }
  };
  const rows: RoundRow[] = (products ?? []).flatMap((product) => (product.rounds ?? [])
    .filter((round) => !round.deletedAt && round.ownerKind !== "LEASING" && ["ACTIVE", "CLOSED"].includes(round.status))
    .map((round) => ({ product, round })));
  return (
    <>
      <SearchField value={query} onChange={setQuery} maxLength={60} placeholder="Барааны нэр" />
      {error && <div className="mt-3"><ErrorNote onRetry={() => setAttempt(attempt + 1)}>{error}</ErrorNote></div>}
      <Stale busy={loading && products !== null} className="mt-3">
        {products === null ? !error && <div className="flex flex-col gap-3">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[76px]" />)}</div> : rows.length === 0 ? <Empty>Тохирох бараа олдсонгүй.</Empty> : (
          <ul className="m-0 max-h-[60dvh] list-none divide-y divide-line overflow-y-auto border-t border-line p-0 lg:max-h-[640px]">
            {rows.map((row) => {
              const { product, round } = row, waiting = Boolean(round.startAt && at && !hasStarted(round.startAt, at));
              const sold = round.type === "ready" && (freeOf(round) ?? 0) <= 0;
              // Нэг бараа хэд хэдэн гаргалттай бол л дугаараар нь ялгана.
              const no = rows.filter((other) => other.product.id === product.id).length > 1 ? `, ${round.roundNo}-р гаргалт` : "";
              const detail = round.type === "ready" ? `Бэлэн, ${sold ? "дууссан" : `${freeOf(round)} ширхэг үлдсэн`}` : `Урьдчилсан${round.status === "CLOSED" ? ", хаагдсан" : waiting ? `, ${startsText(round.startAt!, at).toLowerCase()}` : round.closeAt ? `, ${dayLabel(round.closeAt)}-нд хаагдана` : ""}`;
              return (
                <li key={round.id} className="flex items-center gap-3.5 py-3">
                  <ProductImage src={product.images[0]} alt="" className="size-14 shrink-0 rounded-[10px]" />
                  <div className="min-w-0 flex-1"><div className="text-[16px] leading-[1.3] font-semibold wrap-break-word">{product.name}</div><div className="tnum text-[14px] leading-[1.45] text-ink-2 lg:text-[15px]">{detail}{no}</div><div className="tnum text-[16px] font-bold">{money(round.sellPrice)}</div></div>
                  <Button size="sm" variant="soft" aria-label={`${product.name} ${verb.toLowerCase()}`} disabled={full || sold || waiting} onClick={() => onPick(row)}>{verb}</Button>
                </li>
              );
            })}
          </ul>
        )}
      </Stale>
      {products !== null && page.page < page.pages && <Button variant="outline" full className="mt-3" loading={moreLoading} onClick={more}>Цааш үзэх</Button>}
      {full && <p className="mt-3 mb-0 text-[15px] text-warn">Нэг захиалгад {MAX_LINES} мөр хүртэл.</p>}
    </>
  );
}

/** Барааны төрөл бүрийн утга. Байхгүй хослолыг тэмдэглэнэ. */
export function OptionSelects({ product, selections, onChange }: { product: AdminProduct; selections: Record<string, string>; onChange: (selections: Record<string, string>) => void }) {
  if (product.options.length === 0) return null;
  return (
    <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
      {product.options.map((option) => (
        <label key={option.name} className="flex flex-col gap-1 text-[14px] text-ink-2">{option.name}
          <select value={selections[option.name] ?? ""} onChange={(event) => onChange({ ...selections, [option.name]: event.target.value })} className="h-11 w-full rounded-[10px] border border-muted bg-bg px-3 text-[16px] text-ink">
            {!option.values.includes(selections[option.name] ?? "") && <option value={selections[option.name] ?? ""}>{selections[option.name] || "Сонгоно уу"}</option>}
            {option.values.map((value) => <option key={value} value={value}>{value}{optionValueMissing(product, selections, option.name, value) ? " (байхгүй)" : ""}</option>)}
          </select>
        </label>
      ))}
    </div>
  );
}

/** Тоо: товчоор эсвэл бичээд. */
export function QtyField({ name, qty, max = MAX_QTY, onChange }: { name: string; qty: number; max?: number; onChange: (qty: number) => void }) {
  const step = "grid size-11 place-items-center text-[22px] font-semibold text-secondary active:bg-primary-soft disabled:text-muted";
  return (
    <div role="group" aria-label={`${name} тоо`} className="inline-flex items-center overflow-hidden rounded-[12px] border border-muted bg-bg">
      <Pressable aria-label="Хасах" disabled={qty <= 1} onClick={() => onChange(qty - 1)} className={step}>−</Pressable>
      <Input className="tnum w-11! rounded-none! border-0! px-0! text-center font-bold" aria-label={`${name} ширхэг`} inputMode="numeric" value={String(qty)} onChange={(value) => { const next = parseWholeQuantity(value, max, false); if (next != null) onChange(next); }} />
      <Pressable aria-label="Нэмэх" disabled={qty >= max} onClick={() => onChange(qty + 1)} className={step}>+</Pressable>
    </div>
  );
}
