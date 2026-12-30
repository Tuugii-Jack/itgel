import { request } from "@/lib/api/client";
import type { CartQuote } from "@/lib/cartParse";
import type { ArrivedGoods, CartOrder, CombinedQpay, CreatedOrder, CustomerGoods, CustomerGoodsPage, Fulfilment, PublicOrder, QpayInvoice, SavedCartLine } from "@/types";

/** Авах аргаа сонгосны дараах захиалга. `toPay` — бараагаа авахын тулд QPay-ээр төлөх дүн. */
export type ChosenOrder = Pick<PublicOrder, "code" | "fulfilment" | "canChooseFulfilment"> & { toPay: number; account: "SHOP" | "LEASING" };

export const shopOrdersApi = {
  /** Сагсны бүх мөрийн одоогийн үнэ, үлдэгдэл нэг хүсэлтээр. */
  quoteCart: (items: { productId: string; selections: Record<string, string> }[]) =>
    request<CartQuote[]>("/cart/quote", { method: "POST", body: { items }, onlyAsks: true }).then((r) => r.data),

  createOrder: (
    body: {
      name?: string;
      note?: string;
      leasing?: boolean;
      items: {
        productId: string;
        qty: number;
        selections?: Record<string, string>;
        size?: string;
        color?: string;
        /** Хэрэглэгчийн харж байгаа нэгж үнэ. Зөрвөл сервер захиалга үүсгэхгүй. */
        expectedPrice?: number;
      }[];
      /** Серверийн сагснаас орж байгаа мөрүүд: захиалга үүсэхтэй хамт сагснаас гарна. */
      cartLines?: { id: string; qty: number }[];
    },
    opts?: { idempotencyKey?: string },
  ) =>
    request<CreatedOrder>("/orders", {
      method: "POST",
      body,
      auth: "customer",
      headers: opts?.idempotencyKey
        ? { "Idempotency-Key": opts.idempotencyKey }
        : undefined,
    }).then((r) => r.data),

  /** Төлөөгүй захиалгууд, буцсан бараа. `key` — хариу нь хүрээгүй сүүлийн захиалах хүсэлт. */
  myCart: (key?: string) =>
    request<{ orders: CartOrder[]; lines: SavedCartLine[]; placed: Pick<CartOrder, "code" | "items">[] }>("/me/cart", { auth: "customer", ...(key && { headers: { "Idempotency-Key": key } }) }).then((r) => r.data),

  /** Төлөөгүй захиалгын нэг барааг хасах (0), тоог солих: захиалга цуцлагдаж, үлдсэн бараа сагсанд буцна. */
  changeCartOrder: (code: string, body: { itemId: string; qty: number }) =>
    request<{ changed: boolean; note: string | null }>(`/me/cart/${encodeURIComponent(code)}`, { method: "PATCH", body, auth: "customer" }).then((r) => r.data),

  /** Серверийн сагсны мөрийн тоо, 0 бол хасна. */
  setCartLine: (id: string, qty: number) =>
    request<{ changed: boolean }>(`/me/cart/lines/${encodeURIComponent(id)}`, { method: qty > 0 ? "PATCH" : "DELETE", auth: "customer", ...(qty > 0 && { body: { qty } }) }).then((r) => r.data),

  /** Мөнгө огт ороогүй захиалгыг сагснаас хасаж цуцална. */
  removeCartOrder: (code: string) => request<{ removed: true }>(`/me/cart/${encodeURIComponent(code)}`, { method: "DELETE", auth: "customer" }).then(() => undefined),

  /** «Миний захиалга»: бараа бүр нэг мөр. Тоо, хуудаслалт серверт. */
  myGoods: ({ state, page }: { state: string; page: number }) =>
    request<CustomerGoods[]>(`/me/goods?state=${state}&page=${page}&pageSize=20`, { auth: "customer" }) as unknown as Promise<CustomerGoodsPage>,

  order: (code: string) =>
    request<PublicOrder>(`/orders/${code}`, { auth: "customer" }).then(
      (r) => r.data,
    ),

  /** Төлөөгүй үед QPay ↔ лизинг солино. */
  setOrderPayMethod: (code: string, body: { leasing: boolean }) =>
    request<{
      isLeasing: boolean;
      leasingFee: number;
      dueAmount: number;
      subtotal: number;
    }>(`/orders/${code}/pay-method`, {
      method: "PATCH",
      auth: "customer",
      body,
    }).then((r) => r.data),

  /** QPay нэхэмжлэл үүсгэх — QR + deeplink. Лизингт `amount`-аар хувааж төлнө. */
  createQpayInvoice: (code: string, body?: { amount?: number; purpose?: "ORDER" | "CARGO" }) =>
    request<QpayInvoice>(`/orders/${code}/qpay/invoice`, {
      method: "POST",
      auth: "customer",
      body: body ?? {},
    }).then((r) => r.data),

  /** Callback-ийн дараа нэг удаа payment/check. */
  qpayVerify: (code: string) =>
    request<{ paid: boolean; paidAmount: number; invoiceId: string | null }>(
      `/orders/${code}/qpay/verify`,
      { method: "POST", auth: "customer" },
    ).then((r) => r.data),

  /** Хэд хэдэн захиалгын дэлгүүрийн дансны төлбөрт нэг QR. Дүнг сервер бодно. */
  combinedQpay: (codes: string[]) => request<CombinedQpay>("/me/qpay/invoice", { method: "POST", body: { codes }, auth: "customer" }).then((r) => r.data),
  /** `open` — энэ QR-аар төлж болсоор байгаа. */
  verifyCombinedQpay: (invoiceId: string) =>
    request<{ paid: boolean; paidAmount: number; open: boolean }>(`/me/qpay/${encodeURIComponent(invoiceId)}/verify`, { method: "POST", auth: "customer" }).then((r) => r.data),

  /** Ирсэн, аваагүй бараа: карго, хураамж, хадгалсан хаягтай. `code` — нэг захиалгынх. */
  arrivedGoods: (code?: string) => request<ArrivedGoods>(`/me/goods/arrived${code ? `?code=${encodeURIComponent(code)}` : ""}`, { auth: "customer" }).then((r) => r.data),

  /** Нэг эсвэл хэд хэдэн захиалгын барааг хамт. Бүгд хадгалагдана, эсвэл аль нь ч үгүй. */
  chooseGoods: (body: {
    type: Fulfilment;
    payMethod?: "QPAY" | "STORE";
    /** Өмнө сонгосон аргыг нь сольж байгаа мөрүүд. */
    changing?: string[];
    district?: string;
    khoroo?: string;
    address?: string;
    itemIds: string[];
  }) =>
    request<{ orders: ChosenOrder[] }>("/me/goods/fulfilment", { method: "POST", body, auth: "customer" }).then((r) => r.data.orders),
};
