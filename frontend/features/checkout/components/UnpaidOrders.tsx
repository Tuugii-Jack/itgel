"use client";

import { useState } from "react";
import { OrderThumb } from "@/components/shop/OrderThumb";
import { Confirm, IconButton, Stepper } from "@/components/ui";
import { ClockIcon, TrashIcon } from "@/components/ui/icons";
import { money } from "@/lib/format";
import { selectionValues } from "@/lib/options";
import { goodsLabel } from "@/lib/orderName";
import type { CartOrder } from "@/types";

/**
 * Захиалга үүссэн, төлөгдөөгүй бараа. Аль ч төхөөрөмжөөс, админ шивсэн ч энд гарна. Өөрийн үүсгэснийг мөр мөрөөр нь хасаж, тоог нь солино:
 * захиалга цуцлагдаж, үлдсэн нь энгийн мөр болно. Админы шивснийг бүхэлд нь л хасна.
 */
export function UnpaidOrders({ orders, busy, changing, onChange, onRemove }: {
  orders: CartOrder[];
  busy: boolean;
  /** Өөрчилж байгаа захиалга. */
  changing: string | null;
  onChange: (order: CartOrder, itemId: string, qty: number) => unknown;
  onRemove: (order: CartOrder) => Promise<void>;
}) {
  const [asking, setAsking] = useState<string | null>(null);
  return (
    <section aria-label="Төлөөгүй бараа" className="border-t-8 border-surface-2 px-4 py-5 first:border-t-0 lg:border-t lg:border-line lg:px-0 lg:py-7 lg:first:pt-0">
      <div className="flex items-start gap-2.5 text-warn">
        <ClockIcon />
        <div>
          <h2 className="m-0 text-[17px] leading-[1.25] font-bold">Төлбөр төлөгдөөгүй байна</h2>
          <p className="mt-0.5 mb-0 text-[15px] leading-[1.45] text-ink-2">Төлмөгц энэ бараа «Миний захиалга» руу орно.</p>
        </div>
      </div>
      <ul className="m-0 mt-3.5 flex list-none flex-col gap-3 p-0">
        {orders.map((order) => {
          const name = goodsLabel(order);
          return (
            <li key={order.code} aria-busy={changing === order.code || undefined} className={`rounded-[16px] border border-line px-3.5 lg:px-5 ${changing === order.code ? "opacity-60" : ""}`}>
              {order.items.map((item, i) => (
                <fieldset key={item.id} disabled={busy} className="relative m-0 flex min-w-0 items-start gap-3.5 border-0 border-t border-solid border-line p-0 py-3.5 first:border-t-0">
                  <OrderThumb src={item.image} />
                  <div className={`min-w-0 flex-1 ${order.editable || (i === 0 && order.removable) ? "pr-9" : ""}`}>
                    <div className="text-[16px] leading-[1.3] font-semibold wrap-break-word lg:text-[18px]">{item.name}</div>
                    <div className="tnum mt-0.5 text-[15px] text-ink-2">{[selectionValues(item.selections, item.size, item.color), !order.editable && `${item.qty} ширхэг`].filter(Boolean).join(", ")}</div>
                    <div className={order.editable ? "mt-2 -mr-9 flex flex-wrap items-center justify-between gap-2" : "mt-1"}>
                      {order.editable && <Stepper compact qty={item.qty} max={Math.min(50, Math.max(item.qty, item.stock ?? 50))} onChange={(qty) => onChange(order, item.id, qty)} label={`${item.name}, тоо ширхэг`} />}
                      <span className="tnum text-[17px] font-bold">{money(item.total)}</span>
                    </div>
                  </div>
                  {order.editable && <IconButton label={`${item.name} хасах`} onClick={() => onChange(order, item.id, 0)} className="absolute! top-1.5 -right-2.5"><TrashIcon /></IconButton>}
                  {i === 0 && order.removable && !order.editable && <IconButton label={`${name} хасах`} disabled={busy} onClick={() => setAsking(order.code)} className="absolute! top-1.5 -right-2.5"><TrashIcon /></IconButton>}
                </fieldset>
              ))}
              {order.paidAmount > 0 && (
                <div className="tnum border-t border-line py-3 text-[15px]">Орсон <strong>{money(order.paidAmount)}</strong>, үлдсэн <strong>{money(order.dueAmount)}</strong></div>
              )}
              {order.isLeasing && !order.blocked && <div className="tnum border-t border-line py-3 text-[15px]">Лизинг. Одоо шимтгэл <strong>{money(order.payAmount)}</strong></div>}
              {order.blocked && <div role="status" className="mb-3.5 rounded-[12px] bg-danger-bg px-3.5 py-2.5 text-[15px] leading-[1.4] font-medium text-danger">{order.blocked}</div>}
              {asking === order.code && (
                <div className="pb-3.5">
                  <Confirm question={order.items.length > 1 ? `Энэ ${order.items.length} барааг хамт хасах уу?` : "Энэ барааг хасах уу?"} yes="Тийм, хасах" busyText="Хасаж байна…" danger onNo={() => setAsking(null)} onYes={async () => { await onRemove(order); setAsking(null); }}>
                    {order.items.length > 1 ? "Нэг дор захиалсан тул хамт хасагдана. Захиалга цуцлагдана." : "Захиалга цуцлагдана."}
                  </Confirm>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
