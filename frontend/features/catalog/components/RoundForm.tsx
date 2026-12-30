"use client";

import { useEffect, useRef, useState } from "react";
import { Section } from "@/components/admin/Section";
import { Select } from "@/components/admin/shared";
import { AskButton, Button, Confirm, ErrorNote, LinkButton } from "@/components/ui";
import { adminApi, ApiError } from "@/lib/api";
import { datetimeLocalKey, fromDatetimeLocal } from "@/lib/format";
import { useToast } from "@/lib/toast";
import type { AdminBatch, AdminProduct, AdminRound, ProductStatus } from "@/types";
import { createRoundOnce, REPLY_LOST, replyLost } from "../createOnce";
import { changedOf, countedBySku, draftProblem, rebaseStock, roundAmounts, seedDraft, seenAfter, seenStock, shownPrice, unknownOptions, unpriced, type SeenStock } from "../roundDraft";
import { FormHead, KindSwitch } from "./FormParts";
import { canDelay } from "../releases";
import { NOTE_MAX, NoteField } from "./ReleaseForm";
import { CLOSE_TIME, CloseSection, closeText, joinClose, PriceSection, ProductSummary, ShopPreview, StockSection, stockTotal, type CloseAt } from "./RoundFields";
import { startAtOf, startDraft, startProblem, StartSection } from "./StartFields";

const STATUSES: { value: ProductStatus; label: string }[] = [
  { value: "DRAFT", label: "Ноорог" },
  { value: "ACTIVE", label: "Идэвхтэй" },
  { value: "HIDDEN", label: "Нуусан" },
  { value: "CLOSED", label: "Хаагдсан" },
  { value: "SOLD_OUT", label: "Дууссан" },
  { value: "ARCHIVED", label: "Архивласан" },
];

