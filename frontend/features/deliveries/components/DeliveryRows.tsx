"use client";

import { memo, useState } from "react";
import { CallButton } from "@/components/admin/shared";
import { ProductImage } from "@/components/ProductImage";
import { Button, Confirm, ErrorNote, Spinner } from "@/components/ui";
import { CheckIcon } from "@/components/ui/icons";
import { customerNameLabel, dayLabel, money, phoneLabel, weekdayShort } from "@/lib/format";
import { areaOf, formatPlaceLine } from "@/lib/locations";
import { selectionValues } from "@/lib/options";
import { useWide } from "@/lib/useWide";
import type { AdminDelivery, CourierBoard } from "@/types";
import type { DeliveryPatch } from "../hooks/useDeliveries";

type Shared = {
  canWrite: boolean;
  /** Мөрүүд одоогийн өдөр, шүүлтийнх биш: юу ч хийж болохгүй. */
  locked: boolean;
  showDay: boolean;
  board: CourierBoard | null;
  onSave: (row: AdminDelivery, patch: DeliveryPatch) => Promise<boolean>;
};
type RowProps = Shared & { row: AdminDelivery; failure?: string };

/** Барааны жижиг зураг нь ижил төстэй өнгө, кодыг андуурахаас хамгаална. */
const Goods = ({ row }: { row: AdminDelivery }) => (
  <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
    {(row.order.items ?? []).map((item, i) => (
      <li key={i} className="flex items-center gap-2.5">
        <ProductImage src={item.image} alt="" sizes="44px" className="size-11 shrink-0 rounded-[8px]" />
        <span className="tnum min-w-0 wrap-anywhere">{[item.name, selectionValues(item.selections, item.size, item.color)].filter(Boolean).join(" ")}, {item.qty} ш</span>
      </li>
    ))}
  </ul>
);

const BY_PLACE = "place", TYPED = "typed";
/** «Б. Болд (дүүргээр)» — дүүргийн хуваариар, доорх нэрс — гараар. Сонгомогц хадгална, алдвал өмнөх нь буцаж харагдана. */
function CourierSelect({ row, board, locked, onSave }: RowProps) {
  const [wanted, setWanted] = useState<string | null>(null);
  const active = board?.couriers.filter((courier) => courier.isActive) ?? [];
  const typed = row.courierManual && !row.courierId, known = active.some((courier) => courier.id === row.courierId);
  const owner = active.find((courier) => courier.areas.includes(areaOf(row.district)))?.name ?? (row.courierManual ? null : row.courierName);
  const current = typed ? TYPED : row.courierManual && row.courierId ? row.courierId : BY_PLACE;
  const pick = async (value: string) => {
    if (value === current || value === TYPED) return;
    setWanted(value);
    await onSave(row, { courierId: value === BY_PLACE ? null : value });
    setWanted(null);
  };
  return (
    <span className="relative block min-w-0">
      <select
        aria-label={`${customerNameLabel(row.order.customer.name)}, хүргэгч`} aria-busy={wanted !== null} value={wanted ?? current} disabled={locked || !board || wanted !== null} onChange={(event) => void pick(event.target.value)}
        className={`h-11 w-full min-w-0 rounded-[10px] border bg-bg px-3 text-[15px] disabled:bg-surface-2 ${!row.courierName ? "border-warn font-semibold text-warn" : "border-muted"}`}
      >
        <option value={BY_PLACE}>{owner ? `${owner} (дүүргээр)` : "Хуваарилаагүй"}</option>
        {typed && <option value={TYPED}>{row.courierName}</option>}
        {row.courierId && row.courierManual && !known && <option value={row.courierId}>{row.courierName}</option>}
        {active.map((courier) => <option key={courier.id} value={courier.id}>{courier.name}</option>)}
      </select>
      {wanted !== null && <Spinner className="absolute top-3 right-8 size-5 text-secondary" />}
    </span>
  );
}

