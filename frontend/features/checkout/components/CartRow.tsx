"use client";

import Link from "next/link";
import { ProductImage } from "@/components/ProductImage";
import { Button, IconButton, LinkPending, Stepper } from "@/components/ui";
import { TrashIcon } from "@/components/ui/icons";
import type { CartLine } from "@/lib/cart";
import { money } from "@/lib/format";
import { selectionValues } from "@/lib/options";
import { useStartsText } from "@/lib/useStarting";
import { overStock } from "../orderRequest";

/** Захиалгад нэг мөрд 50 хүртэл ширхэг (backend: createBody). */
const MAX_QTY = 50;

export function CartRow({ line, note, held, onQty, onRemove }: {
  line: CartLine;
  note?: string;
  /** Үлдсэн нь өөрийнх нь доорх төлөөгүй захиалгад нөөцлөгдсөн. */
  held?: boolean;
  onQty: (qty: number) => void;
  onRemove: () => void;
}) {
  const options = selectionValues(line.selections, line.size, line.color);
  const known = line.type === "ready" && line.stock > 0;
  const tooMany = overStock(line);
  return (
    <li className="relative grid grid-cols-[92px_minmax(0,1fr)] items-start gap-x-3.5 py-4 lg:grid-cols-[100px_minmax(0,1fr)_auto_minmax(108px,auto)_44px] lg:items-center lg:gap-x-4 lg:py-5">
      <Link href={`/p/${line.productId}`} prefetch={false} aria-label={line.name} className="press relative block overflow-hidden rounded-[12px] lg:rounded-[14px]">
        <ProductImage src={line.image} alt="" sizes="100px" className="block aspect-square w-full" />
        <LinkPending />
      </Link>

      <div className="flex min-w-0 flex-col gap-1">
        <div className="pr-9 text-[16px] leading-[1.3] font-semibold wrap-break-word lg:pr-0 lg:text-[19px]">{line.name}</div>
        {options && <div className="text-[14px] text-ink-2 lg:text-[16px]">{options}</div>}
        {note && <div className="text-[14px] text-ink-2 lg:text-[16px]">{note}</div>}
        {known && !line.unavailable && !tooMany && <div className="tnum text-[14px] text-ink-2 lg:text-[16px]">{line.stock} ширхэг үлдсэн</div>}
        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 lg:hidden">
          <Stepper compact qty={line.qty} max={known ? line.stock : MAX_QTY} onChange={onQty} label={`${line.name}, тоо ширхэг`} />
          <span className="ml-auto"><Price line={line} /></span>
        </div>
      </div>

      <div className="hidden lg:block"><Stepper qty={line.qty} max={known ? line.stock : MAX_QTY} onChange={onQty} label={`${line.name}, тоо ширхэг`} /></div>
      <div className="hidden text-right lg:block"><Price line={line} /></div>
      <IconButton label={`${line.name} хасах`} onClick={onRemove} className="absolute! top-1.5 -right-2.5 lg:relative! lg:top-0 lg:right-0"><TrashIcon /></IconButton>

      {/* Алдаа нь мөрийнхөө бүтэн өргөнөөр: нарийн утсанд ч бүтэн уншигдана. */}
      <LineNotice line={line} tooMany={tooMany} held={held} onQty={onQty} />
    </li>
  );
}

const Price = ({ line }: { line: CartLine }) => <span className="tnum text-[18px] font-bold lg:text-[20px]">{money(line.price * line.qty)}</span>;

const Starts = ({ startAt }: { startAt: string }) => <span>Захиалга: {useStartsText(startAt).toLowerCase()}. Тэр болтол сагсанд тань үлдэнэ, дүнд орохгүй.</span>;

function LineNotice({ line, tooMany, held, onQty }: { line: CartLine; tooMany: boolean; held?: boolean; onQty: (qty: number) => void }) {
  const box = "tnum col-span-full mt-3 flex flex-wrap items-center justify-between gap-2 rounded-[12px] px-3.5 py-2.5 text-[15px] leading-[1.4] font-medium";
  if (line.unavailable && line.noCombo) {
    return <div role="status" className={`${box} bg-danger-bg text-danger`}>Энэ хослол байхгүй болсон. Сагснаас хасаад өөр сонголт авна уу.</div>;
  }
  if (line.unavailable && line.startAt) return <div role="status" className={`${box} bg-warn-bg text-warn`}><Starts startAt={line.startAt} /></div>;
  if (line.unavailable && held) {
    return <div role="status" className={`${box} bg-warn-bg text-warn`}>Үлдсэн нь доорх төлөөгүй бараанд тань нөөцлөгдсөн. Энэ мөрийг хасна уу.</div>;
  }
  if (line.unavailable) {
    return (
      <div role="status" className={`${box} bg-danger-bg text-danger`}>
        {line.type === "ready" ? "Дууссан эсвэл өөр хүн захиалж байна. Сагснаас хасна уу." : "Энэ барааны захиалга хаагдсан. Сагснаас хасна уу."}
      </div>
    );
  }
  if (tooMany) {
    return (
      <div role="status" className={`${box} bg-warn-bg text-warn`}>
        <span className="min-w-0">{line.stock} ширхэг үлдсэн{held && ". Бусад нь доорх төлөөгүй бараанд тань нөөцлөгдсөн"}</span>
        <Button size="sm" variant="outline" onClick={() => onQty(line.stock)}>{line.stock} болгох</Button>
      </div>
    );
  }
  if (line.priceWas === undefined) return null;
  return <div role="status" className={`${box} bg-warn-bg text-warn`}>Үнэ өөрчлөгдсөн: {money(line.priceWas)} → {money(line.price)}</div>;
}
