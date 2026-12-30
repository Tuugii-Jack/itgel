import { money } from "@/lib/format";
import type { AdminOrderDetail, AdminProduct, OrderEditChange, OrderEditLine, OrderEditRequestLine } from "@/types";
import { firstSelections, MAX_QTY, priceIn, selectionProblem, type RoundRow } from "./orderLines";

type Item = AdminOrderDetail["items"][number];
/** Засварын нэг мөр. `item` — захиалгад байсан нь, хоосон бол шинээр нэмсэн. `row` — солиход, нэмэхэд сонгосон бараа. */
export type EditDraft = { key: string; item: Item | null; row: RoundRow | null; selections: Record<string, string>; qty: number };

const same = (a: Record<string, string>, b: Record<string, string>) => {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
};
const own = (item: Item) => item.selections ?? {};

export const draftsOf = (items: Item[]): EditDraft[] => items.filter((item) => !item.cancelled).map((item) => ({ key: item.id, item, row: null, selections: { ...own(item) }, qty: item.qty }));
export const newDraft = (row: RoundRow): EditDraft => ({ key: crypto.randomUUID(), item: null, row, selections: firstSelections(row), qty: 1 });
/** Өөр бараагаар солино. Захиалсан бараагаа буцааж сонговол солигдоогүйд тооцно. */
export const swapped = (draft: EditDraft, row: RoundRow): EditDraft =>
  draft.item && row.round.id === draft.item.roundId ? { ...draft, row: null, selections: { ...own(draft.item) } } : { ...draft, row, selections: firstSelections(row) };

/** Мөрийн одоогийн бараа, гаргалт. Барааг нь уншаагүй, эсвэл устсан бол `null`. */
export function goodsOf(draft: EditDraft, products: Record<string, AdminProduct | null>): RoundRow | null {
  if (draft.row || !draft.item) return draft.row;
  const { item } = draft, product = products[item.productId], round = product?.rounds.find((one) => one.id === item.roundId);
  return product && round ? { product, round } : null;
}

const otherGoods = (draft: EditDraft) => draft.row !== null || !draft.item || !same(draft.selections, own(draft.item));
export const isEdited = (draft: EditDraft) => otherGoods(draft) || draft.qty !== draft.item!.qty;
export const maxQty = (draft: EditDraft) => Math.max(MAX_QTY, draft.item?.qty ?? 0);

/** Захиалсан үнээ хадгалах нь: хөндөөгүй, багасгасан ширхэг. Бусад нь одоогийн үнээр: үнийг нь уншаагүй бол `null`. Сервер эцэслэж бодно. */
export function draftTotal(draft: EditDraft, goods: RoundRow | null): number | null {
  const { item, qty } = draft, kept = item && !otherGoods(draft) ? Math.min(qty, item.qty) : 0;
  if (qty > kept && !goods) return null;
  return (item?.unitPrice ?? 0) * kept + (goods ? priceIn(goods, draft.selections) : 0) * (qty - kept);
}

/** Мөрийн буруу. Тоо багасгахад сонголт шалгахгүй. */
export function draftProblem(draft: EditDraft, goods: RoundRow | null): string | null {
  if (!isEdited(draft) || (!otherGoods(draft) && draft.qty < draft.item!.qty)) return null;
  if (!goods) return "Энэ барааны мэдээлэл олдсонгүй. Тоог нь багасгах, эсвэл өөр бараагаар солино.";
  return selectionProblem(goods.product, draft.selections) ?? (priceIn(goods, draft.selections) <= 0 ? "Энэ сонголтод үнэ тохируулаагүй байна." : null);
}

export const requestLines = (drafts: EditDraft[]): OrderEditRequestLine[] => drafts.filter(isEdited).map((draft) => ({
  ...(draft.item && { itemId: draft.item.id }),
  ...(otherGoods(draft) && { productId: draft.row?.round.id ?? draft.item!.roundId, selections: draft.selections }),
  qty: draft.qty,
}));

const picks = (line: OrderEditLine) => Object.values(line.selections).filter(Boolean).join(", ");
/** «Гутал, Хар, 41, 2 ширхэг». */
export const lineText = (line: OrderEditLine) => [line.name, picks(line), `${line.qty} ширхэг`].filter(Boolean).join(", ");

/** Түүхийн нэг мөр: юуг юу болгосон. */
export function changeText({ from, to }: OrderEditChange): string {
  const [first, extra] = to;
  if (!from) return `Нэмсэн: ${lineText(first!)}`;
  const label = [from.name, picks(from)].filter(Boolean).join(", ");
  if (extra) return `${label}: ${from.qty} → ${first!.qty + extra.qty} ширхэг (нэмсэн ${extra.qty} нь ${money(extra.unitPrice)}-өөр)`;
  if (from.name === first!.name && same(from.selections, first!.selections)) return `${label}: ${from.qty} → ${first!.qty} ширхэг`;
  return `${lineText(from)} → ${lineText(first!)}`;
}
