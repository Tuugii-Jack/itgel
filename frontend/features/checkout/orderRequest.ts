import { ApiError } from "@/lib/api";
import type { CartLine } from "@/lib/cart";
import type { CartQuote } from "@/lib/cartParse";
import type { MyOrder } from "@/types";

/** `POST /orders`-ийн хүсэлт, алдааг нь ойлгох дүрэм. Дүрмийн серверийн тал: backend/src/routes/public/orders.ts. */

type Details = { code?: string; items?: CartQuote[]; option?: unknown };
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

/** Энэ түлхүүрээр өөр агуулгатай захиалга аль хэдийн үүссэн: хариу нь тасарсны дараа сагс, хэлбэр нь өөрчлөгдсөн. */
export const isKeyReused = (error: unknown): boolean =>
  error instanceof ApiError && error.status === 409 && detailsOf(error).code === "IDEMPOTENCY_KEY_REUSED";

export function missingOptionOf(error: unknown): string | null {
  const { option } = detailsOf(error);
  return typeof option === "string" && option.trim() ? `${option} дутуу байна.` : null;
}

const cartFingerprint = (lines: CartLine[]) => lines
  .map((line) => `${line.productId}:${line.qty}:${JSON.stringify(line.selections ?? {})}`)
  .sort()
  .join("|");

const orderFingerprint = (order: MyOrder) => (order.items ?? [])
  .filter((item) => !item.cancelled)
  .map((item) => `${item.roundId ?? item.productId}:${item.qty}:${JSON.stringify(item.selections ?? {})}`)
  .sort()
  .join("|");

/** Энэ сагснаас үүссэн, төлөөгүй захиалга. */
export const unpaidOrderOf = (orders: MyOrder[], lines: CartLine[]): MyOrder | undefined => {
  const wanted = cartFingerprint(lines);
  return orders.find((order) => order.status === "NEW" && order.paidAmount - (order.refundedAmount ?? 0) <= 0 && orderFingerprint(order) === wanted);
};

/** Сагсанд байгаа тоо нь үлдэгдлээс их. `stock` = 0 бол үлдэгдэл нь мэдэгдээгүй. */
export const overStock = (line: Pick<CartLine, "type" | "stock" | "qty">): boolean =>
  line.type === "ready" && line.stock > 0 && line.qty > line.stock;
