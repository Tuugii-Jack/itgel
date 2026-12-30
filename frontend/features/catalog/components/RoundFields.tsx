"use client";

import type { ReactNode } from "react";
import { Section } from "@/components/admin/Section";
import { ProductImage } from "@/components/ProductImage";
import { ChoiceGroup, Input, LinkButton, Pressable } from "@/components/ui";
import { parseWholeQuantity } from "@/lib/adminWorkflow";
import { closingLabel, isClosed } from "@/lib/closing";
import { dayKey, dayLabel } from "@/lib/format";
import { dayAfter, noonOf } from "@/lib/month";
import { priceLabel } from "@/lib/options";
import { useClosing } from "@/lib/useClosing";
import { startsOn, startsText } from "@/lib/starting";
import type { AdminProduct } from "@/types";
import { EVERY_COMBO, optionCounts, splitPrices, type RoundDraft } from "../roundDraft";
import { ComboInputs, LabelledInput, Missing } from "./ComboInputs";
import { MoneyInput } from "./FormParts";
import { SkuStockEditor } from "./SkuStockEditor";

type Product = Pick<AdminProduct, "name" | "images" | "options" | "category">;
type Draft = { product: Pick<Product, "options">; draft: RoundDraft; onChange: (draft: RoundDraft) => void };

export function ProductSummary({ product, children }: { product: Product; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
      <ProductImage src={product.images[0]} alt="" className="size-[76px] shrink-0 rounded-[11px]" />
      <div className="min-w-0 flex-1 basis-40">
        <div className="text-[18px] leading-[1.3] font-bold wrap-anywhere">{product.name}</div>
        <div className="mt-0.5 text-[15px] leading-[1.4] text-ink-2 wrap-anywhere">{product.category?.name && `${product.category.name}. `}{optionCounts(product.options)}, {product.images.length} зураг</div>
      </div>
      {children}
    </div>
  );
}

/** Үнэ. Сонголтоор өөр үнэтэй бол аль сонголтоос хамаарахыг нь заана: хослол бүрээр бичих шаардлага ховор. */
export function PriceSection({ product: { options }, draft, onChange }: Draft) {
  const only = options.length === 1;
  // Үнэ өнгөнөөс бараг хамаардаггүй: эхлээд хэмжээг нь санал болгоно.
  const first = options.find((option) => option.name !== "Өнгө") ?? options[0];
  const by = options.find((option) => option.name === draft.priceBy);
  const set = (match: (selections: Record<string, string>) => boolean, sell: string) => onChange({ ...draft, prices: draft.prices.map((row) => (match(row.selections) ? { ...row, sell } : row)) });
  return (
    <Section title="Үнэ">
      <label className="flex max-w-[320px] flex-col gap-1.5"><span className="text-[16px] font-semibold">Зарах үнэ, ₮</span><MoneyInput value={draft.sell} onChange={(sell) => onChange({ ...draft, sell })} className="h-[58px]! text-[26px]! font-extrabold!" /></label>
      {options.length > 0 && (
        <label className="mt-3 flex min-h-12 cursor-pointer items-center gap-3 text-[16px]">
          <input type="checkbox" checked={Boolean(draft.priceBy)} onChange={(event) => onChange(splitPrices(draft, event.target.checked ? first!.name : ""))} className="size-5 shrink-0 accent-secondary" />
          <span className="min-w-0 wrap-anywhere">{by || only ? `${(by ?? first)!.name} бүр өөр үнэтэй` : "Сонголтоор өөр үнэтэй"}</span>
        </label>
      )}
      {draft.priceBy && !only && (
        <div className="mt-1 mb-4"><ChoiceGroup value={draft.priceBy} onChange={(priceBy) => onChange(splitPrices(draft, priceBy))} options={[...options.map((option) => ({ value: option.name, label: `${option.name} бүр` })), { value: EVERY_COMBO, label: "Хослол бүр" }]} /></div>
      )}
      {by && (
        <div className="mt-2 grid grid-cols-[repeat(auto-fit,minmax(min(130px,100%),1fr))] gap-3.5 lg:grid-cols-[repeat(auto-fit,minmax(150px,1fr))]">
          {by.values.map((value) => {
            const prices = [...new Set(draft.prices.filter((row) => row.selections[by.name] === value).map((row) => row.sell))];
            return <LabelledInput key={value} label={value}><MoneyInput value={prices.length === 1 ? prices[0]! : ""} placeholder={prices.length > 1 ? "Өөр өөр" : draft.sell} onChange={(sell) => set((selections) => selections[by.name] === value, sell)} className="text-[18px]!" /></LabelledInput>;
          })}
        </div>
      )}
      {draft.priceBy === EVERY_COMBO && <ComboInputs options={options} rows={draft.prices} render={(row) => draft.prices.find((entry) => entry.key === row.key)?.off ? <Missing /> : <MoneyInput value={draft.prices.find((entry) => entry.key === row.key)?.sell ?? ""} placeholder={draft.sell} onChange={(sell) => set((selections) => selections === row.selections, sell)} className="text-[18px]!" />} />}
      {draft.priceBy && draft.prices.some((row) => !row.off && !row.sell.trim()) && <p className="mt-3 mb-0 text-[15px] text-ink-2">Хоосон нүд дээрх зарах үнээр тооцогдоно.</p>}
    </Section>
  );
}

/** Ширхэгийн нийлбэр. Буруу бичсэн нүдийг тооцохгүй. */
export const stockTotal = (draft: RoundDraft, bySku: boolean): number => (bySku ? draft.skus.map((row) => row.stock) : [draft.stock]).reduce((sum, raw) => sum + (parseWholeQuantity(raw || "0") ?? 0), 0);

