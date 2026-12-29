import { dayKey, dayLabel, dayOf } from "@/lib/format";
import type { OrdersByProductRow, RoundState, ShipChange, ShipRequest } from "@/types";

/** «Бараагаар», «Замд болгох»-ын дүрэм, бичвэр. React-гүй, тестлэгдэнэ. */
export type RoundTab = RoundState | "all";
export const TAB_LABEL: Record<RoundTab, string> = { open: "Захиалга авч байгаа", waiting: "Замд гараагүй", transit: "Замд", all: "Бүгд" };
export const ROUND_TABS: readonly RoundTab[] = ["open", "waiting", "transit", "all"];
/** Анхдагч нь «Замд гараагүй»: хаагдсан, ачаанд ороогүй. Хуучин холбоосын `closed` ч ажиллана. */
export const roundTabOf = (state: string, closed = ""): RoundTab => ROUND_TABS.find((tab) => tab === state) ?? (closed === "all" ? "all" : closed === "open" ? "open" : "waiting");

type Counted = Pick<OrdersByProductRow, "roundId" | "name" | "qty" | "byVariant" | "state">;
/** Хэвлэсэн, сонгосон агшны тоо. Замд болгох хүсэлт яг үүгээр явна. */
export type ShipRow = Counted & Pick<OrdersByProductRow, "closeAt" | "leadMinDays" | "leadMaxDays">;

const WHY: Record<Exclude<OrdersByProductRow["state"], "waiting">, string> = { open: "захиалга авч байгаа", transit: "аль хэдийн замд", ready: "бэлэн бараа", arrived: "бүрэн ирсэн" };
/** Замд болгож болох нь, болохгүй нь шалтгаантайгаа. */
export function splitRows<T extends Counted>(rows: readonly T[]): { ready: T[]; blocked: { name: string; reason: string }[] } {
  return { ready: rows.filter((row) => row.state === "waiting"), blocked: rows.flatMap((row) => (row.state === "waiting" ? [] : [{ name: row.name, reason: WHY[row.state] }])) };
}
/** «Модон ор, Сандал: захиалга авч байгаа» — шалтгаанаар нь бүлэглэнэ. */
export function blockedText(blocked: readonly { name: string; reason: string }[]): string[] {
  const by = new Map<string, string[]>();
  for (const { name, reason } of blocked) by.set(reason, [...(by.get(reason) ?? []), name]);
  return [...by].map(([reason, names]) => `${names.slice(0, 5).join(", ")}${names.length > 5 ? ` болон ${names.length - 5} бараа` : ""}: ${reason}`);
}
export const piecesOf = (rows: readonly Pick<Counted, "qty">[]): number => rows.reduce((sum, row) => sum + row.qty, 0);

/** «12-р сарын 28-ны ачаа» */
export const shipmentName = (now: Date = new Date()): string => `${dayOf(dayLabel(now))} ачаа`;

const DAY = 86_400_000;
/** Ирэх өдөр: хаагдсан өдрөөс гаргалтын хоногоор. Тэр нь өнгөрсөн бол өнөөдрөөс. Олон бараанд хамгийн эрт, хамгийн сүүлийнх. */
export function etaOf(rows: readonly Pick<ShipRow, "closeAt" | "leadMinDays" | "leadMaxDays">[], now: Date = new Date()): { from: string; to: string } {
  const spans = rows.map((row) => {
    const closed = row.closeAt ? new Date(row.closeAt).getTime() : now.getTime(), start = closed + row.leadMaxDays * DAY < now.getTime() ? now.getTime() : closed;
    return [Math.max(now.getTime(), start + row.leadMinDays * DAY), start + row.leadMaxDays * DAY] as const;
  });
  if (spans.length === 0) return { from: "", to: "" };
  return { from: dayKey(new Date(Math.min(...spans.map(([from]) => from)))), to: dayKey(new Date(Math.max(...spans.map(([, to]) => to)))) };
}

export const seenRounds = (rows: readonly Counted[]): ShipRequest["rounds"] =>
  rows.map((row) => ({ roundId: row.roundId, qty: row.qty, variants: row.byVariant.map(({ selections, qty }) => ({ selections, qty })) }));

/** «Модон ор, 160 см: 2 байсан, одоо 3» */
export const changeLine = ({ name, label, seen, now }: ShipChange): string => `${[name, label].filter(Boolean).join(", ")}: ${seen} ш байсан, одоо ${now} ш`;
