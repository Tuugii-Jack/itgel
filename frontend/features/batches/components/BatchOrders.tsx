"use client";

import { memo, useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import { CallButton, OrderBadge, Panel } from "@/components/admin/shared";
import { Button, buttonClass, Confirm, Empty, ErrorNote, Notice } from "@/components/ui";
import { customerNameLabel, money, phoneLabel } from "@/lib/format";
import { PAY_TEXT } from "@/lib/orderPayLine";
import { PAYMENT_LABEL } from "@/lib/payment";
import { useWide } from "@/lib/useWide";
import type { AdminBatchDetail, BatchOrderRow } from "@/types";
import { smsStage } from "../stage";
import { ArrivalSms } from "./ArrivalSms";

type Act = (id: string) => Promise<boolean>;
type RowProps = { order: BatchOrderRow; batchId: string; kind: "omit" | "reinstate" | null; failure?: string; onOpen: (id: string) => void; onAct: Act };

/** Агуулахад хэд нь ирсэн, хэд нь олгосон. */
const goods = (order: BatchOrderRow) => (order.handedOver ? "Олгосон" : order.handedOverPartial ? `${order.handedOverPieces} ш олгосон` : `${order.arrivedPieces ?? 0} / ${order.itemCount} ш ирсэн`);
const pay = (order: BatchOrderRow) => (order.dueAmount > 0 ? { text: (order.paidAmount ?? 0) > 0 ? `${money(order.dueAmount)} дутуу` : "Төлөөгүй", tone: "warn" as const } : { text: PAYMENT_LABEL[order.paymentState], tone: order.paymentState === "PAID" ? ("ok" as const) : ("neutral" as const) });

function OpenLink({ order, batchId, onOpen, className, children, label }: { order: BatchOrderRow; batchId: string; onOpen: (id: string) => void; className: string; children: React.ReactNode; label?: string }) {
  const open = (event: MouseEvent) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    onOpen(order.id);
  };
  return <a href={`/workspace/shop/batches?batch=${batchId}&tab=orders&order=${order.id}`} aria-label={label} onClick={open} className={className}>{children}</a>;
}

const labelOf = (order: BatchOrderRow) => `${customerNameLabel(order.customer.name)}, ${order.title}`;

function useAct({ order, kind, onAct }: Pick<RowProps, "order" | "kind" | "onAct">) {
  const [asking, setAsking] = useState(false);
  const omit = kind === "omit";
  // Төлбөр нь ороогүй захиалгыг сервер буцаан оруулахгүй.
  const blocked = kind === "reinstate" && order.dueAmount > 0;
  const button = kind && !asking && <Button size="sm" variant={omit ? "danger" : "soft"} disabled={blocked} onClick={() => setAsking(true)}>{omit ? "Хасах" : "Дахин оруулах"}</Button>;
  const question = kind && asking && (
    <Confirm question={omit ? `${labelOf(order)}: багцаас хасах уу?` : `${labelOf(order)}: багцад дахин оруулах уу?`} yes={omit ? "Тийм, хасах" : "Тийм, оруулах"} busyText={omit ? "Хасаж байна…" : "Оруулж байна…"} danger={omit} onNo={() => setAsking(false)} onYes={async () => { if (await onAct(order.id)) setAsking(false); }}>
      {omit ? "Захиалга цуцлагдахгүй. Төлбөр нь орвол дахин оруулж болно." : "Төлбөр нь орсон тул хүлээж авахад бэлэн болно."}
    </Confirm>
  );
  return { button, question, blocked };
}

const TableRow = memo(function TableRow(props: RowProps) {
  const { order, batchId, failure, onOpen } = props;
  const { button, question } = useAct(props);
  const line = pay(order);
  const cell = "border-t border-line p-3 align-middle";
  return (
    <>
      <tr className="hover:bg-surface">
        <td className={`${cell} pl-5`}><OpenLink order={order} batchId={batchId} onOpen={onOpen} className="tnum text-[16px] font-bold wrap-anywhere text-secondary no-underline hover:underline">{order.title}</OpenLink></td>
        <td className={cell}><span className="block text-[16px] font-semibold wrap-anywhere">{customerNameLabel(order.customer.name)}</span><a href={`tel:${order.customer.phone ?? ""}`} className="tnum text-ink-2 no-underline hover:underline">{phoneLabel(order.customer.phone)}</a></td>
        <td className={cell}><span className="tnum block text-[16px] font-bold">{money(order.subtotal)}</span><span className={`tnum font-semibold ${PAY_TEXT[line.tone]}`}>{line.text}</span></td>
        <td className={`${cell} tnum`}>{money(order.cargoFee ?? 0)}</td>
        <td className={cell}><OrderBadge status={order.status} label={order.statusLabel} /><span className="tnum mt-1 block text-[14px] text-ink-2">{goods(order)}{order.warehouseArrived && !order.handedOver ? (order.notified ? ", SMS явсан" : ", SMS яваагүй") : ""}</span></td>
        <td className={`${cell} pr-5 text-right`}><span className="inline-flex gap-2">{button}<OpenLink order={order} batchId={batchId} onOpen={onOpen} label={`${labelOf(order)} нээх`} className={buttonClass({ size: "sm", variant: "outline" })}>Нээх</OpenLink></span></td>
      </tr>
      {(question || failure) && <tr><td colSpan={6} className="px-5 pb-4">{question}{failure && <div className="mt-3"><ErrorNote>{failure}</ErrorNote></div>}</td></tr>}
    </>
  );
});