export function StockSection({ product: { options }, draft, onChange, reserved = 0, bySku = options.length > 0, onBySku }: Draft & { reserved?: number; bySku?: boolean; onBySku?: () => void }) {
  const total = stockTotal(draft, bySku);
  return (
    <Section title="Үлдэгдэл" aside={<span className="tnum text-[16px] font-bold">Нийт {total} ш</span>}>
      {bySku
        ? <SkuStockEditor options={options} rows={draft.skus} onChange={(skus) => onChange({ ...draft, skus })} />
        : <label className="flex max-w-[220px] flex-col gap-1.5"><span className="text-[16px] font-semibold">Ширхэг</span><Input value={draft.stock} onChange={(stock) => onChange({ ...draft, stock })} inputMode="numeric" className="tnum text-[18px]! font-bold" /></label>}
      {options.length > 0 && !bySku && <p className="mt-3 mb-0 text-[15px] text-ink-2">Энэ гаргалтын үлдэгдэл нийт тоогоор явж байна. <LinkButton className="text-[15px]" onClick={onBySku}>Сонголт бүрээр тоолох</LinkButton></p>}
      {reserved > 0 && <p className="tnum mt-3 mb-0 text-[15px] text-ink-2">{reserved} ш нь төлбөрөө хүлээж байна: үүнээс бага тоо тавих боломжгүй.</p>}
      {total === 0 && <p className="mt-3 mb-0 text-[15px] text-warn">0 ш бол дэлгүүрт «Дууссан» гэж гарна.</p>}
    </Section>
  );
}

const AHEAD = [1, 3, 5, 7, 14];
export const CLOSE_TIME = "18:00";
export type CloseAt = { day: string; time: string };
/** «2026-12-31T18:00», дутуу бол хоосон. Улаанбаатарын цаг. */
export const joinClose = ({ day, time }: CloseAt): string => (day && time ? `${day}T${time}` : "");

export function CloseSection({ value, onChange, closeAt, children }: { value: CloseAt; onChange: (value: CloseAt) => void; closeAt: string | null; children?: ReactNode }) {
  const today = dayKey(new Date());
  const past = useClosing(closeAt, isClosed, false);
  return (
    <Section title="Захиалга хаах өдөр">
      <div className="flex flex-wrap gap-2">
        {AHEAD.map((ahead) => {
          const day = dayAfter(today, ahead);
          return <Pressable key={ahead} aria-pressed={value.day === day} onClick={() => onChange({ day, time: value.time || CLOSE_TIME })} className={`min-h-[50px] rounded-[11px] border-2 px-3.5 text-[16px] font-semibold lg:px-5 ${value.day === day ? "border-secondary bg-primary-soft" : "border-[#d6d3d1] bg-bg active:bg-primary-soft"}`}>{ahead === 1 ? "Маргааш" : `${ahead} хоног`}</Pressable>;
        })}
      </div>
      <div className="mt-4 grid max-w-[460px] grid-cols-[repeat(auto-fit,minmax(min(180px,100%),1fr))] gap-3.5">
        <LabelledInput label="Өдөр"><Input type="date" value={value.day} onChange={(day) => onChange({ day, time: value.time || CLOSE_TIME })} className="font-semibold" /></LabelledInput>
        <LabelledInput label="Цаг"><Input type="time" value={value.time} onChange={(time) => onChange({ ...value, time })} className="font-semibold" /></LabelledInput>
      </div>
      {past && <p className="mt-3 mb-0 text-[15px] text-warn">Энэ цаг өнгөрсөн байна: захиалга авахгүй.</p>}
      {children}
    </Section>
  );
}

/** Худалдан авагчид харагдах карт: `components/ProductCard.tsx`-тэй ижил үг, үнэ. */
export function ShopPreview({ product, price, closeAt, stock }: { product: Product | null; price: { price: number; priceMax: number; startAt?: string | null }; closeAt: string | null; stock: number | null }) {
  const left = useClosing(closeAt, closingLabel, "");
  const soldOut = stock === 0;
  return (
    <div className="mx-auto max-w-[336px] rounded-[20px] bg-surface p-[18px]">
      <div className="rounded-[18px] bg-bg p-3.5">
        <div className="relative aspect-square overflow-hidden rounded-[14px] bg-surface-2">
          <ProductImage src={product?.images[0]} alt="" className="size-full" />
          {price.startAt ? <StartBadge startAt={price.startAt} /> : left && <span className="slant-end absolute bottom-0 left-0 bg-warn-bg py-1.5 pr-[18px] pl-2.5 text-[14px] leading-[1.4] font-semibold text-warn">{left}</span>}
        </div>
        <div className="mt-3 text-[17px] leading-[1.3] wrap-anywhere">{product?.name ?? "Барааны нэр"}</div>
        <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2"><span className="tnum text-[24px] font-bold tracking-[-0.01em]">{price.price > 0 ? priceLabel(price.price, price.priceMax) : "Үнэ"}</span><span className="text-[15px] text-ink-2">+ карго</span></div>
        {stock !== null && <div className={`tnum text-[15px] font-semibold ${soldOut ? "text-danger" : "text-ok"}`}>{soldOut ? "Дууссан" : `${stock} ширхэг үлдсэн`}</div>}
      </div>
    </div>
  );
}

const StartBadge = ({ startAt }: { startAt: string }) => <span className="slant-end tnum absolute bottom-0 left-0 max-w-full bg-secondary py-1.5 pr-[18px] pl-2.5 text-[14px] leading-[1.4] font-semibold text-white">{useClosing(startAt, (at) => startsText(at, Date.now()), startsOn(startAt))}</span>;

/** «12-р сарын 30 18:00». */
export const closeText = (close: CloseAt): string => `${dayLabel(noonOf(close.day))} ${close.time}`;