/** Барааны нэг гаргалтыг засна: үнэ, хаах өдөр, үлдэгдэл, төлөв, багц. `round` байхгүй бол дахин гаргана. */
export function RoundForm({ product, round, backLabel = "Буцах", onClose, onSaved }: {
  product: AdminProduct;
  round: AdminRound | null;
  backLabel?: string;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const toast = useToast();
  const base = round ?? product.currentRound;
  const [draft, setDraft] = useState(() => ({ ...seedDraft(product.options, base, true, product.combos, round === null), stock: String(round?.stock ?? 0) }));
  /** Дэлгэц дээр харсан үлдэгдэл. Энэ хооронд зарагдсаныг сервер үүгээр мэднэ. */
  const [seen, setSeen] = useState<SeenStock | null>(() => (round?.closeAt === null ? seenStock(round) : null));
  const [ready, setReady] = useState(base ? base.type !== "order" : false);
  const savedClose = round?.closeAt ? datetimeLocalKey(round.closeAt) : "";
  const [close, setClose] = useState<CloseAt>(() => {
    const [day = "", time = CLOSE_TIME] = savedClose ? savedClose.split("T") : [];
    return { day, time };
  });
  const [status, setStatus] = useState<ProductStatus>(round?.status ?? "ACTIVE");
  const [note, setNote] = useState(round?.note ?? "");
  const [batchId, setBatchId] = useState(round?.batchId ?? "");
  const [batches, setBatches] = useState<AdminBatch[] | null>(null);
  const [touched, setTouched] = useState(false);
  const [start, setStart] = useState(() => startDraft(round));
  const [saving, setSaving] = useState(false);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const locked = useRef(false);
  const uncertain = useRef(false);

  useEffect(() => {
    let live = true;
    adminApi.batches({ stage: "IN_TRANSIT", pageSize: 50 }).then((list) => { if (live) setBatches(list.data); }).catch(() => undefined);
    return () => { live = false; };
  }, []);

  const edit = <T,>(set: (value: T) => void) => (value: T) => { setTouched(true); setError(null); setAsking(false); set(value); };
  const hasOptions = product.options.length > 0;
  const [bySku, setBySku] = useState(() => countedBySku(product.options, round));
  const startAt = ready ? null : startAtOf(start);
  // Шинэ гаргалтад цаг тавиагүй бол илгээхгүй: сервер шууд нээнэ.
  const amounts = { ...roundAmounts(draft, ready, hasOptions, bySku), ...((round || startAt) && { startAt, showBeforeStart: start.show }) };
  const closeLocal = ready ? "" : joinClose(close);
  const closeAt = closeLocal ? fromDatetimeLocal(closeLocal) : null;
  const total = stockTotal(draft, bySku);
  const missing = amounts.sellPrice <= 0 ? "Зарах үнээ бичнэ үү." : unpriced(draft, hasOptions) ?? (!ready && !closeAt ? "Захиалга хаах өдрөө сонгоно уу." : null);
  /** Багц нь замаас гарсан бол сервер холбоосыг дахин хүлээж авахгүй: хөндөөгүй бол илгээхгүй, эс тэгвэл юу ч хадгалагдахгүй. */
  const batchGone = Boolean(round?.batch && round.batch.stage !== "IN_TRANSIT");
  /** Маягт нээгдэх үеийн утгууд: хадгалахад эндээс өөрчлөгдсөн нь л явна. */
  const [opened] = useState(() => ({ ...amounts, closeAt, status, note: note.trim() || null, batchId: batchId || null }));
  // Хөндөөгүй эхлэх цаг маягт нээлттэй байхад өнгөрвөл бусад засварыг нь хаахгүй: тэр нь илгээгдэхгүй.
  const early = ready ? null : startProblem(start, closeAt, round && startAt === opened.startAt ? 0 : undefined);
  const sent = useRef(new Set<string>());
  const closing = round !== null && status === "CLOSED" && round.status !== "CLOSED" && !ready;

  const unlock = () => { locked.current = false; setSaving(false); };
  const save = async () => {
    if (locked.current || missing) return;
    const problem = draftProblem(draft, ready, hasOptions, bySku) ?? early ?? (note.trim().length > NOTE_MAX ? `Тэмдэглэл ${NOTE_MAX} тэмдэгтээс урт байна.` : null);
    if (problem) return setError(problem);
    locked.current = true;
    setSaving(true);
    setError(null);
    try {
      const link = !ready && !(batchGone && batchId === round?.batchId) ? { batchId: batchId || null } : {};
      const body = { ...amounts, closeAt, status, note: note.trim() || null, ...link };
      if (round) {
        const changes = changedOf(opened, body, ready, sent.current);
        for (const key of Object.keys(changes)) sent.current.add(key);
        await adminApi.updateRound(round.id, { ...changes, ...(ready && seen && { seen }) });
      } else {
        const result = await createRoundOnce(product, { ...amounts, closeAt, status, note: note.trim() || undefined, ...link }, uncertain.current);
        if (typeof result === "object") {
          setError(`Өмнөх даралтаар ${result.other}-р гаргалт аль хэдийн үүссэн байна. Жагсаалтаас шалгана уу.`);
          return unlock();
        }
      }
      toast.success(round ? "Гаргалт хадгалагдлаа." : "Гаргалт үүслээ.");
      // Амжилттай бол түгжээг тайлахгүй: маягт хаагдах хооронд дахин дарсан нь дахин илгээнэ.
      await onSaved();
      return;
    } catch (e) {
      const now = e instanceof ApiError && (e.details as ({ code?: string } & SeenStock) | undefined);
      const after = seen && now && now.code === "STOCK_CHANGED" ? seenAfter(seen, now, draft) : null;
      if (seen && now && after) {
        setDraft((old) => rebaseStock(old, seen, now));
        setSeen(after.seen);
      }
      if (replyLost(e)) uncertain.current = true;
      setError(replyLost(e) ? round ? "Хариу ирсэнгүй. Бичсэн зүйл хэвээр байна, дахин хадгална уу." : REPLY_LOST : after?.unknown.length ? unknownOptions(after.unknown) : e instanceof ApiError ? e.message : "Хадгалж чадсангүй.");
    }
    setAsking(false);
    unlock();
  };

  const remove = async () => {
    if (!round || locked.current) return;
    locked.current = true;
    setSaving(true);
    setError(null);
    try {
      await adminApi.deleteRound(round.id);
      toast.success("Гаргалт устлаа.");
      await onSaved();
      return;
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Устгаж чадсангүй.");
    }
    unlock();
  };

  const batchOptions = [
    ...(batches ?? []).map((batch) => ({ value: batch.id, label: batch.name })),
    ...(round?.batch && !batches?.some((batch) => batch.id === round.batchId) ? [{ value: round.batch.id, label: `${round.batch.name}${batchGone ? " (хаагдсан)" : ""}` }] : []),
  ];
  const revive = status === "SOLD_OUT" && ready && total > 0 ? "Төлөв нь «Дууссан» хэвээр байна. Дахин зарах бол «Идэвхтэй» болгоно."
    : status === "CLOSED" && round?.status === "CLOSED" && !ready && closeLocal !== "" && closeLocal !== savedClose ? "Төлөв нь «Хаагдсан» хэвээр байна. Дахин нээх бол «Идэвхтэй» болгоно." : null;

  return (
    <div>
      <FormHead
        title={round ? "Гаргалт засах" : "Дахин гаргах"}
        hint={<span className="wrap-anywhere">{product.name}, {round ? `${round.roundNo}-р гаргалт` : `${(product.rounds[0]?.roundNo ?? 0) + 1}-р гаргалт болно. Өмнөх гаргалт, захиалга нь хэвээр үлдэнэ.`}</span>}
        back={backLabel} dirty={touched} busy={saving} onClose={onClose}
        actions={<KindSwitch ready={ready} onChange={edit(setReady)} disabled={saving} />}
      />
      <div className="grid items-start gap-3.5 lg:grid-cols-[minmax(0,1.55fr)_minmax(300px,1fr)] lg:gap-5">
        <fieldset disabled={saving} className="m-0 flex min-w-0 flex-col gap-3.5 border-0 p-0 lg:gap-5">
          <Section title="Бараа"><ProductSummary product={product} /></Section>
          {ready && <StockSection product={product} draft={draft} onChange={edit(setDraft)} reserved={round?.reserved} bySku={bySku} onBySku={() => edit(setBySku)(true)} />}
          <PriceSection product={product} draft={draft} onChange={edit(setDraft)} />
          {!ready && (
            <CloseSection value={close} onChange={edit(setClose)} closeAt={closeAt}>
              <label className="mt-4 flex max-w-[460px] flex-col gap-1.5"><span className="text-[16px] font-semibold">Ачааны багц</span><Select value={batchId} onChange={edit(setBatchId)} options={batchOptions} placeholder="Багцгүй" className="h-[52px]! w-full text-[16px]!" /><span className="text-[15px] text-ink-2">Холбоход энэ гаргалтын захиалгууд багцад орно.</span></label>
            </CloseSection>
          )}
          <Section title="Төлөв">
            <label className="flex max-w-[320px] flex-col gap-1.5"><span className="sr-only">Гаргалтын төлөв</span><Select value={status} onChange={(value) => edit(setStatus)(value as ProductStatus)} options={STATUSES} className="h-[52px]! w-full text-[16px]!" /></label>
            {revive && <p className="mt-3 mb-0 text-[15px] text-warn">{revive} <LinkButton className="text-[15px]" onClick={() => edit(setStatus)("ACTIVE")}>Идэвхтэй болгох</LinkButton></p>}
          </Section>
          {!ready && <StartSection value={start} onChange={edit(setStart)} taken={round !== null && !canDelay(round) && !start.on} />}
          <NoteField value={note} onChange={edit(setNote)} />
        </fieldset>
        <Section title="Дэлгүүрт ингэж харагдана" className="lg:sticky lg:top-[95px]">
          <ShopPreview product={product} price={shownPrice(amounts, draft)} closeAt={closeAt} stock={ready ? total : null} />
          <p className="mt-4 mb-4 text-[16px] leading-[1.5] text-ink-2">{status !== "ACTIVE" ? `Төлөв нь «${STATUSES.find((row) => row.value === status)?.label}» тул дэлгүүрээс захиалж болохгүй.` : closeAt ? <>Захиалга <strong className="text-ink">{closeText(close)}</strong> цагт өөрөө хаагдана.</> : "Үлдэгдэл дуусахад өөрөө зогсоно."}</p>
          {error && <div className="mb-3"><ErrorNote>{error}</ErrorNote></div>}
          {asking ? (
            <Confirm question="Захиалга авахаа зогсоох уу?" yes="Тийм, хаах" busyText="Хааж байна…" onNo={() => setAsking(false)} onYes={save}>Төлөөгүй захиалга цуцлагдана. Төлсөн нь ачааны багцад орох хүртлээ «Захиалсан» хэвээр.</Confirm>
          ) : (
            <Button size="bar" full disabled={Boolean(missing ?? early) || saving} busyText="Хадгалж байна…" onClick={() => (closing ? setAsking(true) : save())}>{round ? "Хадгалах" : "Гаргах"}</Button>
          )}
          {(missing ?? early) && <p className="mt-2 mb-0 text-center text-[15px] text-ink-2">{missing ?? early}</p>}
          {round && !asking && (
            <div className="mt-2 flex justify-center"><AskButton size="sm" variant="ghost" className="text-danger!" disabled={saving} question="Энэ гаргалтыг устгах уу?" detail="Захиалгагүй гаргалтыг л устгана. Захиалгатай бол төлвийг нь «Архивласан» болгоно." yes="Тийм, устгах" danger busyText="Устгаж байна…" onYes={remove}>Гаргалт устгах</AskButton></div>
          )}
        </Section>
      </div>
    </div>
  );
}
