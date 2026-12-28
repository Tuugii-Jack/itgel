"use client";

import { useState } from "react";
import { CallButton } from "@/components/admin/shared";
import { ProductImage } from "@/components/ProductImage";
import { Button, Confirm, ErrorNote } from "@/components/ui";
import { customerNameLabel, money, phoneLabel, recentLabel } from "@/lib/format";
import { formatPlaceLine } from "@/lib/locations";
import { selectionValues } from "@/lib/options";
import { createReadGuard } from "@/lib/readGuard";
import type { CourierBoard, StageDelivery } from "@/types";
import { ageOf, ageText, hoursSince, unpaid } from "../stages";
import { CourierSelect } from "./CourierSelect";

type Shared = {
  now: number;
  canWrite: boolean;
  locked: boolean;
  picked: ReadonlySet<string>;
  board: CourierBoard | null;
  failures: Readonly<Record<string, string>>;
  onPick: (ids: string[], on: boolean) => void;
  onCourier: (row: StageDelivery, courierId: string | null) => Promise<void>;
  onDeliver: (id: string) => Promise<void>;
  onReturn: (id: string) => Promise<boolean>;
};

const AGE_TONE = { ok: "bg-surface-2 text-ink-2", warn: "bg-warn-bg text-warn", late: "bg-danger-bg text-danger" } as const;
/** Хугацаа эхэлснээс хойш: 48 цагаас шар, 72 цагаас улаан. Төлбөр хүлээж байгаа нь тоологдохгүй. */
function AgeBadge({ row, now }: { row: StageDelivery; now: number }) {
  if (row.deliveredAt) return <span className="tnum text-[15px] font-semibold text-ok">{recentLabel(row.deliveredAt)} хүргэсэн</span>;
  if (unpaid(row)) return <span data-age="unpaid" className="inline-block rounded-[6px] bg-surface-2 px-2 py-0.5 text-[15px] font-semibold text-ink-2">Төлбөр хүлээж байна</span>;
  const hours = hoursSince(row.chosenAt, now), age = ageOf(hours);
  return <span data-age={age} className={`tnum inline-block rounded-[6px] px-2 py-0.5 text-[15px] font-semibold ${AGE_TONE[age]}`}>{ageText(hours)}</span>;
}

/** Нэг хаяг руу очих хүргэлтүүд нэг хүрээнд. */
export function StageList({ rows, ...shared }: Shared & { rows: StageDelivery[] }) {
  const doors: StageDelivery[][] = [];
  for (const row of rows) { const last = doors.at(-1); if (last?.[0]!.door === row.door) last.push(row); else doors.push([row]); }
  return (
    <ul className="m-0 flex list-none flex-col gap-3 p-0 lg:gap-0">
      {doors.map((own) => (
        <li key={own[0]!.id} className={`overflow-clip rounded-[14px] border bg-bg lg:rounded-none lg:border-0 lg:border-t ${own.length > 1 ? "border-secondary lg:border-line lg:shadow-[inset_4px_0_0_var(--color-secondary)]" : "border-line"}`}>
          {own.length > 1 && <div className="tnum bg-primary-soft px-3.5 py-2 text-[15px] font-semibold text-secondary lg:px-5">Нэг хаяг, {own.length} захиалга</div>}
          {own.map((row) => <Row key={row.id} row={row} {...shared} />)}
        </li>
      ))}
    </ul>
  );
}

