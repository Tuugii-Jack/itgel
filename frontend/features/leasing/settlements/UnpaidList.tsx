import { goodsLabel } from "@/lib/orderName";
import { useMemo, useState } from "react";
import { LinkButton } from "@/components/ui";
import { customerNameLabel, dayLabel, money } from "@/lib/format";
import { PAY_TEXT } from "@/lib/orderPayLine";
import { useWide } from "@/lib/useWide";
import { MAX_SETTLEMENT_SELECTION } from "./selection";
import type { SettlementLine } from "./types";
import type { useSettlementPicks } from "./useSettlements";
import { groupByOrder, mismatchNote, statusTone, type SettlementGroup } from "./view";

/** Сонголт, хариуцагчийн шүүлт. Хариуцагч сонгоогүй бол мөр бүрд хариуцагч нь бичигдэнэ. */
export type ListPicks = Pick<ReturnType<typeof useSettlementPicks>, "selected" | "canSelect" | "canPick" | "toggle"> & { owner: string };
const box = "shrink-0 cursor-pointer accent-secondary disabled:cursor-default disabled:opacity-40";

export const goodsOf = (line: SettlementLine) => `${line.productName}${line.qty > 1 ? `, ${line.qty} ш × ${money(line.unitPrice)}` : ""}${line.sku ? `, ${line.sku}` : ""}`;

export const groupName = (group: SettlementGroup) => `${customerNameLabel(group.customerName)}, ${goodsLabel({ items: group.items.map((line) => ({ name: line.productName })) })}`;

export function Notes({ line }: { line: SettlementLine }) {
  const mismatch = mismatchNote(line);
  return <>{line.lockedReason && <span className="block text-[14px] font-semibold wrap-anywhere text-warn">{line.lockedReason}</span>}{mismatch && <span className="block text-[14px] wrap-anywhere text-warn">{mismatch}</span>}</>;
}
export const Status = ({ line }: { line: SettlementLine }) => <span className={`block text-[14px] font-semibold ${PAY_TEXT[statusTone(line.displayStatus)]}`}>{line.statusLabel}</span>;

/** Захиалгыг бүхэлд нь. Сонгох бараагүй бол гарахгүй. */
export function GroupBox({ page, group, size, id }: { page: ListPicks; group: SettlementGroup; size: string; id?: string }) {
  const { selected, canSelect, canPick, toggle } = page;
  const rows = group.items.filter((row) => row.selectable);
  if (!canSelect || rows.length === 0) return null;
  const on = rows.every((row) => selected.has(row.id));
  return <input id={id} type="checkbox" aria-label={`${groupName(group)} сонгох`} checked={on} disabled={!canPick || (!on && selected.size >= MAX_SETTLEMENT_SELECTION)} onChange={() => toggle(group)} className={`${box} ${size}`} />;
}
/** Олон бараатай захиалгын нэг бараа. */
export function LineBox({ page, group, line, id }: { page: ListPicks; group: SettlementGroup; line: SettlementLine; id?: string }) {
  const { selected, canSelect, canPick, toggle } = page;
  if (!canSelect || !line.selectable) return null;
  return <input id={id} type="checkbox" aria-label={`${customerNameLabel(group.customerName)}, ${line.productName} сонгох`} checked={selected.has(line.id)} disabled={!canPick || (!selected.has(line.id) && selected.size >= MAX_SETTLEMENT_SELECTION)} onChange={() => toggle(group, line)} className={`${box} size-5`} />;
}

export function useFolded() {
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const fold = (id: string) => setFolded((current) => { const next = new Set(current); if (!next.delete(id)) next.add(id); return next; });
  return { folded, fold };
}

