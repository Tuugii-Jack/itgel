"use client";

import { orderName } from "@/lib/orderName";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { PageHead, Panel } from "@/components/admin/shared";
import { ProductImage } from "@/components/ProductImage";
import { Button, ChoiceCard, ErrorNote, Field, LinkButton, Skeleton, Textarea } from "@/components/ui";
import { adminApi, ApiError } from "@/lib/api";
import { customerNameLabel, money } from "@/lib/format";
import { selectionValues } from "@/lib/options";
import { orderAttempts, orderReplyLost } from "@/lib/orderAttempt";
import type { AdminOrderDetail, AdminProduct, OrderSwapInfo, OrderSwapPreview } from "@/types";
import { firstSelections, selectionProblem, type RoundRow } from "../lib/orderLines";
import { asksOld, movedArrived, priceLabel, pricesOf, sourcesOf, swapFacts, swapRequest, type SwapDraft } from "../lib/swap";
import { EditReview } from "./EditReview";
import { OptionSelects, QtyField, RoundPicker } from "./OrderLineFields";
import { WaitingNotice } from "./WaitingNotice";

const messageOf = (error: unknown) => (error instanceof ApiError ? error.message : "Гүйцэтгэж чадсангүй.");
/** Дэлгэц дээрх захиалга хуучирсан. */
const STALE = new Set(["ORDER_CHANGED", "ORDER_EDIT_BLOCKED", "SWAP_BLOCKED", "CANCEL_ORDER_PAID"]);
const Step = ({ title, children }: { title: string; children: ReactNode }) => (
  <section aria-label={title} className="border-t border-line px-4 py-4 first:border-t-0 lg:px-6"><h2 className="mt-0 mb-3 text-[17px] font-bold text-secondary">{title}</h2>{children}</section>
);

