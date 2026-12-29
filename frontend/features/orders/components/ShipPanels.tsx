"use client";

import Link from "next/link";
import { useState } from "react";
import { Truck } from "lucide-react";
import { Button, Confirm, ErrorNote, LinkButton, LinkPending, Notice } from "@/components/ui";
import { adminApi, ApiError } from "@/lib/api";
import { useToast } from "@/lib/toast";
import type { OrdersByProductRow, ShipResult } from "@/types";
import { blockedText, piecesOf, splitRows, type ShipRow } from "../lib/ship";

const Blocked = ({ blocked }: { blocked: { name: string; reason: string }[] }) => blockedText(blocked).map((line) => <span key={line} className="block wrap-anywhere">Орохгүй. {line}.</span>);

/** Хэвлэсэн, Excel-д авсны дараа: яг тэр бараануудыг замд болгох эсэхийг асууна. Өөрөө болохгүй. */
export function AskShip({ printed, onYes, onNo }: { printed: { mode: "print" | "excel"; rows: ShipRow[] }; onYes: () => void; onNo: () => void }) {
  const { ready, blocked } = splitRows(printed.rows);
  return (
    <div className="mb-3.5 lg:mb-5">
      <Confirm question={`${printed.mode === "print" ? "Хэвлэсэн" : "Excel-д авсан"} ${ready.length} бараа, ${piecesOf(ready)} ширхэг. Эдгээрийг «Замд» болгох уу?`} yes="Замд болгох" no="Одоо биш" busyText="" onYes={onYes} onNo={onNo}>
        <Blocked blocked={blocked} />
      </Confirm>
    </div>
  );
}

/** Бүгдийг сонгох, сонгосныг замд болгох. Утсанд сонголттой үед доод талд. */
export function PickBar({ rows, chosen, ready, blocked, locked, canShip, onAll, onShip }: {
  rows: OrdersByProductRow[]; chosen: OrdersByProductRow[]; ready: OrdersByProductRow[]; blocked: { name: string; reason: string }[]; locked: boolean; canShip: boolean; onAll: (on: boolean) => void; onShip: () => void;
}) {
  const every = rows.length > 0 && chosen.length === rows.length;
  return (
    <>
      <label className="mb-3 flex min-h-11 w-fit cursor-pointer items-center gap-3 text-[16px] font-semibold"><input type="checkbox" checked={every} disabled={locked} onChange={(event) => onAll(event.target.checked)} className="size-6 accent-secondary" />Бүгдийг сонгох</label>
      {chosen.length > 0 && (
        <div data-bottom-bar role="region" aria-label="Сонгосон бараа" className="z-20 mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-[14px] border border-secondary bg-primary-soft px-4 py-3 max-lg:fixed max-lg:inset-x-3 max-lg:bottom-[calc(4.75rem+env(safe-area-inset-bottom))] max-lg:mb-0 lg:sticky lg:top-[88px]">
          <span className="tnum mr-auto min-w-0 text-[16px] font-bold text-secondary">{chosen.length} бараа, {piecesOf(chosen)} ширхэг сонгосон{canShip && blocked.length > 0 && <span className="text-[14px] font-normal text-ink-2"><Blocked blocked={blocked} /></span>}</span>
          <LinkButton onClick={() => onAll(false)}>Болих</LinkButton>
          {canShip && <Button size="sm" disabled={ready.length === 0 || locked} onClick={onShip}><Truck className="size-5" aria-hidden />{`Замд болгох, ${ready.length}`}</Button>}
        </div>
      )}
    </>
  );
}

/** Болсны дараа: хаана орсон, буцаах товч. Ирсэн гэж бүртгэгдсэн бол сервер буцаахгүй, шалтгааныг хэлнэ. */
export function Shipped({ result, onUndone, onClose }: { result: ShipResult; onUndone: () => unknown; onClose: () => void }) {
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const undo = async () => {
    setError(null);
    try {
      await adminApi.undoShipment(result.shipmentId);
      toast.success(`Буцаалаа. ${result.rounds} бараа «Замд гараагүй» болсон.`);
      await onUndone();
      onClose();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Буцааж чадсангүй.");
    }
  };
  return (
    <div role="status" className="mb-3.5 lg:mb-5">
      <Notice tone="ok" title={`${result.rounds} бараа «Замд» боллоо`} action={<span className="flex flex-wrap items-center gap-3"><Button size="sm" variant="outline" busyText="Буцааж байна…" onClick={undo}>Буцаах</Button><LinkButton onClick={onClose}>Хаах</LinkButton></span>}>
        <span className="tnum">{result.pieces} ширхэг, <Link href={`/workspace/shop/batches?batch=${encodeURIComponent(result.batch.id)}`} prefetch={false} className="relative font-semibold wrap-anywhere">{result.batch.name}<LinkPending /></Link></span>
        {error && <span className="mt-2 block"><ErrorNote>{error}</ErrorNote></span>}
      </Notice>
    </div>
  );
}
