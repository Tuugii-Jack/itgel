import { adminAuth, request } from "@/lib/api/client";
import type { AdminOrderDetail, Cashbox, HandoverCustomer, HandoverHistory, HandoverPayMethod } from "@/types";

export type CounterPay = {
  items: { itemId: string; qty: number; expectedHandedQty: number }[];
  method: HandoverPayMethod;
  /** Дэлгэц дээр харагдсан үлдэгдэл. Зөрвөл сервер хадгалахгүй. */
  dues: { orderId: string; amount: number }[];
  reference?: string;
};

export const adminHandoverApi = {
  handoverLookup: (code: string) =>
    request<
      AdminOrderDetail & {
        canHandOver: boolean;
        blockReason: string | null;
        pickableItemIds?: string[];
      }
    >("/admin/handover/lookup", { ...adminAuth, query: { code } }).then(
      (r) => r.data,
    ),

  /** `q` — нэр, утас, и-мэйл. `code` — уншуулсан QR: тэр захиалгын эзэн. `id` — жагсаалтаас сонгосон хүн. */
  handoverCustomer: (query: { q: string } | { code: string } | { id: string }) =>
    request<HandoverCustomer[]>("/admin/handover/customer", {
      ...adminAuth,
      query,
    }).then((r) => r.data),

  handoverHistory: (year: number, month: number) =>
    request<HandoverHistory>("/admin/handover/history", {
      ...adminAuth,
      query: { year, month },
    }).then((r) => r.data),

  /** Дэлгүүрт бүтэн үлдэгдлээ төлөөд барааг авна. `key` — нэг асуулт: дахин илгээхэд давхар бүртгэхгүй. */
  handoverPay: ({ key, ...body }: CounterPay & { key: string }) =>
    request<{ itemCount: number; pieceCount: number; payments: number }>("/admin/handover/pay", { ...adminAuth, method: "POST", body, headers: { "Idempotency-Key": key } }).then((r) => r.data),

  cashbox: () => request<Cashbox>("/admin/handover/cashbox", adminAuth).then((r) => r.data),

  handoverPartial: (body: {
    items: { itemId: string; qty: number; expectedHandedQty: number }[];
    collectedAmount?: number;
    method?: HandoverPayMethod;
    note?: string;
    idempotencyKey: string;
  }) =>
    request<{
      itemCount: number;
      pieceCount: number;
      orderIds: string[];
      completedOrderIds: string[];
    }>("/admin/handover/partial", {
      ...adminAuth,
      method: "POST",
      body,
      headers: { "Idempotency-Key": body.idempotencyKey },
    }).then((r) => r.data),
};
