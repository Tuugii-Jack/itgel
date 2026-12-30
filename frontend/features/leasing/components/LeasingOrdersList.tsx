"use client";

import { memo, type MouseEvent, type ReactNode } from "react";
import { LinkButton } from "@/components/ui";
import { customerNameLabel, dayLabel, money, phoneLabel } from "@/lib/format";
import type { LeasingSmsKind } from "@/lib/leasing";
import { PAY_TEXT } from "@/lib/orderPayLine";
import { useWide } from "@/lib/useWide";
import type { AdminOrderRow } from "@/types";
import { goodsState, nowDue, paidOf } from "../goods";
import { canRemind } from "../hooks/useScheduleSms";
import { PaidBar } from "./PaidBar";

type Shared = {
  /** Сануулга илгээдэг жагсаалт: сонгох нүд, мессежээ харах товчтой. */
  kind?: LeasingSmsKind;
  /** Мөрүүд одоогийн шүүлтийнх биш: сонгож болохгүй. */
  locked: boolean;
  onToggle: (id: string) => void;
  onOpen: (id: string) => void;
  onMessage: (id: string) => void;
};
type RowProps = Shared & { order: AdminOrderRow; selected: boolean; custom: boolean };

const box = "shrink-0 cursor-pointer accent-secondary disabled:cursor-default disabled:opacity-40";

/** Шинэ цонхонд нээж болох жинхэнэ холбоос. Энгийн даралт жагсаалтаа хадгалж нээнэ. */
function OpenLink({ id, onOpen, className, children }: { id: string; onOpen: (id: string) => void; className: string; children: ReactNode }) {
  const open = (event: MouseEvent) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    onOpen(id);
  };
  return <a href={`/workspace/leasing?order=${encodeURIComponent(id)}`} onClick={open} className={className}>{children}</a>;
}

/** Огноо нь мөрөндөө тусдаа бичээстэй: энд зөвхөн бараа. */
const goodsOf = (order: AdminOrderRow) => order.title.replace(/, \d+-р сарын \d+$/, "");
const labelOf = (order: AdminOrderRow) => `${customerNameLabel(order.customer.name)}, ${order.title}`;

function Check({ order, selected, locked, onToggle, className }: Pick<RowProps, "order" | "selected" | "locked" | "onToggle"> & { className: string }) {
  return <input type="checkbox" aria-label={`${labelOf(order)} сонгох`} checked={selected} disabled={locked || !canRemind(order)} onChange={() => onToggle(order.id)} className={`${box} ${className}`} />;
}

const Message = ({ order, custom, onMessage }: Pick<RowProps, "order" | "custom" | "onMessage">) =>
  canRemind(order) && <LinkButton aria-label={`${labelOf(order)} мессеж харах`} onClick={() => onMessage(order.id)} className="shrink-0 self-start text-[14px] max-sm:-my-2.5">{custom ? "Зассан мессеж" : "Мессеж"}</LinkButton>;

/** Захиалсан өдөр. Бэлэн борлуулалт, шимтгэл дутуу, мессеж илгээх боломжгүй бол хамт хэлнэ. */
const noteOf = (order: AdminOrderRow, kind?: LeasingSmsKind): string => [
  `Захиалсан ${dayLabel(order.createdAt)}`,
  order.isResale && "бэлэн борлуулалт",
  order.isLeasing && !order.leasingFeePaid && `шимтгэл ${money(order.leasingFee ?? 0)} төлөөгүй`,
  kind && order.isLeasing && !canRemind(order) && "SMS илгээх боломжгүй",
].filter(Boolean).join(", ");

const Paid = ({ order }: Pick<RowProps, "order">) => <span className="tnum text-[15px] text-ink-2"><strong className="font-bold text-ink">{money(paidOf(order))}</strong> / {money(order.subtotal)}</span>;

function Due({ order, kind, big }: Pick<RowProps, "order" | "kind"> & { big: string }) {
  const { amount, label, tone } = nowDue(order, kind);
  return (
    <span className="tnum block text-right">
      {amount !== null && <strong className={`block leading-tight font-bold ${big}`}>{money(amount)}</strong>}
      <span className={`block text-[15px] font-semibold ${PAY_TEXT[tone]}`}>{label}</span>
      {amount !== null && amount !== order.dueAmount && <span className="block text-[14px] text-ink-2">Нийт {money(order.dueAmount)}</span>}
    </span>
  );
}

