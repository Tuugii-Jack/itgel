"use client";

import { useState } from "react";
import { OrderThumb } from "@/components/shop/OrderThumb";
import { Confirm, IconButton } from "@/components/ui";
import { ClockIcon, TrashIcon } from "@/components/ui/icons";
import { money } from "@/lib/format";
import { selectionValues } from "@/lib/options";
import { goodsLabel } from "@/lib/orderName";
import type { CartOrder } from "@/types";

/** Захиалга үүссэн, төлөгдөөгүй бараа. Аль ч төхөөрөмжөөс, админ шивсэн ч энд гарна. Нэг худалдан авалт нэг хайрцагт, хамт хасагдана. */
export function UnpaidOrders({ orders, busy, onRemove }: { orders: CartOrder[]; busy: boolean; onRemove: (order: CartOrder) => Promise<void> }) {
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
            <li key={order.code} className="rounded-[16px] border border-line px-3.5 lg:px-5">
              {order.items.map((item, i) => (
                <div key={item.id} className="relative flex items-start gap-3.5 border-t border-line py-3.5 first:border-t-0">
                  <OrderThumb src={item.image} />
                  <div className={`min-w-0 flex-1 ${i === 0 && order.removable ? "pr-9" : ""}`}>
                    <div className="text-[16px] leading-[1.3] font-semibold wrap-break-word lg:text-[18px]">{item.name}</div>
                    <div className="tnum mt-0.5 text-[15px] text-ink-2">{[selectionValues(item.selections, item.size, item.color), `${item.qty} ширхэг`].filter(Boolean).join(", ")}</div>
                    <div className="tnum mt-1 text-[17px] font-bold">{money(item.total)}</div>
                  </div>
                  {i === 0 && order.removable && <IconButton label={`${name} хасах`} disabled={busy} onClick={() => setAsking(order.code)} className="absolute! top-1.5 -right-2.5"><TrashIcon /></IconButton>}
                </div>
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
