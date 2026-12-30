"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Section } from "@/components/admin/Section";
import { Button, ErrorNote, LinkButton, Skeleton, Textarea } from "@/components/ui";
import { adminApi, ApiError } from "@/lib/api";
import { deferEffect } from "@/lib/deferEffect";
import { fromDatetimeLocal } from "@/lib/format";
import { useToast } from "@/lib/toast";
import type { AdminProduct } from "@/types";
import { createRoundOnce, REPLY_LOST, replyLost } from "../createOnce";
import { draftProblem, roundAmounts, seedDraft, shownPrice, unpriced } from "../roundDraft";
import { FormHead, KindSwitch } from "./FormParts";
import { ProductPicker } from "./ProductPicker";
import { CLOSE_TIME, CloseSection, closeText, joinClose, PriceSection, ProductSummary, ShopPreview, StockSection, stockTotal, type CloseAt } from "./RoundFields";
import { startAtOf, startDraft, startProblem, StartSection } from "./StartFields";

export type ReleaseKind = "preorder" | "ready";
/** Сервер тэмдэглэлийг 300 тэмдэгтээр хязгаарладаг. */
export const NOTE_MAX = 300;

/** Каталогийн бараанаас шинэ гаргалт үүсгэнэ. Урьдчилсан: хаах өдөр заавал. Бэлэн: үлдэгдэл. Багцтай дараа холбоно. */
export function ReleaseForm({ kind, initialProductId, backLabel = "Буцах", onClose, onSaved }: {
  kind: ReleaseKind;
  initialProductId?: string;
  backLabel?: string;
  onClose: () => void;
  onSaved: (kind: ReleaseKind) => void | Promise<void>;
}) {
  const toast = useToast();
  const [ready, setReady] = useState(kind === "ready");
  const [product, setProduct] = useState<AdminProduct | null>(null);
  const [picking, setPicking] = useState(!initialProductId);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraft] = useState(() => seedDraft(undefined, null, false));
  const [close, setClose] = useState<CloseAt>({ day: "", time: CLOSE_TIME });
  const [note, setNote] = useState("");
  const [start, setStart] = useState(() => startDraft());
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const locked = useRef(false);
  /** Хариу нь ирээгүй оролдлого: дахин илгээхээс өмнө сервер дээр үүссэнийг шалгана. */
  const uncertain = useRef(false);

  const pick = useCallback((picked: AdminProduct) => {
    uncertain.current = false;
    setProduct(picked);
    setDraft((old) => ({ ...seedDraft(picked.options, picked.currentRound, false, picked.combos, true), stock: old.stock }));
    setPicking(false);
    setError(null);
  }, []);

  const loadInitial = useCallback(async () => {
    if (!initialProductId) return;
    setLoadError(null);
    try {
      pick(await adminApi.product(initialProductId));
    } catch (e) {
      setLoadError(e instanceof ApiError ? e.message : "Бараа ачаалж чадсангүй.");
    }
  }, [initialProductId, pick]);
  useEffect(() => deferEffect(() => { void loadInitial(); }), [loadInitial]);

  const edit = <T,>(set: (value: T) => void) => (value: T) => { setTouched(true); setError(null); set(value); };
  const hasOptions = (product?.options.length ?? 0) > 0;
  const startAt = ready ? null : startAtOf(start);
  const amounts = { ...roundAmounts(draft, ready, hasOptions), ...(startAt && { startAt, showBeforeStart: start.show }) };
  const closeLocal = ready ? "" : joinClose(close);
  const closeAt = closeLocal ? fromDatetimeLocal(closeLocal) : null;
  const missing = !product || picking ? "Бараагаа сонгоно уу." : amounts.sellPrice <= 0 ? "Зарах үнээ бичнэ үү." : unpriced(draft, hasOptions) ?? (ready ? null : closeAt ? startProblem(start, closeAt) : "Захиалга хаах өдрөө сонгоно уу.");

  const unlock = () => { locked.current = false; setSaving(false); };
  const save = async (status: "ACTIVE" | "DRAFT" | "HIDDEN") => {
    if (locked.current || !product || missing) return;
    const problem = draftProblem(draft, ready, hasOptions) ?? (note.trim().length > NOTE_MAX ? `Тэмдэглэл ${NOTE_MAX} тэмдэгтээс урт байна.` : null);
    if (problem) return setError(problem);
    locked.current = true;
    setSaving(true);
    setError(null);
    try {
      const result = await createRoundOnce(product, { ...amounts, closeAt, status, note: note.trim() || undefined }, uncertain.current);
      uncertain.current = false;
      if (typeof result === "object") {
        // Өмнөх оролдлого өөр үнэ, өдрөөр үүссэн: далд хоёр дахийг нь үүсгэхгүй, дахин дарвал л үүснэ.
        setProduct(await adminApi.product(product.id));
        setError(`Өмнөх даралтаар ${result.other}-р гаргалт аль хэдийн үүссэн байна. Түүнийг жагсаалтаас засна уу. Дахин дарвал өөр нэг гаргалт үүснэ.`);
        return unlock();
      }
      toast.success(status !== "ACTIVE" ? "Хадгаллаа. Дэлгүүрт харагдахгүй." : ready ? "Бэлэн бараа гарлаа." : startAt ? "Урьдчилсан захиалга үүслээ. Цагтаа өөрөө эхэлнэ." : "Урьдчилсан захиалга үүслээ.");
      // Амжилттай бол түгжээг тайлахгүй: маягт хаагдах хооронд дахин дарсан нь хоёр дахь гаргалт үүсгэнэ.
      await onSaved(ready ? "ready" : "preorder");
      return;
    } catch (e) {
      if (replyLost(e)) uncertain.current = true;
      setError(replyLost(e) ? REPLY_LOST : e instanceof ApiError ? e.message : "Үүсгэж чадсангүй.");
    }
    unlock();
  };

  return (
    <div>
      <FormHead title="Худалдаанд гаргах" back={backLabel} dirty={touched} busy={saving} onClose={onClose} actions={<KindSwitch ready={ready} onChange={edit(setReady)} disabled={saving} />} />
      <div className="grid items-start gap-3.5 lg:grid-cols-[minmax(0,1.55fr)_minmax(300px,1fr)] lg:gap-5">
        <fieldset disabled={saving} className="m-0 flex min-w-0 flex-col gap-3.5 border-0 p-0 lg:gap-5">
          <Section title="Бараа" aside={product && picking && <LinkButton className="text-[15px]" onClick={() => setPicking(false)}>Солихгүй</LinkButton>}>
            {picking ? <ProductPicker selectedId={product?.id} onPick={pick} />
              : product ? <ProductSummary product={product}><Button size="sm" variant="outline" onClick={() => setPicking(true)}>Солих</Button></ProductSummary>
              : loadError ? <><ErrorNote onRetry={loadInitial}>{loadError}</ErrorNote><Button size="sm" variant="outline" className="mt-3" onClick={() => setPicking(true)}>Өөр бараа сонгох</Button></>
              : <Skeleton className="h-[76px] rounded-[11px]" />}
          </Section>
          <PriceSection product={product ?? { options: [] }} draft={draft} onChange={edit(setDraft)} />
          {ready ? <StockSection product={product ?? { options: [] }} draft={draft} onChange={edit(setDraft)} /> : <CloseSection value={close} onChange={edit(setClose)} closeAt={closeAt} />}
          {!ready && <StartSection value={start} onChange={edit(setStart)} />}
          <NoteField value={note} onChange={edit(setNote)} />
        </fieldset>
        <Section title="Дэлгүүрт ингэж харагдана" className="lg:sticky lg:top-[95px]">
          <ShopPreview product={product} price={shownPrice(amounts, draft)} closeAt={closeAt} stock={ready ? stockTotal(draft, hasOptions) : null} />
          <p className="mt-4 mb-4 text-[16px] leading-[1.5] text-ink-2">{ready ? "Гармагц шууд зарагдана. Үлдэгдэл дуусахад өөрөө зогсоно." : closeAt ? <>Захиалга <strong className="text-ink">{closeText(close)}</strong> цагт өөрөө хаагдана. Дараа нь «Ачаа» цэсэнд хэвлэхэд бэлэн гарна.</> : "Хаах өдөр болоход захиалга өөрөө хаагдана. Дараа нь «Ачаа» цэсэнд хэвлэхэд бэлэн гарна."}</p>
          {error && <div className="mb-3"><ErrorNote>{error}</ErrorNote></div>}
          <Button size="bar" full disabled={Boolean(missing) || saving} busyText="Гаргаж байна…" onClick={() => save("ACTIVE")}>Худалдаанд гаргах</Button>
          {missing && <p className="mt-2 mb-0 text-center text-[15px] text-ink-2">{missing}</p>}
          <div className="mt-2 flex flex-wrap justify-center gap-x-2">
            <Button size="sm" variant="ghost" disabled={Boolean(missing) || saving} busyText="Хадгалж байна…" onClick={() => save("DRAFT")}>Ноорог хадгалах</Button>
            <Button size="sm" variant="ghost" disabled={Boolean(missing) || saving} busyText="Хадгалж байна…" onClick={() => save("HIDDEN")}>Нуугаад хадгалах</Button>
          </div>
        </Section>
      </div>
    </div>
  );
}

export function NoteField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <section className="rounded-[14px] border border-line bg-bg p-4 lg:px-6 lg:pt-5 lg:pb-[22px]">
      <label className="flex flex-col gap-1.5"><span className="text-[16px] font-semibold">Дотоод тэмдэглэл <span className="font-normal text-ink-2">(зөвхөн админд харагдана)</span></span><Textarea value={value} onChange={onChange} rows={2} resize="y" /></label>
    </section>
  );
}
