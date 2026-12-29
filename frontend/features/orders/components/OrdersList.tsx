"use client";

import Link from "next/link";
import { memo, type MouseEvent, type ReactNode } from "react";
import { BATCH_STAGE_LABEL, LeasingBadge, OrderBadge } from "@/components/admin/shared";
import { Badge, buttonClass, LinkPending } from "@/components/ui";
import { PhoneIcon } from "@/components/ui/icons";
import { customerNameLabel, money, phoneLabel, recentInline, recentLabel } from "@/lib/format";
import { orderPayLine, PAY_TEXT } from "@/lib/orderPayLine";
import { useWide } from "@/lib/useWide";
import type { AdminOrderRow } from "@/types";
import { doneAt, gotBy, owes } from "../lib/stage";
import { UnpaidActions } from "./UnpaidActions";

type Shared = {
  deleted: boolean;
  /** Сонгох нүд харагдах эсэх. */
  selectable: boolean;
  /** Мөрүүд одоогийн шүүлтийнх биш: сонгож болохгүй. */
  locked: boolean;
  onToggle: (id: string) => void;
  onOpen: (id: string) => void;
  /** ADMIN «Төлөөгүй» жагсаалтад: мөрөөс нь төлбөр бүртгэнэ, «Захиалсан»-д оруулна. */
  onUnpaidChanged?: () => unknown;
};
type RowProps = Shared & { order: AdminOrderRow; selected: boolean };

/** Өдөр нь мөрөндөө тусдаа бичээстэй: гарчгаас зөвхөн барааг нь. */
const goodsOf = (order: AdminOrderRow) => order.title.replace(/, \d+-р сарын \d+$/, "");
const labelOf = (order: AdminOrderRow) => `${customerNameLabel(order.customer.name)}, ${order.title}`;

const box = "size-5 shrink-0 cursor-pointer accent-secondary disabled:cursor-default disabled:opacity-40";

function progressNote(order: AdminOrderRow, deleted: boolean): string {
  if (deleted) return order.daysLeft != null ? `${order.daysLeft} хоногийн дараа устна` : "Устахгүй: төлбөр, QPay бүртгэлтэй";
  // Дууссан, эсвэл бүгдийг нь өгчихсөн: яаж авсан, хэн хүргэсэн.
  if (order.completion?.handed) return gotBy(order.completion);
  if (order.status === "ARRIVED") return order.fulfilment === "DELIVERY" ? "Хүргэлт сонгосон" : order.fulfilment === "PICKUP" ? "Өөрөө ирж авна" : "Авах аргаа сонгоогүй";
  if (order.batch) return `${order.batch.name}, ${BATCH_STAGE_LABEL[order.batch.stage].toLowerCase()}`;
  return order.status === "CONFIRMED" ? "Багцад ороогүй" : "";
}

const when = (order: AdminOrderRow, deleted: boolean) => `${deleted && order.deletedAt ? `Устгасан ${recentInline(order.deletedAt)}` : order.completion?.done ? doneAt(order.completion) : recentLabel(order.createdAt)}, ${order.itemCount} ш`;
/** Дууссан захиалгад төлсөн дүн нь: бараа, карго, хураамж бүгд орно. */
const sumOf = (order: AdminOrderRow) => money(order.completion?.done ? order.paidAmount - order.refundedAmount : order.subtotal);
const StageBadge = ({ order }: { order: AdminOrderRow }) => (order.completion?.done ? <Badge tone="ok">Дууссан</Badge> : owes(order) ? <Badge tone="warn">Төлбөр дутуу</Badge> : <OrderBadge status={order.status} label={order.statusLabel} />);

/** Шинэ цонхонд нээж болох жинхэнэ холбоос. Энгийн даралт жагсаалтаа хадгалж нээнэ. */
function OpenLink({ order, onOpen, className, children, label }: { order: AdminOrderRow; onOpen: (id: string) => void; className: string; children: ReactNode; label?: string }) {
  const open = (event: MouseEvent) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    onOpen(order.id);
  };
  return <a href={`/workspace/shop?order=${order.id}`} aria-label={label} onClick={open} className={className}>{children}</a>;
}

function Action({ order, deleted, onOpen, onUnpaidChanged }: { order: AdminOrderRow; deleted: boolean } & Pick<Shared, "onOpen" | "onUnpaidChanged">) {
  if (onUnpaidChanged && !deleted && order.status === "NEW" && order.dueAmount > 0) return <span className="flex flex-wrap justify-end gap-2"><UnpaidActions id={order.id} title={order.title} customer={order.customer.name} due={order.dueAmount} onChanged={onUnpaidChanged} /></span>;
  if (!deleted && order.status === "ARRIVED") {
    return <Link href={`/workspace/shop/handover?person=${order.customer.id}`} prefetch={false} className={buttonClass({ size: "sm" })}>Олгох<LinkPending /></Link>;
  }
  return <OpenLink order={order} onOpen={onOpen} className={buttonClass({ size: "sm", variant: "outline" })} label={`${labelOf(order)} нээх`}>Нээх</OpenLink>;
}

