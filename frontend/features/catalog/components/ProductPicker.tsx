"use client";

import { useEffect, useState } from "react";
import { SearchField } from "@/components/admin/SearchField";
import { ProductImage } from "@/components/ProductImage";
import { ErrorNote, Pressable, Stale } from "@/components/ui";
import { adminApi, ApiError } from "@/lib/api";
import { useWide } from "@/lib/useWide";
import type { AdminProduct } from "@/types";
import { optionCounts } from "../roundDraft";

const SEARCH_WAIT_MS = 250;

/** Гаргах бараагаа нэрээр нь олно. Хайлт солигдож байхад хуучин жагсаалтаас сонгогдохгүй. */
export function ProductPicker({ selectedId, onPick }: { selectedId?: string; onPick: (product: AdminProduct) => void }) {
  const wide = useWide();
  const [search, setSearch] = useState("");
  const [found, setFound] = useState<{ q: string; rows: AdminProduct[] } | null>(null);
  const [failed, setFailed] = useState<{ q: string; text: string } | null>(null);
  const [again, setAgain] = useState(0);
  const q = search.trim();
  const fresh = found?.q === q;
  const error = failed?.q === q ? failed.text : null;

  useEffect(() => {
    let live = true;
    const timer = setTimeout(() => {
      setFailed(null);
      adminApi.products({ q: q || undefined, page: 1, pageSize: 30, sort: "name" })
        .then((list) => { if (live) setFound({ q, rows: list.data }); })
        .catch((e) => { if (live) setFailed({ q, text: e instanceof ApiError ? e.message : "Бараа ачаалж чадсангүй." }); });
    }, q ? SEARCH_WAIT_MS : 0);
    return () => { live = false; clearTimeout(timer); };
  }, [q, again]);

  return (
    <div>
      <SearchField value={search} onChange={setSearch} placeholder="Барааны нэр" autoFocus={wide} onKeyDown={(event) => {
        if (event.key !== "Enter" || !fresh || !found.rows[0]) return;
        event.preventDefault();
        onPick(found.rows[0]);
      }} />
      {error && <div className="mt-3"><ErrorNote onRetry={() => setAgain((n) => n + 1)}>{error}</ErrorNote></div>}
      {!error && <Stale busy={found !== null && !fresh} className="mt-3">
        {!found ? <p className="m-0 py-3 text-[15px] text-ink-2">Ачаалж байна…</p>
          : found.rows.length === 0 ? <p className="m-0 py-3 text-[15px] text-ink-2">{found.q ? `«${found.q}» нэртэй бараа олдсонгүй.` : "Бараа алга. Эхлээд «Бараа» хэсэгт бараагаа нэмнэ үү."}</p>
          : <ul className="m-0 max-h-[320px] list-none divide-y divide-line overflow-y-auto rounded-[12px] border border-line p-0">
              {found.rows.map((row) => (
                <li key={row.id}>
                  <Pressable disabled={!fresh} onClick={() => onPick(row)} className={`flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-surface active:bg-primary-soft ${row.id === selectedId ? "bg-primary-soft" : ""}`}>
                    <ProductImage src={row.images[0]} alt="" className="size-11 shrink-0 rounded-[9px]" />
                    <span className="min-w-0"><span className="block text-[16px] font-semibold wrap-anywhere">{row.name}</span><span className="block text-[15px] text-ink-2 wrap-anywhere">{row.category?.name && `${row.category.name}, `}{optionCounts(row.options).toLowerCase()}</span></span>
                  </Pressable>
                </li>
              ))}
            </ul>}
      </Stale>}
    </div>
  );
}
