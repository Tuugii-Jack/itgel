import { OrderThumb } from "@/components/shop/OrderThumb";
import { Badge } from "@/components/ui";
import { money, refundPayoutLabel } from "@/lib/format";
import { itemStateOf } from "@/features/orders/lib/trackView";
import { leasingHoldsGoods } from "@/lib/leasing";
import { selectionValues } from "@/lib/options";
import type { OrderItem, PublicOrder } from "@/types";

export function OrderedItems({ order, items }: { order: PublicOrder; items: OrderItem[] }) {
  const single = order.items.length === 1;
  const hold = leasingHoldsGoods(order);
  return (
    <ul className="m-0 list-none border-b border-line p-0">
      {items.map((item) => {
        const off = item.cancelled || item.itemStatus === "cancelled";
        const { tone, text } = itemStateOf(item, hold);
        const detail = [selectionValues(item.selections, item.size, item.color), `${item.qty} ширхэг`].filter(Boolean).join(", ");
        // Ганц бараатай, хүлээж буй захиалгад төлөв нь гарчигтаа бий: давтахгүй.
        const showState = !(single && item.itemStatus === "waiting" && !off);
        return (
          <li key={item.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-3.5 border-t border-line py-4 first:border-t-0 lg:first:border-t">
            <OrderThumb src={item.image} />
            <div className="flex min-w-0 flex-col items-start gap-1">
              <span className={`text-[16px] leading-[1.3] font-semibold wrap-break-word ${off ? "text-ink-2 line-through" : ""}`}>{item.name}</span>
              <span className="tnum text-[14px] text-ink-2">{detail}</span>
              {showState && <Badge tone={tone} className="mt-1">{text}</Badge>}
              {off && item.refundPayoutOn && <span className={`text-[14px] ${item.refundPaid ? "text-ok" : "text-ink-2"}`}>{refundPayoutLabel(item.refundPayoutOn, item.refundPaid)}</span>}
            </div>
            <span className={`tnum text-[16px] font-bold ${off ? "text-ink-2 line-through" : ""}`}>{money(item.total)}</span>
          </li>
        );
      })}
    </ul>
  );
}