const Late = ({ row }: { row: AdminDelivery }) => row.overdue && <span className="tnum mt-1 inline-block rounded-[6px] bg-danger-bg px-2 py-0.5 text-[14px] font-semibold text-danger">Хоцорсон, {dayLabel(row.scheduledDay)}</span>;

/** Буцаах боломжгүй: сервер захиалгыг хүлээлгэн өгсөн болгоно. Тиймээс асууна. */
function Ask({ row, locked, onSave, onClose }: Pick<RowProps, "row" | "locked" | "onSave"> & { onClose: () => void }) {
  return (
    <Confirm question={`${customerNameLabel(row.order.customer.name)}, ${row.order.code}: хүргэсэн үү?`} yes="Тийм, хүргэсэн" busyText="Тэмдэглэж байна…" onNo={onClose} onYes={async () => { if (!locked && await onSave(row, { status: "DELIVERED" })) onClose(); }}>
      {row.courierName && <strong className="mb-1 block">Хүргэгч: {row.courierName}</strong>}
      Захиалга хүлээлгэн өгсөн болно. Буцаах боломжгүй.
    </Confirm>
  );
}

const TableRow = memo(function TableRow(props: RowProps) {
  const { row, canWrite, locked, showDay, failure, onSave } = props;
  const [asking, setAsking] = useState(false);
  const done = row.status === "DELIVERED";
  const cell = "border-t border-line p-3 align-middle";
  return (
    <>
      <tr className={asking ? "" : "hover:bg-surface"}>
        <td className={`${cell} pl-5`}>
          <span className="block text-[16px] leading-[1.3] font-bold wrap-anywhere">{customerNameLabel(row.order.customer.name)}</span>
          <a href={`tel:${row.order.customer.phone ?? ""}`} className="tnum text-ink-2 no-underline hover:underline">{phoneLabel(row.order.customer.phone)}</a>
          <span className="tnum block text-[14px] text-ink-2">{row.order.code}</span>
        </td>
        <td className={`${cell} wrap-anywhere`}>
          {showDay && !row.overdue && <span className="tnum block text-[14px] font-semibold text-secondary">{weekdayShort(row.scheduledDay)}, {dayLabel(row.scheduledDay)}</span>}
          <span className="font-semibold">{formatPlaceLine(row.district, row.khoroo)}.</span> {row.addressText}
          {row.overdue && <span className="block"><Late row={row} /></span>}
          <Extra row={row} />
        </td>
        <td className={cell}><Goods row={row} /></td>
        <td className={cell}>{canWrite && !done ? <CourierSelect {...props} /> : row.courierName || <span className={done ? "text-ink-2" : "font-semibold text-warn"}>Хуваарилаагүй</span>}</td>
        <td className={`${cell} pr-5 text-right`}>
          {done ? <span className="font-semibold text-ok">Хүргэсэн</span> : canWrite ? <Button size="sm" variant="soft" disabled={locked || asking} onClick={() => setAsking(true)}>Хүргэсэн</Button> : <span className="text-ink-2">Хүргээгүй</span>}
        </td>
      </tr>
      {(asking || failure) && !done && <tr><td colSpan={5} className="px-5 pb-4">
        {asking && <Ask row={row} locked={locked} onSave={onSave} onClose={() => setAsking(false)} />}
        {failure && <div className={asking ? "mt-3" : ""}><ErrorNote>{failure}</ErrorNote></div>}
      </td></tr>}
    </>
  );
});

function Extra({ row }: { row: AdminDelivery }) {
  return (
    <>
      {row.order.note && <span className="mt-1 block font-semibold text-warn">{row.order.note}</span>}
      {row.order.dueAmount > 0 && row.status !== "DELIVERED" && <span className="tnum mt-1 block font-semibold text-warn">Үлдэгдэл {money(row.order.dueAmount)}</span>}
    </>
  );
}

