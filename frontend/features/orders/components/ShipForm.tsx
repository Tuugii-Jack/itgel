"use client";

import { useEffect, useState } from "react";
import { Select } from "@/components/admin/shared";
import { WorkspaceDialog } from "@/components/admin/WorkspaceDialog";
import { Button, ErrorNote, Field, Input, Notice, Tabs } from "@/components/ui";
import { adminApi, ApiError } from "@/lib/api";
import { rangeLabel } from "@/lib/format";
import { orderAttempts, orderReplyLost } from "@/lib/orderAttempt";
import type { AdminBatch, ShipChange, ShipResult } from "@/types";
import { changeLine, etaOf, piecesOf, seenRounds, shipmentName, type ShipRow } from "../lib/ship";

/**
 * Замд болгох маягт: шинэ ачаа эсвэл байгаа ачаанд. Хүсэлт яг `rows`-ийн тоогоор явна; хэвлэснээс хойш өөрчлөгдсөн бол сервер юу ч хийхгүй,
 * зөрүүг нь харуулна. Хариу нь тасарсны дараа дахин дарахад хоёр дахь ачаа үүсэхгүй.
 */
export function ShipForm({ rows, printed, onClose, onDone, onStale, onRefresh }: {
  rows: ShipRow[];
  /** Хэвлэсэн, Excel-д авсны дараа: тоо зөрвөл дахин хэвлэнэ. */
  printed: boolean;
  onClose: () => void;
  onDone: (result: ShipResult) => unknown;
  /** Бараа нь өөр хүн замд болгосон г.м: жагсаалт хуучирсан. */
  onStale: () => unknown;
  /** Шинэ тоог татаж, `printed` бол дахин хэвлэнэ. */
  onRefresh: () => unknown;
}) {
  const [mode, setMode] = useState<"new" | "old">("new");
  const [name, setName] = useState(() => shipmentName());
  const [eta, setEta] = useState(() => etaOf(rows));
  const [batches, setBatches] = useState<AdminBatch[] | null>(null);
  const [batchId, setBatchId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [changes, setChanges] = useState<ShipChange[] | null>(null);
  const [attempts] = useState(orderAttempts);
  useEffect(() => {
    let active = true;
    adminApi.batches({ stage: "IN_TRANSIT", pageSize: 100 }).then((reply) => { if (active) setBatches(reply.data); }, () => { if (active) setBatches([]); });
    return () => { active = false; };
  }, []);

  const batch = mode === "old" ? batches?.find((row) => row.id === batchId) : undefined, hasEta = Boolean(batch?.etaFrom || batch?.etaTo);
  const wrongDays = Boolean(eta.from && eta.to && eta.to < eta.from), ready = (mode === "new" ? name.trim().length > 0 : Boolean(batch)) && !wrongDays;
  const save = async () => {
    setBusy(true);
    setError(null);
    const days = mode === "old" && hasEta ? {} : { etaFrom: eta.from || null, etaTo: eta.to || null };
    const body = { rounds: seenRounds(rows), ...(mode === "new" ? { name: name.trim() } : { batchId }), ...days };
    try {
      await onDone(await adminApi.shipRounds(body, attempts.keyFor(body)));
    } catch (e) {
      const details = e instanceof ApiError ? (e.details as { code?: string; changes?: ShipChange[] } | undefined) : undefined;
      if (details?.code === "COUNT_CHANGED") setChanges(details.changes ?? []);
      else {
        setError(orderReplyLost(e) ? "Хариу ирсэнгүй, замд болсон байж магадгүй. Дахин дарна уу: давхар ачаа үүсэхгүй." : e instanceof ApiError ? e.message : "Гүйцэтгэж чадсангүй.");
        if (details?.code === "NOT_SHIPPABLE" || details?.code === "BATCH_CLOSED") onStale();
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <WorkspaceDialog open title="Замд болгох" busy={busy} onClose={onClose} className="max-w-[560px]">
      <form className="flex flex-col gap-4 p-5" onSubmit={(event) => { event.preventDefault(); event.currentTarget.querySelector<HTMLButtonElement>("[data-save]")?.click(); }}>
        <p className="tnum m-0 text-[18px] font-bold text-secondary">{rows.length} бараа, {piecesOf(rows)} ширхэг</p>
        {changes ? (
          <>
            <Notice tone="warn" title={`${printed ? "Хэвлэснээс" : "Сонгосноос"} хойш тоо өөрчлөгдсөн`}>
              <ul className="tnum m-0 max-h-[40dvh] list-none overflow-y-auto p-0">{changes.map((change) => <li key={`${change.roundId}/${change.label}`} className="wrap-anywhere">{changeLine(change)}</li>)}</ul>
              Юу ч өөрчлөөгүй. {printed ? "Шинэ тоогоор нь дахин хэвлээд замд болгоно." : "Шинэ тоогоо шалгаад замд болгоно."}
            </Notice>
            <Button full size="bar" busyText="Ачаалж байна…" onClick={onRefresh}>{printed ? "Дахин хэвлэх" : "Шинэ тоог харах"}</Button>
            <Button full variant="outline" onClick={onClose}>Болих</Button>
          </>
        ) : (
          <>
            <Tabs chips label="Ачаа" value={mode} onChange={(next) => { setMode(next); setError(null); }} items={[{ id: "new", label: "Шинэ ачаа" }, { id: "old", label: "Байгаа ачаанд нэмэх" }]} />
            {mode === "new" ? <Field label="Ачааны нэр"><Input value={name} onChange={setName} maxLength={80} /></Field>
              : <Field label="Аль ачаанд" hint={batches?.length === 0 ? "Замд яваа ачаа алга. Шинэ ачаа үүсгэнэ үү." : undefined}><Select value={batchId} onChange={setBatchId} disabled={!batches?.length} placeholder={batches === null ? "Ачаалж байна…" : "Сонгоно уу"} options={(batches ?? []).map((row) => ({ value: row.id, label: row.name }))} className="w-full" /></Field>}
            {batch && hasEta ? <p className="tnum m-0 text-[15px] text-ink-2">Ирэх өдөр нь тэр ачааных: {rangeLabel((batch.etaFrom ?? batch.etaTo)!, (batch.etaTo ?? batch.etaFrom)!)}.</p> : (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Ирж эхлэх өдөр"><Input type="date" value={eta.from} onChange={(from) => setEta((old) => ({ ...old, from }))} /></Field>
                <Field label="Ирж дуусах өдөр" hint={wrongDays ? "Эхлэх өдрөөс өмнө байна." : undefined}><Input type="date" value={eta.to} onChange={(to) => setEta((old) => ({ ...old, to }))} aria-invalid={wrongDays} /></Field>
              </div>
            )}
            <p className="m-0 text-[15px] leading-[1.45] text-ink-2">Хэрэглэгчид «Замд», ирэх өдрөө шууд харна. SMS явахгүй.</p>
            {error && <ErrorNote>{error}</ErrorNote>}
            <Button data-save="" full size="bar" disabled={!ready} busyText="Замд болгож байна…" onClick={save}>Замд болгох</Button>
          </>
        )}
      </form>
    </WorkspaceDialog>
  );
}
