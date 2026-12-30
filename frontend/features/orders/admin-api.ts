import { adminAuth, request, type Query } from "@/lib/api/client";
import type {
  AdminCustomer,
  AdminOrderDetail,
  AdminOrderRow,
  ArchiveCalendar,
  ArchiveCustomer,
  ArchiveDay,
  ArchiveProduct,
  ArchiveSearch,
  OrderEditPreview,
  OrderEditRequestLine,
  OrderSwapInfo,
  OrderSwapPreview,
  OrderSwapRequest,
  SwapExpected,
  OrderTotals,
  OrdersByProductDate,
  ProductDays,
  ProductTab,
  OrdersByProductRow,
  Payment,
  PaymentAlert,
  PaymentAlertAction,
  CorrectionPreview,
  ManualPaymentBody,
  PaymentLedger,
  PaymentMethod,
  OrderStatus,
  PeopleMeta,
  PeopleSub,
  PeopleTab,
  PersonOrders,
  PersonRow,
} from "@/types";

export const adminOrdersApi = {
  orders: (query?: Query) =>
    request<AdminOrderRow[]>("/admin/orders", { ...adminAuth, query }),

  /** Нэг хүн нэг мөр: Захиалсан, Ирсэн, Олгосон. */
  orderPeople: async (query: { tab: PeopleTab; sub?: PeopleSub; q?: string; page?: number; pageSize?: number }) => {
    const { data, meta } = await request<PersonRow[]>("/admin/orders/people", { ...adminAuth, query });
    return { data, meta: meta as unknown as PeopleMeta };
  },
  personOrders: (customerId: string) => request<PersonOrders>(`/admin/orders/people/${encodeURIComponent(customerId)}`, adminAuth).then((r) => r.data),

  /** Шүүлт/сонголтын дагуу дэлгэрэнгүй захиалга (Excel, хэвлэх). */
  exportOrders: (query?: Query) =>
    request<AdminOrderDetail[]>("/admin/orders/export", {
      ...adminAuth,
      query,
    }),

  /** «Бараагаар»-ын өдрийн хаалттай мөрүүд. `good` бол тэр нэг бараа, аль ч табынх нь. */
  productDays: (query: { tab: ProductTab; q?: string; year?: number; month?: number; days?: string; good?: string; before?: string }) =>
    request<ProductDays>("/admin/orders/by-product/days", { ...adminAuth, query }).then((r) => r.data),
  /** Нэг хүсэлтэд 100 хүртэл бараа. */
  productGoods: (ids: readonly string[]) =>
    request<OrdersByProductRow[]>("/admin/orders/by-product/goods", { ...adminAuth, query: { ids: ids.join(",") } }).then((r) => r.data),
  productDates: (tab: ProductTab) =>
    request<OrdersByProductDate[]>("/admin/orders/by-product/dates", { ...adminAuth, query: { tab } }).then((r) => r.data),

  /** «Шалгах төлбөр» — ADMIN, OWNER. */
  paymentAlerts: (query?: { page?: number }) =>
    request<PaymentAlert[]>("/admin/payment-alerts", { ...adminAuth, query }),

  resolvePaymentAlert: (id: string, body: { action: PaymentAlertAction; note?: string }) =>
    request<{ id: string; orderId: string | null }>(`/admin/payment-alerts/${id}/resolve`, {
      ...adminAuth,
      method: "POST",
      body,
    }).then((r) => r.data),

  order: (id: string) =>
    request<AdminOrderDetail>(`/admin/orders/${id}`, adminAuth).then(
      (r) => r.data,
    ),

  createOrder: (body: {
    customerId?: string;
    email?: string;
    phone?: string;
    name?: string;
    note?: string;
    status?: "NEW" | "CONFIRMED";
    markPaid?: boolean;
    /** «Одоо төлсөн»: захиалгатайгаа хамт бүртгэгдэнэ. */
    payment?: Omit<ManualPaymentBody, "payeeKind">;
    items: {
      productId: string;
      qty: number;
      selections?: Record<string, string>;
      size?: string;
      color?: string;
    }[];
  }, idempotencyKey: string) =>
    request<AdminOrderDetail>("/admin/orders", {
      ...adminAuth,
      method: "POST",
      headers: { "Idempotency-Key": idempotencyKey },
      body,
    }).then((r) => r.data),

  /** Хадгалахад юу болохыг серверээс асууна. Юу ч өөрчлөхгүй. */
  previewOrderEdit: (id: string, body: { version: string; lines: OrderEditRequestLine[] }) =>
    request<OrderEditPreview>(`/admin/orders/${id}/edit/preview`, { ...adminAuth, method: "POST", body }).then((r) => r.data),

  editOrder: (id: string, body: { version: string; lines: OrderEditRequestLine[]; reason?: string; expected: { total: number; dueAmount: number } }, idempotencyKey: string) =>
    request<AdminOrderDetail>(`/admin/orders/${id}/edit`, { ...adminAuth, method: "POST", headers: { "Idempotency-Key": idempotencyKey }, body }).then((r) => r.data),

  orderSwapInfo: (id: string, itemId: string) => request<OrderSwapInfo>(`/admin/orders/${id}/swap/${itemId}`, adminAuth).then((r) => r.data),
  /** Юу болохыг серверээс асууна. Юу ч өөрчлөхгүй. */
  previewOrderSwap: (id: string, body: { version: string; swap: OrderSwapRequest }) =>
    request<OrderSwapPreview>(`/admin/orders/${id}/swap/preview`, { ...adminAuth, method: "POST", body, onlyAsks: true }).then((r) => r.data),
  swapOrderItem: (id: string, body: { version: string; swap: OrderSwapRequest; note?: string; expected: SwapExpected }, idempotencyKey: string) =>
    request<AdminOrderDetail>(`/admin/orders/${id}/swap`, { ...adminAuth, method: "POST", headers: { "Idempotency-Key": idempotencyKey }, body }).then((r) => r.data),

  setOrderStatus: (
    id: string,
    status: string,
    reason?: string,
    force?: boolean,
  ) =>
    request<AdminOrderDetail>(`/admin/orders/${id}/status`, {
      ...adminAuth,
      method: "PATCH",
      body: { status, reason, force },
    }).then((r) => r.data),

  /** Төлвийг нэг алхам буцаана (санамсаргүй урагшлуулсан үед). */
  revertOrderStatus: (id: string, from: OrderStatus) =>
    request<AdminOrderDetail>(`/admin/orders/${id}/status/revert`, {
      ...adminAuth,
      method: "POST",
      body: { from },
    }).then((r) => r.data),

  /** Олон захиалгын төлөв нэг хүсэлтээр. Алдаатайг тусад нь буцаана. */
  bulkOrderStatus: (ids: string[], status: string, force?: boolean) =>
    request<{
      requested: number;
      succeeded: number;
      failed: { id: string; name?: string | null; title?: string; message: string }[];
      status: string;
    }>("/admin/orders/bulk-status", {
      ...adminAuth,
      method: "POST",
      body: { ids, status, force },
    }).then((r) => r.data),

  // --- Төлбөрийн дэвтэр ---

  ledger: (orderId: string) =>
    request<PaymentLedger>(`/admin/orders/${orderId}/payments`, adminAuth).then(
      (r) => r.data,
    ),

  recordPayment: (
    orderId: string,
    body: ManualPaymentBody,
    idempotencyKey: string,
  ) =>
    request<{ payment: Payment; totals: OrderTotals }>(
      `/admin/orders/${orderId}/payments`,
      { ...adminAuth, method: "POST", body, headers: { "Idempotency-Key": idempotencyKey } },
    ).then((r) => r.data),

  previewCorrection: (orderId: string, paymentId: string) =>
    request<CorrectionPreview>(`/admin/orders/${orderId}/payments/${paymentId}/correction`, adminAuth).then((r) => r.data),

  correctPayment: (orderId: string, paymentId: string, body: { reason: string; seen: Pick<CorrectionPreview, "dueAfter" | "handedQty" | "courierQty" | "settled"> }, idempotencyKey: string) =>
    request<{ payment: Payment; totals: OrderTotals }>(`/admin/orders/${orderId}/payments/${paymentId}/correction`, { ...adminAuth, method: "POST", body, headers: { "Idempotency-Key": idempotencyKey } }).then((r) => r.data),

  recordRefund: (
    orderId: string,
    body: {
      amount: number;
      method?: PaymentMethod;
      reference?: string;
      note?: string;
    },
    idempotencyKey: string,
  ) =>
    request<{ payment: Payment; totals: OrderTotals }>(
      `/admin/orders/${orderId}/payments/refunds`,
      { ...adminAuth, method: "POST", body, headers: { "Idempotency-Key": idempotencyKey } },
    ).then((r) => r.data),

  cancelOrderItem: (
    orderId: string,
    itemId: string,
    body?: { reason?: string; refund?: boolean },
  ) =>
    request<{ totals: OrderTotals; refunded: number; orderCancelled: boolean }>(
      `/admin/orders/${orderId}/payments/items/${itemId}/cancel`,
      { ...adminAuth, method: "POST", body: body ?? {} },
    ).then((r) => r.data),
  customers: (query?: Query) =>
    request<AdminCustomer[]>("/admin/customers", { ...adminAuth, query }),

  customer: (id: string) =>
    request<
      AdminCustomer & {
        stats: {
          orderCount: number;
          totalSpent: number;
          handedOver: number;
          cancelled: number;
          lastOrderAt: string | null;
        };
        orders: (AdminOrderRow & { items: unknown[] })[];
      }
    >(`/admin/customers/${id}`, adminAuth).then((r) => r.data),

  createCustomer: (body: {
    email: string;
    name?: string | null;
    phone?: string | null;
    emailVerified?: boolean;
  }) =>
    request<AdminCustomer>("/admin/customers", {
      ...adminAuth,
      method: "POST",
      body,
    }).then((r) => r.data),

  updateCustomer: (
    id: string,
    body: Partial<{
      email: string;
      name: string | null;
      phone: string | null;
      emailVerified: boolean;
      district: string | null;
      khoroo: string | null;
      addressText: string | null;
      notifyPayment: boolean;
      notifyArrival: boolean;
      notifyPromo: boolean;
      bankName: string | null;
      bankAccountNumber: string | null;
      bankAccountName: string | null;
    }>,
  ) =>
    request<AdminCustomer>(`/admin/customers/${id}`, {
      ...adminAuth,
      method: "PATCH",
      body,
    }).then((r) => r.data),
  archiveCalendar: (year: number, month: number) =>
    request<ArchiveCalendar>("/admin/archive/calendar", {
      ...adminAuth,
      query: { year, month },
    }).then((r) => r.data),

  archiveDay: (date: string) =>
    request<ArchiveDay>("/admin/archive/day", {
      ...adminAuth,
      query: { date },
    }).then((r) => r.data),

  archiveProduct: (productId: string) =>
    request<ArchiveProduct>(
      `/admin/archive/product/${productId}`,
      adminAuth,
    ).then((r) => r.data),

  archiveCustomer: (customerId: string) =>
    request<ArchiveCustomer>(
      `/admin/archive/customer/${customerId}`,
      adminAuth,
    ).then((r) => r.data),

  archiveSearch: (q: string) =>
    request<ArchiveSearch>("/admin/archive/search", {
      ...adminAuth,
      query: { q },
    }).then((r) => r.data),
};
