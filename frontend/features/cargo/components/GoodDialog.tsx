"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Select } from "@/components/admin/shared";
import { WorkspaceDialog } from "@/components/admin/WorkspaceDialog";
import { ProductImage } from "@/components/ProductImage";
import { AskButton, Button, Confirm, ErrorNote, Field, Input, LinkButton, Notice, Skeleton } from "@/components/ui";
import { useAdminSession } from "@/lib/admin-session";
import { adminApi, ApiError } from "@/lib/api";
import { deferEffect } from "@/lib/deferEffect";
import { dayTimeLabel, money } from "@/lib/format";
import { parseNonnegativeMoneyInput } from "@/lib/moneyInput";
import { selectionValues } from "@/lib/options";
import { useToast } from "@/lib/toast";
import type { CargoGoodDetail, CargoShipment } from "@/types";
import { undoneText } from "./ArrivedStage";
import { CountField } from "./CountField";
import type { WrongTarget } from "./WrongColour";

type NoteKind = "DAMAGED" | "SHORT" | "EXCESS";
const KIND: Record<NoteKind, string> = { DAMAGED: "Гэмтэлтэй", SHORT: "Дутуу", EXCESS: "Илүү" };
type Form = "note" | "count" | "cargo";
type Variant = CargoGoodDetail["variants"][number];
const nameOf = (variant: Pick<Variant, "label">) => variant.label || "Сонголтгүй";
const message = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

