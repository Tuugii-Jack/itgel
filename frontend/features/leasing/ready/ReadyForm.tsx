"use client";

import { useRef, useState } from "react";
import { Section } from "@/components/admin/Section";
import { AskButton, Button, ErrorNote, Field, Input, Select } from "@/components/ui";
import { REPLY_LOST, replyLost } from "@/features/catalog/createOnce";
import { FormHead, MoneyInput } from "@/features/catalog/components/FormParts";
import { ProductBasicsCard } from "@/features/catalog/components/ProductBasicsCard";
import { ProductImages } from "@/features/catalog/components/ProductImages";
import { ProductOptionsEditor } from "@/features/catalog/components/ProductOptionsEditor";
import { StockSection } from "@/features/catalog/components/RoundFields";
import { carryCombos } from "@/features/catalog/comboDraft";
import { useProductImages } from "@/features/catalog/hooks/useProductImages";
import { valuesWith, withRename, type Renaming } from "@/features/catalog/optionImages";
import { productProblem, seedProduct, withTyped, type ProductDraft } from "@/features/catalog/productDraft";
import { countedBySku, draftProblem, MAX_OPTION_COMBOS, rebaseStock, reseedStock, seedDraft, seenAfter, seenStock, unknownOptions, type RoundDraft, type SeenStock } from "@/features/catalog/roundDraft";
import { ApiError, leasingApi } from "@/lib/api";
import { parseMoneyInput } from "@/lib/moneyInput";
import { useToast } from "@/lib/toast";
import type { AdminCategory, AdminProduct, AdminRound, ProductStatus } from "@/types";
import { changedOnly, madeByLost, onSale, readyTemplate, stockBody, type LostCreate, type ReadyBody } from "./readyBody";

export type ReadyOwner = { id: string; name: string; email: string };
type Goods = ProductDraft & { round: RoundDraft };
/** Үлдэгдлийн хослолд нөлөөлөх хэсэг: зураг холбоход тоо ширхэг илгээхгүй. */
const combosOf = (options: ProductDraft["options"]) => JSON.stringify(options.map(({ name, values }) => [name, values]));

