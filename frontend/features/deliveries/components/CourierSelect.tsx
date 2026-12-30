"use client";

import { useState } from "react";
import { Spinner } from "@/components/ui";
import { customerNameLabel } from "@/lib/format";
import { areaOf } from "@/lib/locations";
import type { CourierBoard, StageDelivery } from "@/types";

const BY_PLACE = "place", TYPED = "typed";
/** «Б. Болд (дүүргээр)» — дүүргийн хуваариар, доорх нэрс — гараар. Сонгомогц хадгална, алдвал өмнөх нь буцаж харагдана. */
export function CourierSelect({ row, board, locked, onPick }: { row: StageDelivery; board: CourierBoard | null; locked: boolean; onPick: (row: StageDelivery, courierId: string | null) => Promise<void> }) {
  const [wanted, setWanted] = useState<string | null>(null);
  const active = board?.couriers.filter((courier) => courier.isActive) ?? [];
  const typed = row.courierManual && !row.courierId, known = active.some((courier) => courier.id === row.courierId);
  const owner = active.find((courier) => courier.areas.includes(areaOf(row.district)))?.name ?? (row.courierManual ? null : row.courierName);
  const current = typed ? TYPED : row.courierManual && row.courierId ? row.courierId : BY_PLACE;
  const pick = async (value: string) => {
    if (value === current || value === TYPED) return;
    setWanted(value);
    await onPick(row, value === BY_PLACE ? null : value);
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