/** Мөрийн «…»: сонголт бүрийн тоо, карго, зөрүүний тэмдэглэл, засвар, буруу өнгө, хэн хэзээ юу хийсэн. */
export function GoodDialog({ roundId, onClose, onChanged, onMoved, onWrong }: { roundId: string; onClose: () => void; onChanged: () => void; /** Бараа нь «Хэвлэх» рүү буцсан: энэ хэсэгт байхаа больсон. */ onMoved: () => void; onWrong: (target: WrongTarget) => void }) {
  const toast = useToast();
  const canSwap = useAdminSession().user?.role === "ADMIN";
  const [good, setGood] = useState<CargoGoodDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [failed, setFailed] = useState<{ key: string; text: string } | null>(null);
  const load = useCallback(async () => {
    setError(null);
    try {
      setGood(await adminApi.cargoGood(roundId));
    } catch (e) {
      setError(message(e, "Ачаалж чадсангүй."));
    }
  }, [roundId]);
  useEffect(() => deferEffect(() => { void load(); }), [load]);

  const done = async (text: string) => {
    setForm(null);
    setFailed(null);
    toast.success(text);
    onChanged();
    await load();
  };
  const undoShipment = async (shipment: CargoShipment) => {
    try {
      const { goods } = await adminApi.undoCargoShipment(shipment.id);
      toast.success(`Буцаалаа. ${goods} бараа «Хэвлэх» хэсэгт орлоо.`);
      onMoved();
      onClose();
    } catch (e) {
      setFailed({ key: shipment.id, text: message(e, "Буцааж чадсангүй.") });
    }
  };
  const undoArrival = async (groupId: string) => {
    try {
      await done(undoneText(await adminApi.undoCargoArrival({ groupId, roundId })));
    } catch (e) {
      setFailed({ key: groupId, text: message(e, "Буцааж чадсангүй.") });
    }
  };

  const section = (title: string, children: ReactNode) => <section className="border-t border-line px-5 py-4"><h3 className="m-0 mb-2 text-[17px] font-bold text-secondary">{title}</h3>{children}</section>;
  const line = "tnum flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line py-2.5 text-[15px] leading-[1.45] first:border-t-0 first:pt-0 has-[[role=alertdialog]]:block";
  const failure = (key: string) => failed?.key === key && <div className="w-full"><ErrorNote>{failed.text}</ErrorNote></div>;
  return (
    <WorkspaceDialog open title="Барааны дэлгэрэнгүй" onClose={onClose} className="max-w-[640px]">
      {!good ? <div className="p-5">{error ? <ErrorNote onRetry={load}>{error}</ErrorNote> : <div aria-hidden className="flex flex-col gap-3"><Skeleton className="h-14" /><Skeleton className="h-40" /></div>}</div> : (
        <>
          <div className="flex items-center gap-3 px-5 py-4"><ProductImage src={good.image} alt="" sizes="56px" className="size-14 shrink-0 rounded-[10px]" /><h2 className="m-0 min-w-0 text-[19px] leading-tight font-bold wrap-anywhere">{good.name}</h2></div>
          <ul className="m-0 list-none px-5 pb-4">
            {good.variants.map((variant) => (
              <li key={variant.key} className={line}>
                <div className="mr-auto min-w-0 flex-1 basis-40"><strong className="block text-[16px] wrap-anywhere">{nameOf(variant)}</strong><span className="text-ink-2">{variant.orderedQty} захиалсан, {variant.arrivedQty} ирсэн{variant.remainingQty > 0 && <strong className="text-warn">, {variant.remainingQty} ирээгүй</strong>}. Карго {variant.cargoFee > 0 ? money(variant.cargoFee) : "бичээгүй"}</span></div>
                {canSwap && good.batchId && variant.remainingQty > 0 && Object.keys(variant.selections).length > 0 && <LinkButton aria-label={`${nameOf(variant)}: өөр өнгө ирсэн`} onClick={() => onWrong({ batchId: good.batchId!, product: good, variant })}>Өөр өнгө ирсэн</LinkButton>}
              </li>
            ))}
          </ul>
          {good.batchId ? (
            <div className="border-t border-line px-5 py-4">
              {form === null ? (
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" onClick={() => setForm("note")}>Гэмтэл, зөрүү бүртгэх</Button>
                  <Button size="sm" variant="outline" onClick={() => setForm("count")}>Ирсэн тоог засах</Button>
                  <Button size="sm" variant="outline" onClick={() => setForm("cargo")}>Карго үнэ засах</Button>
                </div>
              ) : form === "note" ? <NoteForm good={good} batchId={good.batchId} onDone={done} onClose={() => setForm(null)} />
                : form === "count" ? <CountForm good={good} batchId={good.batchId} onDone={done} onClose={() => setForm(null)} onStale={load} />
                : <CargoForm good={good} batchId={good.batchId} onDone={done} onClose={() => setForm(null)} onStale={load} />}
            </div>
          ) : <div className="border-t border-line px-5 py-4"><Notice>Замд гарсан бүртгэлгүй хуучин бараа. Тоо, каргог нь эндээс засахгүй.</Notice></div>}
          {good.notes.length > 0 && section("Гэмтэл, зөрүү", <ul className="m-0 list-none p-0">{good.notes.map((note) => <li key={note.id} className={line}><div><strong className="text-[16px]">{[KIND[note.kind as NoteKind] ?? note.kind, `${note.qty} ш`, selectionValues(note.selections)].filter(Boolean).join(", ")}</strong>{note.note && <div className="wrap-anywhere">{note.note}</div>}<div className="text-ink-2">{[note.by, dayTimeLabel(note.createdAt)].filter(Boolean).join(", ")}</div></div></li>)}</ul>)}
          {good.arrivals.length > 0 && section("Ирсэн", <ul className="m-0 list-none p-0">{good.arrivals.map((row) => (
            <li key={row.groupId} className={line}>
              <div className="mr-auto"><strong className="text-[16px]">{row.qty === null ? "Буцаасан" : `${row.qty} ш ирсэн`}</strong><div className="text-ink-2">{[row.by, dayTimeLabel(row.at)].filter(Boolean).join(", ")}</div>{row.undoneAt && <div className="text-ink-2">Буцаасан: {[row.undoneBy, dayTimeLabel(row.undoneAt)].filter(Boolean).join(", ")}</div>}</div>
              {!row.undoneAt && <AskButton size="sm" variant="outline" question={`${row.qty} ширхгийг буцаах уу?`} detail="Зөвхөн энэ ирэлт буцаж «Замд» болно, каргог нь нэхэхгүй." yes="Тийм, буцаах" busyText="Буцааж байна…" onYes={() => undoArrival(row.groupId)}>Буцаах</AskButton>}
              {failure(row.groupId)}
            </li>
          ))}</ul>)}
          {good.shipments.length > 0 && section("Замд болгосон", <ul className="m-0 list-none p-0">{good.shipments.map((row) => (
            <li key={row.id} className={line}>
              <div className="mr-auto min-w-0"><strong className="text-[16px]">{row.goods} бараа, {row.pieces} ширхэг</strong><div className="text-ink-2">{[row.by, dayTimeLabel(row.createdAt)].filter(Boolean).join(", ")}</div>{row.undoneAt ? <div className="text-ink-2">Буцаасан, {dayTimeLabel(row.undoneAt)}</div> : row.reason && <div className="wrap-anywhere text-warn">{row.reason}</div>}</div>
              {!row.undoneAt && !row.reason && <AskButton size="sm" variant="outline" question={`Хамт гарсан ${row.left} барааг бүгдийг нь «Хэвлэх» рүү буцаах уу?`} detail="Захиалга устахгүй, «Захиалсан» болно. Дараа дахин «Замд» болгож болно." yes="Тийм, буцаах" busyText="Буцааж байна…" onYes={() => undoShipment(row)}>Буцаах</AskButton>}
              {failure(row.id)}
            </li>
          ))}</ul>)}
          {good.changes.length > 0 && section("Засварын түүх", <ul className="m-0 list-none p-0">{good.changes.map((row) => (
            <li key={row.id} className={line}><div className="min-w-0"><strong className="text-[16px]">{row.title}</strong>{row.lines.map((text, i) => <div key={i} className="wrap-anywhere">{text}</div>)}<div className="text-ink-2">{[row.by, dayTimeLabel(row.at)].filter(Boolean).join(", ")}</div></div></li>
          ))}</ul>)}
        </>
      )}
    </WorkspaceDialog>
  );
}

