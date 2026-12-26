import type { AdminBatchDetail, BatchArrivalVariant, BatchProduct } from "@/types";
import { parseWholeQuantity } from "@/lib/adminWorkflow";

export type Draft = Readonly<Record<string, string>>;
export const draftKey = (product: BatchProduct, variant: BatchArrivalVariant) => `${product.roundId}\0${variant.key}`;
export const variantName = (variant: Pick<BatchArrivalVariant, "label">) => variant.label || "Үндсэн";

type Line = { roundId: string; selections: Record<string, string> };
const cells = (batch: Pick<AdminBatchDetail, "products">) => batch.products.flatMap((product) => (product.variants ?? []).map((variant) => ({ product, variant, key: draftKey(product, variant) })));

/** Бичсэн бүх нүд бүхэл тоо мөн эсэх. Бутархай, үсгийг 0 гэж чимээгүй хаяхгүй. */
export const draftValid = (draft: Draft) => Object.values(draft).every((raw) => raw.trim() === "" || parseWholeQuantity(raw) !== null);

/** Энэ удаа нэмж ирсэн тоо. */
export function addedLines(batch: Pick<AdminBatchDetail, "products">, draft: Draft): (Line & { addQty: number })[] {
  return cells(batch).map(({ product, variant, key }) => ({ roundId: product.roundId, selections: variant.selections, addQty: parseWholeQuantity(draft[key] || "0") ?? 0 })).filter((line) => line.addQty > 0);
}

/** Нийт ирсэн тоог засах: зөвхөн өөрчлөгдсөн мөр. `less` — ямар нэг мөр багассан, шалтгаан заавал. */
export function correctedLines(batch: Pick<AdminBatchDetail, "products">, draft: Draft): { lines: (Line & { arrivedQty: number })[]; seen: (Line & { arrivedQty: number })[]; less: boolean } {
  const changed = cells(batch).filter(({ key }) => (draft[key] ?? "").trim() !== "").map(({ product, variant, key }) => ({ variant, line: { roundId: product.roundId, selections: variant.selections, arrivedQty: parseWholeQuantity(draft[key]!) ?? 0 } })).filter(({ variant, line }) => line.arrivedQty !== variant.arrivedQty);
  return { lines: changed.map(({ line }) => line), seen: changed.map(({ variant, line }) => ({ ...line, arrivedQty: variant.arrivedQty })), less: changed.some(({ variant, line }) => line.arrivedQty < variant.arrivedQty) };
}

/** Дутуу бүгд ирсэн гэж бөглөнө. */
export const fullDraft = (batch: Pick<AdminBatchDetail, "products">): Draft => Object.fromEntries(cells(batch).filter(({ variant }) => variant.remainingQty > 0).map(({ variant, key }) => [key, String(variant.remainingQty)]));
