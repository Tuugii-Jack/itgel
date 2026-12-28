"use client";

import type { ReactNode } from "react";
import { Button, Row } from "@/components/ui";
import { CheckIcon, RetryIcon } from "@/components/ui/icons";
import { money } from "@/lib/format";
import { leasingAccountDue, shopDueOf } from "@/lib/leasing";
import { dueParts, type GiveTarget } from "../target";

const box = "p-4 max-lg:rounded-[14px] max-lg:border lg:border-t lg:px-6 lg:py-5";
const sum = (target: GiveTarget, of: (order: GiveTarget["orders"][number]) => number) => target.orders.reduce((total, order) => total + of(order), 0);

/** Барааг өгөхөөс өмнөх төлбөр: хэрэглэгч QPay-ээр, эсвэл дэлгүүрт. Лизинг нь тусдаа данс, энд авахгүй. */
export function DueSection({ target, checked, onCheck, qpay = true, children }: { target: GiveTarget; /** «Шалгах» дарсны дараах хариу. */ checked: boolean; onCheck: () => Promise<unknown>; /** Хэрэглэгч QPay-ээр төлнө. */ qpay?: boolean; /** Төлбөрийн арга сонгох. */ children?: ReactNode }) {
  const { shopDue, leasingDue, orders } = target;
  const unpaid = orders.filter((order) => shopDueOf(order) > 0);
  if (shopDue <= 0 && leasingDue <= 0) {
    return (
      <div className={`flex items-center gap-3 border-ok bg-ok-bg text-ok ${box}`}>
        <CheckIcon />
        <div role="status"><div className="text-[17px] font-bold">{checked ? "Төлбөр бүрэн орсон" : "Төлбөр бүрэн төлөгдсөн"}</div><div className="text-[15px]">Авах мөнгө байхгүй.</div></div>
      </div>
    );
  }
  const amount = "tnum text-[40px] leading-[1.1] font-extrabold tracking-[-0.035em]";
  return (
    <section aria-label="Төлбөр" className={`border-warn-bd bg-warn-bg text-warn ${box}`}>
      {shopDue > 0 && <>
        <div className="text-[16px] font-semibold">Эхлээд төлөх ёстой</div>
        <div className={amount}>{money(shopDue)}</div>
        <p className="mt-1.5 mb-0 text-[15px] leading-[1.45]">{dueParts(orders)}.{qpay && " Хэрэглэгч захиалгынхаа хуудаснаас QPay-ээр төлнө. Төлбөр орсны дараа бараагаа өгнө."}</p>
        {unpaid.length > 1 && <ul className="tnum mt-2 mb-0 list-none p-0 text-[15px] font-semibold">{unpaid.map((order) => <li key={order.code}>{order.title}, {money(shopDueOf(order))}</li>)}</ul>}
        {children}
      </>}
      {leasingDue > 0 && <div className={shopDue > 0 ? "mt-4 border-t border-warn-bd pt-4" : ""}>
        <div className="text-[16px] font-semibold">Лизингийн үлдэгдэл</div>
        <div className={shopDue > 0 ? "tnum text-[22px] font-bold" : amount}>{money(leasingDue)}</div>
        <p className="mt-1.5 mb-0 text-[15px] leading-[1.45]">Лизингийн дансанд төлнө. Дэлгүүрийн кассанд бүү ав.</p>
      </div>}
      <Button variant="outline" className="mt-3.5 border-warn! max-lg:w-full" busyText="Шалгаж байна…" onClick={onCheck}><RetryIcon />Төлсөн эсэхийг шалгах</Button>
      {checked && <p role="status" className="mt-2.5 mb-0 text-[15px] font-semibold">Төлбөр хараахан ороогүй байна.</p>}
      <details className="mt-2 text-ink-2">
        <summary className="flex min-h-11 cursor-pointer items-center text-[15px] font-semibold text-ink">Төлбөрийн задаргаа</summary>
        <div className="flex flex-col gap-1.5 pb-1">
          {([
            ["Бараа", sum(target, (order) => (order.isLeasing ? 0 : order.subtotal))],
            ["Бараа (лизинг)", sum(target, (order) => (order.isLeasing ? order.subtotal : 0))],
            ["Хүргэлт", sum(target, (order) => order.deliveryFee)],
            ["Карго", sum(target, (order) => order.cargoFee ?? 0)],
            ["Агуулахын хураамж", sum(target, (order) => order.storageFee)],
          ] as const).map(([label, value]) => value > 0 && <Row key={label} label={label} value={money(value)} />)}
          {sum(target, (order) => (order.isLeasing ? 0 : order.paidAmount)) > 0 && <Row label="Төлсөн" value={`−${money(sum(target, (order) => (order.isLeasing ? 0 : order.paidAmount)))}`} />}
          <Row label="Дэлгүүрт авах" value={<strong>{money(shopDue)}</strong>} />
          {leasingDue > 0 && <Row label="Лизингийн данс" value={money(sum(target, (order) => leasingAccountDue(order)))} />}
          {sum(target, (order) => order.storageFee) > 0 && <p className="m-0 text-[14px] leading-[1.45]">Үнэгүй хоног барааны мөр бүтэн ирсэн өдрөөс. Олгоогүй үлдсэн ширхэгт одоогийн тариф. Хэсэгчлэн олгоход хугацаа дахин эхлэхгүй.</p>}
        </div>
      </details>
    </section>
  );
}
