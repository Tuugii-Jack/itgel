import type { PaymentState } from "./common";

export type PaymentKind = "PAYMENT" | "REFUND";

export type PaymentMethod =
  | "BANK_TRANSFER"
  | "CASH"
  | "CARD"
  | "QPAY"
  | "OTHER"
  | "LEASING";

export interface Payment {
  id: string;
  kind: PaymentKind;
  amount: number;
  /** Дэвтэрт харагдах чиглэлтэй дүн — буцаалт сөрөг. */
  signedAmount: number;
  method: PaymentMethod;
  payeeKind?: 'SHOP' | 'LEASING' | null;
  reference: string | null;
  note: string | null;
  actor: string;
  createdAt: string;
  /** Бүртгэсэн ажилтан. Системийн бүртгэлд хоосон. */
  by?: string | null;
  /** Энэ мөр аль төлбөрийг залруулсан: буцаалт биш. */
  correctsId?: string | null;
  /** Буруу бүртгэсэн гэж залруулсан. */
  corrected?: boolean;
  correctable?: boolean;
}

export type ManualMethod = "CARD" | "CASH" | "BANK_TRANSFER";
export interface ManualPaymentBody { method: ManualMethod; amount: number; due: number; reference?: string; payeeKind: "SHOP" | "LEASING" }
/** «Буруу бүртгэсэн» гэвэл юу болох. */
export interface CorrectionPreview { amount: number; method: ManualMethod; paidAmount: number; dueAmount: number; dueAfter: number; handedQty: number; courierQty: number; settled: boolean; /** Бүтэн төлөгдөөгүй болж, хэрэглэгчийн сагс руу буцна. */ toCart?: boolean }

export interface OrderTotals {
  subtotal: number;
  deliveryFee: number;
  storageFee: number;
  cargoFee: number;
  /** Лизингийн шимтгэл. Энгийн захиалгад 0. */
  leasingFee?: number;
  total: number;
  paidAmount: number;
  refundedAmount: number;
  /** Төлсөн − буцаасан. */
  netPaid: number;
  /** Сөрөг бол илүү төлсөн. */
  dueAmount: number;
  unallocatedPaid?: number;
  unallocatedRefunded?: number;
}

export type PaymentAlertAction = "RESTORE" | "REFUND" | "CLOSE";

/** «Шалгах төлбөр»-ийн нэг мөр. `actions` — энэ эрхээр шийдэж болох арга. */
export interface PaymentAlert {
  id: string;
  label: string;
  amount: number;
  note: string | null;
  reference: string | null;
  createdAt: string;
  settlement: boolean;
  actions: PaymentAlertAction[];
  order: { id: string; title: string; statusLabel: string; deleted: boolean; customerName: string } | null;
}

export interface PaymentLedger {
  payments: Payment[];
  totals: OrderTotals;
  paymentState: PaymentState;
  paymentStateLabel: string;
  maxRefundable: number;
  manualPayment?: {
    allowed: boolean;
    recipients: { payeeKind: 'SHOP' | 'LEASING'; label: string; dueAmount: number }[];
    referenceRequired: boolean;
  };
  mixedOwnership?: boolean;
  attributedMoney?: boolean;
}

/** Төлбөр хүлээн авах данс. Админ тохируулаагүй бол `null`. */
export interface BankAccount {
  name: string;
  accountNumber: string;
  accountName: string;
  note: string;
}

/** QPay нэхэмжлэл — QR + банкны deeplink. */
export interface QpayBankLink {
  name: string;
  description: string;
  logo: string | null;
  link: string;
}

export interface QpayInvoice {
  invoiceId: string;
  qrText: string;
  qrImage: string | null;
  shortUrl: string | null;
  urls: QpayBankLink[];
  amount: number;
  createdAt: string | null;
}

export interface AdminQpayStatus {
  enabled: boolean;
  ready: boolean;
}

export interface AdminOrderQpay extends AdminQpayStatus {
  invoiceId: string | null;
  invoiceAt: string | null;
  dueAmount: number;
  paidAmount: number;
  orderCode: string;
  account?: "shop" | "leasing";
  /** Энэ захиалгыг агуулсан, төлөгдөөгүй нийтийн QR. `share` — энэ захиалгын хэсэг. */
  combined?: { invoiceId: string; invoiceAt: string; amount: number; share: number; orderCodes: string[] } | null;
}

export interface QpayPaymentRow {
  paymentId: string;
  invoiceId: string | null;
  status: string | null;
  amount: number;
  currency: string | null;
  wallet: string | null;
  type: string | null;
  date: string | null;
}

export interface QpayCheckResult {
  paid: boolean;
  paidAmount: number;
  paymentIds: string[];
  invoiceId?: string;
  recorded?: boolean;
}
