import type { Tone } from "@/components/ui";
import type { SettlementDisplayStatus, SettlementLine } from "./types";

export const PAYMENT_STATUS_LABEL: Record<string, string> = { PENDING: "Хүлээгдэж буй", CONFIRMED: "Баталгаажсан", REJECTED: "Буцаасан", SUPERSEDED: "Цуцалсан" };
export const PAYMENT_STATUS_TONE: Record<string, Tone> = { PENDING: "warn", CONFIRMED: "ok", REJECTED: "danger", SUPERSEDED: "neutral" };

export function statusTone(status: SettlementDisplayStatus): Tone {
  if (status === "PAID") return "ok";
  if (status === "PARTIAL") return "info";
  if (status === "QPAY_PENDING" || status === "BANK_PENDING") return "warn";
  if (status === "VOID") return "neutral";
  return "danger";
}

export function mismatchNote(line: SettlementLine): string | null {
  const parts: string[] = [];
  if (line.mismatch.orderMissing) parts.push("эх захиалга олдсонгүй");
  if (line.mismatch.itemMissing) parts.push("барааны мөр олдсонгүй");
  if (line.mismatch.orderCode) parts.push("захиалгын код зөрсөн");
  if (line.mismatch.qty) parts.push("тоо зөрсөн");
  if (line.mismatch.unitPrice) parts.push("анхны үнэ зөрсөн");
  if (line.mismatch.ledger) parts.push("төлсөн/үлдэгдэл нийлбэр зөрсөн");
  return parts.length ? `Тооцооны дүн хэвээр: ${parts.join(", ")}.` : null;
}

export type SettlementGroup = ReturnType<typeof groupByOrder>[number];

export function groupByOrder(lines: SettlementLine[]) {
  const map = new Map<string, SettlementLine[]>();
  for (const line of lines) {
    const list = map.get(line.orderId) ?? [];
    list.push(line);
    map.set(line.orderId, list);
  }
  return [...map.entries()].map(([orderId, items]) => ({
    orderId,
    orderCode: items[0]!.orderCode,
    customerName: items[0]!.customerName,
    items,
    remaining: items.reduce((sum, row) => sum + row.remainingAmount, 0),
    amount: items.reduce((sum, row) => sum + row.amount, 0),
    paid: items.reduce((sum, row) => sum + row.paidAmount, 0),
  }));
}