const Card = memo(function Card(props: RowProps) {
  const { row, canWrite, locked, showDay, failure, onSave } = props;
  const [asking, setAsking] = useState(false);
  const done = row.status === "DELIVERED";
  return (
    <li className="flex flex-col overflow-clip rounded-[14px] border border-line bg-bg">
      <div className="flex-1 p-3.5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[18px] leading-tight font-bold wrap-anywhere">{customerNameLabel(row.order.customer.name)}</div>
            {showDay && !row.overdue && <div className="tnum mt-1 text-[14px] font-semibold text-secondary">{weekdayShort(row.scheduledDay)}, {dayLabel(row.scheduledDay)}</div>}
            <Late row={row} />
            <div className="mt-1 text-[16px] leading-[1.4] wrap-anywhere"><strong className="block">{formatPlaceLine(row.district, row.khoroo)}</strong>{row.addressText}</div>
          </div>
          <CallButton name={row.order.customer.name} phone={row.order.customer.phone} className="size-[52px]" />
        </div>
        <div className="mt-2 text-[15px] leading-[1.45] text-ink-2"><Goods row={row} /><div className="tnum mt-1">{row.order.code}</div></div>
        <div className="text-[15px] wrap-anywhere"><Extra row={row} /></div>
        {canWrite && !done ? <div className="mt-2.5"><CourierSelect {...props} /></div>
          : <div className="mt-1.5 text-[15px] wrap-anywhere"><span className="text-ink-2">Хүргэгч</span> <span className={`font-semibold ${row.courierName || done ? "" : "text-warn"}`}>{row.courierName ?? "Хуваарилаагүй"}</span></div>}
      </div>
      {failure && !done && <div className="px-3.5 pb-3.5"><ErrorNote>{failure}</ErrorNote></div>}
      {done ? <div className="flex min-h-12 items-center justify-center gap-2 border-t border-line bg-ok-bg text-[16px] font-bold text-ok"><CheckIcon />Хүргэсэн</div>
        : canWrite && (asking ? <div className="border-t border-line p-3"><Ask row={row} locked={locked} onSave={onSave} onClose={() => setAsking(false)} /></div>
          : <Button full variant="ghost" disabled={locked} onClick={() => setAsking(true)} className="min-h-[54px]! rounded-none! border-0! border-t! border-line! font-bold! text-secondary!">Хүргэсэн</Button>)}
    </li>
  );
});

/** Компьютерт хүснэгт, утсанд карт. `listKey` солигдоход нээлттэй асуулт хаагдана. */
export function DeliveryRows({ rows, listKey, failures, ...shared }: Shared & { rows: AdminDelivery[]; listKey: string; failures: Readonly<Record<string, string>> }) {
  const wide = useWide();
  const props = (row: AdminDelivery) => ({ ...shared, row, failure: failures[row.id] });
  if (wide) {
    return (
      <table className="w-full border-separate border-spacing-0 text-[15px] leading-[1.45]">
        <thead><tr className="bg-surface text-left text-[14px] text-ink-2">{([["Хэрэглэгч", "w-[18%] pl-5"], ["Хаяг", "w-[30%]"], ["Бараа", "w-[18%]"], ["Хүргэгч", ""]] as const).map(([name, width]) => <th key={name} className={`p-3 font-semibold ${width}`}>{name}</th>)}<th className="w-[14%] pr-5"><span className="sr-only">Үйлдэл</span></th></tr></thead>
        <tbody>{rows.map((row) => <TableRow key={`${listKey}/${row.id}`} {...props(row)} />)}</tbody>
      </table>
    );
  }
  const open = rows.filter((row) => row.status !== "DELIVERED"), done = rows.filter((row) => row.status === "DELIVERED");
  const cards = (list: AdminDelivery[]) => <ul className="m-0 grid list-none grid-cols-1 gap-3 p-0 md:grid-cols-2">{list.map((row) => <Card key={`${listKey}/${row.id}`} {...props(row)} />)}</ul>;
  return (
    <>
      {cards(open.length > 0 ? open : done)}
      {open.length > 0 && done.length > 0 && <details className="mt-3"><summary className="flex min-h-12 cursor-pointer items-center text-[16px] font-semibold text-secondary">Хүргэсэн {done.length}</summary>{cards(done)}</details>}
    </>
  );
}
