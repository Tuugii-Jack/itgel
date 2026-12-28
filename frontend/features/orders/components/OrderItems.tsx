"use client";

import { useState } from "react";
import { Pencil } from "lucide-react";
import { Panel } from "@/components/admin/shared";
import { ProductImage } from "@/components/ProductImage";
import { Button, LinkButton } from "@/components/ui";
import { money } from "@/lib/format";
import { selectionValues } from "@/lib/options";
import type { AdminOrderDetail } from "@/types";
import { CancelItem } from "./CancelItem";

export function OrderItems({ order, canCancelItems, busy, failure, onCancel, onEdit, swaps, onSwap }: {
  order: AdminOrderDetail;
  canCancelItems: boolean;
  busy: boolean;
  failure: { key: string; message: string } | null;
  onCancel: (itemId: string, reason: string | undefined, refund: boolean) => Promise<boolean>;
  /** Засаж болох захиалгад л ирнэ. */
  onEdit?: () => void;
  /** ADMIN-д л ирнэ: мөр бүрийг сольж болох эсэх. */
  swaps?: Record<string, string | null>;
  onSwap?: (itemId: string) => void;
}) {
  const [openItgel, setOpenItgel] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<string | null>(null);
  const live = order.items.filter((item) => !item.cancelled);
  return (
    <Panel title="Бараа" aside={`${live.reduce((sum, item) => sum + item.qty, 0)} ширхэг`}>
      <ul className="m-0 list-none divide-y divide-line p-0">
        {order.items.map((item) => {
          const picks = selectionValues(item.selections, item.size, item.color);
          const arrived = item.arrivedQty ?? (item.arrivedAt ? item.qty : 0);
          const handed = item.handedOverQty ?? (item.handedOverAt ? item.qty : 0);
          const cancellable = !item.cancelled && !item.handedOverAt && canCancelItems && order.status !== "HANDED_OVER" && order.status !== "CANCELLED";
          return (
            <li key={item.id} className="flex flex-col gap-3 px-4 py-3.5 lg:px-6">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <ProductImage src={item.image} alt="" className={`size-[72px] shrink-0 rounded-[12px] ${item.cancelled ? "opacity-50" : ""}`} />
                <div className="min-w-0 flex-1 basis-44">
                  <div className={`text-[16px] leading-[1.35] font-semibold wrap-break-word lg:text-[17px] ${item.cancelled ? "text-ink-2 line-through" : ""}`}>{item.name}</div>
                  <div className="tnum mt-0.5 text-[15px] text-ink-2">{[picks, `${item.qty} ширхэг`, item.qty > 1 ? `нэг нь ${money(item.unitPrice)}` : null].filter(Boolean).join(", ")}</div>
                  {!item.cancelled && (arrived > 0 || handed > 0) && <div className="tnum mt-0.5 text-[15px] font-semibold text-ok">Ирсэн {arrived} / {item.qty}{handed > 0 ? `, олгосон ${handed} / ${item.qty}` : ""}</div>}
                  {item.cancelled && <div className="mt-0.5 text-[15px] text-danger">{item.transferredAt ? "Бэлэн бараанд шилжүүлсэн" : "Цуцлагдсан"}{item.cancelReason ? `: ${item.cancelReason}` : ""}</div>}
                </div>
                <div className="flex flex-wrap items-center gap-2 max-sm:w-full max-sm:justify-between">
                  <span className={`tnum text-[17px] font-bold ${item.cancelled ? "text-ink-2 line-through" : ""}`}>{money(item.total)}</span>
                  {swaps && onSwap && !item.cancelled && !swaps[item.id] && <Button size="sm" variant="soft" aria-label={`${item.name} солих`} disabled={busy} onClick={() => onSwap(item.id)}>Солих</Button>}
                  {cancellable && <Button size="sm" variant="ghost" aria-label={`${item.name} цуцлах`} disabled={busy || cancelling === item.id} onClick={() => setCancelling(item.id)}>Цуцлах</Button>}
                </div>
              </div>
              {swaps?.[item.id] && !item.cancelled && <div className="text-[15px] text-ink-2">Солихгүй: {swaps[item.id]}</div>}
              {item.itgel && (
                <div className="text-[15px] text-ink-2">
                  <LinkButton aria-expanded={openItgel === item.id} onClick={() => setOpenItgel(openItgel === item.id ? null : item.id)}>Итгэлд: {item.itgel.statusLabel}</LinkButton>
                  {openItgel === item.id && <div className="tnum mt-1">{money(item.itgel.amount)}, төлсөн {money(item.itgel.paidAmount)}, үлдэгдэл {money(item.itgel.remainingAmount)}, {item.itgel.confirmedAt.slice(0, 10)}</div>}
                </div>
              )}
              {cancellable && cancelling === item.id && <CancelItem name={item.name} error={failure?.key === `item:${item.id}` ? failure.message : undefined} onClose={() => setCancelling(null)} onCancel={(reason, refund) => onCancel(item.id, reason, refund)} />}
            </li>
          );
        })}
      </ul>
      {onEdit && <div className="border-t border-line px-4 py-3.5 lg:px-6"><Button variant="outline" className="max-sm:w-full" disabled={busy} onClick={onEdit}><Pencil className="size-[18px]" aria-hidden />Захиалга засах</Button></div>}
    </Panel>
  );
}