function Row({ row, now, canWrite, locked, picked, board, failures, onPick, onCourier, onDeliver, onReturn }: Shared & { row: StageDelivery }) {
  const [asking, setAsking] = useState<"deliver" | "return" | null>(null);
  /** Давхар товшилт дөнгөж гарч ирсэн асуултыг батлахгүй. */
  const [guard] = useState(() => createReadGuard(700));
  const ask = (what: "deliver" | "return") => { guard.arm(); setAsking(what); };
  const { order } = row, name = customerNameLabel(order.customer.name), failure = failures[row.id];
  return (
    <article aria-label={`${name}, ${order.code}`} className="border-line p-3.5 not-first:border-t lg:px-5">
      <div className="grid gap-x-4 gap-y-2.5 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1.4fr)_minmax(0,1.3fr)_minmax(170px,0.9fr)] lg:items-start">
        <div className="flex items-start gap-3">
          {canWrite && row.stage !== "done" && !unpaid(row) && <input type="checkbox" aria-label={`${name}, ${order.code}: сонгох`} className="m-0 mt-0.5 size-6 shrink-0 accent-secondary" checked={picked.has(row.id)} disabled={locked} onChange={(event) => onPick([row.id], event.target.checked)} />}
          <div className="min-w-0 flex-1">
            <div className="text-[17px] leading-tight font-bold wrap-anywhere">{name}</div>
            <div className="tnum text-[15px] text-ink-2">{phoneLabel(order.customer.phone)}, <span className="whitespace-nowrap">{order.code}</span></div>
            <div className="mt-1.5"><AgeBadge row={row} now={now} /></div>
          </div>
          <CallButton name={order.customer.name} phone={order.customer.phone} className="size-12 lg:hidden" />
        </div>
        <div className="text-[16px] leading-[1.4] wrap-anywhere">
          <strong className="block">{formatPlaceLine(row.district, row.khoroo)}</strong>{row.addressText}
          {order.note && <span className="mt-1 block text-[15px] font-semibold text-warn">{order.note}</span>}
          {order.shopDueAmount > 0 && row.stage !== "done" && <span className={`tnum mt-1 block text-[15px] font-semibold ${unpaid(row) ? "text-ink-2" : "text-warn"}`}>Төлбөр дутуу {money(order.shopDueAmount)}</span>}
        </div>
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-[15px]">
          {order.items.map((item) => (
            <li key={item.itemId} className="flex items-center gap-2.5">
              <ProductImage src={item.image} alt="" sizes="44px" className="size-11 shrink-0 rounded-[8px]" />
              <span className="tnum min-w-0 wrap-anywhere">{[item.name, selectionValues(item.selections, item.size, item.color)].filter(Boolean).join(" ")}, {item.qty} ш</span>
            </li>
          ))}
        </ul>
        <div>
          {row.stage === "prepare" && canWrite ? <CourierSelect row={row} board={board} locked={locked} onPick={onCourier} />
            : row.stage === "out" && canWrite ? (
              <div className="flex gap-2 lg:flex-col">
                <Button size="sm" variant="soft" className="flex-1" disabled={locked || asking !== null} onClick={() => ask("deliver")}>Хүргэсэн</Button>
                <Button size="sm" variant="ghost" className="flex-1" disabled={locked || asking !== null} onClick={() => ask("return")}>Буцаж ирсэн</Button>
              </div>
            ) : <span className={`text-[15px] font-semibold ${row.courierName ? "" : "text-warn"}`}>{row.courierName ?? "Хуваарилаагүй"}</span>}
        </div>
      </div>
      {asking === "deliver" && <div className="mt-3"><Confirm question={`${name}, ${order.code}: хүргэсэн үү?`} yes="Тийм, хүргэсэн" busyText="Тэмдэглэж байна…" onNo={() => setAsking(null)} onYes={async () => { if (!guard.ready()) return; await onDeliver(row.id); setAsking(null); }}>Захиалгыг хүлээлгэн өгсөн болгоно. Буцаах боломжгүй.</Confirm></div>}
      {asking === "return" && <div className="mt-3"><Confirm question={`${name}, ${order.code}: буцаж ирсэн үү?`} yes="Тийм, буцаж ирсэн" busyText="Буцааж байна…" onNo={() => setAsking(null)} onYes={async () => { if (guard.ready() && !(await onReturn(row.id))) setAsking(null); }}>Бэлдэх рүү буцна. Хүргэлт сонгосон цаг нь хэвээр.</Confirm></div>}
      {failure && <div className="mt-3"><ErrorNote>{failure}</ErrorNote></div>}
    </article>
  );
}
