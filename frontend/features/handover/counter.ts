import type { HandoverPayMethod } from "@/types";
import type { CounterDue, GiveLine, GiveTarget } from "./target";

export type PayWay = "QPAY" | HandoverPayMethod;
export const WAY_LABEL: Record<PayWay, string> = { QPAY: "QPay", CARD: "Карт", CASH: "Бэлэн", BANK_TRANSFER: "Дансаар" };
/** «18,000₮ картаар авсан уу?» */
export const WAY_BY: Record<HandoverPayMethod, string> = { CARD: "картаар", CASH: "бэлнээр", BANK_TRANSFER: "дансаар" };

/** «Өнөөдрийн касс»: OWNER ADMIN шиг бүтнээр харна, төлбөр бүртгэхгүй. */
export const seesCashbox = (role?: string | null): boolean => role === "ADMIN" || role === "OWNER" || role === "STAFF";

/** Карт, бэлэн: ADMIN, STAFF. Данс: зөвхөн ADMIN. Сервер ч мөн адил шалгана. */
export const counterWays = (role?: string | null): PayWay[] => (role === "ADMIN" ? ["QPAY", "CARD", "CASH", "BANK_TRANSFER"] : role === "STAFF" ? ["QPAY", "CARD", "CASH"] : ["QPAY"]);

/** Мөнгийг нь энд авбал өгч болох болох мөрүүд. */
export const payableLines = (target: Pick<GiveTarget, "lines" | "counter">): GiveLine[] => target.lines.map((line) => (line.ready && !line.give && target.counter.has(line.orderCode) ? { ...line, give: true } : line));

/** Сонгосон барааны захиалгуудын үлдэгдэл. Зөвхөн бүтнээр нь. */
export const duesOf = (chosen: Pick<GiveLine, "orderCode">[], counter: GiveTarget["counter"]): CounterDue[] => [...new Set(chosen.map((line) => line.orderCode))].flatMap((code) => counter.get(code) ?? []);
