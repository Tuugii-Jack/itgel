"use client";

import { useState, type ReactNode } from "react";
import { ProductImage } from "@/components/ProductImage";
import { Panel, Select } from "@/components/admin/shared";
import { Button, ErrorNote, Field, Input, LinkButton, Pressable } from "@/components/ui";
import { adminApi, ApiError } from "@/lib/api";
import { fromCount } from "@/lib/format";
import { createReadGuard } from "@/lib/readGuard";
import { useAdminSession } from "@/lib/admin-session";
import { useToast } from "@/lib/toast";
import { useWide } from "@/lib/useWide";
import { updateWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import type { AdminBatchDetail, ArrivalPreview, BatchArrivalVariant, BatchProduct } from "@/types";
import { addedLines, correctedLines, draftKey, draftValid, fullDraft, variantName, type Draft } from "../arrivals";
import { smsStage } from "../stage";
import { WrongColour } from "./WrongColour";

type NoteKind = "DAMAGED" | "SHORT" | "EXCESS";
const NO_NOTE = { roundId: "", key: "", kind: "DAMAGED" as NoteKind, qty: "", text: "" };

/**
 * Энэ удаа ирсэн тоо. Сервер хэнд хэд оногдохыг эхлээд харуулна (юу ч бүртгэхгүй), түүнийг батлахад л бүртгэнэ. Тоо
 * өөрчилмөгц харуулсан хуваарилалт хүчингүй.
 */
export function Receive({ batch, onSaved }: { batch: AdminBatchDetail; onSaved: () => Promise<unknown> }) {
  const toast = useToast();
  const wide = useWide();
  const [draft, setDraft] = useState<Draft>({});
  const [correcting, setCorrecting] = useState(false);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState(NO_NOTE);
  const [onlyMissing, setOnlyMissing] = useState(false);
  const [preview, setPreview] = useState<{ key: string; data: ArrivalPreview } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [received, setReceived] = useState(false);
  /** «Өөр өнгө ирсэн»: зөвхөн ADMIN. */
  const canSwap = useAdminSession().user?.role === "ADMIN";
  const [wrong, setWrong] = useState<{ roundId: string; key: string } | null>(null);
  // Хуваарилалт гармагц «Хүлээн авах» яг дарсан байрлалд гарна.
  const [guard] = useState(() => createReadGuard(800));

  const products = batch.products.filter((product) => (product.variants?.length ?? 0) > 0);
  const missing = (product: BatchProduct) => (product.variants ?? []).reduce((sum, variant) => sum + variant.remainingQty, 0);
  const canReceive = products.some((product) => missing(product) > 0);
  const canCorrect = products.length > 0 && (batch.stage === "IN_TRANSIT" || batch.stage === "AT_WAREHOUSE");
  const lines = addedLines(batch, draft);
  const pieces = lines.reduce((sum, line) => sum + line.addQty, 0);
  const key = JSON.stringify(lines);
  const plan = preview?.key === key ? preview.data : null;

  const change = (next: Draft) => {
    setDraft(next);
    setError(null);
    setReceived(false);
  };
  const notes = () => {
    const product = products.find((entry) => entry.roundId === note.roundId) ?? products[0];
    const variant = product?.variants?.find((entry) => entry.key === note.key) ?? product?.variants?.[0];
    const qty = Number(note.qty.replace(/\D/g, "") || "0");
    return product && variant && qty > 0 && note.text.trim() ? [{ roundId: product.roundId, selections: variant.selections, kind: note.kind, qty, note: note.text.trim() }] : [];
  };
  const fail = (e: unknown, fallback: string) => setError(e instanceof ApiError ? e.message : fallback);

  const showPlan = async () => {
    setError(null);
    if (!draftValid(draft)) return setError("Ирсэн тоог бүхэл ширхгээр бичнэ үү.");
    try {
      const data = await adminApi.previewBatchArrivals(batch.id, lines);
      guard.arm();
      setPreview({ key, data });
    } catch (e) {
      fail(e, "Хуваарилалтыг харуулж чадсангүй.");
    }
  };
  const done = async (parts: string[]) => {
    setDraft({});
    setPreview(null);
    setNote(NO_NOTE);
    setReason("");
    toast.success(parts.filter(Boolean).join(", ") || "Бүртгэгдлээ.");
    await onSaved();
  };
  const receive = async () => {
    if (!plan || !guard.ready()) return;
    setError(null);
    try {
      const result = await adminApi.registerBatchArrivals(batch.id, { lines: plan.lines.map(({ roundId, selections, addQty }) => ({ roundId, selections, addQty })), expected: plan.expected, notes: notes() });
      await done([`${result.allocated} ш хүлээн авлаа`, result.ordersArrived > 0 ? `${result.ordersArrived} захиалга бүрэн ирсэн` : ""]);
      setReceived(true);
    } catch (e) {
      fail(e, "Бүртгэж чадсангүй.");
      // Өөр хүн түрүүлж бүртгэсэн: шинэ тоогоор дахин харуулна. Бичсэн тоо хэвээр.
      if (e instanceof ApiError && e.status === 409) {
        setPreview(null);
        await onSaved();
      }
    }
  };
  const correct = async () => {
    setError(null);
    if (!draftValid(draft)) return setError("Ирсэн тоог бүхэл ширхгээр бичнэ үү.");
    const change = correctedLines(batch, draft);
    if (change.lines.length === 0) return setError("Өөрчлөгдсөн тоо алга.");
    if (change.less && !reason.trim()) return setError("Ирсэн тоог багасгахдаа шалтгаанаа бичнэ.");
    try {
      const result = await adminApi.registerBatchArrivals(batch.id, { lines: change.lines, seen: change.seen, reason: reason.trim() || undefined, notes: notes() });
      await done([result.allocated > 0 ? `${result.allocated} ш хуваарилсан` : "", result.released > 0 ? `${result.released} ш буцаасан` : "", result.ordersArrived > 0 ? `${result.ordersArrived} захиалга ирсэн` : "", result.ordersReverted > 0 ? `${result.ordersReverted} захиалга дахин хүлээнэ` : ""]);
      setCorrecting(false);
    } catch (e) {
      fail(e, "Засаж чадсангүй.");
      // Өөр ажилтан түрүүлж зассан: шинэ тоог мөр бүрд харуулна. Бичсэн тоо, шалтгаан хэвээр.
      if (e instanceof ApiError && e.status === 409) await onSaved();
    }
  };

  const wrongProduct = products.find((product) => product.roundId === wrong?.roundId), wrongVariant = wrongProduct?.variants?.find((variant) => variant.key === wrong?.key);
  if (wrongProduct && wrongVariant) return <WrongColour batch={batch} product={wrongProduct} variant={wrongVariant} onClose={() => { setWrong(null); setPreview(null); }} onSaved={onSaved} />;

  const open = products.filter((product) => correcting || missing(product) > 0), full = products.filter((product) => !open.includes(product));
  const rows = (product: BatchProduct) => <ProductRows key={product.roundId} product={product} wide={wide} mode={correcting ? "total" : "add"} draft={draft} onlyMissing={onlyMissing && !correcting} onWrong={canSwap && !correcting ? (key) => setWrong({ roundId: product.roundId, key }) : undefined} onChange={(id, value) => change({ ...draft, [id]: value })} />;
  const heading = correcting ? "Нийт ирсэн тоог засах" : "Энэ удаа ирсэн тоо";

  return (
    <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,688fr)_minmax(320px,414fr)] lg:items-start lg:gap-5">
      <div className="min-w-0">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 lg:mb-0 lg:rounded-t-[14px] lg:border lg:border-line lg:bg-bg lg:px-5 lg:py-3.5">
          <h2 className="m-0 text-[19px] font-bold text-secondary lg:text-[20px]">{heading}</h2>
          <div className="flex flex-wrap gap-2">
            {!correcting && canReceive && <>{(wide || Object.values(draft).some(Boolean)) && <Button size="sm" variant="ghost" onClick={() => change({})}>Цэвэрлэх</Button>}<Button size="sm" variant="soft" onClick={() => change(fullDraft(batch))}>{wide ? "Дутууг бүгдийг бөглөх" : "Бүгдийг бөглөх"}</Button></>}
          </div>
          <div className="flex w-full flex-wrap items-center justify-between gap-x-4 text-[15px]">
            {!correcting && canReceive ? <label className="flex min-h-11 cursor-pointer items-center gap-2"><input type="checkbox" checked={onlyMissing} onChange={(event) => setOnlyMissing(event.target.checked)} className="size-5 accent-secondary" />Зөвхөн дутуу мөр</label> : <span className="text-ink-2">{correcting ? "Өмнөх олголт, төлбөр буцахгүй. Багасгахад шалтгаан заавал." : (batch.linkedQty ?? 0) > 0 ? "Холбосон бүх бараа ирсэн." : "Багцад орсон захиалга алга."}</span>}
            {canCorrect && <LinkButton onClick={() => { setCorrecting(!correcting); change({}); setPreview(null); }}>{correcting ? "Ирэлт бүртгэх рүү" : "Нийт тоог засах"}</LinkButton>}
          </div>
        </div>
        <div className="flex flex-col gap-3.5 lg:gap-0 lg:overflow-clip lg:rounded-b-[14px] lg:border lg:border-t-0 lg:border-line lg:bg-bg">
          {open.map(rows)}
          {full.length > 0 && !onlyMissing && <details className="group" open={open.length === 0}><summary className="flex min-h-12 cursor-pointer items-center text-[16px] font-semibold text-ok lg:border-t lg:border-line lg:px-5">Бүрэн ирсэн {full.length} бараа</summary><div className="flex flex-col gap-3.5 lg:gap-0">{full.map(rows)}</div></details>}
        </div>
        {(canReceive || canCorrect) && <Notes products={products} note={note} onChange={setNote} />}
      </div>

      {(canReceive || correcting) && (
        <Panel title={correcting ? "Засвар" : "Хэнд оногдох вэ"} className="lg:sticky lg:top-[95px]">
          <div className="px-4 py-3 lg:px-5">
            {correcting ? <Field label="Шалтгаан"><Input value={reason} onChange={setReason} maxLength={300} placeholder="Жишээ: буруу тоолсон" aria-label="Засварлах шалтгаан" /></Field>
              : plan ? <Plan plan={plan} batch={batch} />
              : <p className="m-0 text-[15px] leading-[1.5] text-ink-2">Түрүүлж захиалсан хүнд түрүүлж өгнө. Ирсэн тоогоо бичээд хэнд оногдохыг хараад батална.</p>}
          </div>
          <div className="border-t border-line px-4 py-4 lg:px-5">
            {!correcting && <div className="mb-3 flex items-baseline justify-between gap-3"><span className="text-[16px] font-semibold">Нийт авах</span><strong className="tnum text-[26px] font-extrabold tracking-[-0.02em] text-secondary">{pieces} ш</strong></div>}
            {error && <div className="mb-3"><ErrorNote>{error}</ErrorNote></div>}
            {correcting ? <Button full size="bar" busyText="Хадгалж байна…" onClick={correct}>Засвар хадгалах</Button>
              : plan ? <Button full size="bar" busyText="Бүртгэж байна…" onClick={receive}>{`Хүлээн авах, ${pieces} ш`}</Button>
              : <Button full size="bar" disabled={pieces === 0 && draftValid(draft)} busyText="Тооцоолж байна…" onClick={showPlan}>Хэнд оногдохыг харах</Button>}
            {!correcting && <p className="mt-3 mb-0 text-[14px] leading-[1.45] text-ink-2">Баталсны дараа «Бараа ирлээ» SMS явуулах эсэхийг «Захиалга» хэсэгт тусад нь асууна.</p>}
          </div>
        </Panel>
      )}
      {received && smsStage(batch.stage) && <div role="status" className="lg:col-span-2"><Button variant="soft" onClick={() => updateWorkspaceQuery({ tab: "orders" })}>Ирсэн хүмүүст SMS илгээх рүү очих</Button></div>}
    </div>
  );
}

