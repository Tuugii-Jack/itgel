"use client";

import { useEffect, useState } from "react";
import { Panel } from "@/components/admin/shared";
import { Empty, ErrorNote, Skeleton } from "@/components/ui";
import { adminApi, ApiError } from "@/lib/api";
import { deferEffect } from "@/lib/deferEffect";
import { dayTimeLabel } from "@/lib/format";
import { changeText } from "@/features/orders/lib/orderEdit";
import { swapFacts } from "@/features/orders/lib/swap";
import type { AdminBatchDetail, BatchAuditRow, OrderEditChange, OrderSwapFacts } from "@/types";

const NOTE_KIND: Record<string, string> = { DAMAGED: "Гэмтэлтэй", SHORT: "Дутуу", EXCESS: "Илүү" };
const ACTION: Record<string, string> = { BATCH_ARRIVAL: "Ирэлт бүртгэсэн", ARRIVAL_SMS: "SMS илгээсэн", STATUS_CHANGE: "Шат солисон", CREATE: "Үүсгэсэн", UPDATE: "Зассан", UPDATE_CARGO_FEES: "Карго үнэ хадгалсан", BATCH_PRODUCT_LINK: "Бараа нэмсэн", BATCH_SHIP: "Замд болгосон", BATCH_SHIP_UNDO: "Замд болгосныг буцаасан", ADVANCE: "Шат ахиулсан", REVERT: "Шат буцаасан", ORDER_SWAP: "Бараа сольсон" };
const actorOf = ({ actor, by }: { actor: string; by?: string | null }) => by ?? (actor.startsWith("admin:") ? "Ажилтан" : "Систем");
/** Хэдэн захиалгад хуваарилсан. */
const people = (allocations: unknown) => { const count = new Set(list<{ orderCode?: string; add?: number }>(allocations).filter((entry) => entry.add).map((entry) => entry.orderCode)).size; return count > 0 ? `, ${count} захиалгад` : ""; };
type Swap = { changes?: OrderEditChange[]; swap?: Omit<OrderSwapFacts, "waiting">; note?: string | null };
type Arrival = { reason?: unknown; allocated?: unknown; lines?: unknown; allocations?: unknown } | null;
const list = <T,>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : []);

export function BatchHistory({ batch }: { batch: AdminBatchDetail }) {
  const [logs, setLogs] = useState<BatchAuditRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => deferEffect(() => {
    adminApi.batchAudit(batch.id).then((rows) => { setLogs(rows); setError(null); }, (e) => setError(e instanceof ApiError ? e.message : "Түүх ачаалж чадсангүй."));
  }), [batch.id]);
  const notes = batch.arrivalNotes ?? [];
  const row = "tnum border-t border-line px-4 py-3 text-[15px] leading-[1.5] first:border-t-0 lg:px-6";
  return (
    <div className="flex flex-col gap-4 lg:grid lg:grid-cols-2 lg:items-start lg:gap-5">
      <Panel title="Үйлдлийн түүх" className="overflow-clip">
        {error ? <div className="p-4"><ErrorNote>{error}</ErrorNote></div> : logs === null ? <div className="p-4"><Skeleton className="h-32" /></div> : logs.length === 0 ? <Empty>Түүх алга.</Empty>
          : <ul className="m-0 list-none p-0">{logs.map((log) => {
              const after = log.after as Arrival;
              return (
                <li key={log.id} className={row}>
                  <strong className="text-[16px]">{ACTION[log.action] ?? log.action}</strong>
                  {typeof after?.reason === "string" && after.reason.trim() && <div>{after.reason.trim()}</div>}
                  {(log.action === "BATCH_SHIP" || log.action === "BATCH_SHIP_UNDO") && list<{ name: string; qty?: number }>((log.after as { goods?: unknown } | null)?.goods).map((goods, i) => <div key={i} className="wrap-anywhere">{[goods.name, goods.qty != null && `${goods.qty} ш`].filter(Boolean).join(", ")}</div>)}
                  {log.action === "BATCH_ARRIVAL" && <>
                    {list<{ selections?: Record<string, string>; addQty?: number; arrivedQty?: number }>(after?.lines).map((line, i) => <div key={i}>{Object.values(line.selections ?? {}).filter(Boolean).join(", ") || "Үндсэн"}: {(line.addQty ?? 0) > 0 ? `+${line.addQty} ш` : ""}{line.arrivedQty != null ? `${(line.addQty ?? 0) > 0 ? ", " : ""}нийт ${line.arrivedQty} ш` : ""}</div>)}
                    {typeof after?.allocated === "number" && after.allocated > 0 && <div className="text-ink-2">Хуваарилсан {after.allocated} ш{people(after.allocations)}</div>}
                  </>}
                  {log.action === "ORDER_SWAP" && (({ changes, swap, note }: Swap) => <>
                    {log.title && <div className="wrap-anywhere">{log.title}</div>}
                    {[...(changes ?? []).map(changeText), ...(swap ? swapFacts(swap) : []), ...(note ? [`Тэмдэглэл: ${note}`] : [])].map((text, i) => <div key={i} className="wrap-anywhere">{text}</div>)}
                  </>)((log.after ?? {}) as Swap)}
                  <div className="text-ink-2">{actorOf(log)}, {dayTimeLabel(log.createdAt)}</div>
                </li>
              );
            })}</ul>}
      </Panel>
      <Panel title="Гэмтэл, зөрүү" className="overflow-clip">
        {notes.length === 0 ? <Empty>Гэмтэл, дутуу, илүү бүртгэл алга.</Empty>
          : <ul className="m-0 list-none p-0">{notes.map((note) => <li key={note.id} className={row}><strong className="text-[16px]">{NOTE_KIND[note.kind] ?? note.kind}, {note.qty} ш</strong>{note.note && <div>{note.note}</div>}<div className="text-ink-2">{actorOf(note)}, {dayTimeLabel(note.createdAt)}</div></li>)}</ul>}
        <p className="m-0 border-t border-line px-4 py-3 text-[14px] text-ink-2 lg:px-6">Энэ бүртгэл борлуулах үлдэгдэл, төлбөрт нөлөөлөхгүй.</p>
      </Panel>
    </div>
  );
}
