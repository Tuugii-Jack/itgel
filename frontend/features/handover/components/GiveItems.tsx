"use client";

import { ProductImage } from "@/components/ProductImage";
import { Badge, Stepper } from "@/components/ui";
import { fromCount } from "@/lib/format";
import type { GiveLine } from "../target";

/** Сонголт нь «хасснаар» хадгалагдана: дахин шалгахад шинээр өгч болох болсон мөр өөрөө чагттай гарна. */
export type Choice = { off: ReadonlySet<string>; qty: Readonly<Record<string, number>>; receipt: ReadonlySet<string> };
export const NO_CHOICE: Choice = { off: new Set(), qty: {}, receipt: new Set() };
export const giveQty = (choice: Choice, line: GiveLine) => Math.min(choice.qty[line.id] ?? line.pickable, line.pickable);

const flip = (ids: ReadonlySet<string>, id: string) => {
  const next = new Set(ids);
  if (!next.delete(id)) next.add(id);
  return next;
};
const box = "bg-bg max-lg:rounded-[14px] max-lg:border max-lg:border-line lg:border-t lg:border-line";
const head = "flex items-center justify-between gap-3 px-3.5 py-3.5 lg:px-6";
const tick = "size-[26px] shrink-0 cursor-pointer accent-secondary disabled:cursor-default disabled:opacity-40";
const nameOf = (line: GiveLine) => [line.name, line.choice].filter(Boolean).join(" ");
/** Нэг ширхэгтэй, бүтнээрээ ирсэн мөрд тоо давтахгүй. */
const counts = (line: GiveLine) => (line.qty === line.pickable ? "" : [`${line.qty} захиалсан`, line.handed > 0 && `${line.handed} өмнө өгсөн`, line.waiting > 0 && `${line.waiting} ирээгүй`].filter(Boolean).join(", "));

export function GiveItems({ lines, choice, onChange, single, locked }: { lines: GiveLine[]; choice: Choice; onChange: (choice: Choice) => void; /** Нэг захиалга: төлбөр дутуу байхад ч сонголтоо бэлдэж болно. */ single: boolean; locked: boolean }) {
  const ready = lines.filter((line) => line.ready);
  const can = (line: GiveLine) => line.give || single;
  const waiting = lines.filter((line) => line.waiting > 0);
  const delivery = lines.filter((line) => line.delivery && line.pickable > 0);
  const handed = lines.filter((line) => line.handed > 0);
  const cancelled = lines.filter((line) => line.cancelled);
  return (
    <>
      <section aria-labelledby="give-title" className={`${box} overflow-hidden`}>
        <div className={head}>
          <h2 id="give-title" className="m-0 text-[18px] font-bold text-secondary">Одоо өгөх бараа</h2>
          {ready.length > 0 && <span className="tnum text-[15px] text-ink-2">{fromCount(ready.length)} {ready.filter((line) => can(line) && !choice.off.has(line.id)).length}</span>}
        </div>
        {ready.length === 0 && <p className="m-0 border-t border-line px-3.5 py-4 text-[15px] text-ink-2 lg:px-6">Агуулахад өгөх бэлэн бараа алга.</p>}
        <ul className="m-0 list-none p-0">
          {ready.map((line) => {
            const on = can(line) && !choice.off.has(line.id);
            return (
              <li key={line.id} className="flex flex-wrap items-center gap-3 border-t border-line px-3.5 py-3.5 lg:gap-4 lg:px-6">
                <label className={`flex min-w-0 flex-1 basis-56 items-center gap-3 lg:gap-4 ${can(line) && !locked ? "cursor-pointer" : ""}`}>
                  <input type="checkbox" aria-label={single ? nameOf(line) : `${nameOf(line)}, ${line.ordered}`} checked={on} disabled={!can(line) || locked} onChange={() => onChange({ ...choice, off: flip(choice.off, line.id) })} className={tick} />
                  <ProductImage src={line.image} alt="" className="size-[60px] shrink-0 rounded-[10px] lg:size-[72px]" />
                  <span className="min-w-0">
                    <span className="block text-[16px] leading-[1.3] font-semibold wrap-anywhere">{line.name}</span>
                    <span className="tnum block text-[14px] leading-[1.45] text-ink-2">{[line.choice, !single && line.ordered].filter(Boolean).join(", ")}</span>
                    {counts(line) && <span className="tnum block text-[14px] text-ink-2">{counts(line)}</span>}
                    {!line.give && !single && <span className="block text-[14px] font-semibold text-warn">{line.leasing ? "Лизингийн төлбөр дутуу" : "Төлбөр дутуу"}</span>}
                  </span>
                </label>
                {line.pickable > 1 && can(line)
                  ? <span className="ml-auto flex items-center gap-2"><Stepper label={nameOf(line)} compact qty={giveQty(choice, line)} max={line.pickable} onChange={(qty) => { if (!locked) onChange({ ...choice, qty: { ...choice.qty, [line.id]: qty } }); }} /><strong className="text-[18px] font-extrabold">ш</strong></span>
                  : <strong className="tnum ml-auto text-[20px] font-extrabold">{line.pickable} ш</strong>}
              </li>
            );
          })}
        </ul>
      </section>

      {delivery.length > 0 && <Rest title="Хүргэлтээр явна" lines={delivery} qty={(line) => line.pickable} note="Эдгээрийг «Хүргэлт» хуудаснаас өгнө." />}
      {waiting.length > 0 && <Rest title="Ирээгүй байгаа" lines={waiting} qty={(line) => line.waiting} />}
      {handed.length > 0 && (
        <section className={box}>
          <h2 className="m-0 px-3.5 pt-3.5 text-[16px] font-bold lg:px-6">Өмнө өгсөн</h2>
          <ul className="m-0 list-none px-3.5 pt-1 pb-2 lg:px-6">
            {handed.map((line) => {
              const text = <span className="tnum text-[15px] text-ink-2">{nameOf(line)}, {line.handed} ш{single ? "" : `, ${line.ordered}`}</span>;
              // Олон захиалгатай хүний баримтад аль нь орохыг сонгоно.
              return <li key={line.id}>{single ? <span className="block py-1">{text}</span> : <label className="flex min-h-11 cursor-pointer items-center gap-3"><input type="checkbox" aria-label={`${nameOf(line)}, баримтад оруулах`} checked={choice.receipt.has(line.id)} onChange={() => onChange({ ...choice, receipt: flip(choice.receipt, line.id) })} className="size-5 shrink-0 accent-secondary" />{text}</label>}</li>;
            })}
          </ul>
          {!single && <p className="m-0 px-3.5 pb-3.5 text-[14px] text-ink-2 lg:px-6">Чагталсан нь баримтад нэмэгдэнэ.</p>}
        </section>
      )}
      {cancelled.length > 0 && <Rest title="Цуцлагдсан" lines={cancelled} qty={(line) => line.qty} />}
    </>
  );
}

function Rest({ title, lines, qty, note }: { title: string; lines: GiveLine[]; qty: (line: GiveLine) => number; note?: string }) {
  return (
    <section className={`${box} p-3.5 lg:px-6 lg:py-4`}>
      <h2 className="m-0 text-[16px] font-bold">{title}</h2>
      <ul className="mt-1 mb-0 list-none p-0">{lines.map((line) => <li key={line.id} className="tnum text-[15px] leading-[1.5] text-ink-2">{nameOf(line)}, {qty(line)} ш{line.leasing && <> <Badge tone="info">Лизинг</Badge></>}</li>)}</ul>
      {note && <p className="mt-1.5 mb-0 text-[14px] text-ink-2">{note}</p>}
    </section>
  );
}
