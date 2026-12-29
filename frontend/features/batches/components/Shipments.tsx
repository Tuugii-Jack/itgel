"use client";

import { Panel } from "@/components/admin/shared";
import { AskButton, ErrorNote } from "@/components/ui";
import { dayTimeLabel } from "@/lib/format";
import type { BatchShipment } from "@/types";

/** «Замд болгох»-оор орсон үйлдэл бүр, буцаах товчтой: хуудсаа хаасны дараа ч буцаана. Болохгүй бол товчны оронд шалтгаан. */
export function Shipments({ shipments, canUndo, failureOf, onUndo }: { shipments: BatchShipment[]; canUndo: boolean; failureOf: (key: string) => string | undefined; onUndo: (shipment: BatchShipment) => Promise<unknown> }) {
  if (shipments.length === 0) return null;
  return (
    <Panel title="Замд болгосон" className="mb-4 overflow-clip lg:mb-5">
      <ul className="m-0 list-none p-0">{shipments.map((shipment) => (
        <li key={shipment.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line px-4 py-3 first:border-t-0 has-[[role=alertdialog]]:block lg:px-6">
          <div className="tnum mr-auto min-w-0 text-[15px] leading-[1.45]">
            <strong className="text-[16px]">{shipment.goods} бараа, {shipment.pieces} ширхэг</strong>
            <div className="text-ink-2">{[dayTimeLabel(shipment.createdAt), shipment.by].filter(Boolean).join(", ")}</div>
            {shipment.undoneAt && <div className="font-semibold text-ink-2">Буцаасан, {dayTimeLabel(shipment.undoneAt)}</div>}
            {canUndo && shipment.reason && <div className="wrap-anywhere text-warn">{shipment.reason}</div>}
          </div>
          {canUndo && !shipment.undoneAt && !shipment.reason && (
            <AskButton size="sm" variant="outline" question={`${shipment.left} барааг «Замд гараагүй» болгож буцаах уу?`} yes="Тийм, буцаах" busyText="Буцааж байна…" detail="Захиалгууд нь устахгүй, «Захиалсан» болно. Дараа дахин замд болгож болно." onYes={() => onUndo(shipment)}>Буцаах</AskButton>
          )}
          {failureOf(`ship:${shipment.id}`) && <div className="w-full"><ErrorNote>{failureOf(`ship:${shipment.id}`)}</ErrorNote></div>}
        </li>
      ))}</ul>
    </Panel>
  );
}
