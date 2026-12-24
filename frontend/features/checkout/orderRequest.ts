import { ApiError } from "@/lib/api";
import type { CartLine } from "@/lib/cart";
import type { CartQuote } from "@/lib/cartParse";

/** `POST /orders`-ийн хүсэлт, алдааг нь ойлгох дүрэм. Дүрмийн серверийн тал: backend/src/routes/public/orders.ts. */

type Details = { code?: string; items?: CartQuote[]; option?: unknown; orderCode?: string; splitCodes?: string[] };
const detailsOf = (error: unknown): Details => (error instanceof ApiError && error.details && typeof error.details === "object" ? error.details as Details : {});

export const orderItems = (lines: CartLine[]) => lines.map((line) => ({
  productId: line.productId,
  qty: line.qty,
  selections: line.selections ?? undefined,
  size: line.size ?? undefined,
  color: line.color ?? undefined,
  expectedPrice: line.price,
}));

/** 409 PRICE_CHANGED — үнэ нь зөрсөн мөрүүд. Бусад алдаанд хоосон. */
export const changedPricesOf = (error: unknown): CartQuote[] => {
  const { code, items } = detailsOf(error);
  return code === "PRICE_CHANGED" ? (items ?? []) : [];
};

/**
 * 409 IDEMPOTENCY_KEY_REUSED — хариу нь тасарсан хүсэлт захиалга үүсгэчихсэн, тэр хооронд сагс, хэлбэр нь өөрчлөгдсөн.
 * Аль захиалга болохыг сервер хэлнэ.
 */
export function lostOrderOf(error: unknown): { code: string; also: string[] } | null {
  const { code, orderCode, splitCodes } = detailsOf(error);
  return code === "IDEMPOTENCY_KEY_REUSED" && orderCode ? { code: orderCode, also: splitCodes ?? [] } : null;
}

/** 409 HELD_BY_OWN_ORDER — дууссан бэлэн бараа нь өөрийнх нь энэ төлөөгүй захиалгад нөөцлөгдсөн. */
export function ownHoldOf(error: unknown): string | null {
  const { code, orderCode } = detailsOf(error);
  return code === "HELD_BY_OWN_ORDER" && orderCode ? orderCode : null;
}

export function missingOptionOf(error: unknown): string | null {
  const { option } = detailsOf(error);
  return typeof option === "string" && option.trim() ? `${option} дутуу байна.` : null;
}

/** Сагсанд байгаа тоо нь үлдэгдлээс их. `stock` = 0 бол үлдэгдэл нь мэдэгдээгүй. */
export const overStock = (line: Pick<CartLine, "type" | "stock" | "qty">): boolean =>
  line.type === "ready" && line.stock > 0 && line.qty > line.stock;
