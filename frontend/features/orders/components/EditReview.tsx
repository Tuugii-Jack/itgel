"use client";

import type { ReactNode } from "react";
import { Panel } from "@/components/admin/shared";
import { Notice } from "@/components/ui";
import { money } from "@/lib/format";
import type { OrderEditLine, OrderEditPreview } from "@/types";

const Line = ({ line }: { line: OrderEditLine }) => (
  <div className="tnum">
    <div className="text-[16px] leading-[1.35] font-semibold wrap-break-word">{line.name}</div>
    <div className="text-[15px] text-ink-2">{[...Object.values(line.selections).filter(Boolean), `${line.qty} ширхэг`].join(", ")}</div>
    <div className="text-[16px] font-bold">{money(line.unitPrice * line.qty)}</div>
  </div>
);
const Side = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex min-w-0 flex-col gap-2"><span className="text-[14px] font-semibold text-ink-2">{label}</span>{children}</div>
);
const signed = (amount: number) => `${amount > 0 ? "+" : amount < 0 ? "−" : ""}${money(Math.abs(amount))}`;

/** Хуучин ба шинэ барааг зэрэгцүүлж, нийт дүн, зөрүү, хэрэглэгч юу хийхийг хэлнэ. */
export function EditReview({ preview, children }: { preview: OrderEditPreview; children: ReactNode }) {
  const { before, after, changes } = preview;
  const rows = ([["Барааны дүн", "subtotal"], ["Карго", "cargoFee"], ["Агуулахын хураамж", "storageFee"]] as const).filter(([, key]) => key === "subtotal" || before[key] !== 0 || after[key] !== 0);
  const cell = "tnum py-2 text-right align-baseline";
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,659fr)_minmax(0,444fr)] lg:items-start lg:gap-5">
      <Panel title="Юу өөрчлөгдөх вэ">
        <ul className="m-0 list-none divide-y divide-line p-0">
          {changes.map((change, i) => (
            <li key={i} className="grid grid-cols-2 gap-4 px-4 py-4 lg:px-6">
              <Side label="Хуучин">{change.from ? <Line line={change.from} /> : <span className="text-[16px] text-ink-2">Байгаагүй</span>}</Side>
              <Side label="Шинэ">{change.to.map((line, at) => <Line key={at} line={line} />)}</Side>
            </li>
          ))}
        </ul>
      </Panel>
      <Panel title="Дүн">
        <div className="px-4 py-4 lg:px-6">
          <table className="w-full border-collapse text-[16px]">
            <thead><tr className="text-[14px] text-ink-2"><th className="sr-only">Мөр</th><th className="pb-1 text-right font-semibold">Хуучин</th><th className="pb-1 text-right font-semibold">Шинэ</th></tr></thead>
            <tbody>
              {rows.map(([label, key]) => <tr key={key} className="border-t border-line"><th scope="row" className="py-2 text-left font-normal text-ink-2">{label}</th><td className={cell}>{money(before[key])}</td><td className={cell}>{money(after[key])}</td></tr>)}
              <tr className="border-t border-line text-[17px] font-bold"><th scope="row" className="py-2 text-left">Нийт</th><td className={cell}>{money(before.total)}</td><td className={cell}>{money(after.total)}</td></tr>
            </tbody>
          </table>
          <dl className="mt-1 mb-4 flex flex-col gap-2 border-t border-line pt-3 text-[16px]">
            <div className="flex items-baseline justify-between gap-3"><dt className="text-ink-2">Зөрүү</dt><dd className="tnum m-0 text-[22px] font-extrabold text-secondary">{signed(after.total - before.total)}</dd></div>
            <div className="flex items-baseline justify-between gap-3"><dt className="text-ink-2">Орсон</dt><dd className="tnum m-0 font-semibold">{money(after.netPaid)}</dd></div>
          </dl>
          <div className="mb-4">
            {after.dueAmount > 0 ? <Notice tone="warn" title={`Төлөх үлдэгдэл ${money(after.dueAmount)}`}>Хэрэглэгч үлдэгдлээ захиалгынхаа хуудаснаас QPay-ээр төлнө.{before.dueAmount !== after.dueAmount ? " Өмнөх QR хаагдана." : ""} SMS автоматаар явахгүй.</Notice>
              : after.dueAmount < 0 ? <Notice tone="info" title={`Илүү төлсөн ${money(-after.dueAmount)}`}>Систем мөнгө шилжүүлэхгүй. Хадгалсны дараа мөнгөө буцааж шилжүүлээд, захиалгын «Төлбөр» хэсэгт буцаалтаа бүртгэнэ.</Notice>
                : <Notice tone="ok" title="Нэмж төлөх, буцаах мөнгө байхгүй" />}
          </div>
          {children}
        </div>
      </Panel>
    </div>
  );
}
