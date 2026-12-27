import { CLOCK_SLACK_MS } from "@/features/catalog/createOnce";
import { productBody, type ProductDraft } from "@/features/catalog/productDraft";
import { roundAmounts, type RoundDraft } from "@/features/catalog/roundDraft";
import type { AdminProduct, ProductStatus } from "@/types";

/** Лизингийн бэлэн барааны маягт: сервер рүү явах хэлбэр (backend/src/routes/leasing/products.ts). React-гүй, тестлэгдэнэ. */

/** Дэлгүүрт байгаа: дууссан бараа ч «Дууссан» гэж харагдана. */
export const onSale = (status: ProductStatus): boolean => status === "ACTIVE" || status === "SOLD_OUT";

/** Барааны загвар. Хэмжээний хүснэгт энэ маягтад байхгүй тул илгээхгүй: сервер дээрх нь хэвээр. */
export function readyTemplate(draft: ProductDraft, images: string[], hadDescription = false, hadCombos = false) {
  const { name, description, categoryId, images: list, options, combos } = productBody(draft, images, hadDescription, hadCombos);
  return { name, description, categoryId, images: list, options, ...(combos && { combos }) };
}

export const stockBody = (draft: RoundDraft, bySku: boolean) => {
  const { stock, skuStocks } = roundAmounts(draft, true, bySku);
  return { stock, skuStocks };
};

/**
 * Зөвхөн өөрчилсөн талбар: өөр ажилтны энэ хооронд зассаныг хуучин утгаар дарахгүй. `sent` — энэ маягтаас өмнө нь илгээсэн
 * талбарууд: аль хэдийн хадгалагдсан байж болох тул буцаасан утга нь ч явна.
 */
export function changedOnly<T extends object>(before: T, now: T, sent: ReadonlySet<string> = new Set()): Partial<T> {
  return Object.fromEntries(Object.entries(now).filter(([key, value]) => sent.has(key) || JSON.stringify(value) !== JSON.stringify(before[key as keyof T]))) as Partial<T>;
}

export type ReadyBody = ReturnType<typeof readyTemplate> & { sellPrice: number; stock: number; status: ProductStatus; ownerAdminId?: string };
/** Хариу нь ирээгүй үүсгэлт: цаг, илгээсэн бие. */
export type LostCreate = { at: number; body: ReadyBody };

/** Хариугүй оролдлогоор үүссэн бараа. `known` — тэрнээс өмнө байсан бараа: ижил нэртэй хуучин барааг дарж бичихгүй. */
export const madeByLost = (rows: AdminProduct[], { at, body }: LostCreate, known: ReadonlySet<string>): AdminProduct | null =>
  rows.find((row) => !known.has(row.id) && row.name === body.name && row.categoryId === body.categoryId && row.rounds.some((round) => round.sellPrice === body.sellPrice) && Date.parse(row.createdAt) >= at - CLOCK_SLACK_MS) ?? null;
