"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { ProductImage } from "@/components/ProductImage";
import { Button, Confirm, ErrorNote, IconButton, Input, Pressable, Skeleton } from "@/components/ui";
import { adminApi, ApiError } from "@/lib/api";
import { money } from "@/lib/format";
import { selectionValues } from "@/lib/options";
import { orderAttempts, orderReplyLost } from "@/lib/orderAttempt";
import type { CargoReceived, TransitGood } from "@/types";
import { useCargoList } from "../hooks/useCargoList";
import { countText } from "../lib/cargo";
import { byVariant, feeKey, feeOf, goodFee, lineKey, NO_DRAFT, qtyOf, receivePlan, withFee, withLine, type GoodDraft, type ReceiveDraft } from "../lib/receive";
import { CountField } from "./CountField";
import { CargoDays } from "./DayList";
import { Ahead, GoodRow, PeopleLink, SelectBar, Variants } from "./parts";

const VARIANT = (selections: Record<string, string>) => selectionValues(selections) || "Сонголтгүй";
const fieldId = (key: string) => `cargo-fee-${key.replace(/[^\p{L}\p{N}]+/gu, "-")}`;

/** 2. Замд яваа бараа, удаан яваа нь дээрээ. Чагталсан нь «Ирсэн гэж сонгосон» хэсэгт цугларч, бүгд нэг дор бүртгэгдэнэ: бүгд, эсвэл аль нь ч үгүй. */
export function TransitStage({ q, good, refresh, onMore, onReceived }: { q: string; good: string; refresh: number; onMore: (roundId: string) => void; onReceived: (done: CargoReceived, roundIds: string[]) => void }) {
  const list = useCargoList("transit", q, good, refresh);
  const [draft, setDraft] = useState<ReceiveDraft>({});
  const [same, setSame] = useState("");
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** «Ирсэн болгох» дарсны дараа л хоосон талбарыг улаанаар: бичиж амжаагүй байхад нь анхааруулахгүй. */
  const [checked, setChecked] = useState(false);
  const [attempts, setAttempts] = useState(orderAttempts);
  const chosen = useMemo(() => list.chosen.flatMap(({ id }) => list.goods[id]?.row ?? []), [list.chosen, list.goods]);
  const waiting = list.chosen.length > chosen.length && list.chosen.some(({ id }) => !list.goods[id]);
  const plan = receivePlan(chosen, draft);
  const edit = (run: () => void) => { setError(null); setAsking(false); run(); };
  const change = (roundId: string, next: GoodDraft) => edit(() => setDraft((now) => ({ ...now, [roundId]: next })));

  const receive = async (zeroOk: boolean) => {
    setError(null);
    const body = { lines: plan.lines, ...(zeroOk && { zeroOk }) };
    try {
      const done = await adminApi.cargoReceive(body, attempts.keyFor(body));
      setAttempts(orderAttempts());
      setAsking(false);
      setChecked(false);
      setDraft({});
      setSame("");
      list.clear();
      onReceived(done, [...new Set(plan.lines.map((line) => line.roundId))]);
    } catch (e) {
      const code = e instanceof ApiError ? (e.details as { code?: string } | undefined)?.code : undefined;
      setAsking(false);
      setError(orderReplyLost(e) ? "Хариу ирсэнгүй, бүртгэгдсэн байж магадгүй. Дахин дарж болно: давхар бүртгэгдэхгүй." : e instanceof ApiError ? e.message : "Бүртгэж чадсангүй.");
      // Өөр хүн түрүүлж бүртгэсэн, буцаасан: шинэ тоог нь харуулна. Бичсэн тоо, үнэ хэвээр.
      if (code === "ARRIVAL_CHANGED" || code === "NOT_SHIPPED") await list.load();
    }
  };
  const start = () => {
    setError(null);
    setChecked(true);
    if (plan.bad.length > 0) {
      const field = document.getElementById(fieldId(plan.bad[0]!));
      field?.scrollIntoView({ block: "center" });
      field?.focus({ preventScroll: true });
      return;
    }
    if (plan.free.length > 0) return setAsking(true);
    return receive(false);
  };

  // Дээрх хэсэг уртсахад дарж байсан мөр нь доош үсрэхгүй. Chrome, Firefox өөрөө барьдаг, хуучин Safari барьдаггүй.
  const box = useRef<HTMLDivElement>(null), height = useRef(0);
  useLayoutEffect(() => {
    const now = box.current?.offsetHeight ?? 0, grown = now - height.current;
    height.current = now;
    if (grown !== 0 && !CSS.supports("overflow-anchor: auto") && (box.current?.getBoundingClientRect().top ?? 0) < 0) window.scrollBy(0, grown);
  });
  const bad = (key: string) => checked && plan.bad.includes(key);

  return (
    <>
      <SelectBar every={list.all.length > 0 && list.all.every((one) => list.picks.has(one.id))} some={list.chosen.length > 0} locked={!list.fresh || list.all.length === 0} onAll={(on) => edit(() => list.pick(list.all, on))} onClear={() => edit(() => { list.clear(); setChecked(false); })} q={q} placeholder="Барааны нэр"
        summary={<>{waiting ? list.chosen.length : plan.goods} бараа{plan.cargo !== null && plan.pieces > 0 && <span className="block text-[14px] font-semibold text-ink-2 max-lg:inline max-lg:before:content-[',_']">карго {money(plan.cargo)}</span>}</>}>
        <Button size="bar" disabled={plan.pieces === 0 || waiting || !list.fresh} busyText="Бүртгэж байна…" onClick={start} className="max-lg:w-full">{plan.pieces > 0 ? `Ирсэн болгох, ${plan.pieces} ширхэг` : "Ирсэн болгох"}</Button>
      </SelectBar>
      <div ref={box}>
        {list.chosen.length > 0 && (
          <section aria-label="Ирсэн гэж сонгосон" className="mb-3.5 rounded-[14px] border border-secondary bg-bg">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
              <h2 className="tnum m-0 text-[19px] leading-tight font-bold text-secondary">Ирсэн гэж сонгосон {list.chosen.length} бараа</h2>
              {chosen.length > 1 && <label className="flex items-center gap-2.5 text-[15px] font-semibold">Бүгдэд ижил карго<span className="w-[120px]"><Input aria-label="Бүгдэд ижил карго" value={same} onChange={(value) => edit(() => { setSame(value); setDraft((now) => ({ ...now, ...Object.fromEntries(chosen.map((one) => [one.roundId, withFee(now[one.roundId] ?? NO_DRAFT, value)])) })); })} inputMode="numeric" maxLength={11} placeholder="₮" className="h-11! w-full text-right" /></span></label>}
            </div>
            {error && <Ahead className="px-4 pb-3"><ErrorNote>{error}</ErrorNote></Ahead>}
            {asking && <Ahead className="px-4 pb-3"><Confirm question="Карго 0₮, үнэгүй юу?" yes="Тийм, үнэгүй" busyText="Бүртгэж байна…" onNo={() => setAsking(false)} onYes={() => receive(true)}>{plan.free.join(", ")}: хэрэглэгчээс карго авахгүй.</Confirm></Ahead>}
            <ul className="m-0 list-none p-0">
              {chosen.map((one) => <ReceiveRow key={one.roundId} good={one} draft={draft[one.roundId] ?? NO_DRAFT} bad={bad} onChange={(next) => change(one.roundId, next)} onRemove={() => edit(() => list.pick([{ id: one.roundId, qty: one.waiting }], false))} />)}
              {waiting && <li aria-hidden className="border-t border-line p-4"><Skeleton className="h-[64px]" /></li>}
            </ul>
          </section>
        )}
      </div>
      <CargoDays stage="transit" list={list} good={good} empty="Замд яваа бараа алга."
        row={(row, id, focus) => <GoodRow key={id} name={row.name} image={row.image} picked={list.picks.has(id)} locked={!list.fresh} focus={focus} onPick={(on) => edit(() => list.pick([{ id, qty: row.waiting }], on))}
          note={row.arrived > 0 && `${row.ordered} ширхгээс ${row.arrived} нь ирсэн`} variants={<Variants rows={row.variants.filter((variant) => variant.waiting > 0).map((variant) => ({ selections: variant.selections, qty: variant.waiting }))} />} qty={`${row.waiting} ш`} people={<PeopleLink roundId={row.roundId} name={row.name} people={row.people} />} onMore={() => onMore(row.roundId)} />} />
      <span className="sr-only" role="status">{list.chosen.length > 0 ? countText(list.chosen) : ""}</span>
    </>
  );
}

