import type { CartLine } from "@/lib/cart";
import { money } from "@/lib/format";

/** Сагсны мөрийн үнэ өөрчлөгдсөн, эсвэл захиалах боломжгүй болсныг хэлнэ. */
export function CartLineNotice({ line }: { line: CartLine }) {
  if (line.unavailable) {
    return (
      <div className='text-[13px] text-danger'>
        {line.type === "ready"
          ? "Энэ бэлэн бараа одоо авах боломжгүй. Үлдэгдэл дууссан эсвэл түр нөөцлөгдсөн."
          : "Энэ барааг одоо захиалах боломжгүй."}
      </div>
    );
  }
  if (line.priceWas === undefined) return null;
  return (
    <div className='tnum text-[13px] text-warn'>
      Үнэ өөрчлөгдсөн: {money(line.priceWas)} → {money(line.price)}
    </div>
  );
}
