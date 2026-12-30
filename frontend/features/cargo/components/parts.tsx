"use client";

import Link from "next/link";
import { useEffect, useRef, type ReactNode } from "react";
import { ChevronDown, MoreHorizontal } from "lucide-react";
import { SearchField } from "@/components/admin/SearchField";
import { ProductImage } from "@/components/ProductImage";
import { IconButton, LinkButton, LinkPending, Pressable } from "@/components/ui";
import { selectionValues } from "@/lib/options";
import { updateWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import { productHref } from "../lib/cargo";

/** Дарах талбар нь 44px, харагдах өндөр нь мөрийнхөө хэмжээтэй холбоос. */
const LINK = "press relative font-semibold text-secondary underline underline-offset-3 before:absolute before:-inset-x-1 before:top-1/2 before:h-11 before:-translate-y-1/2";

export function Check({ label, checked, mixed, disabled, onChange }: { label: string; checked: boolean; mixed?: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="grid size-11 shrink-0 cursor-pointer place-items-center">
      <input type="checkbox" aria-label={label} checked={checked} disabled={disabled} ref={(input) => { if (input) input.indeterminate = Boolean(mixed) && !checked; }} onChange={(event) => onChange(event.target.checked)} className="size-6 cursor-pointer accent-secondary" />
    </label>
  );
}

/**
 * Хэсэг бүрийн дээд мөр: бүгдийг сонгох, хайх, гол үйлдэл. Гүйлгэхэд дээрээ наалдана. Утас, таблетад үйлдэл нь сонголттой үед дэлгэцийн доод талд.
 */
export function SelectBar({ every, some, locked, onAll, onClear, q, placeholder, summary, children }: {
  every: boolean; some: boolean; locked: boolean; onAll: (on: boolean) => void; onClear: () => void; q: string; placeholder: string;
  /** Юу сонгосон: «3 бараа, 8 ш». */
  summary: ReactNode; children: ReactNode;
}) {
  return (
    <div className="sticky top-0 z-10 -mx-4 mb-1 flex items-center gap-x-3 bg-surface px-4 py-2.5 md:-mx-6 md:px-6 lg:top-[75px] lg:mx-0 lg:px-0">
      <label className="flex min-h-11 shrink-0 cursor-pointer items-center gap-2.5 text-[16px] font-semibold">
        <input type="checkbox" aria-label="Бүгдийг сонгох" checked={every} disabled={locked} ref={(input) => { if (input) input.indeterminate = some && !every; }} onChange={(event) => onAll(event.target.checked)} className="size-6 cursor-pointer accent-secondary" />
        <span aria-hidden className="md:hidden">Бүгд</span><span aria-hidden className="max-md:hidden">Бүгдийг сонгох</span>
      </label>
      <SearchField value={q} onChange={(value) => updateWorkspaceQuery({ q: value || null }, true)} maxLength={80} placeholder={placeholder} className="flex-1" />
      <div data-bottom-bar role="region" aria-label="Сонгосон" className={`flex items-center gap-x-3 gap-y-2 max-lg:fixed max-lg:inset-x-3 max-lg:bottom-[calc(4.75rem+env(safe-area-inset-bottom))] max-lg:flex-wrap max-lg:rounded-[14px] max-lg:border max-lg:border-secondary max-lg:bg-primary-soft max-lg:p-3 ${some ? "" : "max-lg:hidden"}`}>
        {some && <span className="flex items-baseline gap-3 max-lg:w-full max-lg:justify-between"><span className="tnum text-[16px] leading-tight font-bold text-secondary">{summary}</span><LinkButton onClick={onClear}>Болих</LinkButton></span>}
        {children}
      </div>
    </div>
  );
}

/** Нэг өдрийн хаалттай мөр. Утсанд зураг, товч нь хоёр дахь эгнээнд. */
export function DayRow({ title, sub, images = [], open, onToggle, picked, total, locked, onPick, action, children }: {
  title: string; sub: string; images?: string[]; open: boolean; onToggle: () => void; picked: number; total: number; locked: boolean; onPick: (on: boolean) => void; action?: ReactNode; children: ReactNode;
}) {
  return (
    <li className={`overflow-clip rounded-[14px] border bg-bg ${picked > 0 ? "border-secondary" : "border-line"}`}>
      <div className="grid grid-cols-[44px_minmax(0,1fr)_auto] items-center gap-x-2 p-2 md:grid-cols-[44px_minmax(0,1fr)_auto_auto] md:pr-3">
        <Check label={`${title}, ${sub}: бүгдийг сонгох`} checked={total > 0 && picked === total} mixed={picked > 0} disabled={locked} onChange={onPick} />
        <h2 className={`m-0 text-[17px] leading-[1.3] ${images.length > 0 || action ? "col-span-2 md:col-span-1" : "col-span-2 md:col-span-3"}`}>
          <Pressable aria-expanded={open} onClick={onToggle} className="flex min-h-12 w-full items-center gap-2 rounded-[10px] pr-1 text-left">
            <span className="min-w-0 flex-1 wrap-anywhere"><span className="block font-bold text-ink">{title}</span><span className="tnum block text-[15px] font-normal text-ink-2">{sub}</span></span>
            <ChevronDown className={`size-6 shrink-0 text-secondary transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
          </Pressable>
        </h2>
        {images.length > 0 && <div aria-hidden className={`col-start-2 flex gap-1 md:col-start-auto ${action ? "" : "md:col-span-2"}`}>{images.map((image) => <ProductImage key={image} src={image} alt="" sizes="44px" className="size-8 shrink-0 rounded-[7px] md:size-11" />)}</div>}
        {action && <div className={`flex justify-end ${images.length > 0 ? "" : "col-span-2 col-start-2 md:col-span-2 md:col-start-auto max-md:[&>*]:w-full"}`}>{action}</div>}
      </div>
      {open && children}
    </li>
  );
}

/** «Хар, 160 см 2 ш». `extra` — үнэ. */
export function Variants({ rows }: { rows: { selections: Record<string, string>; qty: number; extra?: string }[] }) {
  return (
    <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
      {rows.map((row, i) => <li key={i} className="tnum inline-flex max-w-full flex-wrap gap-x-2 rounded-[8px] bg-surface-2 px-2.5 py-1 text-[15px]"><span className="wrap-anywhere">{selectionValues(row.selections) || "Сонголтгүй"}</span><strong>{row.qty} ш</strong>{row.extra && <span className="text-ink-2">{row.extra}</span>}</li>)}
    </ul>
  );
}

/** Энэ барааг хэн хэн захиалсан. */
export function PeopleLink({ roundId, name, people }: { roundId: string; name: string; people: number }) {
  return <Link href={productHref(roundId)} prefetch={false} aria-label={`${name}: ${people} хүн`} className={`tnum text-[15px] whitespace-nowrap ${LINK}`}>{people} хүн<LinkPending /></Link>;
}
/** «Бараагаар»-т захиалсан хүмүүсийг нь мөрийн доор нээж хаана. */
export function PeopleToggle({ name, people, open, onToggle }: { name: string; people: number; open: boolean; onToggle: () => void }) {
  return <Pressable aria-label={`${name}: ${people} хүн`} aria-expanded={open} onClick={onToggle} className={`tnum inline-flex min-h-0! items-center gap-0.5 text-[15px] whitespace-nowrap ${LINK}`}>{people} хүн<ChevronDown className={`size-4 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden /></Pressable>;
}
/** «Ачаа»-гийн аль хэсэгт, тэр бараатайгаа. */
export function PlaceLink({ href, name, children }: { href: string; name: string; children: string }) {
  return <Link href={href} prefetch={false} aria-label={`${name}: ${children}`} className={`tnum text-[16px] ${LINK}`}>{children}<LinkPending /></Link>;
}

/** Нэг барааны мөр, утсанд карт. `focus` — холбоосоор нээсэн бараа: түүн дээр очно. */
export function GoodRow({ name, image, picked, locked, focus, onPick, note, variants, qty, people, onName, onMore, action, below }: {
  name: string; image: string | null; picked: boolean; locked: boolean; focus: boolean; onPick: (on: boolean) => void; note?: ReactNode; variants: ReactNode; qty: ReactNode; people: ReactNode;
  /** Нэрэн дээр дарахад. */
  onName?: () => void;
  /** «…»: тэмдэглэл, засвар, түүх. */
  onMore?: () => void; action?: ReactNode;
  /** Мөрийн доор нээгдэх хэсэг. */
  below?: ReactNode;
}) {
  const row = useRef<HTMLLIElement>(null);
  useEffect(() => { if (focus) row.current?.scrollIntoView({ block: "center" }); }, [focus]);
  return (
    <li ref={row} aria-current={focus || undefined} className={`flex flex-wrap items-start gap-x-2 gap-y-2 border-t border-line p-2 md:flex-nowrap md:items-center md:gap-x-3 md:pr-3 has-[[role=alertdialog]]:flex-wrap ${below ? "md:flex-wrap!" : ""} ${focus ? "bg-primary-soft" : ""}`}>
      <Check label={`${name} сонгох`} checked={picked} disabled={locked} onChange={onPick} />
      <ProductImage src={image} alt="" sizes="52px" className="size-[52px] shrink-0 rounded-[9px]" />
      <div className="min-w-0 flex-1">
        <h3 className="m-0 text-[16px] leading-[1.3] font-bold wrap-anywhere">{onName ? <Pressable onClick={onName} className="min-h-0! text-left font-bold wrap-anywhere hover:underline">{name}</Pressable> : name}</h3>
        {note && <div className="tnum text-[15px] leading-[1.4] text-ink-2">{note}</div>}
        <div className="mt-1.5 max-md:hidden">{variants}</div>
      </div>
      <div className="tnum shrink-0 pt-1 text-right md:pt-0"><strong className="block text-[17px] leading-[1.3] text-secondary">{qty}</strong>{people}</div>
      {onMore && <IconButton label={`${name}: дэлгэрэнгүй`} onClick={onMore}><MoreHorizontal className="size-6" aria-hidden /></IconButton>}
      <div className="w-full pl-[52px] md:hidden">{variants}</div>
      {action && <div className="flex w-full justify-end max-md:pl-[52px] md:w-auto has-[[role=alertdialog]]:w-full has-[[role=alertdialog]]:pl-0">{action}</div>}
      {below && <div className="w-full md:pl-[52px]">{below}</div>}
    </li>
  );
}

/** Нээгдмэгцээ дэлгэцэд орж ирэх хэсэг: доош гүйлгэсэн байхад дарсан товчны асуулт, хариу дээр нь гарна. */
export function Ahead({ children, className = "" }: { children: ReactNode; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const at = box.current?.getBoundingClientRect();
    if (at && (at.top < 150 || at.bottom > window.innerHeight - 90)) box.current!.scrollIntoView({ block: "center" });
  }, []);
  return <div ref={box} className={className}>{children}</div>;
}
