"use client";

import { Panel } from "@/components/admin/shared";
import { ProductImage } from "@/components/ProductImage";
import { Badge, Button, type Tone } from "@/components/ui";
import { dayLabel, money } from "@/lib/format";
import { selectionValues } from "@/lib/options";
import type { PeopleTab, PersonGoods, PersonPurchase } from "@/types";
import { TAB_LABEL } from "../../lib/people";
import { UnpaidActions } from "../UnpaidActions";
import { OrderLink } from "./OrderLink";

type Open = (orderId: string, swapItem?: string) => void;
const TONE: Partial<Record<PersonGoods["state"], Tone>> = { ORDERED: "neutral", ON_THE_WAY: "info", ARRIVED: "ok", TAKEN: "neutral" };
const METHOD = { PICKUP: "дэлгүүрээс авна", DELIVERY: "хүргэлтээр" } as const;

function noteOf(row: PersonGoods): string {
  const ordered = `${dayLabel(row.orderedAt)}-нд захиалсан`;
  if (row.state === "ARRIVED") return `${ordered}, ${row.method ? METHOD[row.method] : "аргаа сонгоогүй"}`;
  return row.state === "TAKEN" && row.at ? `${ordered}, ${dayLabel(row.at)}-нд олгосон` : ordered;
}

/** Нэг төлөвийн бараанууд. Мөр нь захиалгаа нээнэ, «Солих» нь солих дэлгэц рүү шууд орно. */
export function GoodsSection({ tab, goods, onOpenOrder }: { tab: PeopleTab; goods: PersonGoods[]; onOpenOrder: Open }) {
  if (goods.length === 0) return null;
  return (
    <Panel title={TAB_LABEL[tab]} aside={`${goods.reduce((sum, row) => sum + row.qty, 0)} ширхэг, ${money(goods.reduce((sum, row) => sum + row.amount, 0))}`} className="overflow-clip">
      <ul className="m-0 list-none divide-y divide-line p-0">{goods.map((row) => (
        <li key={row.key} className="relative flex flex-wrap items-center gap-x-4 gap-y-2.5 px-4 py-3.5 hover:bg-surface lg:px-6">
          <ProductImage src={row.image} alt="" sizes="64px" className="size-16 shrink-0 rounded-[10px]" />
          <div className="min-w-0 flex-1 basis-44">
            <OrderLink id={row.orderId} onOpen={onOpenOrder} className="text-[16px] leading-[1.35] font-semibold wrap-anywhere text-ink no-underline before:absolute before:inset-0 lg:text-[17px]">{row.name}</OrderLink>
            <div className="tnum text-[15px] text-ink-2">{[selectionValues(row.selections, row.size, row.color), `${row.qty} ширхэг`].filter(Boolean).join(", ")}</div>
            <div className="tnum mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[15px] text-ink-2"><Badge tone={TONE[row.state]}>{row.stateLabel}</Badge>{noteOf(row)}</div>
          </div>
          <div className="flex items-center gap-3 max-sm:w-full max-sm:justify-between">
            <strong className="tnum text-[17px] font-bold">{money(row.amount)}</strong>
            {row.swap && <Button size="sm" variant="soft" className="z-1" aria-label={`${row.name} солих`} onClick={() => onOpenOrder(row.orderId, row.itemId)}>Солих</Button>}
          </div>
        </li>
      ))}</ul>
    </Panel>
  );
}

/** Гурван цэсэнд ордоггүй худалдан авалт: төлөөгүй, цуцлагдсан. */
export function PurchaseSection({ title, note, orders, customer, onChanged, onOpenOrder }: { title: string; note?: string; orders: PersonPurchase[]; customer: string | null; /** ADMIN-д: мөрөөс нь төлбөр бүртгэнэ. */ onChanged?: () => unknown; onOpenOrder: Open }) {
  if (orders.length === 0) return null;
  return (
    <Panel title={title} aside={`${orders.length} захиалга`} className="overflow-clip">
      {note && <p className="m-0 border-b border-line px-4 py-2.5 text-[15px] text-ink-2 lg:px-6">{note}</p>}
      <ul className="m-0 list-none divide-y divide-line p-0">{orders.map((order) => (
        <li key={order.id} className="relative flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5 px-4 py-3.5 hover:bg-surface lg:px-6">
          <span className="min-w-0 flex-1 basis-52"><OrderLink id={order.id} onOpen={onOpenOrder} className="text-[16px] font-semibold wrap-anywhere text-ink no-underline before:absolute before:inset-0">{order.title}</OrderLink><span className="tnum block text-[15px] text-ink-2">{money(order.subtotal)}{order.claimed && ", шилжүүлсэн гэсэн"}</span></span>
          {onChanged && order.due > 0 && <span className="relative z-1 flex flex-wrap gap-2"><UnpaidActions id={order.id} title={order.title} customer={customer} due={order.due} onChanged={onChanged} /></span>}
        </li>
      ))}</ul>
    </Panel>
  );
}