type FormProps = { good: CargoGoodDetail; batchId: string; onDone: (text: string) => Promise<void>; onClose: () => void };
const Actions = ({ save, busy, disabled, onSave, onClose }: { save: string; busy: string; disabled?: boolean; onSave: () => unknown; onClose: () => void }) => <div className="flex flex-wrap gap-2"><Button disabled={disabled} busyText={busy} onClick={onSave}>{save}</Button><Button variant="outline" onClick={onClose}>Болих</Button></div>;

/** Гэмтэл, илүү, дутуу. Зөвхөн тэмдэглэл: үлдэгдэл, төлбөрт нөлөөлөхгүй. */
function NoteForm({ good, batchId, onDone, onClose }: FormProps) {
  const [key, setKey] = useState(good.variants[0]?.key ?? ""), [kind, setKind] = useState<NoteKind>("DAMAGED"), [qty, setQty] = useState(1), [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const variant = good.variants.find((one) => one.key === key);
  const save = async () => {
    if (!variant) return;
    setError(null);
    // Ирсэн тоо хэвээр: зөвхөн тэмдэглэл нэмэгдэнэ.
    const same = [{ roundId: good.roundId, selections: variant.selections, arrivedQty: variant.arrivedQty }];
    try {
      await adminApi.registerBatchArrivals(batchId, { lines: same, seen: same, notes: [{ roundId: good.roundId, selections: variant.selections, kind, qty, note: note.trim() }] });
      await onDone("Тэмдэглэл хадгалагдлаа.");
    } catch (e) { setError(message(e, "Хадгалж чадсангүй.")); }
  };
  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Юу болсон"><Select value={kind} onChange={(next) => setKind(next as NoteKind)} options={(Object.keys(KIND) as NoteKind[]).map((value) => ({ value, label: KIND[value] }))} className="w-full" /></Field>
        <Field label="Сонголт"><Select value={key} onChange={setKey} options={good.variants.map((one) => ({ value: one.key, label: nameOf(one) }))} className="w-full" /></Field>
      </div>
      <div className="flex flex-wrap items-center gap-3"><CountField label="Гэмтэл, зөрүү" value={qty} max={100_000} onChange={setQty} /><span className="text-[15px] text-ink-2">ширхэг</span></div>
      <Field label="Тайлбар"><Input value={note} onChange={setNote} maxLength={300} placeholder="Жишээ: хайрцаг нь хагарсан" /></Field>
      <p className="m-0 text-[14px] text-ink-2">Тэмдэглэл үлдэгдэл, төлбөрт нөлөөлөхгүй.</p>
      {error && <ErrorNote>{error}</ErrorNote>}
      <Actions save="Тэмдэглэл хадгалах" busy="Хадгалж байна…" disabled={!variant || qty < 1 || !note.trim()} onSave={save} onClose={onClose} />
    </div>
  );
}

