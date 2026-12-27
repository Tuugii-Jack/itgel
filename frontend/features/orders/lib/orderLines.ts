import { comboOf, optionCombinations, priceForSelections } from "@/lib/options";
import type { AdminProduct, AdminRound } from "@/types";

/** Захиалгад орох бараа: загвар, аль гаргалтаас нь. */
export type RoundRow = { product: AdminProduct; round: AdminRound };
export const MAX_LINES = 30;
export const MAX_QTY = 50;

/** Захиалж болох тоо: бусдын захиалгад нөөцөлсөн нь ороогүй. */
export const freeOf = (round: { stock?: number; available?: number }) => round.available ?? round.stock;
export const priceIn = (row: RoundRow, selections: Record<string, string>) => priceForSelections(row.round.sellPrice, row.round.optionPrices, selections);

/** Шинээр нэмсэн барааны эхний сонголт: үлдэгдэлтэй, «Байхгүй» биш нь. */
export function firstSelections({ product, round }: RoundRow): Record<string, string> {
  const real = (picked: Record<string, string>) => !comboOf(product, picked)?.unavailable;
  const found = round.skuStocks?.find((sku) => sku.stock > 0 && real(sku.selections))?.selections
    ?? (product.combos?.some((combo) => combo.unavailable) ? optionCombinations(product.options).find(real) : undefined)
    ?? Object.fromEntries(product.options.map((option) => [option.name, option.values[0] ?? ""]));
  return { ...found };
}

/** Сонголт дутуу, эсвэл ийм хослол байхгүй бол юуг нь засахыг хэлнэ. */
export function selectionProblem(product: AdminProduct, selections: Record<string, string>): string | null {
  const missing = product.options.find((option) => !selections[option.name]);
  if (missing) return `${missing.name} сонгоно уу.`;
  return comboOf(product, selections)?.unavailable ? "Ийм хослол байхгүй. Өөр сонголт авна уу." : null;
}