/** Серверийн тооцсон хуваарилалт. Нэрийг зөвхөн захиалгын жагсаалт ирсэн бол мэднэ: үгүй бол код нь. */
function Plan({ plan, batch }: { plan: ArrivalPreview; batch: AdminBatchDetail }) {
  const nameOf = (id: string) => batch.orders.find((order) => order.id === id)?.customer.name;
  const goods = (roundId: string, label: string) => [batch.products.find((product) => product.roundId === roundId)?.name, label].filter(Boolean).join(", ");
  return (
    <div className="lg:max-h-[46dvh] lg:overflow-y-auto">
      <p className="mt-0 mb-1 text-[15px] text-ink-2">{plan.fifoNote}</p>
      {plan.lines.map((line) => (
        <ul key={`${line.roundId}/${line.label}`} className="m-0 list-none p-0">
          {line.allocations.map((row) => (
            <li key={row.orderId} className="flex items-center justify-between gap-3 border-t border-line py-2.5 first:border-t-0">
              <span className="min-w-0"><span className="tnum block text-[16px] font-semibold wrap-anywhere">{[nameOf(row.orderId), row.code].filter(Boolean).join(", ")}</span><span className="block text-[14px] wrap-anywhere text-ink-2">{goods(line.roundId, line.label)}</span></span>
              <span className="tnum shrink-0 text-right"><strong className="block text-[16px]">+{row.add} ш</strong><span className={`text-[14px] font-semibold ${row.fullyArrived ? "text-ok" : "text-warn"}`}>{row.fullyArrived ? "Бүрэн" : `${row.remainingAfter} ш дутуу`}</span></span>
            </li>
          ))}
          {line.stillWaiting.length > 0 && <li className="pb-2.5 text-[14px] text-warn"><details open={line.stillWaiting.length <= 4}><summary className="flex min-h-8 cursor-pointer items-center font-semibold">Хүлээсээр {line.stillWaiting.length} захиалга</summary>{line.stillWaiting.map((row) => `${row.code} (${row.remaining} ш)`).join(", ")}</details></li>}
        </ul>
      ))}
    </div>
  );
}

