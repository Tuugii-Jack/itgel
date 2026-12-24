"use client";

import Link from "next/link";
import { useSyncExternalStore, type ReactNode } from "react";
import { CopyCode } from "@/components/shop/CopyCode";
import { OrderContact } from "@/components/shop/OrderContact";
import { Qr } from "@/components/Qr";
import { buttonClass, LinkPending, Slant } from "@/components/ui";
import { BellIcon, BoxIcon, CheckIcon, CloseIcon, TruckIcon } from "@/components/ui/icons";
import { OrderItemList } from "@/features/orders/components/OrderItemList";
import { OrderMoney } from "@/features/orders/components/OrderMoney";
import { money, phoneLabel, rangeLabel, refundPayoutLabel } from "@/lib/format";
import { LEAD_TIME } from "@/lib/shopFacts";
import type { OrderItem, PublicOrder, Store } from "@/types";
import { PaySchedule } from "./PaySchedule";

/** Төлбөр орсон, эсвэл захиалга цуцлагдсан. */
export function PaidOrder({ orders, store }: { orders: PublicOrder[]; store: Store | null }) {
  const order = orders[0]!;
  const cancelled = order.status === "CANCELLED";
  const leasing = Boolean(order.isLeasing);
  const paid = orders.reduce((sum, row) => sum + row.paidAmount - row.refundedAmount, 0);
  const items = orders.flatMap((row) => row.items.filter((item) => !item.cancelled).map((item) => ({ item, order: row })));
  const contacts = orders.filter((row, i) => row.contact && orders.findIndex((other) => other.contact?.kind === row.contact?.kind) === i);

  return (
    <div className="mx-auto w-full max-w-[1200px] px-4 pt-11 pb-12 lg:px-6 lg:pt-14 lg:pb-20">
      <div className="lg:grid lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:grid-rows-[auto_1fr] lg:items-start lg:gap-x-14 lg:gap-y-7">
        <div>
          <Slant className={`h-[76px] w-[92px] lg:h-[96px] lg:w-[116px] [&>svg]:size-10 ${cancelled ? "bg-danger-bg text-danger" : "bg-primary text-secondary"}`}>{cancelled ? <CloseIcon /> : <CheckIcon />}</Slant>
          <h1 className="m-0 mt-[22px] text-[36px] leading-[1.08] font-extrabold tracking-[-0.04em] text-secondary lg:text-[56px]">
            {cancelled ? "Захиалга цуцлагдсан" : leasing ? "Шимтгэл орлоо, захиалга үүслээ" : "Төлбөр орлоо, баярлалаа"}
          </h1>
          <p className="tnum mt-3 mb-0 flex flex-wrap items-center gap-x-2 gap-y-1 text-[18px] leading-[1.5] text-ink-2">
            {cancelled ? (order.refundPayoutOn ? refundPayoutLabel(order.refundPayoutOn, order.refundPaid) : "Асуулт байвал бидэнтэй холбогдоно уу.") : `${money(paid)}.`}
            <span>Захиалгын код</span> <CopyCode code={order.code} />
          </p>
          {orders.length > 1 && <p className="tnum mt-1 mb-0 text-[16px] text-ink-2">Тусдаа захиалга: {orders.slice(1).map((row) => row.code).join(", ")}</p>}
        </div>

        {!cancelled && (
          <section className="mt-9 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:mt-0 lg:rounded-[28px] lg:bg-primary-soft lg:p-8">
            <h2 className="m-0 mb-3 text-[20px] font-bold text-secondary lg:text-[26px]">Одоо юу болох вэ</h2>
            <ul className="m-0 list-none p-0">
              {items.map(({ item, order: row }) => (
                <Step key={item.id} icon={isReady(item) ? <BoxIcon /> : <TruckIcon />} title={item.name}>{arrivalOf(item, row)}</Step>
              ))}
              {items.length > 0 && items.every(({ item }) => isReady(item)) ? (
                <Step icon={<BellIcon />} title={leasing ? "Барааны үнээ төлнө" : "Авах аргаа сонгоно"}>
                  {leasing ? "Барааны үнээ бүрэн төлсний дараа авна." : "«Захиалгаа харах» хэсэгт дэлгүүрээс өөрөө авах, эсвэл хүргүүлэхээ сонгоно."}
                </Step>
              ) : <Step icon={<BellIcon />} title="Ирмэгц мэдэгдэнэ">
                {phoneLabel(order.customer.phone)} дугаарт SMS очно. {leasing ? "Барааны үнээ бүрэн төлсний дараа авна." : "Тэр үед авах аргаа сонгож, каргогоо төлнө."}
              </Step>}
            </ul>
          </section>
        )}
        <div className="mt-7 flex flex-wrap gap-2.5 lg:col-start-1 lg:mt-0">
          <Link href={`/t/${order.code}`} className={`${buttonClass({ size: "lg" })} flex-[1_1_200px] lg:flex-none lg:px-9`}>Захиалгаа харах<LinkPending /></Link>
          <Link href="/" className={`${buttonClass({ variant: "outline", size: "lg" })} flex-[1_1_200px] lg:flex-none lg:px-9`}>Дахин бараа үзэх<LinkPending /></Link>
        </div>
      </div>

      <div className="mt-10 grid gap-9 border-t border-line pt-8 lg:grid-cols-2 lg:gap-14">
        <section>
          <h2 className="m-0 mb-3 text-[20px] font-bold text-secondary lg:text-[22px]">Захиалгын хураангуй</h2>
          {orders.map((row) => <div key={row.code} className="flex flex-col gap-6 not-first:mt-8"><OrderItemList order={row} /><OrderMoney order={row} /></div>)}
          {leasing && !cancelled && order.payPlan && <div className="mt-8"><PaySchedule plan={order.payPlan} /></div>}
        </section>
        <div className="flex flex-col gap-6">
          {!cancelled && <TrackQr code={order.code} />}
          {contacts.map((row) => <OrderContact key={row.code} order={row} hours={store?.workHours} />)}
        </div>
      </div>
    </div>
  );
}