/** Лизингийн бэлэн бараа: нэр, үнэ, тоо, зураг нэг дор. `owners` өгвөл OWNER шинэ барааны эзэмшигчийг сонгоно. `known` — жагсаалтад байсан бараа. */
export function ReadyForm({ product, round, categories, owners, known, onClose, onSaved }: {
  product: AdminProduct | null;
  round: AdminRound | null;
  categories: AdminCategory[];
  owners: ReadyOwner[] | null;
  known: ReadonlySet<string>;
  /** `changed` — зураг, ноорог нь аль хэдийн хадгалагдсан: жагсаалт хуучирсан. */
  onClose: (changed: boolean) => void;
  onSaved: () => void | Promise<void>;
}) {
  const toast = useToast();
  const [draft, setDraft] = useState<Goods>(() => { const goods = seedProduct(product, categories[0]?.id ?? ""); return { ...goods, round: seedDraft(goods.options, round, true) }; });
  const [bySku, setBySku] = useState(() => countedBySku(draft.options, round));
  const [status, setStatus] = useState<ProductStatus>(round?.status ?? "ACTIVE");
  const [owner, setOwner] = useState("");
  /** Маягт нээхэд байсан хэлбэр: зөвхөн үүнээс өөрчлөгдсөн нь илгээгдэнэ. */
  const [opened] = useState(() => ({ form: JSON.stringify([draft, status]), options: combosOf(draft.options), template: readyTemplate(draft, product?.images ?? [], Boolean(product?.description), Boolean(product?.combos?.length)), sell: parseMoneyInput(draft.round.sell), stock: JSON.stringify(stockBody(draft.round, bySku)) }));
  /** Дэлгэц дээр харсан үлдэгдэл. Энэ хооронд зарагдсаныг сервер үүгээр мэднэ. */
  const [seen, setSeen] = useState(() => seenStock(round ?? { stock: 0 }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const locked = useRef(false);
  /** Сервер дээр аль хэдийн өөрчлөгдсөн: зурагт id хэрэгтэй тул шинэ барааг ноорог хэлбэрээр урьдчилж үүсгэдэг, эсвэл хагас хадгалагдсан. */
  const [stored, setStored] = useState(false);
  const ids = useRef<{ product: string; round: string | null } | null>(product && { product: product.id, round: round?.id ?? null });
  const creating = useRef<Promise<string> | null>(null);
  const lost = useRef<LostCreate | null>(null);
  const typed = useRef<Record<number, string>>({});
  const renaming = useRef<Renaming | null>(null);
  const sent = useRef(new Set<string>());
  const mark = <T extends object>(body: T): T => { for (const key of Object.keys(body)) sent.current.add(key); return body; };

  const edit = (next: Partial<Goods>) => { setError(null); setDraft((old) => ({ ...old, ...next })); };
  const editRound = (next: Partial<RoundDraft>) => { setError(null); setDraft((old) => ({ ...old, round: { ...old.round, ...next } })); };
  const setOptions = (options: ProductDraft["options"]) => {
    setError(null);
    // Дэлгүүрээс шилжсэн бараа хослолын зурагтай байж болно: нэрийг нь солиход дагана.
    setDraft((old) => ({ ...old, options, combos: carryCombos(old.combos, old.options, options), round: { ...old.round, skus: reseedStock(options, old.round.skus, round?.skuStocks) } }));
    // Сонголтгүй байсан бараанд төрөл нэмэхэд үлдэгдлийг хослол бүрээр бичнэ.
    if (draft.options.length === 0) setBySku(true);
  };
  const hasOptions = draft.options.length > 0, counted = hasOptions && bySku;
  const ownerMissing = owners !== null && !product && !owner;

  /** Хариу нь тасарсан бол дахин илгээхээс өмнө үүссэн эсэхийг шалгана: нэг бараа дэлгүүрт хоёр гарахгүй. */
  const create = async (body: ReadyBody): Promise<{ found: boolean }> => {
    const at = Date.now();
    const before = lost.current;
    const made = before && madeByLost((await leasingApi.products({ q: before.body.name, pageSize: 100 })).data, before, known);
    try {
      const done = made || await leasingApi.createProduct(body);
      ids.current = { product: done.id, round: done.currentRound?.id ?? done.rounds[0]?.id ?? null };
      lost.current = null;
      return { found: Boolean(made) };
    } catch (e) {
      if (replyLost(e)) lost.current ??= { at, body };
      throw e;
    }
  };
  const ownerField = owners !== null && owner ? { ownerAdminId: owner } : {};
  const ensureId = (): Promise<string> => {
    if (ids.current) return Promise.resolve(ids.current.product);
    if (!draft.categoryId) return Promise.reject(new Error("Эхлээд ангиллаа сонгоно уу."));
    if (ownerMissing) return Promise.reject(new Error("Эхлээд эзэмшигчээ сонгоно уу."));
    return (creating.current ??= create({ ...readyTemplate(draft, []), sellPrice: parseMoneyInput(draft.round.sell) ?? 1, stock: 0, status: "DRAFT", ...ownerField })
      .then(() => { setStored(true); return ids.current!.product; }).finally(() => { creating.current = null; }));
  };
  const gallery = useProductImages(product?.images ?? [], ensureId, leasingApi);
  const dirty = JSON.stringify([draft, status]) !== opened.form || gallery.pending.length > 0 || stored;

  const stop = (message: string) => { locked.current = false; setSaving(false); setError(message); };
  const save = async (as: ProductStatus = status) => {
    if (locked.current || gallery.uploading) return;
    const options = withRename(withTyped(draft.options, Object.assign([], typed.current)), renaming.current);
    if (JSON.stringify(options) !== JSON.stringify(draft.options)) {
      typed.current = {};
      renaming.current = null;
      setOptions(options);
      return setError("Бичсэн сонголтыг нэмлээ. Үлдэгдлийг нь шалгаад дахин хадгална уу.");
    }
    const problem = ownerMissing ? "Лизингийн эзэмшигчээ сонгоно уу." : productProblem(draft) ?? draftProblem(draft.round, true, false, counted) ?? (parseMoneyInput(draft.round.sell) === null ? "Зарах үнээ бичнэ үү." : null)
      ?? (counted && draft.round.skus.length > MAX_OPTION_COMBOS ? `Хослол хэт олон (${draft.round.skus.length}). Дээд тал нь ${MAX_OPTION_COMBOS}: сонголтоо цөөлнө үү.` : null)
      ?? (gallery.pending.length > 0 ? `${gallery.pending.length} зураг ороогүй байна. Дахин оролдох эсвэл зургийг нь хасаад хадгална уу.` : null);
    if (problem) return setError(problem);
    locked.current = true;
    setSaving(true);
    setError(null);
    try {
      const images = await gallery.settled();
      const template = readyTemplate(draft, images, Boolean(product?.description), Boolean(product?.combos?.length));
      const sellPrice = parseMoneyInput(draft.round.sell)!, amounts = stockBody(draft.round, counted);
      if (product && round) {
        const goods = changedOnly(opened.template, template, sent.current);
        if (Object.keys(goods).length > 0) { await leasingApi.updateProduct(product.id, mark(goods)); setStored(true); }
        const counts = JSON.stringify(amounts) !== opened.stock || combosOf(draft.options) !== opened.options || sent.current.has("stock") ? { ...amounts, seen } : {};
        const sale = { ...((sellPrice !== opened.sell || sent.current.has("sellPrice")) && { sellPrice }), ...counts, ...((as !== round.status || sent.current.has("status")) && { status: as }) };
        if (Object.keys(sale).length > 0) await leasingApi.updateRound(round.id, mark(sale));
      } else {
        const body = { ...template, sellPrice, ...amounts, status: as, ...ownerField };
        const made = ids.current ? null : await create(body);
        if (!made || made.found) {
          await leasingApi.updateProduct(ids.current!.product, template);
          if (ids.current!.round) await leasingApi.updateRound(ids.current!.round, body);
        }
      }
      gallery.markSaved(images);
      toast.success(product ? "Бараа хадгалагдлаа." : as === "ACTIVE" ? "Бэлэн бараа дэлгүүрт гарлаа." : "Хадгаллаа. Дэлгүүрт харагдахгүй.");
      // Амжилттай бол түгжээг тайлахгүй: маягт хаагдах хооронд дахин дарсан нь дахин илгээнэ.
      await onSaved();
    } catch (e) {
      const now = e instanceof ApiError && (e.details as ({ code?: string } & SeenStock) | undefined);
      const after = now && now.code === "STOCK_CHANGED" ? seenAfter(seen, now, draft.round) : null;
      if (now && after) {
        editRound(rebaseStock(draft.round, seen, now));
        setSeen(after.seen);
      }
      stop(replyLost(e) ? ids.current ? "Хариу ирсэнгүй. Бичсэн зүйл хэвээр байна, дахин хадгална уу." : REPLY_LOST : after?.unknown.length ? unknownOptions(after.unknown) : e instanceof ApiError ? e.message : "Хадгалж чадсангүй.");
    }
  };

  const leave = () => onClose(stored || (product !== null && gallery.images !== product.images));
  const blocked = saving || gallery.uploading;
  const live = onSale(status);
  return (
    <div>
      <FormHead title={product ? "Бэлэн бараа засах" : "Бэлэн бараа нэмэх"} back="Бэлэн бараа" dirty={dirty} busy={saving} onClose={leave} />
      <div className="grid items-start gap-3.5 lg:grid-cols-[minmax(0,1.62fr)_minmax(300px,1fr)] lg:gap-5">
        <fieldset disabled={saving} className="m-0 flex min-w-0 flex-col gap-3.5 border-0 p-0 lg:gap-5">
          {owners !== null && !product && (
            <Section title="Эзэмшигч">
              <div className="max-w-[420px]"><Field label="Лизингийн эзэмшигч" hint={stored ? "Бараа үүссэн тул солигдохгүй." : "Бараа энэ хүний бүртгэлд үүснэ."}><Select value={owner} disabled={stored} onChange={(value) => { setError(null); setOwner(value); }}><option value="">Сонгоно уу</option>{owners.map((row) => <option key={row.id} value={row.id}>{row.name || row.email}</option>)}</Select></Field></div>
            </Section>
          )}
          <ProductBasicsCard title="Бараа" name={draft.name} onName={(name) => edit({ name })} description={draft.description} onDescription={(description) => edit({ description })} categoryId={draft.categoryId} onCategory={(categoryId) => edit({ categoryId })} categories={categories} descriptionRows={3} />
          <Section title={hasOptions ? "Үнэ" : "Үнэ, тоо"}>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(210px,100%),1fr))] gap-[18px]">
              <Field label="Зарах үнэ, ₮"><MoneyInput value={draft.round.sell} onChange={(sell) => editRound({ sell })} className="text-[22px]!" /></Field>
              {!hasOptions && <Field label="Тоо ширхэг"><Input value={draft.round.stock} onChange={(stock) => editRound({ stock })} inputMode="numeric" className="tnum text-[22px]! font-bold" /></Field>}
            </div>
            {!hasOptions && (round?.reserved ?? 0) > 0 && <p className="tnum mt-3 mb-0 text-[15px] text-ink-2">{round!.reserved} ш нь захиалгад түр баригдсан: үүнээс бага тоо тавих боломжгүй.</p>}
          </Section>
          {hasOptions && <StockSection product={draft} draft={draft.round} onChange={editRound} reserved={round?.reserved} bySku={counted} onBySku={() => { setError(null); setBySku(true); }} />}
          <ProductImages gallery={gallery} locked={saving} usedBy={(url) => valuesWith(draft.options, url)} />
          <ProductOptionsEditor fetchTypes={leasingApi.optionTypes} options={draft.options} onChange={setOptions} onTyped={(index, text) => { typed.current[index] = text; }} onRenaming={(edit) => { renaming.current = edit; }} gallery={gallery} renamed="Нэр солигдлоо. Энэ утгын тоо ширхгийг дахин бичнэ үү." />
        </fieldset>
        <Section title="Дэлгүүрт" className="lg:sticky lg:top-[95px]">
          <label className="flex min-h-[74px] cursor-pointer items-center justify-between gap-4 border-y border-line py-3">
            <span className="min-w-0"><span className="block text-[17px] font-semibold">Дэлгүүрт харуулах</span><span className="block text-[15px] leading-[1.4] text-ink-2">{status === "SOLD_OUT" ? "Одоо «Дууссан» гэж харагдаж байна." : status === "DRAFT" ? "Одоо ноорог. Хэн ч харахгүй." : "Унтраавал хэн ч харахгүй."}</span></span>
            <input type="checkbox" checked={live} disabled={saving} onChange={() => { setError(null); setStatus(live ? "HIDDEN" : "ACTIVE"); }} className="size-7 shrink-0 cursor-pointer accent-secondary" />
          </label>
          {status === "SOLD_OUT" && <div className="mt-3"><Button size="sm" variant="outline" disabled={saving} onClick={() => setStatus("ACTIVE")}>Дахин зарж эхлэх</Button></div>}
          <div className="mt-4 flex flex-col gap-2">
            {error && <ErrorNote>{error}</ErrorNote>}
            <Button size="bar" full disabled={blocked} busyText="Хадгалж байна…" onClick={() => save()}>Хадгалах</Button>
            <div className="flex flex-wrap justify-center gap-x-2">
              {status !== "DRAFT" && <Button size="sm" variant="ghost" disabled={blocked} busyText="Хадгалж байна…" onClick={() => save("DRAFT")}>Ноорог хадгалах</Button>}
              {dirty ? <AskButton size="sm" variant="ghost" disabled={saving} question="Хадгалахгүй гарах уу?" detail="Бичсэн зүйл чинь хадгалагдаагүй байна." yes="Тийм, гарах" busyText="Гарч байна…" onYes={leave}>Болих</AskButton> : <Button size="sm" variant="ghost" disabled={saving} onClick={leave}>Болих</Button>}
            </div>
          </div>
          <p className="mt-3 mb-0 text-[15px] leading-[1.45] text-ink-2">{gallery.uploading ? "Зураг орж дуусахыг хүлээж байна…" : "Энэ барааны төлбөр лизингийн дансанд орно."}</p>
        </Section>
      </div>
    </div>
  );
}