/** Нэмэх, хасах товчтой, шууд бичиж болох тоо: 40 ширхгийг 40 удаа дарахгүй. */
function QtyField({ label, inputLabel, value, max, onChange }: { label: string; inputLabel: string; value: string; max: number; onChange: (value: string) => void }) {
  const qty = /^\d+$/.test(value.trim()) ? Number(value) : 0;
  const bad = value.trim() !== "" && (!/^\d+$/.test(value.trim()) || qty > max);
  const key = "grid size-11 shrink-0 place-items-center text-[22px] leading-none font-semibold text-secondary active:bg-primary-soft disabled:text-muted";
  return (
    <div role="group" aria-label={label} className={`inline-flex shrink-0 items-center overflow-hidden rounded-[10px] border bg-bg ${bad ? "border-danger" : "border-muted"}`}>
      <Pressable aria-label="Хасах" disabled={qty <= 0} onClick={() => onChange(String(qty - 1))} className={key}>−</Pressable>
      <input aria-label={inputLabel} aria-invalid={bad || undefined} inputMode="numeric" maxLength={6} value={value} placeholder="0" onChange={(event) => onChange(event.target.value)} onFocus={(event) => event.target.select()} className="tnum h-11 w-11 border-0 bg-transparent p-0 text-center text-[17px] font-bold outline-offset-[-3px] placeholder:text-ink-2" />
      <Pressable aria-label="Нэмэх" disabled={qty >= max} onClick={() => onChange(String(qty + 1))} className={key}>+</Pressable>
    </div>
  );
}

