"use client";

import { useState } from "react";
import { Button, Input } from "@/components/ui";
import { parseWholeQuantity } from "@/lib/adminWorkflow";
import type { ProductOption } from "@/types";
import type { StockRow } from "../roundDraft";
import { ComboInputs, Missing } from "./ComboInputs";

/** Бэлэн барааны үлдэгдэл: хослол бүрд нэг тоо. Дэлгүүр, лизинг хоёр хамт хэрэглэнэ. */
export function SkuStockEditor({ options, rows, onChange }: { options: ProductOption[]; rows: StockRow[]; onChange: (rows: StockRow[]) => void }) {
  const [fill, setFill] = useState("");
  if (rows.length === 0) return null;
  /** Байхгүй хослолд тоо бичихгүй. Өмнө нь үлдэгдэлтэй байсан бол засах боломжтой хэвээр. */
  const gone = (key: string) => { const row = rows.find((entry) => entry.key === key); return Boolean(row?.off && !Number(row.stock)); };
  return (
    <div className="flex flex-col gap-4">
      {rows.length > 1 && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex min-w-0 flex-col gap-1.5"><span className="text-[15px] text-ink-2">Бүгдэд ижил тоо</span><Input value={fill} onChange={setFill} inputMode="numeric" aria-label="Бүх сонголтын үлдэгдэл" placeholder="0" className="w-28!" /></label>
          <Button variant="outline" className="min-h-[52px]!" disabled={parseWholeQuantity(fill) === null} onClick={() => onChange(rows.map((row) => (row.off ? row : { ...row, stock: fill.trim() })))}>Бүгдэд бөглөх</Button>
        </div>
      )}
      <ComboInputs options={options} rows={rows} render={(row) => gone(row.key) ? <Missing /> : (
        <Input value={rows.find((entry) => entry.key === row.key)?.stock ?? ""} onChange={(stock) => onChange(rows.map((entry) => (entry.key === row.key ? { ...entry, stock } : entry)))} inputMode="numeric" placeholder="0" className="tnum text-[18px]! font-bold" />
      )} />
    </div>
  );
}
