"use client";

import { memo, type MouseEvent } from "react";
import { Button, Pressable } from "@/components/ui";
import { customerNameLabel, money, phoneLabel } from "@/lib/format";
import { leasingAccountDue, shopDueOf } from "@/lib/leasing";
import type { AdminOrderRow, HandoverCustomer } from "@/types";

const rowLook = "press grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-t border-line px-3.5 py-3 text-left text-ink no-underline active:bg-primary-soft lg:px-5";
const FULFILMENT = { PICKUP: "Өөрөө авна", DELIVERY: "Хүргэлт" } as const;

/** Дэлгүүрт авах мөнгө, лизингийн үлдэгдэл хоёр өөр данс: хольж нэмэхгүй. */
function Due({ shop, leasing, note }: { shop: number; leasing: number; note: string }) {
  return (
    <span className="tnum text-right">
      <span className={`block text-[15px] font-bold ${shop > 0 || leasing > 0 ? "text-warn" : "text-ok"}`}>{shop > 0 ? `${money(shop)} төлөх` : leasing > 0 ? `Лизинг, ${money(leasing)}` : "Төлөгдсөн"}</span>
      <span className="block text-[14px] text-ink-2">{note}</span>
    </span>
  );
}

const PendingRow = memo(function PendingRow({ order, current, onOpen }: { order: AdminOrderRow; current: boolean; onOpen: (code: string) => void }) {
  const open = (event: MouseEvent) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    onOpen(order.code);
  };
  return (
    <li>
      <a href={`/workspace/shop/handover?code=${encodeURIComponent(order.code)}`} aria-current={current || undefined} onClick={open} className={`${rowLook} ${current ? "bg-primary-soft" : "hover:bg-surface"}`}>
        <span className="min-w-0">
          <span className="block text-[17px] font-bold wrap-anywhere">{customerNameLabel(order.customer.name)}</span>
          <span className="tnum block text-[15px] text-ink-2">{phoneLabel(order.customer.phone)}, {order.code}, {order.itemCount} ш</span>
        </span>
        <Due shop={shopDueOf(order)} leasing={leasingAccountDue(order)} note={order.fulfilment ? FULFILMENT[order.fulfilment] : "Авах арга сонгоогүй"} />
      </a>
    </li>
  );
});

/** Агуулахад ирсэн, хараахан олгоогүй захиалга. */
export function PendingList({ rows, total, currentCode, onOpen, onMore }: { rows: AdminOrderRow[]; total: number; currentCode: string | null; onOpen: (code: string) => void; onMore: () => Promise<void> }) {
  return (
    <>
      <h2 className="tnum m-0 px-3.5 pt-1.5 pb-2.5 text-[16px] font-bold text-secondary lg:px-5">Хүлээж байгаа {total} захиалга</h2>
      <ul className="m-0 list-none p-0">{rows.map((order) => <PendingRow key={order.id} order={order} current={order.code === currentCode} onOpen={onOpen} />)}</ul>
      {rows.length < total && <div className="border-t border-line p-3 text-center"><Button variant="ghost" onClick={onMore}>{`Цааш үзэх, ${total - rows.length} үлдсэн`}</Button></div>}
    </>
  );
}

/** Нэр, утсаар хэд хэдэн хүн олдсон. */
export function PeopleList({ people, onOpen, onBack }: { people: HandoverCustomer[]; onOpen: (id: string) => void; onBack: () => void }) {
  return (
    <>
      <div className="flex items-center justify-between gap-3 px-3.5 pb-1 lg:px-5"><h2 className="m-0 text-[16px] font-bold text-secondary">{people.length} хэрэглэгч олдлоо</h2><Button size="sm" variant="ghost" onClick={onBack}>Бүх жагсаалт</Button></div>
      <ul className="m-0 list-none p-0">
        {people.map((person) => (
          <li key={person.id}>
            <Pressable data-customer={person.id} onClick={() => onOpen(person.id)} className={`${rowLook} hover:bg-surface`}>
              <span className="min-w-0">
                <span className="block text-[17px] font-bold wrap-anywhere">{customerNameLabel(person.name)}</span>
                <span className="tnum block text-[15px] wrap-anywhere text-ink-2">{[person.phone && phoneLabel(person.phone), person.email].filter(Boolean).join(", ")}</span>
              </span>
              <Due shop={person.totals.shopDueAmount ?? person.totals.dueAmount} leasing={person.totals.leasingDueAmount ?? 0} note={`${person.totals.arrived} ирсэн, ${person.totals.handedOver} авсан`} />
            </Pressable>
          </li>
        ))}
      </ul>
    </>
  );
}
