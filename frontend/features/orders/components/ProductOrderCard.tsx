"use client";

import { memo, useState } from "react";
import { ChevronDown } from "lucide-react";
import { ProductImage } from "@/components/ProductImage";
import { Button, ErrorNote, Pressable, Skeleton } from "@/components/ui";
import { ApiError } from "@/lib/api";
import { customerNameLabel, dayLabel, money, phoneLabel, rangeLabel } from "@/lib/format";
import { selectionValues } from "@/lib/options";
import type { OrdersByProductRow, RoundOrders } from "@/types";
import { closingText } from "../productOrderView";

const SHOWN = 3;
const chip = "tnum inline-flex max-w-full gap-2.5 rounded-[8px] bg-surface-2 px-3 py-1.5 text-[15px]";

/** Нэг бараа: нийт тоо, өнгө хэмжээ. Хэн авсныг дарахад л татна (`onBuyers`). */
export const ProductOrderCard = memo(function ProductOrderCard({ row, picked, locked, onPick, buyers, onBuyers, onOpen }: { row: OrdersByProductRow; picked: boolean; locked: boolean; onPick: (roundId: string) => void; buyers: RoundOrders | undefined; onBuyers: (roundId: string) => Promise<unknown>; onOpen: (roundId: string) => void }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = async () => {
    setError(null);
    try {
      await onBuyers(row.roundId);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Ачаалж чадсангүй.");
    }
  };
  const toggle = () => {
    setOpen(!open);
    if (!open && !buyers) return load();
  };
  const active = buyers?.orders.filter((buyer) => !buyer.cancelled && buyer.ordered !== false) ?? [];
  return (
    <li className={`rounded-[14px] border bg-bg p-4 lg:px-6 lg:py-5 ${picked ? "border-secondary" : "border-line"}`}>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <div className="flex min-w-0 flex-1 basis-64 items-center gap-3.5">
          <label className="-m-2.5 grid size-11 shrink-0 cursor-pointer place-items-center"><input type="checkbox" aria-label={`${row.name}, ${row.roundNo}-р гаргалт сонгох`} checked={picked} disabled={locked} onChange={() => onPick(row.roundId)} className="size-6 cursor-pointer accent-secondary" /></label>
          <ProductImage src={row.image} alt="" className="size-[68px] shrink-0 rounded-[11px]" />
          <div className="min-w-0">
            <h2 className="m-0 text-[18px] leading-[1.3] font-bold"><Pressable onClick={() => onOpen(row.roundId)} className="min-h-0! text-left font-bold wrap-anywhere hover:underline">{row.name}</Pressable></h2>
            <div className="text-[15px] text-ink-2">{closingText(row, dayLabel)}, {row.roundNo}-р гаргалт, нэгж {money(row.sellPrice)}</div>
            {row.batch && <div className="tnum text-[15px] wrap-anywhere text-ink-2">{[`«${row.batch.name}»`, row.batch.etaFrom && `ирэх ${rangeLabel(row.batch.etaFrom, row.batch.etaTo ?? row.batch.etaFrom)}`, row.arrivedQty > 0 && `${row.arrivedQty} ш ирсэн`].filter(Boolean).join(", ")}</div>}
          </div>
        </div>
        <div className="tnum flex items-baseline gap-6"><span className="text-[30px] leading-none font-extrabold tracking-[-0.02em] text-secondary">{row.qty} ш</span><span className="text-[16px] leading-[1.45]">{row.customerCount} хүн<br /><span className="text-ink-2">{money(row.revenue)}</span></span></div>
        {(row.unpaidQty ?? 0) > 0 && <div className="tnum w-full text-[15px] text-ink-2">Тоонд ороогүй: {row.unpaidQty} ш төлөөгүй, сагсанд байна.</div>}
      </div>
      {row.byVariant.length > 0 && <div className="mt-3.5 flex flex-wrap gap-2">{row.byVariant.map((variant, i) => <span key={i} className={chip}><span className="wrap-anywhere">{selectionValues(variant.selections, variant.size, variant.color) || "Сонголтгүй"}</span><strong>{variant.qty}</strong></span>)}</div>}
      <Pressable aria-expanded={open} onClick={toggle} className="mt-2.5 flex min-h-11 items-center gap-1.5 text-[16px] font-semibold text-secondary">Хэн авсныг харах<ChevronDown className={`size-5 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden /></Pressable>
      {open && (
        <div>
          {row.byKind.length > 0 && <div className="tnum pb-2 text-[15px] text-ink-2">{row.byKind.map((kind) => <div key={kind.kind}>{kind.kind}: {kind.rows.map((value) => `${value.value} ${value.qty} ш`).join(", ")}</div>)}</div>}
          {error ? <ErrorNote onRetry={load}>{error}</ErrorNote> : !buyers ? <Skeleton className="h-[122px]" /> : (
            <>
              <ul className="m-0 list-none p-0">{active.slice(0, SHOWN).map((buyer, i) => <li key={`${buyer.orderId}:${i}`} className="tnum flex justify-between gap-3 border-t border-line py-2 text-[15px] leading-[1.45]"><span className="min-w-0 wrap-anywhere"><strong className="font-semibold">{customerNameLabel(buyer.customer.name)}</strong> <span className="text-ink-2">{phoneLabel(buyer.customer.phone)}</span></span><span className="min-w-0 text-right wrap-anywhere">{[selectionValues(buyer.selections, buyer.size, buyer.color), `${buyer.qty} ш`].filter(Boolean).join(", ")}</span></li>)}</ul>
              <Button size="sm" variant="outline" className="mt-2.5" onClick={() => onOpen(row.roundId)}>{`Бүх ${row.customerCount} хүн`}</Button>
            </>
          )}
        </div>
      )}
    </li>
  );
});
