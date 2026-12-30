import { num } from "@/lib/format";
import { parseMoneyInput } from "@/lib/moneyInput";
import type { CorrectionPreview, ManualMethod } from "@/types";

export const MANUAL_METHODS: ManualMethod[] = ["CARD", "CASH", "BANK_TRANSFER"];
export const METHOD_LABEL: Record<ManualMethod, string> = { CARD: "Карт", CASH: "Бэлэн", BANK_TRANSFER: "Дансаар" };
export const METHOD_BY: Record<ManualMethod, string> = { CARD: "картаар", CASH: "бэлнээр", BANK_TRANSFER: "дансаар" };

/** `amount: null` — бүтэн үлдэгдэл: нийт дүн өөрчлөгдвөл дагана. */
export type ManualDraft = { method: ManualMethod | null; amount: string | null; reference: string };
export const NO_PAYMENT: ManualDraft = { method: null, amount: null, reference: "" };

export const parsedAmount = (draft: ManualDraft, due: number): number | null => parseMoneyInput(draft.amount ?? num(due), due);

/** Дансанд гүйлгээний дугаар заавал, картын баримтынх заавал биш. */
export const manualPayReady = (draft: ManualDraft, due: number): boolean =>
  draft.method !== null && due > 0 && parsedAmount(draft, due) !== null && (draft.method !== "BANK_TRANSFER" || draft.reference.trim().length > 0);

/** Серверт очих хэлбэр. `due` — дэлгэц дээр харагдсан үлдэгдэл: зөрвөл сервер хадгалахгүй. */
export function manualPayBody(draft: ManualDraft, due: number) {
  const reference = draft.method === "CASH" ? "" : draft.reference.trim();
  return { method: draft.method!, amount: parsedAmount(draft, due)!, due, ...(reference && { reference }) };
}

/** Залруулбал юу болохыг хэлэх анхааруулгууд. */
export function correctionWarnings(effect: Pick<CorrectionPreview, "handedQty" | "courierQty" | "settled" | "toCart">): string[] {
  return [
    ...(effect.handedQty > 0 ? [`Бараа нь олгогдсон (${effect.handedQty} ширхэг).`] : []),
    ...(effect.courierQty > 0 ? [`Бараа нь жолоочид өгөгдсөн (${effect.courierQty} ширхэг).`] : []),
    ...(effect.settled ? ["Лизингийн тооцоонд орсон. Тооцоо өөрөө өөрчлөгдөхгүй, тусад нь шалгана уу."] : []),
    ...(effect.toCart ? ["Бүтэн төлөгдөөгүй болж, бараа нь хэрэглэгчийн сагс руу буцна."] : []),
  ];
}