const Card = memo(function Card(props: RowProps) {
  const { order, batchId, failure, onOpen } = props;
  const { button, question } = useAct(props);
  const line = pay(order);
  return (
    <li className="flex flex-col rounded-[14px] border border-line bg-bg">
      <div className="flex flex-1 items-center gap-3 px-3.5">
        <OpenLink order={order} batchId={batchId} onOpen={onOpen} className="press min-w-0 flex-1 rounded-[10px] pt-3.5 pb-3 text-ink no-underline active:bg-primary-soft">
          <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1"><strong className="min-w-0 text-[17px] wrap-anywhere">{customerNameLabel(order.customer.name)}</strong><OrderBadge status={order.status} label={order.statusLabel} /></span>
          <span className="tnum mt-1 block text-[15px] text-ink-2">{order.title}, {goods(order)}{order.warehouseArrived && !order.handedOver ? (order.notified ? ", SMS явсан" : ", SMS яваагүй") : ""}</span>
          {(order.cargoFee ?? 0) > 0 && <span className="tnum block text-[15px] text-ink-2">Карго {money(order.cargoFee ?? 0)}</span>}
        </OpenLink>
        <CallButton name={order.customer.name} phone={order.customer.phone} />
      </div>
      <div className="flex min-h-14 items-center justify-between gap-2.5 border-t border-line px-3.5 py-1.5"><span className="tnum min-w-0"><strong className="text-[17px]">{money(order.subtotal)}</strong> <span className={`text-[14px] font-semibold ${PAY_TEXT[line.tone]}`}>{line.text}</span></span>{button}</div>
      {(question || failure) && <div className="flex flex-col gap-3 border-t border-line p-3">{question}{failure && <ErrorNote>{failure}</ErrorNote>}</div>}
    </li>
  );
});

function Rows({ orders, ...shared }: Omit<RowProps, "order" | "failure"> & { orders: BatchOrderRow[]; failureOf: (key: string) => string | undefined }) {
  const wide = useWide();
  const { failureOf, ...props } = shared;
  if (!wide) return <ul className="m-0 grid list-none grid-cols-1 gap-2.5 p-0 md:grid-cols-2">{orders.map((order) => <Card key={order.id} {...props} order={order} failure={failureOf(`order:${order.id}`)} />)}</ul>;
  return (
    <Panel className="overflow-clip">
      <table className="w-full border-separate border-spacing-0 text-[15px] leading-[1.4]">
        <thead><tr className="bg-surface text-left text-[14px] text-ink-2">{["Захиалга", "Хэрэглэгч", "Төлбөр", "Карго", "Барааны явц"].map((name, i) => <th key={name} className={`p-3 font-semibold ${i === 0 ? "pl-5" : ""}`}>{name}</th>)}<th className="pr-5"><span className="sr-only">Үйлдэл</span></th></tr></thead>
        <tbody>{orders.map((order) => <TableRow key={order.id} {...props} order={order} failure={failureOf(`order:${order.id}`)} />)}</tbody>
      </table>
    </Panel>
  );
}

export function BatchOrders({ batch, failureOf, onOpen, onOmit, onReinstate, onSmsSent }: { batch: AdminBatchDetail; failureOf: (key: string) => string | undefined; onOpen: (id: string) => void; onOmit: Act; onReinstate: Act; onSmsSent: () => Promise<unknown> }) {
  // Мөр бүр `memo`: үйлдлийн функц зураг бүрд солигдохгүй байх ёстой.
  const latest = useRef({ onOmit, onReinstate });
  useEffect(() => { latest.current = { onOmit, onReinstate }; }, [onOmit, onReinstate]);
  const omit = useCallback((id: string) => latest.current.onOmit(id), []);
  const reinstate = useCallback((id: string) => latest.current.onReinstate(id), []);
  const canOmit = batch.stage === "IN_TRANSIT";
  const unpaid = batch.orders.filter((order) => (order.paidAmount ?? 0) < order.subtotal).length;
  const omitted = batch.omittedOrders ?? [];
  return (
    <div className="flex flex-col gap-4 lg:gap-5">
      {smsStage(batch.stage) && <ArrivalSms batch={batch} onSent={onSmsSent} />}
      <p className="tnum m-0 text-[15px] text-ink-2">{batch.orders.length} захиалга. Барааны дүн {money(batch.totalValue)}, карго {money(batch.totalCargo ?? 0)}. Карго нь бараа, лизингийн төлбөрөөс тусдаа.</p>
      {unpaid > 0 && <Notice tone="warn" title={`${unpaid} захиалгын төлбөр дутуу`}>{canOmit ? "Урагшлуулахгүй бол «Хасах» дарна." : null}</Notice>}
      {batch.orders.length === 0 ? <Panel><Empty>Захиалга алга. Хаагдсан бараа нэмэхэд захиалгууд нь энд орно.</Empty></Panel> : <Rows orders={batch.orders} batchId={batch.id} kind={canOmit ? "omit" : null} failureOf={failureOf} onOpen={onOpen} onAct={omit} />}
      {omitted.length > 0 && <>
        <div><h2 className="m-0 text-[19px] font-bold text-secondary">Хассан захиалга</h2><p className="mt-1 mb-0 text-[15px] text-ink-2">Төлбөр ороогүй тул хассан. Мөнгө нь хожуу орсон ч дахин оруулж болно.</p></div>
        <Rows orders={omitted} batchId={batch.id} kind={batch.stage === "DONE" ? null : "reinstate"} failureOf={failureOf} onOpen={onOpen} onAct={reinstate} />
      </>}
    </div>
  );
}
