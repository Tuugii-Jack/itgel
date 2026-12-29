"use client";

import { orderName } from "@/lib/orderName";
import { useEffect, useRef, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { PageHead, Panel } from "@/components/admin/shared";
import { ProductImage } from "@/components/ProductImage";
import { Badge, Button, ErrorNote, Field, IconButton, LinkButton, Notice, Skeleton, Textarea } from "@/components/ui";
import { adminApi, ApiError } from "@/lib/api";
import { customerNameLabel, money } from "@/lib/format";
import { selectionImage, selectionValues } from "@/lib/options";
import { orderAttempts, orderReplyLost } from "@/lib/orderAttempt";
import type { AdminOrderDetail, AdminProduct, OrderEditPreview, OrderEditRules } from "@/types";
import { draftProblem, draftsOf, draftTotal, goodsOf, isEdited, maxQty, newDraft, requestLines, swapped, type EditDraft } from "../lib/orderEdit";
import { MAX_LINES, type RoundRow } from "../lib/orderLines";
import { EditReview } from "./EditReview";
import { OptionSelects, QtyField, RoundPicker } from "./OrderLineFields";

const messageOf = (error: unknown) => (error instanceof ApiError ? error.message : "Гүйцэтгэж чадсангүй.");
/** Дэлгэц дээрх захиалга хуучирсан: шинэ байдлыг нь уншина. */
const STALE = new Set(["ORDER_CHANGED", "ORDER_EDIT_BLOCKED", "CANCEL_ORDER_PAID"]);
const REPLY_LOST = "Хариу ирсэнгүй, хадгалагдсан байж магадгүй. Дахин дарж болно: давхар хадгалагдахгүй.";

/** Захиалга засах: сонголт, тоо, өөр бараа, нэмэх. Хадгалахын өмнө хуучин, шинийг зэрэгцүүлж баталгаажуулна. */
export function EditOrder({ order, rules, notice, onClose, onSaved, onStale }: {
  order: AdminOrderDetail;
  rules: OrderEditRules;
  /** Хадгалах гэтэл захиалга өөрчлөгдсөн байсан. */
  notice: string | null;
  onClose: () => void;
  onSaved: () => Promise<unknown>;
  onStale: (message: string) => Promise<unknown>;
}) {
  const [drafts, setDrafts] = useState(() => draftsOf(order.items));
  const [products, setProducts] = useState<Record<string, AdminProduct | null> | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  /** Бараа сонгогч нээлттэй: «add», эсвэл солих мөр. */
  const [picking, setPicking] = useState<string | null>(null);
  const [preview, setPreview] = useState<OrderEditPreview | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [attempts] = useState(orderAttempts);
  const top = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLDivElement>(null);

  const ids = [...new Set(order.items.filter((item) => !item.cancelled && !rules.lines[item.id]).map((item) => item.productId))].join(",");
  useEffect(() => {
    let active = true;
    // Устсан бараа (404) алдаа биш: тоог нь багасгаж, өөр бараагаар сольж болно.
    const read = (id: string) => adminApi.product(id).catch((e: unknown) => { if (e instanceof ApiError && e.status === 404) return null; throw e; });
    const list = ids ? ids.split(",") : [];
    Promise.all(list.map(read)).then(
      (rows) => { if (active) { setProducts(Object.fromEntries(rows.map((row, i) => [list[i]!, row]))); setLoadError(null); } },
      (e) => { if (active) setLoadError(messageOf(e)); },
    );
    return () => { active = false; };
  }, [ids, attempt]);
  // Алхам бүр дээрээсээ эхэлнэ: утсан дээр өмнөх алхмын доод хэсэгт нээгдэхгүй.
  const reviewing = preview !== null;
  useEffect(() => { top.current?.scrollIntoView(); }, [reviewing]);
  useEffect(() => { if (picking) picker.current?.scrollIntoView({ block: "nearest" }); }, [picking]);

  const change = (key: string, next: (draft: EditDraft) => EditDraft) => { setError(null); setDrafts((rows) => rows.map((row) => (row.key === key ? next(row) : row))); };
  const pick = (row: RoundRow) => {
    setError(null);
    if (picking === "add") setDrafts((rows) => (rows.length >= MAX_LINES ? rows : [...rows, newDraft(row)]));
    else if (picking) change(picking, (draft) => swapped(draft, row));
    setPicking(null);
  };
  const problems = products ? drafts.filter((draft) => draftProblem(draft, goodsOf(draft, products))) : [];
  const edited = drafts.filter(isEdited);
  const body = { version: rules.version, lines: requestLines(drafts) };

  const fail = async (e: unknown) => {
    const code = e instanceof ApiError ? (e.details as { code?: string } | undefined)?.code : undefined;
    if (code && STALE.has(code)) { setPreview(null); setAttempt((n) => n + 1); await onStale(messageOf(e)); } else setError(orderReplyLost(e) ? REPLY_LOST : messageOf(e));
  };
  const check = async () => {
    setError(null);
    try {
      setPreview(await adminApi.previewOrderEdit(order.id, body));
    } catch (e) { if (orderReplyLost(e)) setError(messageOf(e)); else await fail(e); }
  };
  const save = async () => {
    if (!preview) return;
    setError(null);
    const full = { ...body, reason: reason.trim() || undefined, expected: { total: preview.after.total, dueAmount: preview.after.dueAmount } };
    try {
      await adminApi.editOrder(order.id, full, attempts.keyFor(full));
      await onSaved();
    } catch (e) { await fail(e); }
  };

  if (preview) {
    return (
      <div ref={top} className="scroll-mt-24">
        <PageHead title="Шалгаад хадгалах" back={{ label: "Засвар руу", onClick: () => { setError(null); setPreview(null); } }} hint={`${customerNameLabel(order.customer.name)}, ${orderName(order)}`} />
        <EditReview preview={preview}>
          <Field label="Шалтгаан (заавал биш)"><Textarea value={reason} onChange={(value) => setReason(value.slice(0, 300))} rows={2} placeholder="Жишээ: хэрэглэгч утсаар хүссэн" /></Field>
          {error && <div className="mt-4"><ErrorNote>{error}</ErrorNote></div>}
          <Button full size="lg" className="mt-4" busyText="Хадгалж байна…" onClick={save}>Хадгалах</Button>
        </EditReview>
      </div>
    );
  }
  return (
    <div ref={top} className="scroll-mt-24">
      <PageHead title="Захиалга засах" back={{ label: "Захиалга", onClick: onClose }} hint={`${customerNameLabel(order.customer.name)}, ${orderName(order)}`} />
      {notice && <div className="mb-4"><Notice tone="warn" title={notice}>Доорх нь захиалгын одоогийн байдал.</Notice></div>}
      {loadError && <div className="mb-4"><ErrorNote onRetry={() => setAttempt(attempt + 1)}>{loadError}</ErrorNote></div>}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,659fr)_minmax(0,444fr)] lg:items-start lg:gap-5">
        <div className="flex min-w-0 flex-col gap-4 lg:gap-5">
          <Panel title="Бараа">
            <ul className="m-0 list-none divide-y divide-line p-0">
              {drafts.map((draft) => (
                <DraftRow
                  key={draft.key}
                  draft={draft}
                  blocked={draft.item ? rules.lines[draft.item.id] ?? null : null}
                  goods={goodsOf(draft, products ?? {})}
                  loading={!products && !loadError}
                  swapping={picking === draft.key}
                  onChange={(patch) => change(draft.key, (row) => ({ ...row, ...patch }))}
                  onSwap={() => setPicking(picking === draft.key ? null : draft.key)}
                  onUndo={() => { setPicking(null); setError(null); setDrafts((rows) => rows.flatMap((row) => (row.key !== draft.key ? [row] : draft.item ? draftsOf([draft.item]) : []))); }}
                />
              ))}
            </ul>
            <div className="border-t border-line px-4 py-3.5 lg:px-6">
              {rules.addBlocked ? <p className="m-0 text-[15px] text-ink-2">{rules.addBlocked}</p> : <Button variant="outline" aria-expanded={picking === "add"} disabled={drafts.length >= MAX_LINES} onClick={() => setPicking(picking === "add" ? null : "add")}><Plus className="size-5" aria-hidden />Бараа нэмэх</Button>}
            </div>
          </Panel>
          {picking && (
            <div ref={picker} className="scroll-my-24">
              <Panel title={picking === "add" ? "Ямар бараа нэмэх вэ?" : `«${drafts.find((draft) => draft.key === picking)?.item?.name ?? "Бараа"}»-г юугаар солих вэ?`} aside={<LinkButton onClick={() => setPicking(null)}>Болих</LinkButton>}>
                <div className="px-4 py-4 lg:px-6"><RoundPicker verb={picking === "add" ? "Нэмэх" : "Солих"} onPick={pick} /></div>
              </Panel>
            </div>
          )}
        </div>
        <Panel title="Өөрчлөлт" aside={edited.length > 0 ? `${edited.length} бараа` : undefined} className="lg:sticky lg:top-[95px]">
          <div className="px-4 py-4 lg:px-6">
            <p className="mt-0 mb-4 text-[15px] leading-[1.45] text-ink-2">Хөндөөгүй бараа захиалсан үнээрээ үлдэнэ. Сольсон, нэмсэн бараа одоогийн үнээр орно.</p>
            {error && <div className="mb-4"><ErrorNote>{error}</ErrorNote></div>}
            <Button full size="lg" busyText="Бодож байна…" disabled={!products || edited.length === 0 || problems.length > 0} onClick={check}>Шинэ дүнг харах</Button>
            <p className="mt-2 mb-0 text-center text-[15px] text-ink-2">{edited.length === 0 ? "Одоогоор өөрчилсөн зүйл алга." : problems.length > 0 ? "Улаанаар тэмдэглэсэн барааг засна уу." : "Дараагийн алхамд шалгаад хадгална."}</p>
          </div>
        </Panel>
      </div>
    </div>
  );
}

