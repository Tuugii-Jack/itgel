"use client";

import { useState } from "react";
import { SearchField } from "@/components/admin/SearchField";
import { CallButton, OrderBadge } from "@/components/admin/shared";
import { Badge, Button, Empty, Tabs } from "@/components/ui";
import { customerNameLabel, dayLabel, money, phoneLabel } from "@/lib/format";
import { selectionValues } from "@/lib/options";
import { PAY_TEXT } from "@/lib/orderPayLine";
import { PAYMENT_LABEL } from "@/lib/payment";
import { useWide } from "@/lib/useWide";
import type { RoundBuyer } from "@/types";
import { filterRoundBuyers, roundBuyerCounts, type BuyerScope } from "../productOrderView";

/** Захиалгын бүтэн төлбөр: энэ барааных биш. «Шилжүүлсэн гэсэн» нь мөнгө орсны баталгаа биш. */
function payOf(buyer: RoundBuyer) {
  if (buyer.cancelled) return { text: `${PAYMENT_LABEL[buyer.paymentState]}${buyer.paymentClaimedAt && buyer.dueAmount > 0 ? ", шилжүүлсэн гэсэн" : ""}`, tone: "neutral" as const };
  if (buyer.dueAmount <= 0) return { text: PAYMENT_LABEL[buyer.paymentState], tone: buyer.paymentState === "PAID" ? ("ok" as const) : ("neutral" as const) };
  if (buyer.paymentClaimedAt) return { text: `Шилжүүлсэн гэсэн, ${money(buyer.dueAmount)}`, tone: "info" as const };
  return { text: buyer.paymentState === "UNPAID" ? `Төлөөгүй, ${money(buyer.dueAmount)}` : `${money(buyer.dueAmount)} дутуу`, tone: "warn" as const };
}

export function RoundBuyerList({ orders, onOpenOrder }: { orders: RoundBuyer[]; onOpenOrder?: (orderId: string) => void }) {
  const wide = useWide();
  const [search, setSearch] = useState("");
  const [scope, setScope] = useState<BuyerScope>("active");
  const counts = roundBuyerCounts(orders);
  const shown = filterRoundBuyers(orders, scope, search);
  const status = (buyer: RoundBuyer) => (buyer.cancelled ? <><Badge tone="danger">Цуцлагдсан</Badge>{buyer.cancelReason && <span className="mt-1 block text-[14px] text-ink-2">{buyer.cancelReason}</span>}</> : <OrderBadge status={buyer.status} label={buyer.statusLabel} />);
  const choice = (buyer: RoundBuyer) => selectionValues(buyer.selections, buyer.size, buyer.color) || "Сонголтгүй";
  const open = (buyer: RoundBuyer) => onOpenOrder && <Button size="sm" variant="outline" aria-label={`${customerNameLabel(buyer.customer.name)}, ${dayLabel(buyer.createdAt)}: нээх`} onClick={() => onOpenOrder(buyer.orderId)}>Нээх</Button>;
  const pay = (buyer: RoundBuyer) => { const line = payOf(buyer); return <span className={`tnum font-semibold ${PAY_TEXT[line.tone]}`}>{line.text}</span>; };
  const cell = "border-t border-line p-3 align-middle";
  return (
    <section aria-label="Худалдан авагчид" className="lg:overflow-clip lg:rounded-[14px] lg:border lg:border-line lg:bg-bg">
      <Tabs className="max-lg:-mx-4 max-lg:mb-3 max-lg:px-4 lg:px-3" value={scope} onChange={setScope} label="Худалдан авагчийн шүүлт" items={[{ id: "active", label: "Идэвхтэй", count: counts.active }, { id: "unpaid", label: "Үлдэгдэлтэй", count: counts.unpaid }, { id: "cancelled", label: "Цуцлагдсан мөр", count: counts.cancelledRows }]} />
      <div className="mb-3.5 lg:mb-0 lg:px-5 lg:py-3"><SearchField value={search} onChange={setSearch} placeholder="Нэр, утас, өнгө, хэмжээ" /><p className="mt-2 mb-0 text-[15px] text-ink-2">Дүн нь энэ барааных. Төлбөр нь тухайн захиалгыг бүхэлд нь хэлнэ.</p></div>
      {shown.length === 0 ? <Empty>{orders.length === 0 ? "Энэ бараанд захиалга алга." : "Тохирох хүн алга."}{(search || scope !== "active") && <Button size="sm" variant="outline" onClick={() => { setSearch(""); setScope("active"); }}>Шүүлт цэвэрлэх</Button>}</Empty>
        : wide ? (
          <table className="w-full border-separate border-spacing-0 text-[15px] leading-[1.4]">
            <thead><tr className="bg-surface text-left text-[14px] text-ink-2">{["Хэрэглэгч", "Сонголт", "Дүн", "Захиалгын төлбөр", "Барааны явц"].map((name, i) => <th key={name} className={`p-3 font-semibold ${i === 0 ? "pl-5" : ""}`}>{name}</th>)}{onOpenOrder && <th className="pr-5"><span className="sr-only">Үйлдэл</span></th>}</tr></thead>
            <tbody>{shown.map(({ buyer, key }) => (
              <tr key={key} className="hover:bg-surface">
                <td className={`${cell} pl-5`}><span className="block text-[16px] font-semibold wrap-anywhere">{customerNameLabel(buyer.customer.name)}</span><span className="tnum text-ink-2">{phoneLabel(buyer.customer.phone)}, {dayLabel(buyer.createdAt)}</span></td>
                <td className={`${cell} wrap-anywhere`}>{choice(buyer)}<span className="tnum block text-ink-2"><strong className="text-ink">{buyer.qty} ш</strong> × {money(buyer.unitPrice)}</span></td><td className={`${cell} tnum font-bold`}>{money(buyer.total)}</td><td className={cell}>{pay(buyer)}</td><td className={cell}>{status(buyer)}</td>
                {onOpenOrder && <td className={`${cell} pr-5 text-right`}>{open(buyer)}</td>}
              </tr>
            ))}</tbody>
          </table>
        ) : (
          <ul className="m-0 grid list-none grid-cols-1 gap-2.5 p-0 md:grid-cols-2">{shown.map(({ buyer, key }) => (
            <li key={key} className="flex flex-col rounded-[14px] border border-line bg-bg">
              <div className="flex flex-1 items-start justify-between gap-3 p-3.5"><div className="min-w-0 wrap-anywhere"><div className="text-[17px] leading-tight font-bold">{customerNameLabel(buyer.customer.name)}</div><div className="tnum mt-1 text-[15px] leading-[1.45] text-ink-2">{phoneLabel(buyer.customer.phone)}, {dayLabel(buyer.createdAt)}</div><div className="mt-1 mb-2 text-[15px]">{choice(buyer)}, <span className="whitespace-nowrap"><strong>{buyer.qty} ш</strong> × {money(buyer.unitPrice)}</span></div>{status(buyer)}</div><CallButton name={buyer.customer.name} phone={buyer.customer.phone} /></div>
              <div className="flex min-h-14 items-center justify-between gap-3 border-t border-line px-3.5 py-1.5"><span className="min-w-0 text-[15px]"><strong className="tnum text-[17px]">{money(buyer.total)}</strong> <span className="block">{pay(buyer)}</span></span>{open(buyer)}</div>
            </li>
          ))}</ul>
        )}
    </section>
  );
}
