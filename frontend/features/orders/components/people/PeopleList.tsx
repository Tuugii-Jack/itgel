"use client";

import Link from "next/link";
import { memo, type MouseEvent, type ReactNode } from "react";
import { CallButton } from "@/components/admin/shared";
import { ProductImage } from "@/components/ProductImage";
import { buttonClass, LinkPending } from "@/components/ui";
import { customerNameLabel, money, phoneLabel } from "@/lib/format";
import { useWide } from "@/lib/useWide";
import type { PeopleTab, PersonRow } from "@/types";
import { partsText, payText, toHand, whenText } from "../../lib/people";

type RowProps = { row: PersonRow; tab: PeopleTab; onOpen: (id: string) => void };

/** Шинэ цонхонд нээж болох жинхэнэ холбоос. Энгийн даралт жагсаалтаа хадгалж нээнэ. */
function OpenLink({ id, onOpen, className, children }: { id: string; onOpen: (id: string) => void; className: string; children: ReactNode }) {
  const open = (event: MouseEvent) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    onOpen(id);
  };
  return <a href={`/workspace/shop?person=${encodeURIComponent(id)}`} onClick={open} className={className}>{children}</a>;
}

const Images = ({ images }: { images: PersonRow["images"] }) => (
  <span className="flex shrink-0 gap-1">{images.map((image, i) => <ProductImage key={i} src={image} alt="" sizes="48px" className="size-12 rounded-[8px]" />)}</span>
);
const Give = ({ row }: { row: PersonRow }) => <Link href={`/workspace/shop/handover?person=${encodeURIComponent(row.customer.id)}`} prefetch={false} className={`${buttonClass({ size: "sm" })} relative z-1`}>Олгох<LinkPending /></Link>;
function Pay({ row }: { row: PersonRow }) {
  const { label, owes } = payText(row);
  return <span className={`tnum text-[15px] font-semibold ${owes ? "text-warn" : "text-ok"}`}>{label}</span>;
}

const TableRow = memo(function TableRow({ row, tab, onOpen }: RowProps) {
  const cell = "border-b border-line p-3 align-middle group-last:border-b-0";
  return (
    <tr className="group relative hover:bg-surface">
      <td className={`${cell} pl-5`}>
        <OpenLink id={row.customer.id} onOpen={onOpen} className="text-[17px] font-bold wrap-anywhere text-secondary no-underline before:absolute before:inset-0 hover:underline">{customerNameLabel(row.customer.name)}</OpenLink>
        <a href={`tel:${row.customer.phone}`} className="tnum relative z-1 block w-fit text-[15px] text-ink-2 no-underline hover:underline">{phoneLabel(row.customer.phone)}</a>
      </td>
      <td className={cell}><span className="flex items-center gap-3"><Images images={row.images} /><span className="min-w-0"><span className="block text-[16px] font-semibold wrap-anywhere">{row.goods}</span><span className="tnum block text-[15px] text-ink-2">{partsText(row)}</span></span></span></td>
      <td className={`${cell} tnum text-[15px] text-ink-2`}>{whenText(tab, row.at)}</td>
      <td className={`${cell} text-right ${tab === "arrived" ? "" : "pr-5"}`}><span className="tnum block text-[17px] font-bold">{money(row.amount)}</span><Pay row={row} /></td>
      {tab === "arrived" && <td className={`${cell} pr-5 text-right`}>{toHand(row) && <Give row={row} />}</td>}
    </tr>
  );
});

const PersonCard = memo(function PersonCard({ row, tab, onOpen }: RowProps) {
  return (
    <li className="flex min-w-0 flex-col rounded-[14px] border border-line bg-bg">
      <div className="flex flex-1 items-start gap-3 px-3.5">
        <OpenLink id={row.customer.id} onOpen={onOpen} className="press min-w-0 flex-1 rounded-[10px] pt-3.5 pb-3 text-ink no-underline active:bg-primary-soft">
          <strong className="block text-[18px] leading-tight font-bold wrap-anywhere text-secondary">{customerNameLabel(row.customer.name)}</strong>
          <span className="tnum mt-0.5 block text-[15px] text-ink-2">{phoneLabel(row.customer.phone)}</span>
          <span className="mt-2.5 flex items-center gap-3"><Images images={row.images} /></span>
          <span className="mt-2 block text-[16px] leading-[1.35] font-semibold wrap-anywhere">{row.goods}</span>
          <span className="tnum block text-[15px] text-ink-2">{partsText(row)}</span>
          <span className="tnum block text-[15px] text-ink-2">{whenText(tab, row.at)}</span>
        </OpenLink>
        <CallButton name={row.customer.name} phone={row.customer.phone} className="mt-3.5" />
      </div>
      <div className="flex min-h-14 items-center justify-between gap-3 border-t border-line px-3.5 py-2">
        <span className="min-w-0"><strong className="tnum block text-[18px] leading-tight font-bold">{money(row.amount)}</strong><Pay row={row} /></span>
        {tab === "arrived" && toHand(row) && <Give row={row} />}
      </div>
    </li>
  );
});

/** Компьютерт хүснэгт, утас, таблетад карт. */
export function PeopleList({ rows, tab, onOpen }: { rows: PersonRow[]; tab: PeopleTab; onOpen: (id: string) => void }) {
  const wide = useWide();
  if (!wide) return <ul className="m-0 grid list-none grid-cols-1 gap-2.5 p-0 md:grid-cols-2">{rows.map((row) => <PersonCard key={row.customer.id} row={row} tab={tab} onOpen={onOpen} />)}</ul>;
  const head = "border-b border-line bg-surface p-3 text-left text-[14px] font-semibold text-ink-2";
  return (
    <table className="w-full border-separate border-spacing-0 leading-[1.4]">
      <thead><tr><th className={`${head} w-[23%] pl-5`}>Хэрэглэгч</th><th className={head}>Бараа</th><th className={`${head} w-[17%]`}>Хэзээ</th><th className={`${head} w-[19%] text-right! ${tab === "arrived" ? "" : "pr-5"}`}>Дүн</th>{tab === "arrived" && <th className={`${head} w-[104px] pr-5`}><span className="sr-only">Үйлдэл</span></th>}</tr></thead>
      <tbody>{rows.map((row) => <TableRow key={row.customer.id} row={row} tab={tab} onOpen={onOpen} />)}</tbody>
    </table>
  );
}