/** Нийт ирсэн тоог засах. Багасгахад шалтгаан заавал. */
function CountForm({ good, batchId, onDone, onClose, onStale }: FormProps & { onStale: () => Promise<void> }) {
  const [draft, setDraft] = useState<Readonly<Record<string, number>>>({}), [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const changed = good.variants.filter((one) => (draft[one.key] ?? one.arrivedQty) !== one.arrivedQty), less = changed.some((one) => draft[one.key]! < one.arrivedQty);
  const save = async () => {
    setError(null);
    const row = (one: Variant, arrivedQty: number) => ({ roundId: good.roundId, selections: one.selections, arrivedQty });
    try {
      const result = await adminApi.registerBatchArrivals(batchId, { lines: changed.map((one) => row(one, draft[one.key]!)), seen: changed.map((one) => row(one, one.arrivedQty)), reason: reason.trim() || undefined });
      await onDone(["Ирсэн тоо засагдлаа.", result.allocated > 0 && `${result.allocated} ш хуваарилсан.`, result.released > 0 && `${result.released} ш «Замд» болсон.`].filter(Boolean).join(" "));
    } catch (e) {
      setError(message(e, "Засаж чадсангүй."));
      // Өөр ажилтан түрүүлж зассан: шинэ тоог нь харуулна. Бичсэн тоо, шалтгаан хэвээр.
      if (e instanceof ApiError && e.status === 409) await onStale();
    }
  };
  return (
    <div className="flex flex-col gap-3">
      <p className="m-0 text-[15px] text-ink-2">Нийт хэдэн ширхэг ирснийг бичнэ. Олгосон бараа, төлбөр буцахгүй.</p>
      {good.variants.map((one) => <div key={one.key} className="flex flex-wrap items-center justify-between gap-3"><span className="tnum min-w-0 text-[16px] font-semibold wrap-anywhere">{nameOf(one)}<span className="block text-[14px] font-normal text-ink-2">{one.orderedQty} захиалсан, {one.arrivedQty} ирсэн</span></span><CountField label={`${nameOf(one)} нийт ирсэн`} value={draft[one.key] ?? one.arrivedQty} max={one.orderedQty} onChange={(value) => { setError(null); setDraft((now) => ({ ...now, [one.key]: value })); }} /></div>)}
      <Field label={less ? "Шалтгаан" : "Шалтгаан (заавал биш)"}><Input value={reason} onChange={setReason} maxLength={300} placeholder="Жишээ: буруу тоолсон" /></Field>
      {error && <ErrorNote>{error}</ErrorNote>}
      <Actions save="Засвар хадгалах" busy="Хадгалж байна…" disabled={changed.length === 0 || (less && !reason.trim())} onSave={save} onClose={onClose} />
    </div>
  );
}

/** Нэг ширхгийн карго. Каргогоо төлөөгүй хүнд л үйлчилнэ. */
function CargoForm({ good, batchId, onDone, onClose, onStale }: FormProps & { onStale: () => Promise<void> }) {
  const toast = useToast();
  const [draft, setDraft] = useState<Readonly<Record<string, string>>>({}), [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const valueOf = (one: Variant) => draft[one.key] ?? (one.cargoFee > 0 ? String(one.cargoFee) : ""), feeOf = (one: Variant) => (draft[one.key] === undefined ? one.cargoFee : draft[one.key]!.trim() === "" ? null : parseNonnegativeMoneyInput(draft[one.key]!));
  const wrong = good.variants.some((one) => feeOf(one) === null), changed = good.variants.filter((one) => feeOf(one) !== one.cargoFee);
  const save = async () => {
    setError(null);
    try {
      const variants = good.variants.map((one) => ({ selections: one.selections, cargoFee: feeOf(one)!, seen: one.cargoFee }));
      const result = await adminApi.saveBatchCargoFees(batchId, [variants.length === 1 && Object.keys(variants[0]!.selections).length === 0 ? { roundId: good.roundId, cargoFee: variants[0]!.cargoFee, seen: good.cargoFee } : { roundId: good.roundId, cargoFee: variants[0]!.cargoFee, variants }]);
      if (result.qrLeft > 0) toast.error(`Хуучин дүнтэй ${result.qrLeft} QR хаагдсангүй. Дахин хадгалбал хаана.`);
      await onDone(["Карго хадгалагдлаа.", `${result.changed} хүнд өөрчлөгдсөн.`, result.kept > 0 && `Төлсөн ${result.kept} хүнд хуучнаараа.`].filter(Boolean).join(" "));
    } catch (e) {
      setAsking(false);
      setError(message(e, "Карго хадгалж чадсангүй."));
      if (e instanceof ApiError && (e.details as { code?: string } | undefined)?.code === "CARGO_CHANGED") await onStale();
    }
  };
  return (
    <div className="flex flex-col gap-3">
      <p className="m-0 text-[15px] text-ink-2">Нэг ширхгийн үнэ, сонголт бүрээр.</p>
      {good.variants.map((one) => <label key={one.key} className="flex items-center justify-between gap-3 text-[16px] font-semibold"><span className="min-w-0 wrap-anywhere">{nameOf(one)}</span><span className="w-[130px] shrink-0"><Input aria-label={`${nameOf(one)}: нэг ширхгийн карго`} aria-invalid={feeOf(one) === null} value={valueOf(one)} onChange={(value) => { setError(null); setAsking(false); setDraft((now) => ({ ...now, [one.key]: value })); }} inputMode="numeric" maxLength={11} placeholder="₮" className="h-11! w-full text-right" /></span></label>)}
      {wrong && <p className="m-0 text-[15px] font-semibold text-danger">Карго үнийг бүхэл төгрөгөөр бичнэ үү.</p>}
      {error && <ErrorNote>{error}</ErrorNote>}
      {asking ? <Confirm question="Карго үнийг хадгалах уу?" yes="Тийм, хадгалах" busyText="Хадгалж байна…" onNo={() => setAsking(false)} onYes={save}>Каргогоо төлөөгүй хүмүүсийн төлөх дүн шинээр бодогдоно, төлсөнд хуучнаараа.</Confirm>
        : <Actions save="Карго хадгалах" busy="" disabled={wrong || changed.length === 0} onSave={() => setAsking(true)} onClose={onClose} />}
    </div>
  );
}
