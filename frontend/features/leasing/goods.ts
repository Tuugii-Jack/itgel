import type { Tone } from "@/components/ui";
import { dayKey, dayLabel, daysBetween, money } from "@/lib/format";
import type { LeasingSmsKind } from "@/lib/leasing";
import type { AdminOrderRow } from "@/types";

/** Жагсаалтын шүүлт. Сервер нь backend/src/routes/leasing/orders.ts-ийн `goods`. */
export const GOODS = ["pay_due_today", "pay_overdue", "arrived_unpaid", "arrived", "not_arrived", "resale", "all"] as const;
export type Goods = (typeof GOODS)[number];
export const DEFAULT_GOODS: Goods = "pay_due_today";
export const goodsOf = (raw: string): Goods => GOODS.find((goods) => goods === raw) ?? DEFAULT_GOODS;

/** Төлбөр сануулах гурван жагсаалт: бусдад нь SMS илгээхгүй. */
export const SMS_KIND: Partial<Record<Goods, LeasingSmsKind>> = { pay_due_today: "due_today", pay_overdue: "overdue", arrived_unpaid: "arrived_unpaid" };

type DueOrder = Pick<AdminOrderRow, "status" | "dueAmount" | "nextPayAmount" | "payPlan" | "debtClosedAt">;
const noon = (day: string) => `${day}T12:00:00+08:00`;
const steps = (order: DueOrder, status: "due_today" | "overdue") => (order.payPlan?.steps ?? []).filter((step) => step.status === status && step.remaining > 0);

/** Сануулгад бичигдэх дүн: тухайн хуваарийн дутуу. Сервер мөн ингэж бодно (modules/leasing/orderSms.ts). */
export function reminderAmount(order: DueOrder, kind: LeasingSmsKind): number {
  if (kind === "arrived_unpaid") return Math.max(0, order.dueAmount);
  const sum = steps(order, kind).reduce((total, step) => total + step.remaining, 0);
  return sum > 0 ? sum : Math.max(0, order.nextPayAmount ?? order.dueAmount);
}
export const dueDateOf = (order: DueOrder): string => dayLabel(noon(steps(order, "due_today")[0]?.dueDay ?? dayKey(new Date())));
export const overdueDaysOf = (order: DueOrder): number => Math.max(1, ...steps(order, "overdue").map((step) => -daysBetween(noon(step.dueDay))));

/** «Одоо төлөх» баганад: хэдийг, хэзээ. `kind` — сануулгын жагсаалтад илгээх дүнтэй нь ижил. */
export function nowDue(order: DueOrder, kind?: LeasingSmsKind): { amount: number | null; label: string; tone: Tone } {
  if (order.status === "CANCELLED") return { amount: null, label: "Цуцлагдсан", tone: "danger" };
  if (order.debtClosedAt) return { amount: null, label: "Өр хаасан", tone: "neutral" };
  if (order.dueAmount < 0) return { amount: null, label: `Илүү төлсөн, ${money(-order.dueAmount)}`, tone: "info" };
  if (order.dueAmount === 0) return { amount: null, label: "Бүрэн төлсөн", tone: "ok" };
  if (kind === "arrived_unpaid") return { amount: order.dueAmount, label: "Нийт үлдэгдэл", tone: "danger" };
  if (order.payPlan?.overdue && kind !== "due_today") return { amount: reminderAmount(order, "overdue"), label: `${overdueDaysOf(order)} хоног хоцорсон`, tone: "danger" };
  if (order.payPlan?.dueToday) return { amount: reminderAmount(order, "due_today"), label: "Өнөөдөр", tone: "warn" };
  const next = order.payPlan?.steps.find((step) => step.remaining > 0);
  if (next) return { amount: next.remaining, label: dayLabel(noon(next.dueDay)), tone: "neutral" };
  return { amount: order.dueAmount, label: "Үлдэгдэл", tone: "warn" };
}

/** Барааны байдал нэг үгээр. */
export function goodsState(status: AdminOrderRow["status"]): { label: string; tone: Tone } {
  if (status === "CANCELLED") return { label: "Цуцлагдсан", tone: "danger" };
  if (status === "HANDED_OVER") return { label: "Өгсөн", tone: "ok" };
  return status === "ARRIVED" ? { label: "Ирсэн", tone: "ok" } : { label: "Ирээгүй", tone: "neutral" };
}

/** Лизингийн үндсэн төлбөрөөс төлсөн нь. Бэлэн борлуулалтад шимтгэлгүй тул орсон цэвэр дүн. */
export const paidOf = (order: Pick<AdminOrderRow, "isLeasing" | "leasingPrincipalPaid" | "paidAmount" | "refundedAmount">): number =>
  Math.max(0, order.isLeasing ? order.leasingPrincipalPaid ?? 0 : order.paidAmount - order.refundedAmount);
