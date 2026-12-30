import { parseWholeQuantity } from "@/lib/adminWorkflow";
import { parseMoneyInput } from "@/lib/moneyInput";
import { optionCombinations, priceForSelections, skuKeyOf, skuStockSum } from "@/lib/options";
import type { OptionPrice, ProductCombo, ProductOption, SkuStock } from "@/types";

/** Гаргалтын маягтын үнэ, үлдэгдэл: дэлгэц дээр бичсэнээс сервер рүү явах хэлбэр. React-гүй, тестлэгдэнэ. */

const amount = (raw: string): number => parseMoneyInput(raw) ?? 0;

/** Сервер нэг гаргалтад 400 хослол хүлээж авна. */
export const MAX_OPTION_COMBOS = 400;

/** `off` — барааны маягтад «Байхгүй» гэж тэмдэглэсэн хослол: бөглөх шаардлагагүй. */
export type PriceRow = { key: string; selections: Record<string, string>; sell: string; off?: true };
export type StockRow = { key: string; selections: Record<string, string>; stock: string; off?: true };

/** Үнэ юунаас хамаарах вэ: "" бүгд нэг үнэтэй, сонголтын нэр (жишээ нь «Урт»), эсвэл хослол бүр. */
export const EVERY_COMBO = "*";

export type RoundDraft = { sell: string; priceBy: string; prices: PriceRow[]; skus: StockRow[]; stock: string };

export function seedPriceRows(options: ProductOption[] | undefined, existing: OptionPrice[] | undefined, sell: string): PriceRow[] {
  const base = Number(sell) || 0;
  return optionCombinations(options).map((selections) => {
    const resolved = priceForSelections(base, existing, selections);
    return { key: skuKeyOf(selections), selections, sell: resolved > 0 ? String(resolved) : sell };
  });
}

/** `copyStock` биш бол хуучин гаргалтын тоог хуулахгүй: шинэ ачааны тоог гараар бичнэ. */
export function seedSkuStockDrafts(options: ProductOption[] | undefined, existing: SkuStock[] | undefined, copyStock = false): StockRow[] {
  const byKey = new Map((existing ?? []).map((row) => [skuKeyOf(row.selections), row]));
  return optionCombinations(options).map((selections) => {
    const key = skuKeyOf(selections);
    const prev = byKey.get(key);
    return { key, selections, stock: copyStock && prev ? String(prev.stock) : "" };
  });
}

/** Өмнөх үнүүдээс: бүгд ижил бол "", ганц сонголтоос хамаарсан бол түүний нэр, эс бөгөөс хослол бүр. */
export function priceByOf(options: ProductOption[] | undefined, all: PriceRow[], sell: string): string {
  const rows = all.filter((row) => !row.off);
  if (rows.every((row) => row.sell === sell || !row.sell.trim())) return "";
  const single = (options ?? []).find((option) => option.values.every((value) => new Set(rows.filter((row) => row.selections[option.name] === value).map((row) => row.sell)).size <= 1));
  return single?.name ?? EVERY_COMBO;
}

/**
 * `combos` — барааны маягтын хослолууд. `fill` — шинэ гаргалт: тэндхийн үнэ өмнөх гаргалтынхаас түрүүлж бөглөгдөнө. Нээлттэй
 * гаргалтыг засахад үнийг нь хөндөхгүй, зөвхөн «Байхгүй»-г тэмдэглэнэ.
 */
export function seedDraft(options: ProductOption[] | undefined, from: { sellPrice?: number; stock?: number; optionPrices?: OptionPrice[]; skuStocks?: SkuStock[] } | null | undefined, copyStock: boolean, combos: ProductCombo[] = [], fill = false): RoundDraft {
  const own = new Map(combos.map((combo) => [skuKeyOf(combo.selections), combo]));
  const off = (key: string) => (own.get(key)?.unavailable ? { off: true as const } : {});
  const last = from?.sellPrice == null ? "" : String(from.sellPrice);
  const seeded = seedPriceRows(options, from?.optionPrices, last).map((row) => ({ ...row, ...off(row.key), ...(fill && own.get(row.key)?.price && { sell: String(own.get(row.key)!.price) }) }));
  // Бүх хослол барааны маягтад нэг үнэтэй бол тэр нь үндсэн үнэ.
  const shown = seeded.filter((row) => !row.off), whole = fill && shown.length > 0 && shown.every((row) => own.get(row.key)?.price && row.sell === shown[0]!.sell);
  const sell = whole ? shown[0]!.sell : last;
  return { sell, prices: seeded, priceBy: priceByOf(options, seeded, sell), skus: seedSkuStockDrafts(options, from?.skuStocks, copyStock).map((row) => ({ ...row, ...off(row.key) })), stock: copyStock ? String(from?.stock ?? 0) : "0" };
}

