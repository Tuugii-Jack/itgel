"use client";

import type { ReactNode } from "react";
import { ProductImage } from "@/components/ProductImage";
import { Pressable, Skeleton } from "@/components/ui";

/** Бараа, гаргалтын жагсаалтын нийтлэг хэсэг: компьютерт хүснэгтийн мөр, утсанд карт. */

export function GoodsName({ image, name, sub, onOpen, disabled, card }: { image?: string; name: string; sub?: ReactNode; onOpen?: () => void; disabled?: boolean; card?: boolean }) {
  const text = <span className={`block leading-[1.3] font-bold wrap-anywhere ${card ? "text-[17px]" : "text-[16px]"}`}>{name}</span>;
  return (
    <div className={`grid items-center gap-3 ${card ? "grid-cols-[56px_minmax(0,1fr)]" : "grid-cols-[52px_minmax(0,1fr)]"}`}>
      <ProductImage src={image} alt="" className={`rounded-[9px] ${card ? "size-14" : "size-[52px]"}`} />
      <div className="min-w-0">
        {onOpen ? <Pressable disabled={disabled} onClick={onOpen} className="block min-h-0! w-full text-left text-ink before:absolute before:inset-x-0 before:top-1/2 before:h-11 before:-translate-y-1/2 hover:underline">{text}</Pressable> : text}
        {sub && <div className="mt-0.5 text-[15px] leading-[1.4] text-ink-2 wrap-anywhere">{sub}</div>}
      </div>
    </div>
  );
}

export const CELL = "border-t border-line px-3 py-3 align-middle first:pl-5 last:pr-5";
export const HEAD = "border-t border-line bg-surface px-3 py-3 text-left text-[14px] font-semibold text-ink-2 first:pl-5 last:pr-5";

/** Утасны карт: дээр нь бараа, дунд нь мөрүүд, доор нь үнэ ба товчнууд. `extra` — ховор үйлдэл: үнийн хажууд, гол товчнууд нь доод мөрөнд. */
export function GoodsCard({ head, badges, rows, price, extra, actions, children, selected }: { head: ReactNode; badges?: ReactNode; rows: [string, ReactNode][]; price?: ReactNode; extra?: ReactNode; actions: ReactNode; children?: ReactNode; selected?: boolean }) {
  return (
    <li className={`flex min-w-0 flex-col rounded-[14px] border bg-bg ${selected ? "border-secondary" : "border-line"}`}>
      <div className="flex-1 p-3.5">
        {head}
        {badges && <div className="mt-2 flex flex-wrap items-center gap-2">{badges}</div>}
        <dl className="mt-2.5 mb-0 flex flex-col gap-[5px] text-[15px]">
          {rows.map(([label, value]) => <div key={label} className="flex justify-between gap-3"><dt className="shrink-0 text-ink-2">{label}</dt><dd className="tnum m-0 min-w-0 text-right font-semibold wrap-anywhere">{value}</dd></div>)}
        </dl>
      </div>
      <div className="flex min-h-12 flex-wrap items-center gap-2 border-t border-line px-3.5 py-2">
        <div className="tnum min-w-0 text-[18px] font-bold">{price}</div>
        {extra && <div className="ml-auto">{extra}</div>}
        <div className={`flex flex-wrap gap-2 ${extra ? "w-full *:flex-1" : "ml-auto justify-end"}`}>{actions}</div>
      </div>
      {children && <div className="border-t border-line p-3.5">{children}</div>}
    </li>
  );
}

export function GoodsSkeleton() {
  return <div aria-hidden className="grid grid-cols-1 gap-2.5 md:grid-cols-2 lg:border-t lg:border-line lg:p-5 min-[1200px]:block min-[1200px]:p-0">{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-[242px] rounded-[14px] min-[1200px]:mx-5 min-[1200px]:my-3 min-[1200px]:h-[52px]" />)}</div>;
}
