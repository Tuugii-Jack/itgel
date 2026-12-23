import { adminAuth, request } from "@/lib/api/client";
import type { AdminOrderQpay, QpayCheckResult, QpayPaymentRow } from "@/types";

export const adminPaymentsApi = {
  // --- QPay (админ, гараар) ---

  orderQpay: (orderId: string) =>
    request<AdminOrderQpay>(`/admin/orders/${orderId}/qpay`, adminAuth).then(
      (r) => r.data,
    ),

  checkOrderQpay: (orderId: string) =>
    request<QpayCheckResult>(`/admin/orders/${orderId}/qpay/check`, {
      ...adminAuth,
      method: "POST",
    }).then((r) => r.data),

  orderQpayPayments: (orderId: string) =>
    request<{ count: number; rows: QpayPaymentRow[] }>(
      `/admin/orders/${orderId}/qpay/payments`,
      adminAuth,
    ).then((r) => r.data),

  cancelOrderQpayInvoice: (orderId: string) =>
    request<{ invoiceId: string }>(`/admin/orders/${orderId}/qpay/invoice`, {
      ...adminAuth,
      method: "DELETE",
    }).then((r) => r.data),

  cancelOrderQpayPayment: (orderId: string, paymentId: string) =>
    request<{
      payment: QpayPaymentRow;
      recorded: boolean;
      orderId: string | null;
      orderCode: string | null;
      ledgerError: string | null;
    }>(`/admin/orders/${orderId}/qpay/payments/${paymentId}/cancel`, {
      ...adminAuth,
      method: "POST",
    }).then((r) => r.data),

  refundOrderQpayPayment: (orderId: string, paymentId: string) =>
    request<{
      payment: QpayPaymentRow;
      recorded: boolean;
      orderId: string | null;
      orderCode: string | null;
      ledgerError: string | null;
    }>(`/admin/orders/${orderId}/qpay/payments/${paymentId}/refund`, {
      ...adminAuth,
      method: "POST",
    }).then((r) => r.data),
};