/** Үндсэн үнэгүй байхад үнэ нь хоосон хослол: тэгвэл хамгийн хямд үнээр зарагдана. Байхгүй бол null. */
export function unpriced(draft: RoundDraft, hasOptions: boolean): string | null {
  if (!hasOptions || amount(draft.sell) > 0) return null;
  const rows = effectivePrices(draft), row = rows.some((entry) => amount(entry.sell) > 0) ? rows.find((entry) => !entry.off && !entry.sell.trim()) : undefined;
  return row ? `«${Object.values(row.selections).join(", ")}» үнэгүй байна. Үнийг нь эсвэл дээр зарах үнээ бичнэ үү.` : null;
}

/** «Бүгд нэг үнэтэй» үед сонголтын мөр бүр үндсэн үнээ дагана: далд үлдсэн хуучин үнээр зарагдахгүй. */
export const effectivePrices = ({ sell, priceBy, prices }: RoundDraft): PriceRow[] => (priceBy ? prices : prices.map((row) => (row.sell.trim() ? { ...row, sell } : row)));

/** Сонголтоор өөр үнэтэй болгоход хоосон нүд үндсэн үнээр эхэлнэ. */
export const splitPrices = (draft: RoundDraft, priceBy: string): RoundDraft => ({ ...draft, priceBy, prices: priceBy ? draft.prices.map((row) => (row.sell.trim() ? row : { ...row, sell: draft.sell })) : draft.prices });

/** Гаргасны дараа сонголт нэмэгдсэн бараа нийт тоогоор зарагддаг: хослол бүрийн хоосон нүдээр хадгалбал үлдэгдэл 0 болно. */
export const countedBySku = (options: ProductOption[], round: { stock: number; skuStocks?: SkuStock[] } | null): boolean => options.length > 0 && (!round || Boolean(round.skuStocks?.length) || round.stock === 0);

/** Харагдаж байгаа талбаруудыг л шалгана. `bySku` — үлдэгдлийг хослол бүрээр тоолдог. */
export function draftProblem(draft: RoundDraft, ready: boolean, hasOptions: boolean, bySku = hasOptions): string | null {
  const badPrice = (raw: string) => Boolean(raw.trim()) && parseMoneyInput(raw) === null;
  const badStock = (raw: string) => parseWholeQuantity(raw || "0") === null;
  if (badPrice(draft.sell) || (hasOptions && draft.priceBy && draft.prices.some((row) => badPrice(row.sell)))) return "Үнийг бүхэл тоогоор зөв оруулна уу.";
  if (ready && (bySku ? draft.skus.some((row) => badStock(row.stock)) : badStock(draft.stock))) return "Үлдэгдлийг бүхэл тоогоор зөв оруулна уу.";
  if (draft.prices.length > MAX_OPTION_COMBOS) return `Хослол хэт олон (${draft.prices.length}). Дээд тал нь ${MAX_OPTION_COMBOS}: барааныхаа сонголтыг цөөлнө үү.`;
  return null;
}

/** Сервер рүү явах үнэ, үлдэгдэл. */
export function roundAmounts(draft: RoundDraft, ready: boolean, hasOptions: boolean, bySku = hasOptions) {
  const base = amount(draft.sell);
  const rows = hasOptions ? effectivePrices(draft).map((row) => ({ ...row, sellPrice: amount(row.sell) })) : [];
  // Үндсэн үнэгүй, үнэ нь бичигдээгүй «Байхгүй» хослол: дараа нь буцаж байдаг болбол хамгийн хямд үнээр зарагдахгүй.
  const top = base > 0 ? 0 : Math.max(0, ...rows.map((row) => row.sellPrice));
  const optionPrices = rows.map((row) => ({ selections: row.selections, sellPrice: row.sellPrice || (row.off ? top : 0), costPrice: 0 })).filter((row) => row.sellPrice > 0);
  const skuStocks = ready && bySku ? draft.skus.map((row) => ({ selections: row.selections, stock: Number(row.stock) || 0 })) : [];
  return {
    costPrice: 0,
    sellPrice: base > 0 ? base : optionPrices.length ? Math.min(...optionPrices.map((row) => row.sellPrice)) : 0,
    stock: !ready ? 0 : bySku ? skuStockSum(skuStocks) ?? 0 : Number(draft.stock) || 0,
    optionPrices,
    skuStocks,
  };
}

export type SeenStock = { stock: number; skuStocks: SkuStock[] };
export const seenStock = (round: { stock: number; skuStocks?: SkuStock[] }): SeenStock => ({ stock: round.stock, skuStocks: (round.skuStocks ?? []).map(({ selections, stock }) => ({ selections, stock })) });

/** 409 `STOCK_CHANGED`: энэ хооронд зарагдсан. Хөндөөгүй нүд шинэ тоогоо авна, гараар бичсэн нь хэвээр. */
export function rebaseStock(draft: RoundDraft, seen: SeenStock, now: SeenStock): RoundDraft {
  const was = new Map(seen.skuStocks.map((row) => [skuKeyOf(row.selections), row.stock])), current = new Map(now.skuStocks.map((row) => [skuKeyOf(row.selections), row.stock]));
  return {
    ...draft,
    stock: draft.stock === String(seen.stock) ? String(now.stock) : draft.stock,
    skus: draft.skus.map((row) => (current.has(row.key) && row.stock === String(was.get(row.key)) ? { ...row, stock: String(current.get(row.key)) } : row)),
  };
}

