"use client";

import { useState } from "react";
import { ChevronDown, ImagePlus } from "lucide-react";
import { Section } from "@/components/admin/Section";
import { ProductImage } from "@/components/ProductImage";
import { Button, Pressable, Select } from "@/components/ui";
import { parseMoneyInput } from "@/lib/moneyInput";
import type { ProductOption } from "@/types";
import { COMBO_MAX, comboCount, comboInfo, comboLabel, combosWith, comboValues, editCombos, type ComboInfo, type ComboRow } from "../comboDraft";
import type { useProductImages } from "../hooks/useProductImages";
import { valueImage, valuesWith } from "../optionImages";
import { MoneyInput } from "./FormParts";
import { ImagePicker } from "./ValueImagePicker";

type Values = (string | null)[];
/** Үүнээс цөөн хослолыг шууд дэлгэж харуулна. */
const OPEN_MAX = 6;

/**
 * Хослол бүрийн үнэ, зураг, «Байхгүй». Аль нь ч заавал биш. Олон хослолыг эхний төрлөөр нь бүлэглэж хумина: утсанд гүйлгэх зам
 * богино, бүлэг бүр юу бөглөснөө толгой дээрээ хэлнэ.
 */
export function ComboSection({ options, rows, onChange, gallery }: {
  options: ProductOption[];
  rows: ComboRow[];
  onChange: (rows: ComboRow[]) => void;
  gallery: ReturnType<typeof useProductImages>;
}) {
  const [toggled, setToggled] = useState<ReadonlySet<string>>(new Set());
  const [picking, setPicking] = useState<Values | null>(null);
  const [target, setTarget] = useState("");
  const [fill, setFill] = useState("");
  const count = comboCount(options);
  if (count < 2) return null;
  const all = comboValues(options);
  const used = options.flatMap((option, at) => (option.values.length > 0 ? [{ option, at }] : []));
  const first = used[0]!, grouped = used.length > 1;
  const edit = (targets: Values[], next: Partial<ComboInfo>) => onChange(editCombos(rows, targets, next));
  const own = (info: ComboInfo) => (info.image && gallery.images.includes(info.image) ? info.image : null);
  const next = picking && all[all.findIndex((values) => comboLabel(values) === comboLabel(picking)) + 1];

  const row = (values: Values) => {
    const info = comboInfo(rows, values), name = comboLabel(values), image = own(info);
    const inherited = image ?? options.map((option, i) => (values[i] ? valueImage(option, values[i]!, gallery.images) : null)).find(Boolean) ?? null;
    return (
      <li key={name} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
        <span className="flex min-w-0 flex-1 basis-[130px] items-center gap-3">
          {/* Ганц төрөлтэй бол утгын өөрийн зураг дээр нь байгаа. */}
          {grouped && (
            <Pressable aria-label={`${name}: зураг ${image ? "солих" : "холбох"}`} onClick={() => setPicking(values)} className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-[10px] border border-line bg-surface text-ink-2">
              {inherited ? <ProductImage src={inherited} alt="" sizes="48px" className={`size-12 ${image ? "" : "opacity-40"}`} /> : <ImagePlus className="size-5" aria-hidden />}
            </Pressable>
          )}
          <span className={`min-w-0 text-[16px] font-semibold wrap-anywhere ${info.unavailable ? "text-ink-2 line-through" : ""}`}>{grouped ? comboLabel(values.map((value, i) => (i === first.at ? null : value))) : name}</span>
        </span>
        <span className="flex flex-1 basis-[230px] items-center justify-end gap-3 sm:flex-none">
          <span className="min-w-0 flex-1 sm:w-[140px] sm:flex-none"><MoneyInput value={info.price} onChange={(price) => edit([values], { price })} placeholder="Үнэ" aria-label={`${name}: үнэ`} className="h-12!" /></span>
          <label className="flex min-h-12 shrink-0 cursor-pointer items-center gap-2 text-[16px]">
            <input type="checkbox" checked={info.unavailable} onChange={(event) => edit([values], { unavailable: event.target.checked })} aria-label={`${name}: байхгүй`} className="size-5 shrink-0 accent-secondary" />
            Байхгүй
          </label>
        </span>
      </li>
    );
  };

  return (
    <Section title={grouped ? "Хослол бүрийн үнэ, зураг" : `${first.option.name || "Сонголт"} бүрийн үнэ`} hint="Заавал биш. Энд бичсэн үнэ шинэ гаргалтад өөрөө бөглөгдөнө, нээлттэй гаргалтын үнэ өөрчлөгдөхгүй." aside={<span className="tnum text-[16px] text-ink-2">{count > COMBO_MAX ? "Хэт олон" : `${count} ${grouped ? "хослол" : "сонголт"}`}</span>}>
      {count > COMBO_MAX ? <p className="m-0 text-[16px] text-ink-2">Хослол {COMBO_MAX}-аас олон бол тус бүрд нь үнэ, зураг тавих боломжгүй. Утгаа цөөлнө үү.</p> : (
        <>
          {grouped && (
            <div className="mb-3 flex flex-wrap items-end gap-2 rounded-[12px] bg-surface p-3">
              <label className="flex min-w-0 flex-1 basis-[200px] flex-col gap-1.5"><span className="text-[15px] text-ink-2">Нэг дор үнэ тавих</span>
                <Select value={target} onChange={setTarget}>
                  <option value="">Бүх хослол</option>
                  {used.flatMap(({ option, at }) => option.values.map((value) => <option key={`${at}:${value}`} value={`${at}:${value}`}>{option.name}: {value}</option>))}
                </Select>
              </label>
              <span className="w-[130px] flex-1 basis-[110px] sm:flex-none"><MoneyInput value={fill} onChange={setFill} placeholder="Үнэ" aria-label="Нэг дор тавих үнэ" /></span>
              <Button variant="outline" className="min-h-[52px]!" disabled={!(parseMoneyInput(fill) ?? 0)} onClick={() => { edit(all.filter((values) => !target || values[Number(target.slice(0, target.indexOf(":")))] === target.slice(target.indexOf(":") + 1)), { price: fill }); setFill(""); }}>Бөглөх</Button>
            </div>
          )}
          {!grouped ? <ul className="m-0 list-none divide-y divide-line p-0">{all.map(row)}</ul> : first.option.values.map((value) => {
            const mine = all.filter((values) => values[first.at] === value), infos = mine.map((values) => comboInfo(rows, values));
            const open = toggled.has(value) !== (count <= OPEN_MAX), thumb = valueImage(first.option, value, gallery.images);
            const parts = ([[infos.filter((info) => info.price.trim()).length, "үнэтэй"], [infos.filter(own).length, "зурагтай"], [infos.filter((info) => info.unavailable).length, "байхгүй"]] as const).filter(([n]) => n > 0).map(([n, what]) => `${n} ${what}`);
            return (
              <div key={value} className="border-t border-line first:border-t-0">
                <Pressable aria-expanded={open} aria-label={`${value}: хослолууд`} onClick={() => setToggled((old) => { const now = new Set(old); if (!now.delete(value)) now.add(value); return now; })} className="flex min-h-14 w-full items-center gap-3 py-2 text-left">
                  {thumb && <ProductImage src={thumb} alt="" sizes="40px" className="size-10 shrink-0 rounded-[9px]" />}
                  <span className="min-w-0 flex-1"><span className="block text-[17px] font-bold wrap-anywhere">{value}</span><span className="tnum block text-[15px] text-ink-2">{[`${mine.length} хослол`, ...parts].join(", ")}</span></span>
                  <ChevronDown className={`size-5 shrink-0 text-ink-2 ${open ? "rotate-180" : ""}`} aria-hidden />
                </Pressable>
                {open && <ul aria-label={`${value}: хослолууд`} className="m-0 mb-2 list-none divide-y divide-line p-0">{mine.map(row)}</ul>}
              </div>
            );
          })}
        </>
      )}
      {picking && (
        <ImagePicker
          title={`Хослол: ${comboLabel(picking)}`} name={comboLabel(picking)} linked={own(comboInfo(rows, picking))} gallery={gallery}
          usedBy={(url) => [...valuesWith(options, url), ...combosWith(options, rows, url)].filter((other) => other !== comboLabel(picking))}
          next={next ? comboLabel(next) : undefined} onPick={(image) => edit([picking], { image })} onNext={() => { if (next) setPicking(next); }} onClose={() => setPicking(null)}
        />
      )}
    </Section>
  );
}
