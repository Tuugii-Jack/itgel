"use client";

import type { ReactNode } from "react";
import { selectionValues } from "@/lib/options";
import type { ProductOption } from "@/types";

type Row = { key: string; selections: Record<string, string> };
const GRID = "grid gap-3.5 grid-cols-[repeat(auto-fit,minmax(min(130px,100%),1fr))] lg:grid-cols-[repeat(auto-fit,minmax(150px,1fr))]";
/** Үүнээс олон хослолыг эхний сонголтоор нь бүлэглэнэ. */
const GROUP_FROM = 9;

/** Нэг талбар: дээр нь «160 см, хар», доор нь тоо. */
export function LabelledInput({ label, children }: { label: string; children: ReactNode }) {
  return <label className="flex min-w-0 flex-col justify-end gap-1.5"><span className="text-[16px] font-semibold wrap-anywhere">{label}</span>{children}</label>;
}

/** Барааны маягтад «Байхгүй» гэж тэмдэглэсэн хослол: нүдний оронд. */
export const Missing = () => <span className="flex h-[52px] items-center text-[16px] text-ink-2">Байхгүй</span>;

/** Хослол бүрд нэг талбар. Хажуу тийш гүйдэггүй: утсанд хоёр, компьютерт гурав, дөрвөөр эгнэнэ. */
export function ComboInputs({ options, rows, render }: { options: ProductOption[]; rows: Row[]; render: (row: Row) => ReactNode }) {
  const first = options[0];
  if (!first || options.length < 2 || rows.length < GROUP_FROM) {
    return <div className={GRID}>{rows.map((row) => <LabelledInput key={row.key} label={selectionValues(row.selections)}>{render(row)}</LabelledInput>)}</div>;
  }
  return (
    <div className="flex flex-col gap-4">
      {first.values.map((value) => (
        <fieldset key={value} className="m-0 min-w-0 border-0 border-t border-line p-0 pt-3.5">
          <legend className="float-left mb-2.5 w-full p-0 text-[17px] font-bold wrap-anywhere">{value}</legend>
          <div className={`clear-both ${GRID}`}>
            {rows.filter((row) => row.selections[first.name] === value).map((row) => (
              <LabelledInput key={row.key} label={options.slice(1).map((option) => row.selections[option.name]).join(", ")}>{render(row)}</LabelledInput>
            ))}
          </div>
        </fieldset>
      ))}
    </div>
  );
}