/**
 * 409-ийн дараа «харсан» гэж үзэх үлдэгдэл. Маягтад байхгүй, өөр ажилтны нэмсэн сонголт (`unknown`) үүнд орохгүй: орвол дахин
 * хадгалахад сервер түүнийг мэдсээр байж хассан гэж ойлгоод үлдэгдэлтэй нь устгана.
 */
export function seenAfter(seen: SeenStock, now: SeenStock, draft: RoundDraft): { seen: SeenStock; unknown: string[] } {
  const known = new Set([...draft.skus.map((row) => row.key), ...seen.skuStocks.map((row) => skuKeyOf(row.selections))]);
  const has = (row: SkuStock) => known.has(skuKeyOf(row.selections));
  return { seen: seenStock({ stock: now.stock, skuStocks: now.skuStocks.filter(has) }), unknown: now.skuStocks.filter((row) => row.stock > 0 && !has(row)).map((row) => Object.values(row.selections).join(", ")) };
}
export const unknownOptions = (names: string[]): string => `Өөр ажилтан ${names.map((name) => `«${name}»`).join(", ")} сонголт нэмсэн байна. Энэ маягтыг хаагаад дахин нээж засна уу.`;

/** Барааны сонголт өөрчлөгдөхөд ижил хослолд бичсэн тоо хэвээр, шинэ хослол хоосон эхэлнэ. */
export function reseedStock(options: ProductOption[], rows: StockRow[], saved?: SkuStock[]): StockRow[] {
  const typed = new Map(rows.map((row) => [row.key, row.stock]));
  return seedSkuStockDrafts(options, saved, true).map((row) => ({ ...row, stock: typed.get(row.key) ?? row.stock }));
}

/** Дэлгүүрт харагдах үнэ: backend/src/services/serialize.ts `publicProduct`-тай ижил. Байхгүй хослолын үнэ орохгүй. */
export function shownPrice({ sellPrice, optionPrices, startAt }: Pick<ReturnType<typeof roundAmounts>, "sellPrice" | "optionPrices"> & { startAt?: string | null }, draft?: RoundDraft): { price: number; priceMax: number; startAt?: string | null } {
  const off = new Set(draft?.prices.filter((row) => row.off).map((row) => row.key)), shown = optionPrices.filter((row) => !off.has(skuKeyOf(row.selections)));
  const all = shown.length ? shown.map((row) => row.sellPrice) : [sellPrice];
  return { price: Math.min(...all), priceMax: Math.max(...all), ...(startAt && { startAt }) };
}

/** «3 урт, 2 өнгө», «Сонголтгүй». */
export const optionCounts = (options: ProductOption[] | undefined): string => (options ?? []).map((option) => `${option.values.length} ${option.name.toLocaleLowerCase("mn")}`).join(", ") || "Сонголтгүй";

type RoundBody = ReturnType<typeof roundAmounts> & { startAt?: string | null; showBeforeStart?: boolean } & { closeAt: string | null; status: string; note: string | null; batchId?: string | null };
/** Хамт утгатай талбарууд: нэг нь өөрчлөгдвөл хоёулаа явна. */
const TOGETHER: (keyof RoundBody)[][] = [["sellPrice", "optionPrices"], ["stock", "skuStocks"]];

/**
 * Гаргалт засахад зөвхөн өөрчилсөн талбар явна: маягт нээлттэй байхад өөр ажилтны сольсон үнэ, төлөв, багцыг хуучнаар нь
 * дарахгүй. Бэлэн барааны үлдэгдэл үргэлж явна: сервер түүнийг `seen`-тэй тулгаж, зарагдсан тоог хэвээр үлдээнэ.
 * `sent` — энэ маягтаас өмнө нь илгээсэн талбарууд: хариу нь тасарсан ч хадгалагдсан байж болох тул буцаасан утга нь ч явна.
 */
export function changedOf<T extends RoundBody>(opened: T, body: Omit<T, "batchId"> & { batchId?: string | null }, ready: boolean, sent: ReadonlySet<string> = new Set()): Partial<T> {
  const same = (key: keyof RoundBody) => JSON.stringify(opened[key]) === JSON.stringify((body as RoundBody)[key]);
  const keys = new Set((Object.keys(body) as (keyof RoundBody)[]).filter((key) => key !== "costPrice" && (!same(key) || sent.has(key))));
  for (const group of TOGETHER) if (group.some((key) => keys.has(key))) for (const key of group) keys.add(key);
  if (ready) keys.add("stock").add("skuStocks");
  return Object.fromEntries([...keys].map((key) => [key, (body as RoundBody)[key]])) as Partial<T>;
}