function DraftRow({ draft, blocked, goods, loading, swapping, onChange, onSwap, onUndo }: {
  draft: EditDraft;
  blocked: string | null;
  goods: RoundRow | null;
  loading: boolean;
  swapping: boolean;
  onChange: (patch: Partial<EditDraft>) => void;
  onSwap: () => void;
  onUndo: () => void;
}) {
  const { item, qty, selections } = draft;
  const name = goods?.product.name ?? item?.name ?? "";
  const total = draftTotal(draft, goods);
  const edited = isEdited(draft), problem = loading ? null : draftProblem(draft, goods);
  const image = goods ? selectionImage(goods.product, selections) : item?.image;
  return (
    <li aria-label={name} className={`px-4 py-4 lg:px-6 ${edited ? "bg-primary-soft" : ""}`}>
      <div className="flex items-start gap-3">
        <ProductImage src={image} alt="" className="size-[60px] shrink-0 rounded-[10px]" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="text-[16px] leading-[1.3] font-semibold wrap-break-word lg:text-[17px]">{name}</span>{edited && <Badge tone="info">{item ? "Өөрчилсөн" : "Шинэ"}</Badge>}</div>
          {item && (edited || blocked) && <div className="tnum mt-0.5 text-[15px] text-ink-2">{edited ? "Байсан: " : ""}{[edited && draft.row && item.name, selectionValues(item.selections, item.size, item.color), `${item.qty} ширхэг`, money(item.total)].filter(Boolean).join(", ")}</div>}
          {blocked && <div className="mt-0.5 text-[15px] font-semibold text-ink-2">{blocked}</div>}
        </div>
        {!item && <IconButton label={`${name} хасах`} onClick={onUndo} className="-mt-1.5 -mr-2"><Trash2 className="size-5" aria-hidden /></IconButton>}
      </div>
      {!blocked && (
        <>
          {loading && item && !draft.row ? <Skeleton className="mt-2.5 h-11" /> : goods && <OptionSelects product={goods.product} selections={selections} onChange={(next) => onChange({ selections: next })} />}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <QtyField name={name} qty={qty} max={maxQty(draft)} onChange={(next) => onChange({ qty: next })} />
            {total !== null ? <span className="tnum text-[17px] font-bold">{money(total)}</span> : loading && <Skeleton className="h-6 w-20" />}
          </div>
          {problem && <p role="alert" className="mt-2 mb-0 text-[15px] font-semibold text-danger">{problem}</p>}
          {item && (
            <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1">
              <LinkButton aria-expanded={swapping} aria-label={`${name}: өөр бараагаар солих`} onClick={onSwap}>Өөр бараагаар солих</LinkButton>
              {edited && <LinkButton aria-label={`${name}: өөрчлөлтийг буцаах`} onClick={onUndo}>Өөрчлөлтийг буцаах</LinkButton>}
            </div>
          )}
        </>
      )}
    </li>
  );
}
