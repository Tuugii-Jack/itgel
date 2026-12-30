"use client";

import { useEffect, useRef, useState } from "react";
import { PageHead, Panel } from "@/components/admin/shared";
import { Button, ChoiceCard, ErrorNote, Field, Input, Notice, Skeleton } from "@/components/ui";
import { OptionSelects, QtyField } from "@/features/orders/components/OrderLineFields";
import { WaitingNotice } from "@/features/orders/components/WaitingNotice";
import { priceIn, selectionProblem } from "@/features/orders/lib/orderLines";
import { adminApi, ApiError } from "@/lib/api";
import { customerNameLabel, dayLabel, money } from "@/lib/format";
import { orderAttempts, orderReplyLost } from "@/lib/orderAttempt";
import { useToast } from "@/lib/toast";
import type { AdminProduct, WrongColourCandidate, WrongColourPreview, WrongColourResult } from "@/types";

/** Аль бараа, аль сонголт нь буруу ирсэн. */
export type WrongTarget = { batchId: string; product: { roundId: string; productId: string; name: string }; variant: { selections: Record<string, string>; label: string; remainingQty: number } };
const messageOf = (error: unknown) => (error instanceof ApiError ? error.message : "Гүйцэтгэж чадсангүй.");

/** «Өөр өнгө ирсэн»: аль өнгө, хэдэн ширхэг ирснийг бичээд, хэний барааг солихоо сонгоно. Захиалга бүр тусдаа хадгалагдана. Зөвхөн ADMIN. */
export function WrongColour({ target: { batchId, product, variant }, onClose, onSaved }: { target: WrongTarget; onClose: () => void; onSaved: () => unknown }) {
  const toast = useToast();
  const [goods, setGoods] = useState<AdminProduct | null>(null);
  const [list, setList] = useState<WrongColourCandidate[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [to, setTo] = useState<Record<string, string>>({ ...variant.selections });
  const [came, setCame] = useState(1);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [price, setPrice] = useState<"ORIGINAL" | "NEW" | null>(null);
  const [note, setNote] = useState("");
  const [preview, setPreview] = useState<WrongColourPreview | null>(null);
  const [failed, setFailed] = useState<WrongColourResult["failed"]>([]);
  const [error, setError] = useState<string | null>(null);
  const [attempts] = useState(orderAttempts);
  const top = useRef<HTMLDivElement>(null), reviewing = preview !== null;
  // Утсан дээр алхам бүр дээрээсээ харагдана.
  useEffect(() => { top.current?.scrollIntoView(); }, [reviewing]);
  const line = { roundId: product.roundId, selections: variant.selections };
  useEffect(() => {
    let active = true;
    Promise.all([adminApi.product(product.productId), adminApi.wrongColourCandidates(batchId, { roundId: product.roundId, selections: variant.selections })]).then(
      ([next, rows]) => { if (active) { setGoods(next); setList(rows); setPicked((now) => new Set(rows.filter((row) => now.has(row.itemId) && !row.blocked).map((row) => row.itemId))); setLoadError(null); } },
      (e) => { if (active) setLoadError(messageOf(e)); },
    );
    return () => { active = false; };
  }, [batchId, product.productId, product.roundId, variant.selections, attempt]);

  const round = goods?.rounds.find((one) => one.id === product.roundId);
  const current = goods && round ? priceIn({ product: goods, round }, to) : null;
  /** Сонгосон дарааллаар биш, захиалсан дарааллаар ирсэн ширхгийг хуваана. */
  const takes: { row: WrongColourCandidate; qty: number }[] = [];
  let left = came;
  for (const row of list ?? []) if (picked.has(row.itemId) && left > 0) { const qty = Math.min(row.qty, left); takes.push({ row, qty }); left -= qty; }
  const differs = current !== null && takes.some(({ row }) => row.unitPrice !== current);
  const sums = { ORIGINAL: takes.reduce((sum, { row, qty }) => sum + row.unitPrice * qty, 0), NEW: takes.reduce((sum, { qty }) => sum + (current ?? 0) * qty, 0) };
  const same = JSON.stringify(Object.entries(to).sort()) === JSON.stringify(Object.entries(variant.selections).sort());
  const missing = !goods || !list ? "Ачаалж байна…" : same ? "Аль өнгө ирснийг сонгоно уу." : selectionProblem(goods, to) ?? (takes.length === 0 ? "Хэний барааг солихоо сонгоно уу." : differs && !price ? "Аль үнээр солихоо сонгоно уу." : null);
  const picks = takes.map(({ row, qty }) => ({ orderId: row.orderId, itemId: row.itemId, version: row.version, qty, ...(current !== null && row.unitPrice !== current && price && { price }) }));
  const change = (run: () => void) => { setError(null); setFailed([]); run(); };
  const who = (itemId: string) => { const row = list?.find((one) => one.itemId === itemId); return row ? customerNameLabel(row.name) : ""; };

  const check = async () => {
    setError(null);
    setFailed([]);
    try { setPreview(await adminApi.previewWrongColour(batchId, { ...line, to, picks })); } catch (e) { setError(messageOf(e)); }
  };
  const save = async () => {
    if (!preview) return;
    setError(null);
    const ready = preview.rows.map(({ itemId, outcome }) => ({ ...picks.find((pick) => pick.itemId === itemId)!, expected: { total: outcome.after.total, dueAmount: outcome.after.dueAmount, waiting: outcome.swap.waiting.length } }));
    const full = { ...line, to, note: note.trim() || undefined, picks: ready };
    try {
      const result = await adminApi.saveWrongColour(batchId, full, attempts.keyFor(full));
      if (result.done.length > 0) toast.success(`${result.done.length} захиалгын барааг солилоо.`);
      await onSaved();
      const problems = [...preview.failed, ...result.failed];
      if (problems.length === 0) return onClose();
      // Болсон нь жагсаалтаас гарна, болоогүй нь шалтгаантайгаа үлдэнэ.
      setPreview(null);
      setPicked(new Set());
      setFailed(problems);
      setAttempt((n) => n + 1);
    } catch (e) { setError(orderReplyLost(e) ? "Хариу ирсэнгүй, хадгалагдсан байж магадгүй. Дахин дарж болно: давхар солигдохгүй." : messageOf(e)); }
  };
  const problems = (rows: WrongColourResult["failed"]) => rows.length > 0 && (
    <Notice tone="danger" title={`${rows.length} захиалга солигдсонгүй`}><ul className="tnum m-0 list-none p-0">{rows.map((row) => <li key={row.itemId}>{[row.name, row.message].filter(Boolean).join(": ")}</li>)}</ul></Notice>
  );
  const title = `${product.name}, ${variant.label || "Сонголтгүй"}`;

  if (preview) {
    const waiting = preview.rows[0]?.outcome.swap.waiting ?? [];
    return (
      <div ref={top} className="scroll-mt-24">
        <PageHead title="Шалгаад солих" back={{ label: "Өөр өнгө ирсэн", onClick: () => { setError(null); setPreview(null); } }} hint={`${title} → ${Object.values(to).join(", ")}`} />
        <div className="flex flex-col gap-4">
          {problems(preview.failed)}
          {preview.rows.length > 0 && (
            <Panel title={`${preview.rows.length} захиалга`}>
              <ul className="m-0 list-none divide-y divide-line p-0">
                {preview.rows.map(({ itemId, outcome: { before, after } }) => (
                  <li key={itemId} className="tnum flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-3 text-[16px] lg:px-6">
                    <strong className="min-w-0 wrap-anywhere">{who(itemId)}</strong>
                    <span className="text-[15px] text-ink-2">{before.total === after.total ? `Нийт дүн хэвээр, ${money(after.total)}` : `Нийт ${money(before.total)} → ${money(after.total)}`}{after.dueAmount !== 0 && <strong className={after.dueAmount > 0 ? "text-warn" : "text-ink"}>{after.dueAmount > 0 ? `, төлөх үлдэгдэл ${money(after.dueAmount)}` : `, илүү төлсөн ${money(-after.dueAmount)}`}</strong>}</span>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
          <WaitingNotice waiting={waiting} />
          <Panel className="px-4 py-4 lg:px-6">
            <Field label="Тэмдэглэл (заавал биш)"><Input value={note} onChange={setNote} maxLength={300} placeholder="Жишээ: ачаанд цэнхэр ирсэн" /></Field>
            <p className="mt-2 mb-0 text-[14px] text-ink-2">Хуучин өнгө ирээгүй гэж тооцогдоно. Хэрэглэгчид мессеж явахгүй.</p>
            {error && <div className="mt-4"><ErrorNote>{error}</ErrorNote></div>}
            <Button full size="lg" className="mt-4" disabled={preview.rows.length === 0} busyText="Сольж байна…" onClick={save}>{waiting.length > 0 ? `Мэдсэн, ${preview.rows.length} захиалгыг солих` : `${preview.rows.length} захиалгыг солих`}</Button>
          </Panel>
        </div>
      </div>
    );
  }
  return (
    <div ref={top} className="scroll-mt-24">
      <PageHead title="Өөр өнгө ирсэн" back={{ label: "Ачаа", onClick: onClose }} hint={`${title}. Дутуу ${variant.remainingQty} ширхэг.`} />
      <div className="flex flex-col gap-4">
        {problems(failed)}
        {loadError && <ErrorNote onRetry={() => setAttempt(attempt + 1)}>{loadError}</ErrorNote>}
        <Panel title="Юу ирсэн бэ?">
          <div className="px-4 py-4 lg:px-6">
            {goods ? <OptionSelects product={goods} selections={to} onChange={(next) => change(() => { setTo(next); setPrice(null); })} /> : !loadError && <Skeleton className="h-11" />}
            <div className="mt-3 flex flex-wrap items-center gap-3"><QtyField name="Ирсэн" qty={came} max={Math.max(1, variant.remainingQty)} onChange={(next) => change(() => { setCame(next); setPrice(null); })} /><span className="text-[15px] text-ink-2">ширхэг ирсэн</span></div>
          </div>
        </Panel>
        <Panel title="Хэний барааг солих вэ?" aside={<span className="tnum">{came - left} / {came} ширхэг</span>}>
          {list === null ? !loadError && <div className="p-4"><Skeleton className="h-24" /></div> : list.length === 0 ? <p className="m-0 px-4 py-4 text-[16px] text-ink-2 lg:px-6">Энэ сонголтыг хүлээж байгаа захиалга алга.</p> : (
            <ul className="m-0 list-none divide-y divide-line p-0">
              {list.map((row) => {
                const on = picked.has(row.itemId), take = takes.find((one) => one.row === row);
                return (
                  <li key={row.itemId}>
                    <label className="flex min-h-14 cursor-pointer items-center gap-3 px-4 py-3 lg:px-6">
                      <input type="checkbox" className="m-0 size-6 shrink-0 accent-secondary" aria-label={`${customerNameLabel(row.name)}, ${dayLabel(row.orderedAt)}`} checked={on} disabled={Boolean(row.blocked) || (!on && left === 0)} onChange={(event) => change(() => { setPrice(null); setPicked((now) => { const next = new Set(now); if (event.target.checked) next.add(row.itemId); else next.delete(row.itemId); return next; }); })} />
                      <span className="tnum min-w-0 flex-1"><strong className="block text-[16px] wrap-anywhere">{customerNameLabel(row.name)}</strong><span className="block text-[15px] text-ink-2">{dayLabel(row.orderedAt)}-нд захиалсан, {row.qty} ширхэг дутуу</span>{row.blocked && <span className="block text-[15px] font-semibold text-ink-2">{row.blocked}</span>}</span>
                      {take && <strong className="tnum shrink-0 text-[16px]">{take.qty} ш</strong>}
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
          {left > 0 && takes.length > 0 && <p className="tnum m-0 border-t border-line px-4 py-3 text-[15px] text-warn lg:px-6">{left} ширхэг хэнд ч оноогдоогүй: энд бүртгэгдэхгүй.</p>}
        </Panel>
        {differs && !same && (
          <Panel title="Аль үнээр?">
            <div className="grid gap-2.5 px-4 py-4 sm:grid-cols-2 lg:px-6">{(["ORIGINAL", "NEW"] as const).map((kind) => <ChoiceCard key={kind} selected={price === kind} onSelect={() => change(() => setPrice(kind))} title={kind === "ORIGINAL" ? "Анхны үнээр" : "Шинэ сонголтын үнээр"}><span className="tnum">{came - left} ширхэг, {money(sums[kind])}</span></ChoiceCard>)}</div>
          </Panel>
        )}
        <Panel className="px-4 py-4 lg:px-6">
          {error && <div className="mb-4"><ErrorNote>{error}</ErrorNote></div>}
          <Button full size="lg" disabled={missing !== null} busyText="Бодож байна…" onClick={check}>Юу болохыг харах</Button>
          <p className="mt-2 mb-0 text-center text-[15px] text-ink-2">{missing ?? "Дараагийн алхамд захиалга бүрийн дүнг хараад батална."}</p>
        </Panel>
      </div>
    </div>
  );
}
