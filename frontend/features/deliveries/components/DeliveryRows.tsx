"use client";

import { ProductImage } from "@/components/ProductImage";
import { customerNameLabel, phoneLabel } from "@/lib/format";
import { formatPlaceLine } from "@/lib/locations";
import { selectionValues } from "@/lib/options";
import type { AdminDelivery } from "@/types";

/** Түүхийн нэг өдрийн хүргэлтүүд. Юу ч өөрчлөхгүй. */
export function DeliveryRows({ rows }: { rows: AdminDelivery[] }) {
  return (
    <ul className="m-0 flex list-none flex-col gap-3 p-0 lg:gap-0">
      {rows.map((row) => {
        const done = row.status === "DELIVERED";
        return (
          <li key={row.id} className="grid gap-x-4 gap-y-2 rounded-[14px] border border-line bg-bg p-3.5 text-[15px] leading-[1.45] lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1.4fr)_minmax(0,1.3fr)_minmax(0,0.9fr)] lg:rounded-none lg:border-0 lg:border-t lg:px-5">
            <div className="tnum min-w-0"><strong className="block text-[17px] leading-tight wrap-anywhere">{customerNameLabel(row.order.customer.name)}</strong><span className="text-ink-2">{phoneLabel(row.order.customer.phone)}, {row.order.code}</span></div>
            <div className="min-w-0 wrap-anywhere"><strong className="block">{formatPlaceLine(row.district, row.khoroo)}</strong>{row.addressText}{row.order.note && <span className="mt-1 block font-semibold text-warn">{row.order.note}</span>}</div>
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
              {(row.order.items ?? []).map((item, i) => <li key={i} className="flex items-center gap-2.5"><ProductImage src={item.image} alt="" sizes="44px" className="size-11 shrink-0 rounded-[8px]" /><span className="tnum min-w-0 wrap-anywhere">{[item.name, selectionValues(item.selections, item.size, item.color)].filter(Boolean).join(" ")}, {item.qty} ш</span></li>)}
            </ul>
            <div className="wrap-anywhere"><span className={`block font-semibold ${done ? "text-ok" : "text-ink-2"}`}>{done ? "Хүргэсэн" : "Хүргээгүй"}</span>{row.courierName ?? "Хуваарилаагүй"}</div>
          </li>
        );
      })}
    </ul>
  );
}