const isReady = (item: OrderItem) => item.itemStatus === "arrived" || (item.arrivedQty ?? 0) > 0;

function arrivalOf(item: OrderItem, order: PublicOrder): string {
  if (isReady(item)) return order.isLeasing ? "Бэлэн байна." : "Бэлэн байна. Дэлгүүрээс авах, эсвэл хүргүүлэх боломжтой.";
  const from = order.nextAction?.etaFrom ?? item.arriveFrom;
  const to = order.nextAction?.etaTo ?? item.arriveTo ?? from;
  return from && to ? `${rangeLabel(from, to)}-нд ирнэ.` : `${LEAD_TIME} ирнэ.`;
}

const Step = ({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) => (
  <li className="grid grid-cols-[34px_minmax(0,1fr)] gap-4 border-t border-line py-[18px] lg:border-primary-muted">
    <span className="text-secondary [&>svg]:size-[30px]">{icon}</span>
    <span className="min-w-0">
      <strong className="block text-[18px] leading-[1.3] wrap-break-word">{title}</strong>
      <span className="tnum text-[16px] leading-[1.5] text-ink-2">{children}</span>
    </span>
  </li>
);

const never = () => () => {};

/** Дэлгүүрт ирэхэд ажилтан уншуулах QR: захиалгын хуудасны хаяг. */
function TrackQr({ code }: { code: string }) {
  const origin = useSyncExternalStore(never, () => window.location.origin, () => "");
  return (
    <section className="flex flex-wrap items-center gap-5 rounded-[20px] bg-surface p-5">
      <Qr value={origin ? `${origin}/t/${code}` : code} size={112} />
      <p className="m-0 min-w-0 flex-[1_1_180px] text-[16px] leading-[1.5] text-ink-2">Бараагаа авахдаа энэ кодыг ажилтанд үзүүлнэ.</p>
    </section>
  );
}