/** Нэг бараа: карго, дутуу ирсэн бол сонголт бүрээр тоо, үнэ. */
function ReceiveRow({ good, draft, bad, onChange, onRemove }: { good: TransitGood; draft: GoodDraft; bad: (key: string) => boolean; onChange: (draft: GoodDraft) => void; onRemove: () => void }) {
  const rows = good.variants.filter((variant) => variant.waiting > 0), split = byVariant(draft, good), adding = rows.reduce((sum, variant) => sum + qtyOf(draft, variant), 0);
  const fee = (key: string, label: string, value: string, set: (value: string) => void) => (
    <label className="flex flex-col gap-1 text-[14px] text-ink-2"><span className="whitespace-nowrap">Карго, 1 ширхэг</span>
      <span className="w-[120px]"><Input id={fieldId(key)} aria-label={`${label}: нэг ширхгийн карго`} aria-invalid={bad(key)} value={value} onChange={set} inputMode="numeric" maxLength={11} placeholder="₮" className={`h-11! w-full text-right text-ink ${bad(key) ? "border-danger!" : ""}`} /></span>
      {bad(key) && <span className="font-semibold text-danger">{value.trim() === "" ? "Карго бичнэ үү" : "Бүхэл төгрөгөөр"}</span>}
    </label>
  );
  return (
    <li className="border-t border-line px-4 py-3">
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2.5 md:flex-nowrap">
        <ProductImage src={good.image} alt="" sizes="52px" className="size-[52px] shrink-0 rounded-[9px]" />
        <div className="min-w-0 flex-1"><h3 className="m-0 text-[16px] leading-[1.3] font-bold wrap-anywhere">{good.name}</h3><div className="tnum text-[15px] text-ink-2">{draft.partial ? `${good.waiting} ширхгээс ${adding} ирсэн` : `${good.waiting} ширхэг бүгд ирсэн`}</div></div>
        <IconButton label={`${good.name}: сонголтоос хасах`} onClick={onRemove} className="md:order-last"><X className="size-5" aria-hidden /></IconButton>
        <div className="flex w-full items-end justify-between gap-3 md:w-auto">
          <Pressable aria-pressed={draft.partial} onClick={() => onChange({ ...draft, partial: !draft.partial })} className={`min-h-11 rounded-[10px] border px-3.5 text-[15px] font-semibold ${draft.partial ? "border-secondary bg-primary-soft text-secondary" : "border-[#d6d3d1] bg-bg"}`}>Дутуу ирсэн</Pressable>
          {!split && fee(feeKey(good.roundId), good.name, goodFee(draft, good), (value) => onChange(withFee(draft, value)))}
        </div>
      </div>
      {split && (
        <ul className="m-0 mt-2 list-none rounded-[10px] bg-surface p-0">
          {rows.map((variant) => {
            const key = lineKey(variant), label = `${good.name}, ${VARIANT(variant.selections)}`, qty = qtyOf(draft, variant);
            return (
              <li key={key} className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 border-t border-line px-3 py-2.5 first:border-t-0">
                <span className="min-w-0 flex-1 basis-full text-[16px] font-semibold wrap-anywhere md:basis-32 md:self-center">{VARIANT(variant.selections)}<span className="tnum block text-[14px] font-normal text-ink-2">{variant.waiting} ш хүлээж байна</span></span>
                {draft.partial && <CountField label={label} value={qty} max={variant.waiting} onChange={(next) => onChange(withLine(draft, key, { qty: next }))} />}
                {qty > 0 && fee(feeKey(good.roundId, key), label, feeOf(draft, variant), (value) => onChange(withLine(draft, key, { fee: value })))}
              </li>
            );
          })}
        </ul>
      )}
    </li>
  );
}
