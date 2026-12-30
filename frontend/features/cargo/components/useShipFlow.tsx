"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { Button, Confirm, ErrorNote, LinkButton, LinkPending, Notice } from "@/components/ui";
import { adminApi, ApiError } from "@/lib/api";
import { orderAttempts, orderReplyLost } from "@/lib/orderAttempt";
import { createReadGuard } from "@/lib/readGuard";
import { useToast } from "@/lib/toast";
import { blockedText, changeLine, piecesOf, seenRounds, splitRows, type ShipRow } from "@/features/orders/lib/ship";
import type { CargoShipped, ShipChange } from "@/types";
import { cargoHref } from "../lib/cargo";
import { Ahead } from "./parts";

/** `how` — цаасан дээр, Excel-д яг ямар тоо гарсан бэ, эсвэл дэлгэцээс шууд сонгосон уу. */
export type ShipPlan = { how: "print" | "excel" | "pick"; rows: ShipRow[] };
const DID: Record<ShipPlan["how"], string> = { print: "Хэвлэсэн", excel: "Excel-д авсан", pick: "Сонгосон" };
const SINCE: Record<ShipPlan["how"], string> = { print: "Хэвлэснээс", excel: "Excel-д авснаас", pick: "Сонгосноос" };
const AGAIN: Record<ShipPlan["how"], { label: string; busy: string; then: string }> = {
  print: { label: "Дахин хэвлэх", busy: "Хэвлэж байна…", then: "Шинэ тоогоор нь дахин хэвлээд «Замд» болгоно." }, excel: { label: "Дахин татах", busy: "Татаж байна…", then: "Шинэ тоогоор нь дахин татаад «Замд» болгоно." },
  pick: { label: "Шинэ тоог харах", busy: "Ачаалж байна…", then: "Шинэ тоогоо шалгаад «Замд» болгоно." },
};

/**
 * Хэвлэсний дараах «Замд» болгох уу?» асуулт, хариу, буцаах. «Ачаа», «Бараагаар» хоёр нэгийг нь хуваалцана. Сервер хэвлэснээс хойш тоо өөрчлөгдсөнийг
 * шалгана: зөрвөл юу ч өөрчлөхгүй, юу зөрснийг хэлнэ. `onAgain` — тэр барааг шинээр нь татаад дахин хэвлэнэ.
 */
export function useShipFlow({ onChanged, onAgain }: { onChanged: () => unknown; onAgain: (plan: ShipPlan) => Promise<unknown> }): { start: (plan: ShipPlan) => void; /** Асуулт нээлттэй. */ asking: boolean; node: ReactNode } {
  const toast = useToast();
  const [plan, setPlan] = useState<ShipPlan | null>(null);
  const [changes, setChanges] = useState<ShipChange[] | null>(null);
  const [shipped, setShipped] = useState<CargoShipped | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** «Замд болгох»-ын яг оронд «Буцаах» гарна: давхар даралтын сүүлийнх нь сая хийснийг буцаахгүй. */
  const [guard] = useState(() => createReadGuard(700));
  // Амжилттай болсны дараа шинэ түлхүүр: буцаагаад яг тэр тоогоор дахин болгоход хуучин хариуг авахгүй.
  const [attempts, setAttempts] = useState(orderAttempts);
  const start = (next: ShipPlan) => { setPlan(next); setChanges(null); setShipped(null); setError(null); };
  const close = () => { setPlan(null); setChanges(null); setError(null); };

  const { ready, blocked } = splitRows(plan?.rows ?? []);
  const ship = async () => {
    setError(null);
    const rounds = seenRounds(ready);
    try {
      const done = await adminApi.cargoShip(rounds, attempts.keyFor(rounds));
      setAttempts(orderAttempts());
      setPlan(null);
      guard.arm();
      setShipped(done);
      await onChanged();
    } catch (e) {
      const details = e instanceof ApiError ? (e.details as { code?: string; changes?: ShipChange[] } | undefined) : undefined;
      if (details?.code === "COUNT_CHANGED") return setChanges(details.changes ?? []);
      setError(orderReplyLost(e) ? "Хариу ирсэнгүй, «Замд» болсон байж магадгүй. Дахин дарна уу: давхар болохгүй." : e instanceof ApiError ? e.message : "Гүйцэтгэж чадсангүй.");
      if (details?.code === "NOT_SHIPPABLE") await onChanged();
    }
  };
  const undo = async () => {
    if (!shipped || !guard.ready()) return;
    setError(null);
    try {
      await adminApi.undoCargoShipment(shipped.shipmentId);
      toast.success(`Буцаалаа. ${shipped.goods} бараа «Хэвлэх» хэсэгт орлоо.`);
      setShipped(null);
      await onChanged();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Буцааж чадсангүй.");
    }
  };

  const node = plan && changes ? (
    <Ahead key="changes" className="mb-3.5">
      <Notice tone="warn" title={`${SINCE[plan.how]} хойш тоо өөрчлөгдсөн`}>
        <ul className="tnum m-0 max-h-[40dvh] list-none overflow-y-auto p-0">{changes.map((change) => <li key={`${change.roundId}/${change.label}`} className="wrap-anywhere">{changeLine(change)}</li>)}</ul>
        Юу ч өөрчлөөгүй. {AGAIN[plan.how].then}
        <span className="mt-2.5 flex flex-wrap gap-2"><Button size="sm" busyText={AGAIN[plan.how].busy} onClick={() => onAgain(plan)}>{AGAIN[plan.how].label}</Button><Button size="sm" variant="outline" onClick={close}>Болих</Button></span>
      </Notice>
    </Ahead>
  ) : plan && ready.length > 0 ? (
    <Ahead key={`ask/${plan.how}`} className="mb-3.5">
      <Confirm question={`${DID[plan.how]} ${ready.length} бараа, ${piecesOf(ready)} ширхэгийг «Замд» болгох уу?`} yes="Замд болгох" no="Одоо биш" busyText="Замд болгож байна…" onYes={ship} onNo={close}>
        {blockedText(blocked).map((line) => <span key={line} className="block wrap-anywhere">Орохгүй. {line}.</span>)}
        Хэрэглэгчид «Замд» гэж шууд харна. SMS явахгүй.
        {error && <span className="mt-2 block"><ErrorNote>{error}</ErrorNote></span>}
      </Confirm>
    </Ahead>
  ) : shipped ? (
    <Ahead key="done" className="mb-3.5">
      <div role="status">
        <Notice tone="ok" title={`${shipped.goods} бараа, ${shipped.pieces} ширхэг «Замд» боллоо`} action={<span className="flex flex-wrap items-center gap-3"><Button size="sm" variant="outline" busyText="Буцааж байна…" onClick={undo}>Буцаах</Button><LinkButton onClick={() => setShipped(null)}>Хаах</LinkButton></span>}>
          <Link href={cargoHref("transit")} prefetch={false} className="relative font-semibold text-secondary">«Замд» хэсгийг харах<LinkPending /></Link>
          {error && <span className="mt-2 block"><ErrorNote>{error}</ErrorNote></span>}
        </Notice>
      </div>
    </Ahead>
  ) : null;
  return { start, asking: plan !== null, node };
}
