import Link from "next/link";
import { OrderThumb } from "@/components/shop/OrderThumb";
import { Badge, buttonClass, Empty, LinkPending } from "@/components/ui";
import { BagIcon, NextIcon } from "@/components/ui/icons";
import { etaOf, STATUS_TONE } from "@/features/orders/lib/trackView";
import { dayLabel, money, refundPayoutLabel } from "@/lib/format";
import { leasingHoldsGoods } from "@/lib/leasing";
import type { MyOrder } from "@/types";

export function OrderRows({ orders }: { orders: MyOrder[] }) {
  if (orders.length === 0) {
    return (
      <Empty icon={<BagIcon />}>
        Одоогоор захиалга алга.
        <Link href="/" className={`${buttonClass({ size: "bar" })} mt-2`}>Бараа үзэх<LinkPending /></Link>
      </Empty>
    );
  }
  return (
    <ul className="m-0 list-none border-b border-line p-0">
      {orders.map((order) => {
        const live = order.items.filter((item) => !item.cancelled);
        const name = (live[0] ?? order.items[0])?.name;
        const more = Math.max(0, live.length - 1);
        const note = noteOf(order);
        return (
          <li key={order.code} className="border-t border-line">
            <Link href={`/t/${order.code}`} prefetch={false} className="press relative grid grid-cols-[auto_minmax(0,1fr)_22px] lg:grid-cols-[auto_minmax(0,1fr)_auto_22px] items-center gap-3.5 py-4 text-ink no-underline active:bg-primary-soft">
              <OrderThumb src={(live[0] ?? order.items[0])?.image} />
              <span className="flex min-w-0 flex-col items-start gap-1">
                <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  <Badge tone={STATUS_TONE[order.status]}>{order.canChooseFulfilment && !leasingHoldsGoods(order) ? "Авахад бэлэн" : order.statusLabel}</Badge>
                  <span className="tnum text-[14px] text-ink-2">{order.code}</span>
                </span>
                <span className="text-[16px] leading-[1.3] font-semibold wrap-break-word lg:text-[18px]">{name ?? `${order.itemCount} бараа`}{name && more > 0 && <span className="font-medium text-ink-2"> болон {more} бараа</span>}</span>
                <span className={`tnum text-[14px] lg:text-[15px] ${note.warn ? "font-semibold text-warn" : "text-ink-2"}`}>{note.text}</span>
                <span className="tnum text-[15px] font-bold lg:hidden">{money(order.subtotal)}</span>
              </span>
              <span className="tnum hidden text-[18px] font-bold lg:block">{money(order.subtotal)}</span>
              <span className="text-ink-2"><NextIcon /></span>
              <LinkPending />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** Энэ захиалгад хамгийн чухал нэг зүйл: буцаалт, төлөх мөнгө, ирэх өдөр. */
function noteOf(order: MyOrder): { text: string; warn?: boolean } {
  const { nextAction: next } = order;
  if (order.refundPayoutOn) return { text: refundPayoutLabel(order.refundPayoutOn, order.refundPaid) };
  if (order.status === "CANCELLED") return { text: `${dayLabel(order.createdAt)}-нд захиалсан` };
  if (order.dueAmount > 0 && next?.nextPayAmount) {
    const day = next.nextPayAt ? `, ${dayLabel(next.nextPayAt)}` : "";
    return { warn: true, text: `${next.key === "pay_overdue" ? "Хугацаа хэтэрсэн төлбөр" : "Төлөх"} ${money(next.nextPayAmount)}${day}` };
  }
  if (order.status === "HANDED_OVER") return { text: order.handedOverAt ? `${dayLabel(order.handedOverAt)}-нд авсан` : "Авсан" };
  const eta = order.status === "ARRIVED" ? null : etaOf(order);
  return { text: eta ? `${eta}-нд ирнэ` : `${dayLabel(order.createdAt)}-нд захиалсан` };
}
