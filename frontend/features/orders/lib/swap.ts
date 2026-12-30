import { money } from "@/lib/format";
import type { OrderSwapFacts, OrderSwapInfo, OrderSwapRequest } from "@/types";
import { priceIn, type RoundRow } from "./orderLines";

export type SwapReason = "WRONG" | "REQUEST";
export type SwapDraft = {
  reason: SwapReason | null; arrival: "HERE" | "LATER" | null; qty: number;
  /** Өөр бараа. `null` — ижил барааны өөр сонголт. */
  other: RoundRow | null; roundId: string | null; selections: Record<string, string>; price: "ORIGINAL" | "NEW" | null; old: "READY" | "NOTE" | null;
};

const same = (a: Record<string, string>, b: Record<string, string>) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());
/** Шинэ бараа хаанаас: бэлэн үлдэгдэл, эсвэл замд гарсан ачаа. «Дараа ирнэ» бол зөвхөн урьдчилсан гаргалт. */
export type SwapSource = { roundId: string; ready: boolean; label: string };
export function sourcesOf(draft: SwapDraft, info: OrderSwapInfo, rows: RoundRow[]): SwapSource[] {
  const arrival = draft.reason === "WRONG" ? "HERE" : draft.arrival;
  if (!arrival) return [];
  const all = draft.other
    ? [{ id: draft.other.round.id, roundNo: draft.other.round.roundNo, ready: draft.other.round.type === "ready", shipped: true }]
    : info.rounds;
  const list = all.filter((round) => (arrival === "LATER" ? !round.ready : round.ready || round.shipped));
  return list.map((round) => {
    const row = rows.find((one) => one.round.id === round.id) ?? draft.other, own = row?.round.skuStocks?.find((sku) => same(sku.selections, draft.selections));
    const free = row?.round.skuStocks?.length ? own?.available ?? own?.stock ?? 0 : row?.round.available ?? row?.round.stock ?? 0;
    const no = list.filter((one) => one.ready === round.ready).length > 1 ? `, ${round.roundNo}-р гаргалт` : "";
    return { roundId: round.id, ready: round.ready, label: round.ready ? `Бэлэн барааны үлдэгдлээс, ${free} ширхэг байна${no}` : `Урьдчилсан захиалгын ачаанаас${no}` };
  });
}

/** Солигдох ирсэн ширхэг: эхлээд ирээгүйг нь сольдог. Сервертэй ижил. */
export const movedArrived = (info: Pick<OrderSwapInfo, "qty" | "arrivedQty">, qty: number) => Math.max(0, qty - (info.qty - info.arrivedQty));
export const asksOld = (draft: SwapDraft, info: OrderSwapInfo) => draft.reason === "REQUEST" && movedArrived(info, draft.qty) > 0;
/** Үнэ зөрж байвал хоёр үнэ. Шинэ сонголтын үнийг мэдэхгүй бол `null`. */
export const pricesOf = (unitPrice: number, row: RoundRow | null, selections: Record<string, string>) => {
  const current = row ? priceIn(row, selections) : null;
  return current === null || current === unitPrice ? null : { original: unitPrice, current };
};

export const swapRequest = (itemId: string, draft: SwapDraft, info: OrderSwapInfo, roundId: string, priced: boolean): OrderSwapRequest => ({
  itemId, roundId, selections: draft.selections, qty: draft.qty, reason: draft.reason!, arrival: draft.reason === "WRONG" ? "HERE" : draft.arrival!,
  ...(priced && draft.price && { price: draft.price }), ...(asksOld(draft, info) && draft.old && { old: draft.old }),
});

/** Түүх, баталгаажуулах цонхны тайлбар мөрүүд. */
export function swapFacts(facts: Omit<OrderSwapFacts, "waiting">): string[] {
  return [
    facts.reason === "WRONG" ? "Шалтгаан: өөр өнгө ирсэн" : "Шалтгаан: хэрэглэгч хүссэн",
    facts.arrival === "HERE" ? "Шинэ бараа: ирсэн, авахад бэлэн" : "Шинэ бараа: дараагийн ачаагаар ирнэ",
    ...(facts.price ? [facts.price === "ORIGINAL" ? "Үнэ: анхны үнээр" : "Үнэ: шинэ сонголтын үнээр"] : []),
    ...(facts.old ? [`Хуучин ${facts.oldArrived} ширхэг: ${facts.old === "READY" ? "бэлэн бараа болгож зарна" : "зөвхөн тэмдэглэсэн"}`] : facts.reason === "WRONG" ? ["Хуучин бараа: ирээгүй гэж тооцсон"] : []),
  ];
}
export const priceLabel = (kind: "ORIGINAL" | "NEW", amount: number) => `${kind === "ORIGINAL" ? "Анхны үнээр" : "Шинэ сонголтын үнээр"}, ${money(amount)}`;