function ProductRows({ product, wide, mode, draft, onlyMissing, onWrong, onChange }: { /** Дутуу мөрд «Өөр өнгө ирсэн». */ onWrong?: (key: string) => void; product: BatchProduct; wide: boolean; mode: "add" | "total"; draft: Draft; onlyMissing: boolean; onChange: (key: string, value: string) => void }) {
  const total = mode === "total";
  const variants = (product.variants ?? []).filter((variant) => !onlyMissing || variant.remainingQty > 0);
  const state = (variant: BatchArrivalVariant) => {
    const raw = draft[draftKey(product, variant)] ?? (total ? String(variant.arrivedQty) : "");
    const typed = /^\d+$/.test(raw.trim()) ? Number(raw) : 0;
    const left = Math.max(0, total ? variant.orderedQty - typed : variant.remainingQty - typed);
    const complete = !total && variant.remainingQty <= 0;
    const field: ReactNode = complete ? null : <QtyField label={`${product.name} ${variantName(variant)}`} inputLabel={`${product.name} ${variantName(variant)} ${total ? "нийт ирсэн" : "энэ удаа ирсэн"}`} value={raw} max={total ? variant.orderedQty : variant.remainingQty} onChange={(value) => onChange(draftKey(product, variant), value)} />;
    return { left, complete, field };
  };
  const given = (variant: BatchArrivalVariant) => (variant.handedOverQty ?? 0) > 0 && <span className="tnum block text-[14px] text-ink-2">{variant.handedOverQty} ш өгсөн</span>;
  const wrong = (variant: BatchArrivalVariant) => onWrong && variant.remainingQty > 0 && product.variants!.some((one) => Object.keys(one.selections).length > 0) && <LinkButton className="text-[15px]" aria-label={`${product.name} ${variantName(variant)}: өөр өнгө ирсэн`} onClick={() => onWrong(variant.key)}>Өөр өнгө ирсэн</LinkButton>;
  const head = <div className="flex items-center gap-3"><ProductImage src={product.image} alt="" className="size-12 shrink-0 rounded-[9px]" /><h3 className="m-0 min-w-0 text-[17px] leading-tight font-bold wrap-anywhere">{product.name}</h3></div>;
  if (!wide) {
    return (
      <section className="overflow-clip rounded-[14px] border border-line bg-bg">
        <div className="p-3.5">{head}</div>
        {variants.map((variant) => {
          const { left, complete, field } = state(variant);
          return (
            <div key={variant.key} className="flex min-h-14 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-line px-3.5 py-2.5">
              <div className="min-w-0 flex-1 basis-32"><div className="text-[16px] font-semibold wrap-anywhere">{variantName(variant)}</div><div className="tnum text-[15px] text-ink-2">{complete ? `${variant.orderedQty} захиалсан` : <>{fromCount(variant.orderedQty)} {variant.arrivedQty} ирсэн. <strong className={left > 0 ? "text-warn" : "text-ok"}>Дутуу {left}</strong></>}</div>{given(variant)}{wrong(variant)}</div>
              {field ?? <span className="text-[15px] font-semibold text-ok">Бүрэн ирсэн</span>}
            </div>
          );
        })}
      </section>
    );
  }
  const cell = "tnum border-t border-line px-3 py-2.5 align-middle text-[16px]", th = "px-3 py-2.5 text-[14px] font-semibold text-ink-2";
  return (
    <section className="border-t border-line first:border-t-0">
      <div className="px-5 pt-4 pb-3">{head}</div>
      <table className="w-full border-separate border-spacing-0 leading-[1.35]">
        <thead><tr className="bg-surface"><th className={`${th} w-[34%] pl-5 text-left`}>Сонголт</th><th className={`${th} w-[14%] text-right`}>Захиалсан</th><th className={`${th} w-[14%] text-right`}>Өмнө ирсэн</th><th className={`${th} text-center`}>{total ? "Нийт ирсэн" : "Энэ удаа ирсэн"}</th><th className={`${th} w-[12%] pr-5 text-right`}>Дутуу</th></tr></thead>
        <tbody>{variants.map((variant) => {
          const { left, complete, field } = state(variant);
          return <tr key={variant.key}><td className={`${cell} pl-5 wrap-anywhere`}>{variantName(variant)}{given(variant)}{wrong(variant) && <span className="block">{wrong(variant)}</span>}</td><td className={`${cell} text-right`}>{variant.orderedQty}</td><td className={`${cell} text-right`}>{variant.arrivedQty}</td><td className={`${cell} text-center`}>{field ?? <span className="text-[15px] font-semibold text-ok">Бүрэн ирсэн</span>}</td><td className={`${cell} pr-5 text-right font-bold ${complete || left === 0 ? "text-ok" : "text-warn"}`}>{left}</td></tr>;
        })}</tbody>
      </table>
    </section>
  );
}

