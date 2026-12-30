"use client";

import { useEffect, useState } from "react";
import { Button, ErrorNote, LinkButton, Pressable, Skeleton } from "@/components/ui";
import { ApiError } from "@/lib/api";
import { deferEffect } from "@/lib/deferEffect";
import { customerNameLabel, phoneLabel } from "@/lib/format";
import { selectionValues } from "@/lib/options";
import type { OrdersByProductRow, RoundOrders } from "@/types";

const SHOWN = 50;

/** «N хүн» дарахад мөрийн доор: нэр, утас, сонголт, ширхэг, төлөв. Дарахад захиалга нь нээгдэнэ. Нээсэн үед л татна. */
export function BuyersBelow({ row, buyers, visible, onLoad, onOrder, onAll }: {
  row: OrdersByProductRow; buyers: RoundOrders | undefined; visible: boolean; onLoad: (roundId: string) => Promise<unknown>; onOrder: (orderId: string) => void;
  /** Төлөөгүй, цуцалсан, хайлттай бүтэн хуудас. */
  onAll: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [every, setEvery] = useState(false);
  const { roundId } = row, wanted = visible && !buyers;
  const load = () => onLoad(roundId).then(() => setError(null), (e: unknown) => setError(e instanceof ApiError ? e.message : "Ачаалж чадсангүй."));
  useEffect(() => {
    if (!wanted) return;
    return deferEffect(() => { onLoad(roundId).then(() => setError(null), (e: unknown) => setError(e instanceof ApiError ? e.message : "Ачаалж чадсангүй.")); });
  }, [wanted, roundId, onLoad]);
  // Тоонд ордог мөрүүд: төлөөгүй сагс, цуцалсан нь бүтэн хуудсанд.
  const active = buyers?.orders.filter((buyer) => !buyer.cancelled && buyer.ordered !== false) ?? [], shown = every ? active : active.slice(0, SHOWN);
  return (
    <section aria-label={`${row.name}: захиалсан хүмүүс`} className="rounded-[10px] bg-surface px-3 py-1.5">
      {row.byKind.length > 1 && <div className="tnum border-b border-line py-2 text-[15px] text-ink-2">{row.byKind.map((kind) => <div key={kind.kind}>{kind.kind}: {kind.rows.map((value) => `${value.value} ${value.qty} ш`).join(", ")}</div>)}</div>}
      {error ? <div className="py-1.5"><ErrorNote onRetry={load}>{error}</ErrorNote></div> : !buyers ? <Skeleton className="my-1.5 h-[122px]" /> : (
        <>
          <ul className="m-0 list-none p-0">
            {shown.map((buyer, i) => {
              const choice = selectionValues(buyer.selections, buyer.size, buyer.color);
              return (
                <li key={`${buyer.orderId}:${i}`} className="border-t border-line first:border-t-0">
                  <Pressable onClick={() => onOrder(buyer.orderId)} className="tnum grid min-h-12 w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 py-2 text-left text-[16px] leading-[1.35] md:grid-cols-[minmax(0,1.4fr)_minmax(0,1.4fr)_64px_minmax(0,1fr)]">
                    <span className="min-w-0 wrap-anywhere"><span className="font-semibold">{customerNameLabel(buyer.customer.name)}</span> <span className="whitespace-nowrap text-ink-2">{phoneLabel(buyer.customer.phone)}</span></span>
                    <span className="min-w-0 text-[15px] wrap-anywhere text-ink-2 max-md:order-3">{choice || "Сонголтгүй"}</span>
                    <strong className="text-right md:text-left">{buyer.qty} ш</strong>
                    <span className="min-w-0 text-right text-[15px] font-semibold wrap-anywhere text-secondary max-md:order-4 md:text-left">{buyer.statusLabel}</span>
                  </Pressable>
                </li>
              );
            })}
          </ul>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 py-1">
            {shown.length < active.length && <Button size="sm" variant="outline" onClick={() => setEvery(true)}>{`Бүгдийг харах, ${active.length}`}</Button>}
            <LinkButton onClick={onAll}>Төлбөр, цуцалсныг харах</LinkButton>
          </div>
        </>
      )}
    </section>
  );
}