/** Бараа солих: ирсэн бараанд ч болно. Дүн, хүлээж байгаа хүмүүсийг харж байж хадгална. Зөвхөн ADMIN. */
export function SwapItem({ order, item, notice, onClose, onSaved, onStale }: {
  order: AdminOrderDetail;
  item: AdminOrderDetail["items"][number];
  notice: string | null;
  onClose: () => void;
  onSaved: () => Promise<unknown>;
  onStale: (message: string) => Promise<unknown>;
}) {
  const [info, setInfo] = useState<OrderSwapInfo | null>(null);
  const [product, setProduct] = useState<AdminProduct | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [draft, setDraft] = useState<SwapDraft>({ reason: null, arrival: null, qty: 1, other: null, roundId: null, selections: { ...(item.selections ?? {}) }, price: null, old: null });
  const [picking, setPicking] = useState(false);
  const [preview, setPreview] = useState<OrderSwapPreview | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [attempts] = useState(orderAttempts);
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let active = true;
    Promise.all([adminApi.orderSwapInfo(order.id, item.id), adminApi.product(item.productId)]).then(
      ([next, goods]) => { if (active) { setInfo(next); setProduct(goods); setLoadError(null); } },
      (e) => { if (active) setLoadError(messageOf(e)); },
    );
    return () => { active = false; };
  }, [order.id, item.id, item.productId, attempt]);
  const reviewing = preview !== null;
  useEffect(() => { top.current?.scrollIntoView(); }, [reviewing]);

  const change = (patch: Partial<SwapDraft>) => { setError(null); setDraft((now) => ({ ...now, ...patch })); };
  /** Бараа, сонголт, эх үүсвэр солигдвол үнийн сонголт хүчингүй: өөр дүн дээр баталсан байсан. */
  const goods = (patch: Partial<SwapDraft>) => change({ price: null, roundId: null, ...patch });
  const rows: RoundRow[] = draft.other ? [draft.other] : product ? product.rounds.map((round) => ({ product, round })) : [];
  const sources = info ? sourcesOf(draft, info, rows) : [], source = sources.length === 1 ? sources[0]! : sources.find((one) => one.roundId === draft.roundId) ?? null;
  const row = rows.find((one) => one.round.id === source?.roundId) ?? null, shown = draft.other?.product ?? product;
  const prices = pricesOf(item.unitPrice, row, draft.selections), old = info ? asksOld(draft, info) : false;
  const mine = item.selections ?? {}, untouched = !draft.other && source?.roundId === item.roundId && Object.keys(mine).every((key) => mine[key] === draft.selections[key]);
  const missing = !draft.reason ? "Шалтгаанаа сонгоно уу."
    : shown && selectionProblem(shown, draft.selections) ? selectionProblem(shown, draft.selections)
    : draft.reason === "REQUEST" && !draft.arrival ? "Шинэ бараа хаана байгааг сонгоно уу."
    : sources.length === 0 ? "Энэ бараанд ийм гаргалт алга. Өөр бараа, эсвэл өөр хариулт сонгоно уу."
    : !source ? "Шинэ барааг хаанаас авахыг сонгоно уу."
    : untouched ? "Өөр сонголт, эсвэл өөр бараа сонгоно уу."
    : old && !draft.old ? "Хуучин барааг яахаа сонгоно уу."
    : prices && !draft.price ? "Аль үнээр солихоо сонгоно уу." : null;
  const body = info && source && draft.reason ? { version: info.version, swap: swapRequest(item.id, draft, info, source.roundId, prices !== null) } : null;

  const fail = async (e: unknown) => {
    const code = e instanceof ApiError ? (e.details as { code?: string } | undefined)?.code : undefined;
    if (code && STALE.has(code)) { setPreview(null); setAttempt((n) => n + 1); await onStale(messageOf(e)); } else setError(orderReplyLost(e) ? "Хариу ирсэнгүй, хадгалагдсан байж магадгүй. Дахин дарж болно: давхар солигдохгүй." : messageOf(e));
  };
  const check = async () => {
    if (!body) return;
    setError(null);
    try { setPreview(await adminApi.previewOrderSwap(order.id, body)); } catch (e) { if (orderReplyLost(e)) setError(messageOf(e)); else await fail(e); }
  };
  const save = async () => {
    if (!preview || !body) return;
    setError(null);
    const full = { ...body, note: note.trim() || undefined, expected: { total: preview.after.total, dueAmount: preview.after.dueAmount, waiting: preview.swap.waiting.length } };
    try { await adminApi.swapOrderItem(order.id, full, attempts.keyFor(full)); await onSaved(); } catch (e) { await fail(e); }
  };

  const hint = `${customerNameLabel(order.customer.name)}, ${orderName(order)}`;
  if (preview) {
    return (
      <div ref={top} className="scroll-mt-24">
        <PageHead title="Шалгаад солих" back={{ label: "Солих руу", onClick: () => { setError(null); setPreview(null); } }} hint={hint} />
        <EditReview preview={preview}>
          <ul className="mt-0 mb-4 list-none p-0 text-[15px] leading-[1.6] text-ink-2">{swapFacts(preview.swap).map((line) => <li key={line}>{line}</li>)}</ul>
          <div className="mb-4 empty:hidden"><WaitingNotice waiting={preview.swap.waiting} /></div>
          <Field label="Тэмдэглэл (заавал биш)"><Textarea value={note} onChange={(value) => setNote(value.slice(0, 300))} rows={2} placeholder="Жишээ: утсаар тохирсон" /></Field>
          <p className="mt-2 mb-0 text-[14px] text-ink-2">Хэрэглэгчид мессеж явахгүй. Түүхийг зөвхөн ажилтан харна.</p>
          {error && <div className="mt-4"><ErrorNote>{error}</ErrorNote></div>}
          <Button full size="lg" className="mt-4" busyText="Сольж байна…" onClick={save}>{preview.swap.waiting.length > 0 ? "Мэдсэн, энэ хүнд өгч солих" : "Солих"}</Button>
        </EditReview>
      </div>
    );
  }
  return (
    <div ref={top} className="scroll-mt-24">
      <PageHead title="Бараа солих" back={{ label: "Захиалга", onClick: onClose }} hint={hint} />
      {notice && <div className="mb-4"><ErrorNote>{notice}</ErrorNote></div>}
      {loadError && <div className="mb-4"><ErrorNote onRetry={() => setAttempt(attempt + 1)}>{loadError}</ErrorNote></div>}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,659fr)_minmax(0,444fr)] lg:items-start lg:gap-5">
        <Panel>
          <div className="flex items-center gap-3 px-4 py-4 lg:px-6">
            <ProductImage src={item.image} alt="" className="size-[60px] shrink-0 rounded-[10px]" />
            <div className="min-w-0"><div className="text-[17px] leading-[1.3] font-semibold wrap-break-word">{item.name}</div><div className="tnum text-[15px] text-ink-2">{[selectionValues(item.selections, item.size, item.color), `${item.qty} ширхэг`, `нэг нь ${money(item.unitPrice)}`, info && info.arrivedQty > 0 && `${info.arrivedQty} ирсэн`].filter(Boolean).join(", ")}</div></div>
          </div>
          <Step title="Яагаад солих вэ?">
            <div className="grid gap-2.5 sm:grid-cols-2">
              <ChoiceCard selected={draft.reason === "WRONG"} onSelect={() => goods({ reason: "WRONG", arrival: null, old: null })} title="Өөр өнгө ирсэн">Хуучин нь ирээгүй, шинэ нь ирсэн гэж тооцно.</ChoiceCard>
              <ChoiceCard selected={draft.reason === "REQUEST"} onSelect={() => goods({ reason: "REQUEST" })} title="Хэрэглэгч хүссэн">Өөр өнгө, эсвэл өөр бараа авахыг хүссэн.</ChoiceCard>
            </div>
          </Step>
          {draft.reason && item.qty > 1 && (
            <Step title="Хэдэн ширхгийг?">
              <div className="flex flex-wrap items-center gap-3"><QtyField name={item.name} qty={draft.qty} max={item.qty} onChange={(qty) => change({ qty })} /><span className="tnum text-[15px] text-ink-2">{item.qty}-аас. {draft.qty < item.qty ? `Үлдсэн ${item.qty - draft.qty} нь хуучнаараа.` : "Бүгдийг солино."}</span></div>
            </Step>
          )}
          {draft.reason && (
            <Step title="Юугаар солих вэ?">
              {!info || !shown ? <Skeleton className="h-11" /> : <>
                {draft.other && <div className="text-[16px] font-semibold wrap-break-word">{draft.other.product.name}</div>}
                <OptionSelects product={shown} selections={draft.selections} onChange={(selections) => goods({ selections })} />
                <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1">
                  <LinkButton aria-expanded={picking} onClick={() => setPicking(!picking)}>Өөр бараагаар солих</LinkButton>
                  {draft.other && <LinkButton onClick={() => { setPicking(false); goods({ other: null, selections: { ...mine } }); }}>Энэ бараандаа буцах</LinkButton>}
                </div>
                {picking && <div className="mt-3"><RoundPicker verb="Сонгох" onPick={(next) => { setPicking(false); goods(next.product.id === item.productId ? { other: null, selections: { ...mine } } : { other: next, selections: firstSelections(next) }); }} /></div>}
              </>}
            </Step>
          )}
          {draft.reason === "REQUEST" && (
            <Step title="Шинэ бараа хаана байна?">
              <div className="grid gap-2.5 sm:grid-cols-2">
                <ChoiceCard selected={draft.arrival === "HERE"} onSelect={() => goods({ arrival: "HERE" })} title="Агуулахад байгаа">Шууд ирсэн гэж тооцно.</ChoiceCard>
                <ChoiceCard selected={draft.arrival === "LATER"} onSelect={() => goods({ arrival: "LATER" })} title="Дараа ирнэ">Дараагийн ачааг хүлээнэ. Ирэхэд нь авах аргаа дахин сонгоно.</ChoiceCard>
              </div>
            </Step>
          )}
          {sources.length > 1 && (
            <Step title="Хаанаас авах вэ?">
              <div className="grid gap-2.5">{sources.map((one) => <ChoiceCard key={one.roundId} selected={source?.roundId === one.roundId} onSelect={() => goods({ roundId: one.roundId })} title={one.label}>{one.ready ? "Үлдэгдлээс хасагдана." : draft.arrival === "LATER" ? "Ирэхэд нь оногдоно." : "Багцын ирсэн тоонд нэмэгдэнэ."}</ChoiceCard>)}</div>
            </Step>
          )}
          {old && info && (
            <Step title={`Хуучин ирсэн ${movedArrived(info, draft.qty)} ширхгийг яах вэ?`}>
              <div className="grid gap-2.5 sm:grid-cols-2">
                <ChoiceCard selected={draft.old === "READY"} disabled={Boolean(info.readyBlocked)} onSelect={() => change({ old: "READY" })} title="Бэлэн бараа болгож зарах">{info.readyBlocked ?? "Бэлэн барааны үлдэгдэлд нэмэгдэнэ."}</ChoiceCard>
                <ChoiceCard selected={draft.old === "NOTE"} onSelect={() => change({ old: "NOTE" })} title="Зөвхөн тэмдэглэх">Үлдэгдэлд нэмэгдэхгүй, түүхэнд үлдэнэ.</ChoiceCard>
              </div>
            </Step>
          )}
          {prices && draft.reason && !untouched && (
            <Step title="Аль үнээр?">
              <div className="grid gap-2.5">{(["ORIGINAL", "NEW"] as const).map((kind) => <ChoiceCard key={kind} selected={draft.price === kind} onSelect={() => change({ price: kind })} title={<span className="tnum">{priceLabel(kind, (kind === "ORIGINAL" ? prices.original : prices.current) * draft.qty)}</span>}>{draft.qty > 1 ? <span className="tnum">{draft.qty} ширхэг, нэг нь {money(kind === "ORIGINAL" ? prices.original : prices.current)}</span> : null}</ChoiceCard>)}</div>
            </Step>
          )}
        </Panel>
        <Panel title="Шалгах" className="lg:sticky lg:top-[95px]">
          <div className="px-4 py-4 lg:px-6">
            {error && <div className="mb-4"><ErrorNote>{error}</ErrorNote></div>}
            <Button full size="lg" busyText="Бодож байна…" disabled={!body || missing !== null} onClick={check}>Юу болохыг харах</Button>
            <p className="mt-2 mb-0 text-center text-[15px] text-ink-2">{missing ?? "Дараагийн алхамд дүнгээ хараад батална."}</p>
          </div>
        </Panel>
      </div>
    </div>
  );
}