function Notes({ products, note, onChange }: { products: BatchProduct[]; note: typeof NO_NOTE; onChange: (note: typeof NO_NOTE) => void }) {
  const product = products.find((entry) => entry.roundId === note.roundId) ?? products[0];
  return (
    <details className="mt-3.5 rounded-[14px] border border-line bg-bg px-4 lg:px-5">
      <summary className="flex min-h-12 cursor-pointer items-center text-[16px] font-semibold">Гэмтэл, зөрүү бүртгэх (заавал биш)</summary>
      <div className="grid gap-2.5 pb-4 sm:grid-cols-2">
        <Select value={note.roundId || (product?.roundId ?? "")} onChange={(roundId) => onChange({ ...note, roundId, key: "" })} options={products.map((entry) => ({ value: entry.roundId, label: entry.name }))} className="w-full" />
        <Select value={note.key || (product?.variants?.[0]?.key ?? "")} onChange={(key) => onChange({ ...note, key })} options={(product?.variants ?? []).map((variant) => ({ value: variant.key, label: variantName(variant) }))} className="w-full" />
        <Select value={note.kind} onChange={(kind) => onChange({ ...note, kind: kind as NoteKind })} options={[{ value: "DAMAGED", label: "Гэмтэлтэй" }, { value: "SHORT", label: "Дутуу" }, { value: "EXCESS", label: "Илүү" }]} className="w-full" />
        <Input value={note.qty} onChange={(qty) => onChange({ ...note, qty })} inputMode="numeric" placeholder="Тоо" aria-label="Гэмтэл, зөрүүний тоо" />
        <div className="sm:col-span-2"><Input value={note.text} onChange={(text) => onChange({ ...note, text })} maxLength={300} placeholder="Тайлбар" aria-label="Гэмтэл, зөрүүний тайлбар" /></div>
        <p className="m-0 text-[14px] text-ink-2 sm:col-span-2">Тоо, тайлбар хоёулаа бичигдсэн бол ирэлттэй хамт бүртгэгдэнэ. Үлдэгдэл, төлбөрт нөлөөлөхгүй.</p>
      </div>
    </details>
  );
}