/** Авах үлдэгдэл захиалгаар. Олон бараатай захиалга мөр мөрөөрөө дэлгэгдэнэ: бараа бүрийг тусад нь чагталж болно. */
export function UnpaidList({ page, lines, onOpen }: { page: ListPicks; lines: SettlementLine[]; onOpen: (orderId: string) => void }) {
  const wide = useWide();
  const groups = useMemo(() => groupByOrder(lines), [lines]);
  const { folded, fold } = useFolded();
  const { selected, canSelect } = page;
  const about = (group: SettlementGroup) => (
    <>
      <LinkButton className="max-sm:-my-2.5 text-left text-[17px]! font-bold! wrap-anywhere text-ink! no-underline! hover:underline!" onClick={() => onOpen(group.orderId)}>{customerNameLabel(group.customerName)}</LinkButton>
      <span className="block text-[15px] leading-[1.4] wrap-anywhere text-ink-2">{group.items.length === 1 ? goodsOf(group.items[0]!) : `${group.items.length} бараа`}{!page.owner && group.items[0]!.ownerName && <span className="block text-[14px]">Хариуцагч {group.items[0]!.ownerName}</span>}</span>
      {group.items.length === 1 && <Notes line={group.items[0]!} />}
      {group.items.length > 1 && <LinkButton className="mt-1 text-[15px] max-sm:-mb-2.5" aria-expanded={!folded.has(group.orderId)} onClick={() => fold(group.orderId)}>{folded.has(group.orderId) ? `${group.items.length} барааг харах` : "Барааг хураах"}</LinkButton>}
    </>
  );
  const one = (group: SettlementGroup) => (group.items.length === 1 ? <Status line={group.items[0]!} /> : <span className="block text-[14px] font-semibold text-warn">Үлдсэн</span>);

  if (!wide) {
    return (
      <ul className="m-0 grid list-none grid-cols-1 gap-2.5 p-0 md:grid-cols-2">{groups.map((group) => (
        <li key={group.orderId} className={`flex min-w-0 flex-col rounded-[14px] border bg-bg ${group.items.some((row) => selected.has(row.id)) ? "border-secondary" : "border-line"}`}>
          <div className="flex flex-1 items-start gap-3 p-3.5">
            <GroupBox page={page} group={group} size="mt-0.5 size-[26px]" />
            <div className="min-w-0 flex-1">
              {about(group)}
              <dl className="tnum mt-2.5 mb-0 flex flex-col gap-1.5 text-[15px]">
                <div className="flex justify-between gap-3"><dt className="text-ink-2">Үүссэн</dt><dd className="m-0 font-semibold">{dayLabel(group.items[0]!.confirmedAt)}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-ink-2">Анхны үнэ</dt><dd className="m-0 font-semibold">{money(group.amount)}</dd></div>
                {group.paid > 0 && <div className="flex justify-between gap-3"><dt className="text-ink-2">Төлсөн</dt><dd className="m-0 font-semibold">{money(group.paid)}</dd></div>}
              </dl>
              {group.items.length > 1 && !folded.has(group.orderId) && (
                <ul className="tnum m-0 mt-3 flex list-none flex-col p-0 text-[15px]">{group.items.map((line) => (
                  <li key={line.id} className="flex items-start gap-3 border-t border-line py-2.5 last:pb-0">
                    <LineBox page={page} group={group} line={line} />
                    <div className="min-w-0 flex-1"><span className="block font-semibold wrap-anywhere">{goodsOf(line)}</span><span className="block text-ink-2">Үнэ {money(line.amount)}, төлсөн {money(line.paidAmount)}</span><span className="block">Үлдэгдэл <strong>{money(line.remainingAmount)}</strong></span><Status line={line} /><Notes line={line} /></div>
                  </li>
                ))}</ul>
              )}
            </div>
          </div>
          <div className="tnum border-t border-line px-3.5 py-2.5"><strong className="block text-[18px] leading-tight font-extrabold">{money(group.remaining)}</strong>{one(group)}</div>
        </li>
      ))}</ul>
    );
  }
  const cell = "border-t border-line px-3 py-3 align-middle";
  const sub = "px-3 pb-3 align-top text-[15px]";
  const head = "bg-surface px-3 py-[11px] text-[14px] font-semibold text-ink-2";
  return (
    <table className="tnum w-full table-fixed border-separate border-spacing-0 text-[16px] leading-[1.4]">
      <thead><tr>{canSelect && <th className={`${head} w-14 pl-5`}><span className="sr-only">Сонгох</span></th>}<th className={`${head} text-left ${canSelect ? "" : "pl-5"}`}>Захиалга</th><th className={`${head} w-[15%] text-left`}>Үүссэн</th><th className={`${head} w-[15%] text-right`}>Анхны үнэ</th><th className={`${head} w-[15%] text-right`}>Төлсөн</th><th className={`${head} w-[18%] pr-5 text-right`}>Авах үлдэгдэл</th></tr></thead>
      {groups.map((group) => (
        <tbody key={group.orderId} className={group.items.some((row) => selected.has(row.id)) ? "bg-primary-soft" : ""}>
          <tr>
            {canSelect && <td className={`${cell} pl-5`}><GroupBox page={page} group={group} size="block size-5" /></td>}
            <td className={`${cell} ${canSelect ? "" : "pl-5"}`}>{about(group)}</td>
            <td className={cell}>{dayLabel(group.items[0]!.confirmedAt)}</td>
            <td className={`${cell} text-right`}>{money(group.amount)}</td>
            <td className={`${cell} text-right`}>{money(group.paid)}</td>
            <td className={`${cell} pr-5 text-right`}><strong className="font-bold">{money(group.remaining)}</strong>{one(group)}</td>
          </tr>
          {group.items.length > 1 && !folded.has(group.orderId) && group.items.map((line) => (
            <tr key={line.id}>
              {canSelect && <td className={`${sub} pl-5`} />}
              <td className={`${sub} ${canSelect ? "" : "pl-5"}`} colSpan={2}><span className="flex items-start gap-3"><LineBox page={page} group={group} line={line} /><span className="min-w-0"><span className="block wrap-anywhere">{goodsOf(line)}</span><Notes line={line} /></span></span></td>
              <td className={`${sub} text-right`}>{money(line.amount)}</td>
              <td className={`${sub} text-right`}>{money(line.paidAmount)}</td>
              <td className={`${sub} pr-5 text-right`}>{money(line.remainingAmount)}<Status line={line} /></td>
            </tr>
          ))}
        </tbody>
      ))}
    </table>
  );
}
