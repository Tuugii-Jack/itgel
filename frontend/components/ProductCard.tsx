"use client";

import Link from "next/link";
import { ProductImage } from "@/components/ProductImage";
import { TimeText } from "@/components/TimeText";
import { Button, LinkPending } from "@/components/ui";
import { useCart } from "@/lib/cart";
import { closingLabel, isClosed } from "@/lib/closing";
import { priceLabel, productSoldOut } from "@/lib/options";
import { useToast } from "@/lib/toast";
import { useClosing } from "@/lib/useClosing";
import { useStartsText, useWaiting } from "@/lib/useStarting";
import type { Product } from "@/types";

/*
 * prefetch={false}: эс тэгвэл нүүрний карт бүр барааны хуудсаа урьдчилж татаж, серверээр бүгдийг нь бэлдүүлнэ.
 */

/** Захиалгын барааны карт. Хугацаа нь дуусахад өөрөө алга болно. */
export function ProductCard({ product }: { product: Product }) {
  const closed = useClosing(product.closeAt, isClosed, false);
  const waiting = useWaiting(product.startAt);
  if (closed || product.status === "CLOSED") return null;
  return (
    <Link href={`/p/${product.id}`} prefetch={false} className="press relative flex flex-col text-ink no-underline">
      <span className="relative block aspect-square overflow-hidden rounded-[14px] bg-surface-2 lg:rounded-[18px]">
        <ProductImage src={product.images[0]} alt="" sizes="(min-width: 1024px) 370px, 50vw" className="size-full" />
        {waiting ? <StartBadge startAt={product.startAt!} /> : product.closeAt && <CloseBadge closeAt={product.closeAt} />}
      </span>
      <span className="mt-2.5 grow text-[15px] leading-[1.3] lg:mt-3.5 lg:text-[18px]">{product.name}</span>
      <span className="mt-1 flex flex-wrap items-baseline gap-x-2">
        <span className="tnum text-[19px] font-bold tracking-[-0.01em] lg:text-[24px]">{priceLabel(product.price, product.priceMax)}</span>
        <span className="text-[14px] text-ink-2 max-lg:w-full lg:text-[15px]">+ карго</span>
      </span>
      <LinkPending />
    </Link>
  );
}

const StartBadge = ({ startAt }: { startAt: string }) => (
  <span className="slant-end tnum absolute bottom-0 left-0 max-w-full bg-secondary py-1.5 pr-[18px] pl-2.5 text-[13px] leading-[1.4] font-semibold text-white lg:text-[15px]"><TimeText text={useStartsText(startAt)} /></span>
);

function CloseBadge({ closeAt }: { closeAt: string }) {
  const label = useClosing(closeAt, closingLabel, "");
  if (!label) return null;
  return (
    <span className="slant-end absolute bottom-0 left-0 bg-warn-bg py-1.5 pr-[18px] pl-2.5 text-[13px] leading-[1.4] font-semibold text-warn lg:text-[15px]">
      {label}
    </span>
  );
}

/** Бэлэн барааны мөр: зураг хажууд, үлдэгдэл нь шууд харагдана. Сонголтгүй барааг эндээс сагсална. */
export function ReadyProductRow({ product }: { product: Product }) {
  const cart = useCart();
  const toast = useToast();
  const soldOut = productSoldOut(product);
  const needsChoice = (product.options?.length ?? 0) > 0 || product.sizes.length > 0 || product.colors.length > 0;
  return (
    <div className="grid grid-cols-[124px_minmax(0,1fr)] items-center gap-3.5 lg:grid-cols-[minmax(0,230px)_minmax(0,1fr)] lg:gap-[22px]">
      <Link href={`/p/${product.id}`} prefetch={false} tabIndex={-1} aria-hidden className="press relative block aspect-square overflow-hidden rounded-[14px] bg-surface-2 lg:rounded-[18px]">
        <ProductImage src={product.images[0]} alt="" sizes="(min-width: 1024px) 230px, 124px" className="size-full" />
        <LinkPending />
      </Link>
      <div className="flex min-w-0 flex-col items-start gap-1">
        <Link href={`/p/${product.id}`} prefetch={false} className="press relative flex w-full flex-col gap-[3px] text-ink no-underline lg:gap-1">
          <span className="text-[16px] leading-[1.3] lg:text-[20px]">{product.name}</span>
          <span className="flex flex-wrap items-baseline gap-x-2">
            <span className="tnum text-[20px] font-bold tracking-[-0.01em] lg:text-[28px]">{priceLabel(product.price, product.priceMax)}</span>
            <span className="text-[14px] text-ink-2 lg:text-[15px]">+ карго</span>
          </span>
          <span className={`text-[14px] font-semibold lg:text-[16px] ${soldOut ? "text-danger" : "text-ok"}`}>
            {soldOut ? "Дууссан" : `${product.stock} ширхэг үлдсэн`}
          </span>
          <LinkPending />
        </Link>
        {!soldOut && !needsChoice && (
          <Button size="sm" variant="soft" aria-label={`${product.name} сагсанд хийх`} className="mt-1" onClick={() => {
            const added = cart.add({
            productId: product.id,
            name: product.name,
            price: product.price,
            image: product.images[0] ?? null,
            type: product.type,
            selections: {},
            size: null,
            color: null,
            qty: 1,
            arriveFrom: product.arriveFrom,
            arriveTo: product.arriveTo,
            stock: product.stock,
            ownerKind: product.ownerKind === "LEASING" ? "LEASING" : "SHOP",
            });
            if (added) toast.success("Сагсанд нэмлээ", { label: "Сагс", href: "/cart" });
          }}>
            Сагсанд хийх
          </Button>
        )}
      </div>
    </div>
  );
}
