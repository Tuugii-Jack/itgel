import { money, recentInline } from "@/lib/format";
import type { AdminOrderRow, OrderCompletion, OrderMissing } from "@/types";

export type OrderStage = "active" | "done" | "cancelled" | "all";
export const STAGE_LABEL: Record<OrderStage, string> = { all: "Бүх захиалга", active: "Идэвхтэй", done: "Дууссан", cancelled: "Цуцлагдсан" };

type Asked = { stage: string; status: string; batch: string; q: string; deleted: boolean };
/**
 * Хаягт `stage` байхгүй бол: анхдагч нь Идэвхтэй. Хайлт, багц, «Өгсөн» төлөвтэй өмнөх холбоосууд бүх захиалгаас хайдаг хэвээр:
 * дууссан захиалга олдохгүй болохгүй.
 */
export function stageOf({ stage, status, batch, q, deleted }: Asked): OrderStage {
  if (deleted) return "all";
  if (stage === "active" || stage === "done" || stage === "cancelled") return stage;
  if (status === "CANCELLED") return "cancelled";
  return q || batch || status === "HANDED_OVER" ? "all" : "active";
}

/** Хаягт бичих утга: анхдагчаараа тэр хэсэг нээгдэх бол бичихгүй. */
export const stageParam = (next: OrderStage, asked: Omit<Asked, "stage" | "deleted">): string | null =>
  next === "all" || stageOf({ ...asked, stage: "", deleted: false }) === next ? null : next;

const BY: Record<NonNullable<OrderCompletion["by"]>, string> = { PICKUP: "Дэлгүүрээс", DELIVERY: "Хүргэлтээр", BOTH: "Дэлгүүрээс, хүргэлтээр" };
/** «Хүргэлтээр, Б. Болд». */
export const gotBy = ({ by, courierName }: OrderCompletion): string => [by && BY[by], courierName].filter(Boolean).join(", ");
/** «Дууссан өнөөдөр 10:12». */
export const doneAt = ({ completedAt }: OrderCompletion): string => (completedAt ? `Дууссан ${recentInline(completedAt)}` : "Дууссан");
/** Бараа нь бүгд очсон ч төлбөр нь дутуу. */
export const owes = (order: Pick<AdminOrderRow, "completion">): boolean => Boolean(order.completion?.handed && !order.completion.done);

const PIECES: Record<"WAITING" | "TO_HAND" | "TO_DELIVER", string> = { WAITING: "ирээгүй", TO_HAND: "өгөөгүй", TO_DELIVER: "хүргэгдээгүй" };
export const missingText = (row: OrderMissing): string =>
  "amount" in row ? `${row.kind === "LEASING_DUE" ? "Лизингийн үлдэгдэл" : "Төлбөр"} ${money(row.amount)} дутуу` : `${row.name}: ${row.qty} ширхэг ${PIECES[row.kind]}`;
