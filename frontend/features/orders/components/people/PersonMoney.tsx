"use client";

import { useState } from "react";
import { Button, LinkButton } from "@/components/ui";
import { money } from "@/lib/format";
import type { PersonOrders } from "@/types";
import { PayOrder, type PayTarget } from "../PayOrder";
import { OrderLink } from "./OrderLink";

const Cart = () => <span className="shrink-0 rounded-full bg-surface px-2 py-0.5 text-[14px] font-semibold text-ink-2">Сагсанд</span>;

/** Захиалсан барааны үлдэгдэл; төлөөгүй сагс тусдаа, жижгээр. Хэд хэдэн худалдан авалтад үлдэгдэлтэй бол төлбөр аль бараанд гэдгийг эхлээд сонгоно. */
export function PersonMoney({ data, admin, onOpenOrder, onPaid, className = "" }: { data: PersonOrders; admin: boolean; onOpenOrder: (id: string) => void; onPaid: () => unknown; className?: string }) {
  const [choosing, setChoosing] = useState(false);
  const [target, setTarget] = useState<PayTarget | null>(null);
  const owing = data.orders.filter((order) => order.due > 0), only = owing.length === 1 ? owing[0]! : null;
  // Зөвхөн сагстай хүнд «Бүрэн төлсөн» гэхгүй.
  const paid = data.due <= 0 && data.orders.some((order) => order.ordered);
  const pay = (order: (typeof owing)[number]) => { setChoosing(false); setTarget({ orderId: order.id, title: order.title, customer: data.customer.name }); };
  return (
    <section aria-label="Төлбөр" className={`overflow-hidden rounded-[14px] border border-line bg-bg ${className}`}>
      <div className={`px-4 py-4 lg:px-6 ${data.due > 0 ? "bg-warn-bg text-warn" : paid ? "bg-ok-bg text-ok" : "bg-surface text-ink"}`}>
        <div className="text-[16px] font-semibold">{data.due > 0 ? "Үлдэгдэл" : paid ? "Бүрэн төлсөн" : "Захиалсан бараа алга"}</div>
        {data.due > 0 && <div className="tnum text-[38px] leading-[1.1] font-extrabold tracking-[-0.03em]">{money(data.due)}</div>}
        {data.cartDue > 0 && <div className="tnum mt-1 text-[15px] font-medium text-ink-2">Сагсанд, төлөөгүй {money(data.cartDue)}</div>}
      </div>
      {owing.length > 0 && (
        <div className="flex flex-col gap-3 px-4 py-4 lg:px-6">
          {choosing ? (
            <div role="group" aria-label="Аль бараанд төлбөр бүртгэх вэ?" className="flex flex-col gap-2">
              <div className="text-[17px] font-semibold">Аль бараанд төлбөр бүртгэх вэ?</div>
              {owing.map((order) => <Button key={order.id} full variant="outline" className="h-auto! justify-between! py-3 text-left!" onClick={() => pay(order)}><span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1"><span className="min-w-0 wrap-anywhere">{order.title}</span>{!order.ordered && <Cart />}</span><span className="tnum shrink-0">{money(order.due)}</span></Button>)}
              <LinkButton className="self-start" onClick={() => setChoosing(false)}>Болих</LinkButton>
            </div>
          ) : (
            <>
              <ul className="tnum m-0 flex list-none flex-col gap-2 p-0 text-[16px]">{owing.map((order) => (
                <li key={order.id} className="flex items-baseline justify-between gap-3"><span className="min-w-0"><OrderLink id={order.id} onOpen={onOpenOrder} className="relative font-semibold wrap-anywhere text-secondary underline underline-offset-3 before:absolute before:-inset-y-2.5 before:inset-x-0">{order.title}</OrderLink>{(order.claimed || !order.ordered) && <span className="block text-[14px] text-ink-2">{[!order.ordered && "Сагсанд, төлөөгүй", order.claimed && "шилжүүлсэн гэсэн"].filter(Boolean).join(", ")}</span>}</span><strong className="shrink-0">{money(order.due)}</strong></li>
              ))}</ul>
              {admin && <Button full size="bar" onClick={() => (only ? pay(only) : setChoosing(true))}>Төлбөр бүртгэх</Button>}
            </>
          )}
        </div>
      )}
      {target && <PayOrder target={target} onClose={() => setTarget(null)} onPaid={onPaid} />}
    </section>
  );
}
