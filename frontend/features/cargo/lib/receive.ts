import { parseNonnegativeMoneyInput } from "@/lib/moneyInput";
import { skuKeyOf } from "@/lib/options";
import type { ReceiveLine, TransitGood } from "@/types";

/** «Ирсэн болгох»-ын маягт. React-гүй, тестлэгдэнэ. */
export type LineDraft = { qty?: number; fee?: string };
/** `partial` — «Дутуу ирсэн» дарсан: сонголт бүрээр тоо, үнэ. `fee` — барааны бүх сонголтод. */
export type GoodDraft = { partial: boolean; fee?: string; lines: Readonly<Record<string, LineDraft>> };
export type ReceiveDraft = Readonly<Record<string, GoodDraft>>;
export const NO_DRAFT: GoodDraft = { partial: false, lines: {} };

type Variant = TransitGood["variants"][number];
export const lineKey = (variant: Pick<Variant, "selections">): string => skuKeyOf(variant.selections);
export const feeKey = (roundId: string, key?: string): string => (key === undefined ? roundId : `${roundId}\0${key}`);
const waitingOf = (good: TransitGood) => good.variants.filter((variant) => variant.waiting > 0);
const text = (fee: number | null) => (fee === null ? "" : String(fee));

/** Анхдагч нь ирээгүй бүх ширхэг. Энэ хооронд өөр хүн бүртгэсэн бол үлдсэнээс хэтрэхгүй. */
export const qtyOf = (draft: GoodDraft, variant: Variant): number => (draft.partial ? Math.min(variant.waiting, draft.lines[lineKey(variant)]?.qty ?? variant.waiting) : variant.waiting);
/** Бичсэн үнэ, эсвэл сүүлийн үнэ. */
export const feeOf = (draft: GoodDraft, variant: Variant): string => draft.lines[lineKey(variant)]?.fee ?? draft.fee ?? text(variant.cargoFee);
/** Сонголт бүр өөр үнэтэй бол мөр бүрээр харуулна: нэг талбарт аль нэгийг нь нууж бичихгүй. */
export const byVariant = (draft: GoodDraft, good: TransitGood): boolean => draft.partial || new Set(waitingOf(good).map((variant) => feeOf(draft, variant))).size > 1;
export const goodFee = (draft: GoodDraft, good: TransitGood): string => (waitingOf(good)[0] ? feeOf(draft, waitingOf(good)[0]!) : "");

/** Барааны нэг үнийг бүх сонголтод нь. */
export const withFee = (draft: GoodDraft, fee: string): GoodDraft => ({ ...draft, fee, lines: Object.fromEntries(Object.entries(draft.lines).map(([key, line]) => [key, { ...line, fee: undefined }])) });
export const withLine = (draft: GoodDraft, key: string, line: LineDraft): GoodDraft => ({ ...draft, lines: { ...draft.lines, [key]: { ...draft.lines[key], ...line } } });

export type ReceivePlan = {
  lines: ReceiveLine[]; goods: number; pieces: number;
  /** Нийт карго. Дутуу бичсэн талбартай бол `null`. */
  cargo: number | null;
  /** Хоосон, буруу бичсэн талбарууд (`feeKey`). */
  bad: string[];
  /** 0₮ бичсэн бараа, нэрээр. */
  free: string[];
};
/** Сервер рүү явах мөрүүд. Дутуу ирсэн барааны 0 ширхэгтэй сонголт орохгүй. */
export function receivePlan(goods: readonly TransitGood[], draft: ReceiveDraft): ReceivePlan {
  const lines: ReceiveLine[] = [], bad: string[] = [], free = new Set<string>();
  let cargo = 0, count = 0;
  for (const good of goods) {
    const own = draft[good.roundId] ?? NO_DRAFT, rows = byVariant(own, good), before = lines.length;
    for (const variant of waitingOf(good)) {
      const add = qtyOf(own, variant), raw = feeOf(own, variant).trim();
      if (add <= 0) continue;
      const fee = raw === "" ? null : parseNonnegativeMoneyInput(raw);
      if (fee === null) bad.push(feeKey(good.roundId, rows ? lineKey(variant) : undefined));
      else {
        cargo += fee * add;
        if (fee === 0) free.add(good.name);
      }
      lines.push({ roundId: good.roundId, selections: variant.selections, seen: variant.arrived, add, cargoFee: fee });
    }
    if (lines.length > before) count += 1;
  }
  return { lines, goods: count, pieces: lines.reduce((sum, line) => sum + line.add, 0), cargo: bad.length > 0 ? null : cargo, bad: [...new Set(bad)], free: [...free] };
}
