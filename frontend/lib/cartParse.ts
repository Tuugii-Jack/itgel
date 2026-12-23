import type { InventoryOwnerKind } from "@/types";

export interface CartLine {
  productId: string;
  name: string;
  price: number;
  image: string | null;
  type: "order" | "ready";
  selections: Record<string, string>;
  size: string | null;
  color: string | null;
  qty: number;
  arriveFrom: string;
  arriveTo: string;
  stock: number;
  ownerKind?: InventoryOwnerKind;
  /** Сагс нээгдсэний дараа үнэ өөрчлөгдсөн бол өмнө харагдаж байсан үнэ. Хуудас дахин ачаалахад мартана. */
  priceWas?: number;
  /** Сервер энэ барааг одоо захиалах боломжгүй гэсэн. Хуудас дахин ачаалахад дахин асууна. */
  unavailable?: boolean;
}

/** Сагсны мөрийн одоогийн үнэ — `/cart/quote`, эсвэл 409 PRICE_CHANGED. */
export interface CartQuote {
  productId: string;
  selections: Record<string, string>;
  price: number | null;
  available?: boolean;
  stock?: number | null;
}

export const CART_STORAGE_KEY = "itgel.cart.v2";
export const CART_LEGACY_KEY = "itgel.cart.v1";

const sameSelections = (a: Record<string, string>, b: Record<string, string>) =>
  JSON.stringify(a) === JSON.stringify(b);

export const sameCartLine = (a: CartLine, b: CartLine) =>
  a.productId === b.productId && sameSelections(a.selections ?? {}, b.selections ?? {});

export function normalizeCartLine(
  raw: Partial<CartLine> & { productId?: string },
): CartLine | null {
  if (!raw.productId || !raw.name || typeof raw.price !== "number") return null;
  const selections =
    raw.selections && typeof raw.selections === "object"
      ? raw.selections
      : {
          ...(raw.size ? { Хэмжээ: raw.size } : {}),
          ...(raw.color ? { Өнгө: raw.color } : {}),
        };
  return {
    productId: raw.productId,
    name: raw.name,
    price: raw.price,
    image: raw.image ?? null,
    type: raw.type === "ready" ? "ready" : "order",
    selections,
    size: raw.size ?? selections["Хэмжээ"] ?? null,
    color: raw.color ?? selections["Өнгө"] ?? null,
    qty: Math.max(1, raw.qty ?? 1),
    arriveFrom: raw.arriveFrom ?? "",
    arriveTo: raw.arriveTo ?? "",
    stock: raw.stock ?? 0,
    ownerKind: raw.ownerKind === "LEASING" ? "LEASING" : "SHOP",
  };
}

export function parseCartJson(raw: string | null): CartLine[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((row) => normalizeCartLine(row as Partial<CartLine> & { productId?: string }))
      .filter((row): row is CartLine => row !== null);
  } catch {
    return [];
  }
}

export function mergeCartLine(prev: CartLine[], line: CartLine): CartLine[] {
  const index = prev.findIndex((row) => sameCartLine(row, line));
  if (index === -1) return [...prev, line];
  const next = [...prev];
  const merged = { ...next[index]!, qty: next[index]!.qty + line.qty };
  if (merged.type === "ready" && merged.stock > 0) {
    merged.qty = Math.min(merged.qty, merged.stock);
  }
  next[index] = merged;
  return next;
}

const quoteKey = (row: { productId: string; selections?: Record<string, string> }) =>
  JSON.stringify([row.productId, Object.entries(row.selections ?? {}).sort(([a], [b]) => (a < b ? -1 : 1))]);

/** Нэг бараа, нэг сонголт эсэх. Захиалгын мөрд `roundId`, сагсанд `productId` нь тойргийн дугаар. */
export const sameGoods = (line: CartLine, item: OrderedGoods): boolean =>
  quoteKey(line) === quoteKey({ productId: item.roundId, selections: item.selections });

export type OrderedGoods = { roundId: string; qty: number; selections: Record<string, string>; cancelled?: boolean };

/** Төлөгдсөн захиалгад орсон мөр, тоог л хасна. Захиалсны дараа нэмсэн бараа, тоо үлдэнэ. */
export function subtractOrdered(lines: CartLine[], items: OrderedGoods[]): CartLine[] {
  return lines.flatMap((line) => {
    const ordered = items.filter((item) => !item.cancelled && sameGoods(line, item)).reduce((sum, item) => sum + item.qty, 0);
    if (ordered === 0) return [line];
    return line.qty > ordered ? [{ ...line, qty: line.qty - ordered }] : [];
  });
}

/** Серверийн үнэ, үлдэгдлийг сагсанд буулгана. Хариуд байхгүй мөр хэвээр үлдэнэ. */
export function applyCartQuotes(lines: CartLine[], quotes: CartQuote[]): CartLine[] {
  const byKey = new Map(quotes.map((quote) => [quoteKey(quote), quote]));
  return lines.map((line) => {
    const quote = byKey.get(quoteKey(line));
    if (!quote) return line;
    if (quote.available === false) return { ...line, unavailable: true };
    const next = { ...line, unavailable: false, stock: quote.stock ?? line.stock };
    if (quote.price === null || quote.price === line.price) return next;
    return { ...next, price: quote.price, priceWas: line.price };
  });
}
