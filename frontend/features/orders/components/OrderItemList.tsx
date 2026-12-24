import { OrderThumb } from "@/components/shop/OrderThumb";
import { money } from "@/lib/format";
import { selectionValues } from "@/lib/options";
import type { PublicOrder } from "@/types";

/** Захиалсан бараа: зураг, нэр, сонголт, дүн. Цуцлагдсан мөр орохгүй. */
export function OrderItemList({ order }: { order: PublicOrder }) {
  return (
    <ul className="m-0 flex list-none flex-col gap-3.5 p-0">
      {order.items.filter((item) => !item.cancelled).map((item) => (
        <li key={item.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3.5">
          <OrderThumb src={item.image} />
          <span className="min-w-0">
            <span className="block text-[16px] leading-[1.3] font-semibold wrap-break-word">{item.name}</span>
            <span className="tnum text-[14px] text-ink-2">{[selectionValues(item.selections, item.size, item.color), `${item.qty} ширхэг`].filter(Boolean).join(", ")}</span>
          </span>
          <span className="tnum text-[16px] font-bold">{money(item.total)}</span>
        </li>
      ))}
    </ul>
  );
}
