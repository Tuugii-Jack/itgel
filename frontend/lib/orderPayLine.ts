import type { Tone } from "@/components/ui";
import type { AdminOrderRow } from "@/types";
import { money } from "./format";

type PayOrder = Pick<AdminOrderRow, "status" | "subtotal" | "paidAmount" | "refundedAmount" | "dueAmount" | "cargoFee" | "storageFee" | "paymentClaimedAt" | "isLeasing" | "leasingFeePaid" | "leasingPrincipalDue" | "debtClosedAt">;

/** Барааны үнэ (лизингт шимтгэл) бүтэн орсон. Карго, хураамж хамаарахгүй. Серверийн `isProductPaid`-тай ижил. */
export const isGoodsPaid = (order: Pick<AdminOrderRow, "isLeasing" | "leasingFeePaid" | "paidAmount" | "refundedAmount" | "subtotal">): boolean =>
  order.isLeasing ? Boolean(order.leasingFeePaid) : order.paidAmount - order.refundedAmount >= order.subtotal;

/**
 * Захиалгын жагсаалтад төлбөрийн байдлыг нэг мөрөөр. «Төлөөгүй», «Шилжүүлсэн гэсэн», «Бүрэн төлсөн» гурав өнгөөрөө ч
 * ялгарна: хэрэглэгчийн мэдэгдэл нь мөнгө орсны баталгаа биш.
 */
export function orderPayLine(order: PayOrder): { label: string; tone: Tone } {
  const paid = order.paidAmount - order.refundedAmount;
  const due = order.dueAmount;
  if (order.status === "CANCELLED") return paid > 0 ? { label: `Мөнгө үлдсэн, ${money(paid)}`, tone: "danger" } : { label: order.refundedAmount > 0 ? "Буцаасан" : "Төлөөгүй", tone: "neutral" };
  if (order.debtClosedAt) return { label: "Өр хаасан", tone: "neutral" };
  if (due < 0) return { label: `Илүү төлсөн, ${money(-due)}`, tone: "info" };
  if (due === 0) return { label: "Бүрэн төлсөн", tone: "ok" };
  if (order.paymentClaimedAt) return { label: paid > 0 ? `Шилжүүлсэн гэсэн, ${money(due)} дутуу` : "Шилжүүлсэн гэсэн", tone: "info" };
  if (order.isLeasing) {
    if (!order.leasingFeePaid) return { label: "Лизинг, шимтгэл төлөөгүй", tone: "warn" };
    if ((order.leasingPrincipalDue ?? 0) > 0) return { label: `Лизинг, үлдсэн ${money(order.leasingPrincipalDue ?? 0)}`, tone: "warn" };
  }
  if (paid <= 0) return { label: "Төлөөгүй", tone: "warn" };
  // Бараагаа төлсөн, дараа нэмэгдсэн хураамж нь үлдсэн.
  if (!order.isLeasing && paid >= order.subtotal) return { label: order.storageFee > 0 ? `Хураамж ${money(due)} дутуу` : `Карго ${money(due)} дутуу`, tone: "warn" };
  return { label: `${money(due)} дутуу`, tone: "warn" };
}

export const PAY_TEXT: Record<Tone, string> = { neutral: "text-ink-2", brand: "text-secondary", ok: "text-ok", warn: "text-warn", info: "text-info", danger: "text-danger" };
