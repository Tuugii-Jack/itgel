"use client";

import Link from "next/link";
import { memo, useState } from "react";
import { ChevronDown } from "lucide-react";
import { PRODUCT_STATUS_LABEL } from "@/components/admin/shared";
import { VisibleCheck } from "@/components/admin/VisibleCheck";
import { ProductImage } from "@/components/ProductImage";
import { Button, buttonClass, ErrorNote, LinkPending, Pressable } from "@/components/ui";
import { adminApi, ApiError } from "@/lib/api";
import { closingLabel } from "@/lib/closing";
import { arrivalLabel } from "@/lib/format";
import { priceLabel } from "@/lib/options";
import { useToast } from "@/lib/toast";
import { useClosing } from "@/lib/useClosing";
import { useStartsText, useWaiting } from "@/lib/useStarting";
import type { AdminRound } from "@/types";
import { isExpired, isLive, type ShelfItem } from "../shelf";

export type ShelfAction = "buyers" | "round" | "product";

/** Хэрэглэгчийн хардаг карт, доор нь харуулах чагт. Бусад үйлдэл «Засах, харах» дотор. */
export const ShelfCard = memo(function ShelfCard({ round, product, onChanged, onOpen }: ShelfItem & { onChanged: (productId: string, round: AdminRound) => void; onOpen: (action: ShelfAction, item: ShelfItem) => void }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const preorder = round.type === "order";
  const left = useClosing(round.closeAt, closingLabel, "");
  const expired = isExpired(round);
  const waiting = useWaiting(round.startAt), starts = useStartsText(round.startAt ?? "");
  const soldOut = round.status === "SOLD_OUT" || (!preorder && round.stock <= 0);
  const [tag, tone] = expired && round.status !== "SOLD_OUT" ? ["Хаагдсан", "bg-surface-2 text-ink-2"] : soldOut ? ["Дууссан", "bg-danger-bg text-danger"] : waiting ? [starts, "bg-secondary text-white"] : [preorder ? left : `${round.stock} ширхэг`, "bg-warn-bg text-warn"];
  const visible = round.status === "ACTIVE";
  const toggle = async () => {
    setError(null);
    const status = visible ? "HIDDEN" : "ACTIVE";
    try {
      // Хариунд захиалгын тоо байдаггүй: дэлгэц дээрхээ үлдээнэ.
      onChanged(product.id, { ...(await adminApi.updateRound(round.id, { status })), status, customerCount: round.customerCount, orderedQty: round.orderedQty });
      toast.success(visible ? "Дэлгүүрээс нуугдлаа." : "Дэлгүүрт гарлаа.");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Солиж чадсангүй.");
    }
  };
  const facts = [
    product.roundCount > 1 && `${round.roundNo}-р гаргалт`,
    !visible && round.status !== "HIDDEN" && PRODUCT_STATUS_LABEL[round.status],
    round.batch?.name,
    !preorder && `Гарт очих: ${arrivalLabel(round)}`,
  ].filter(Boolean);
  return (
    <article data-round={round.id} aria-label={product.name} className="flex min-w-0 flex-col overflow-hidden rounded-[14px] border border-line bg-bg">
      <div className={`relative ${isLive(round, waiting) ? "" : "opacity-45"}`}>
        <ProductImage src={product.images[0]} alt="" className="aspect-square w-full" />
        {tag && <span className={`slant-end absolute bottom-0 left-0 max-w-full py-1.5 pr-[18px] pl-2.5 text-[14px] leading-[1.4] font-semibold ${tone}`}>{tag}</span>}
      </div>
      <div className="p-3">
        <div className="mb-1 min-h-[42px] text-[16px] leading-[1.3] wrap-anywhere">{product.name}</div>
        <div className="flex flex-wrap items-baseline gap-x-2"><span className="tnum text-[19px] font-bold">{priceLabel(round.price, round.priceMax)}</span><span className="text-[14px] text-ink-2">+ карго</span></div>
        <div className="tnum mt-0.5 text-[14px] text-ink-2">{round.customerCount > 0 ? `${round.customerCount} хүн, ${round.orderedQty} ш авсан` : "Захиалга алга"}</div>
        <div className="mt-2 border-t border-line pt-1.5">
          {expired
            ? <Link href="/workspace/shop/batches" prefetch={false} className={`${buttonClass({ variant: "outline", size: "sm", full: true })} mt-1`}>Багцад дахин гаргах<LinkPending /></Link>
            : <VisibleCheck checked={visible} label={!visible ? "Нуусан" : waiting && !round.showBeforeStart ? "Цагтаа гарна" : "Харагдаж байна"} onChange={toggle} />}
          {error && <div className="mt-1.5"><ErrorNote>{error}</ErrorNote></div>}
          <Pressable aria-expanded={open} onClick={() => setOpen(!open)} className="mt-1 flex min-h-11 w-full items-center justify-between gap-2 rounded-[10px] text-left text-[15px] font-semibold text-secondary">Засах, харах<ChevronDown className={`size-[18px] shrink-0 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden /></Pressable>
          {open && (
            <div className="flex flex-col gap-1.5 pt-1">
              {facts.length > 0 && <div className="mb-1 text-[14px] leading-[1.45] text-ink-2 wrap-anywhere">{facts.join(", ")}</div>}
              <Button size="sm" variant="outline" full disabled={round.customerCount === 0} onClick={() => onOpen("buyers", { round, product })}>Хэн авсан</Button>
              <Button size="sm" variant="outline" full onClick={() => onOpen("round", { round, product })}>{expired && !preorder ? "Үлдэгдэл нэмэх" : "Үнэ, огноо"}</Button>
              <Button size="sm" variant="outline" full onClick={() => onOpen("product", { round, product })}>Нэр, зураг</Button>
            </div>
          )}
        </div>
      </div>
    </article>
  );
});