const TableRow = memo(function TableRow({ order, selected, custom, kind, locked, onToggle, onOpen, onMessage }: RowProps) {
  const goods = goodsState(order.status);
  const cell = "border-b border-line p-3 align-middle group-last:border-b-0";
  return (
    <tr className="group hover:bg-surface">
      {kind && <td className={`${cell} pl-5`}><Check order={order} selected={selected} locked={locked} onToggle={onToggle} className="block size-5" /></td>}
      <td className={`${cell} ${kind ? "" : "pl-5"}`}>
        <OpenLink id={order.id} onOpen={onOpen} className="block text-[16px] font-bold wrap-anywhere text-ink no-underline hover:underline">{customerNameLabel(order.customer.name)}</OpenLink>
        <span className="tnum block text-[15px] whitespace-nowrap text-ink-2">{phoneLabel(order.customer.phone)}</span>
        <OpenLink id={order.id} onOpen={onOpen} className="tnum wrap-anywhere text-secondary">{goodsOf(order)}</OpenLink>
      </td>
      <td className={cell}><PaidBar paid={paidOf(order)} total={order.subtotal} /><span className="mt-[7px] block"><Paid order={order} /></span><span className="tnum block text-[14px] text-ink-2">{noteOf(order, kind)}</span></td>
      <td className={cell}><Due order={order} kind={kind} big="text-[17px]" /></td>
      <td className={`${cell} pr-5`}><span className={`block text-[15px] font-semibold ${PAY_TEXT[goods.tone]}`}>{goods.label}</span>{kind && <Message order={order} custom={custom} onMessage={onMessage} />}</td>
    </tr>
  );
});

const OrderCard = memo(function OrderCard({ order, selected, custom, kind, locked, onToggle, onOpen, onMessage }: RowProps) {
  const goods = goodsState(order.status);
  return (
    <li className="flex min-w-0 flex-col justify-between rounded-[14px] border border-line bg-bg p-3.5">
      <div className="flex items-start gap-3">
        {kind && <label className="-m-2.5 grid size-[46px] shrink-0 place-items-center"><Check order={order} selected={selected} locked={locked} onToggle={onToggle} className="size-[26px]" /></label>}
        <OpenLink id={order.id} onOpen={onOpen} className="press -m-1 min-w-0 flex-1 rounded-[10px] p-1 text-ink no-underline active:bg-primary-soft">
          <strong className="block text-[17px] leading-snug font-bold wrap-anywhere text-secondary">{customerNameLabel(order.customer.name)}</strong>
          <span className="tnum block text-[15px] text-ink-2">{phoneLabel(order.customer.phone)}</span>
          <span className="tnum block text-[14px] wrap-anywhere text-ink-2">{goodsOf(order)}</span>
        </OpenLink>
        <div className="shrink-0"><Due order={order} kind={kind} big="text-[18px]" /></div>
      </div>
      <div className="mt-3">
        <PaidBar paid={paidOf(order)} total={order.subtotal} />
        <div className="mt-[7px] flex justify-between gap-3"><Paid order={order} /><span className={`text-[15px] font-semibold ${PAY_TEXT[goods.tone]}`}>{goods.label}</span></div>
        <div className="mt-0.5 flex justify-between gap-3"><span className="tnum text-[14px] text-ink-2">{noteOf(order, kind)}</span>{kind && <Message order={order} custom={custom} onMessage={onMessage} />}</div>
      </div>
    </li>
  );
});

/** Компьютерт хүснэгт, утас, таблетад карт. */
export function LeasingOrdersList({ orders, isOn, isCustom, allOn, onToggleAll, ...shared }: Shared & {
  orders: AdminOrderRow[];
  isOn: (order: AdminOrderRow) => boolean;
  isCustom: (order: AdminOrderRow) => boolean;
  allOn: boolean;
  onToggleAll: (on: boolean) => void;
}) {
  const wide = useWide();
  const { kind, locked } = shared;
  const row = (order: AdminOrderRow) => ({ ...shared, order, selected: !locked && isOn(order), custom: isCustom(order) });
  if (!wide) return <ul className="m-0 grid list-none grid-cols-1 gap-2.5 p-0 md:grid-cols-2">{orders.map((order) => <OrderCard key={order.id} {...row(order)} />)}</ul>;
  const head = "border-b border-line bg-surface p-3 text-left text-[14px] font-semibold text-ink-2";
  return (
    <table className="w-full table-fixed border-separate border-spacing-0 text-[15px] leading-[1.4]">
      <thead>
        <tr>
          {kind && <th className={`${head} w-[52px] pl-5`}><input type="checkbox" aria-label="Бүгдийг сонгох" disabled={locked || !orders.some(canRemind)} checked={allOn} onChange={(event) => onToggleAll(event.target.checked)} className={`${box} block size-5`} /></th>}
          <th className={`${head} ${kind ? "" : "pl-5"}`}>Хэрэглэгч</th><th className={`${head} w-[30%]`}>Төлсөн</th><th className={`${head} w-[150px] text-right!`}>Одоо төлөх</th><th className={`${head} w-[122px] pr-5`}>Бараа</th>
        </tr>
      </thead>
      <tbody>{orders.map((order) => <TableRow key={order.id} {...row(order)} />)}</tbody>
    </table>
  );
}