const TableRow = memo(function TableRow({ order, selected, selectable, locked, deleted, onToggle, onOpen, onUnpaidChanged }: RowProps) {
  const pay = orderPayLine(order);
  const cell = "border-b border-line p-3 align-middle";
  return (
    <tr className={selected ? "bg-primary-soft" : "hover:bg-surface"}>
      {selectable && <td className={`${cell} w-12 pl-5`}><input type="checkbox" aria-label={`${labelOf(order)} сонгох`} checked={selected} disabled={locked} onChange={() => onToggle(order.id)} className={box} /></td>}
      <td className={`${cell} ${selectable ? "" : "pl-5"}`}>
        <OpenLink order={order} onOpen={onOpen} className="tnum inline-flex min-h-7 items-center text-[16px] font-bold wrap-anywhere text-secondary no-underline hover:underline">{goodsOf(order)}</OpenLink>
        <div className="tnum flex flex-wrap items-center gap-2 text-[14px] text-ink-2">{when(order, deleted)}{order.isLeasing && <LeasingBadge />}</div>
      </td>
      <td className={cell}>
        <div className="text-[16px] font-semibold">{customerNameLabel(order.customer.name)}</div>
        <a href={`tel:${order.customer.phone}`} className="tnum text-ink-2 no-underline hover:underline">{phoneLabel(order.customer.phone)}</a>
      </td>
      <td className={cell}><div className="tnum text-[16px] font-bold">{sumOf(order)}</div><div className={`tnum font-semibold ${PAY_TEXT[pay.tone]}`}>{pay.label}</div></td>
      <td className={cell}><StageBadge order={order} /><div className="mt-1 max-w-[230px] truncate text-[14px] text-ink-2">{progressNote(order, deleted)}</div></td>
      <td className={`${cell} pr-5 text-right`}><Action order={order} deleted={deleted} onOpen={onOpen} onUnpaidChanged={onUnpaidChanged} /></td>
    </tr>
  );
});

const OrderCard = memo(function OrderCard({ order, selected, selectable, locked, deleted, onToggle, onOpen, onUnpaidChanged }: RowProps) {
  const pay = orderPayLine(order), unpaid = onUnpaidChanged && order.status === "NEW" && order.dueAmount > 0;
  return (
    <li className={`flex flex-col rounded-[14px] border bg-bg ${selected ? "border-secondary" : "border-line"}`}>
      <div className="flex flex-1 items-center gap-3 pr-3.5 pl-3.5">
        {selectable && <label className="-m-2 grid size-11 shrink-0 place-items-center"><input type="checkbox" aria-label={`${labelOf(order)} сонгох`} checked={selected} disabled={locked} onChange={() => onToggle(order.id)} className={box} /></label>}
        <OpenLink order={order} onOpen={onOpen} className="press min-w-0 flex-1 rounded-[10px] pt-3.5 pb-3 text-ink no-underline active:bg-primary-soft">
          <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1"><strong className="min-w-0 text-[17px] font-bold wrap-anywhere">{customerNameLabel(order.customer.name)}</strong><StageBadge order={order} />{order.isLeasing && <LeasingBadge />}</span>
          <span className="tnum mt-1 block text-[14px] text-ink-2"><span className="wrap-anywhere text-ink">{goodsOf(order)}</span>, {when(order, deleted)}</span>
          <span className="block truncate text-[14px] text-ink-2 empty:hidden">{progressNote(order, deleted)}</span>
        </OpenLink>
        {order.customer.phone && <a href={`tel:${order.customer.phone}`} aria-label={`${customerNameLabel(order.customer.name)} руу залгах`} className="press grid size-12 shrink-0 place-items-center rounded-[12px] bg-primary-soft text-secondary active:bg-primary-muted"><PhoneIcon /></a>}
      </div>
      <div className="flex min-h-14 flex-wrap items-center justify-between gap-2.5 border-t border-line px-3.5 py-1.5">
        <span className="tnum min-w-0"><strong className="text-[17px] font-bold">{sumOf(order)}</strong> <span className={`text-[14px] font-semibold ${PAY_TEXT[pay.tone]}`}>{pay.label}</span></span>
        {!deleted && (unpaid || order.status === "ARRIVED") && <Action order={order} deleted={deleted} onOpen={onOpen} onUnpaidChanged={onUnpaidChanged} />}
      </div>
    </li>
  );
});

/** Компьютерт хүснэгт, утас, таблетад карт. */
export function OrdersList({ orders, selected, picking, onToggleAll, ...shared }: Omit<Shared, "selectable"> & {
  orders: AdminOrderRow[];
  selected: ReadonlySet<string>;
  /** Сонгох эрхтэй. Утсанд «Сонгох» дарсны дараа л нүд гарна. */
  picking: { allowed: boolean; onPhone: boolean };
  onToggleAll: (checked: boolean) => void;
}) {
  const wide = useWide();
  if (!wide) {
    return (
      <ul className="m-0 grid list-none grid-cols-1 gap-2.5 p-0 md:grid-cols-2">
        {orders.map((order) => <OrderCard key={order.id} {...shared} order={order} selected={selected.has(order.id)} selectable={picking.allowed && picking.onPhone} />)}
      </ul>
    );
  }
  const head = "border-b border-line bg-surface p-3 text-left text-[14px] font-semibold text-ink-2";
  return (
    <table className="w-full border-separate border-spacing-0 text-[15px] leading-[1.4]">
      <thead>
        <tr>
          {picking.allowed && <th className={`${head} pl-5`}><input type="checkbox" aria-label="Бүгдийг сонгох" disabled={shared.locked} checked={orders.length > 0 && orders.every((order) => selected.has(order.id))} onChange={(event) => onToggleAll(event.target.checked)} className={box} /></th>}
          <th className={`${head} ${picking.allowed ? "" : "pl-5"}`}>Захиалга</th><th className={head}>Хэрэглэгч</th><th className={head}>Төлбөр</th><th className={head}>Барааны явц</th><th className={`${head} pr-5`}><span className="sr-only">Үйлдэл</span></th>
        </tr>
      </thead>
      <tbody>{orders.map((order) => <TableRow key={order.id} {...shared} order={order} selected={selected.has(order.id)} selectable={picking.allowed} />)}</tbody>
    </table>
  );
}
