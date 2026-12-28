import { dayLabel, dayTimeLabel, rangeLabel, refundPayoutLabel } from "@/lib/format";
import { ITEM_FULFILMENT_LABEL } from "@/lib/fulfilment";
import { leasingFeeHold, leasingHoldsGoods } from "@/lib/leasing";
import type { Tone } from "@/components/ui";
import type { GoodsState, MyOrder, OrderItem, OrderStatus, PublicOrder, TimelineStep } from "@/types";

type AnyOrder = PublicOrder | MyOrder;

export const STATUS_TONE: Record<OrderStatus, Tone> = {
  NEW: "warn",
  CONFIRMED: "info",
  IN_BATCH: "info",
  IN_TRANSIT: "info",
  ARRIVED: "ok",
  HANDED_OVER: "neutral",
  CANCELLED: "danger",
};

/** Багцын бодит ирэх огноо. Байхгүй бол таахгүй, `null`. */
export function etaOf(order: AnyOrder): string | null {
  const from = order.nextAction?.etaFrom ?? null;
  const to = order.nextAction?.etaTo ?? null;
  const first = from ?? to;
  if (!first) return null;
  return from && to ? rangeLabel(from, to) : dayLabel(first);
}

/** Бэлэн бараа замд гардаггүй: серверийн шатуудад «Замд» байхгүй. */
const isReadyStock = (order: AnyOrder) => !order.nextAction?.progress?.some((stage) => stage.key === "transit");

const deliveringOnly = (order: AnyOrder) => {
  const open = order.items.filter((item) => !item.cancelled && item.itemStatus !== "handed_over" && item.fulfilment);
  return open.length > 0 && open.every((item) => item.fulfilment === "DELIVERY");
};

/** Ирсэн хэсгээ бүгдийг нь авчихсан, үлдсэн нь ирээгүй. Захиалгын төлөв нь «Ирсэн» хэвээр. */
const restOnTheWay = (order: AnyOrder) => {
  const live = order.items.filter((item) => !item.cancelled);
  return live.some((item) => (item.waitingQty ?? 0) > 0) && live.every((item) => (item.pickableQty ?? 0) === 0);
};

/** Хуудасны гарчиг: захиалга одоо ямар байна, дараа нь юу болох вэ. */
export function headlineOf(order: AnyOrder): { title: string; detail: string } {
  const eta = etaOf(order);
  const detail = order.nextAction?.detail ?? "";
  const unpaid = order.paymentState === "UNPAID" && order.dueAmount > 0;
  const waits = eta ? `${eta}-нд ирнэ. Ирмэгц утсанд тань мэдэгдэнэ.` : "Ирэх огноо тодорхой болмогц энд гарна. Ирмэгц утсанд тань мэдэгдэнэ.";
  if (order.status === "CANCELLED") {
    return { title: "Захиалга цуцлагдсан", detail: order.refundPayoutOn ? refundPayoutLabel(order.refundPayoutOn, order.refundPaid) : "Асуулт байвал бидэнтэй холбогдоно уу." };
  }
  if (leasingFeeHold(order)) return { title: "Шимтгэл хүлээж байна", detail };
  if (order.status === "HANDED_OVER") return { title: "Бараагаа авсан", detail: "Танд баярлалаа." };
  if (order.status === "NEW" && unpaid) return { title: "Төлбөр төлөгдөөгүй байна", detail };
  if (order.status === "ARRIVED") {
    if (leasingHoldsGoods(order)) return { title: "Бараа тань ирлээ", detail };
    if (restOnTheWay(order)) return { title: "Үлдсэн бараа замд явж байна", detail: waits };
    if (deliveringOnly(order)) return { title: "Хүргэлтээр очно", detail: "Хүргэлтийн компани тантай холбогдоно." };
    return { title: "Бараа тань ирлээ", detail };
  }
  if (order.items.some((item) => !item.cancelled && item.onTheWay)) return { title: "Замд явж байна", detail: waits };
  // Бэлэн бараанд ирэх огноо гэж байхгүй.
  return { title: "Захиалсан", detail: isReadyStock(order) && !eta ? detail : waits };
}

/** «Миний захиалга»-аас нэг бараагаар нь орсон: гарчиг нь тэр барааных. */
export function itemHeadline(order: AnyOrder, item: OrderItem): { title: string; detail: string } {
  const states = item.states ?? [], state = states.at(-1)?.state;
  if (item.cancelled || state === "CANCELLED") return { title: "Цуцлагдсан", detail: item.refundPayoutOn ? refundPayoutLabel(item.refundPayoutOn, item.refundPaid) : "Асуулт байвал бидэнтэй холбогдоно уу." };
  const whole = headlineOf(order), eta = etaOf(order);
  // Бүх бараа нь нэг төлөвтэй бол захиалгын гарчиг хангалттай.
  if (states.length === 0 || order.items.filter((row) => !row.cancelled).every((row) => row.stateLabel === item.stateLabel)) return whole;
  const waits = eta && state === "ON_THE_WAY" ? `${eta}-нд ирнэ. Ирмэгц утсанд тань мэдэгдэнэ.` : "Ирмэгц утсанд тань мэдэгдэнэ.";
  if (states.length > 1) return { title: `${item.stateLabel}`, detail: waits };
  if (state === "TAKEN") return { title: "Бараагаа авсан", detail: "Танд баярлалаа." };
  if (state === "ARRIVED") return leasingHoldsGoods(order) ? { title: "Бараа тань ирлээ", detail: "Төлбөрөө бүрэн төлсний дараа авна." } : { title: "Бараа тань ирлээ", detail: item.fulfilment ? `${item.fulfilment === "DELIVERY" ? "Хүргүүлэхээр" : "Дэлгүүрээс очиж авахаар"} сонгосон.` : "Авах аргаа сонгоно уу." };
  return { title: state === "ON_THE_WAY" ? "Замд явж байна" : "Захиалсан", detail: waits };
}

/** Серверийн бодсон төлөв, авах аргатай нь. `hold` — лизингийн үлдэгдэл дутуу тул ирсэн ч авч болохгүй. */
export function itemStateOf(item: OrderItem, hold = false): { tone: Tone; text: string } {
  const text = item.stateLabel ?? "", state = item.states?.at(-1)?.state;
  if (item.cancelled || item.itemStatus === "cancelled") return { tone: "danger", text: "Цуцлагдсан" };
  if ((item.pickableQty ?? 0) > 0 && hold) return { tone: "warn", text: `${text}, төлбөр дутуу` };
  if ((item.pickableQty ?? 0) > 0) return { tone: "ok", text: item.fulfilment ? `${text}, ${ITEM_FULFILMENT_LABEL[item.fulfilment].toLowerCase()}` : text };
  return { tone: state === "TAKEN" ? "neutral" : state === "UNPAID" ? "warn" : "info", text };
}

const STEP_LABEL: Partial<Record<TimelineStep["key"], [past: string, future: string]>> = {
  placed: ["Захиалга өгсөн", "Захиалга өгөх"],
  confirmed: ["Төлбөр орсон", "Төлбөр орно"],
  in_transit: ["Замд гарсан", "Замд гарна"],
  arrived: ["Дэлгүүрт ирсэн", "Дэлгүүрт ирнэ"],
  handed_over: ["Таны гарт очсон", "Таны гарт очно"],
  cancelled: ["Захиалга цуцлагдсан", "Захиалга цуцлагдсан"],
};

export type TrackStep = { key: string; label: string; when: string; state: TimelineStep["status"] };

/**
 * Явцын мөрүүд. Болоогүй алхамд серверийн таамаг огноог харуулахгүй: зөвхөн багцын бодит ирэх огноо.
 * Бэлэн бараа замд гардаггүй: захиалга шууд «ирсэн» болоход тэр шатууд огноотой тэмдэглэгддэг ч харуулахгүй.
 */
export function timelineOf(order: AnyOrder): TrackStep[] {
  const eta = etaOf(order);
  const ready = isReadyStock(order);
  return (order.timeline ?? [])
    .filter((step) => !(ready && step.key === "in_transit"))
    .filter((step) => step.at || step.status === "current" || (step.status === "pending" && order.status !== "CANCELLED"))
    .map((step) => {
      const happened = Boolean(step.at) || step.status !== "pending";
      const exact = step.key === "placed" || step.key === "confirmed" || step.key === "handed_over" || step.key === "cancelled";
      return {
        key: step.key,
        // ADMIN дутуу төлбөртэй оруулсан бол сервер «Төлбөр орсон» биш «Захиалсан» гэнэ.
        label: (step.key === "confirmed" && happened ? step.label : STEP_LABEL[step.key]?.[happened ? 0 : 1]) ?? step.label,
        when: step.at ? (exact ? dayTimeLabel(step.at) : dayLabel(step.at)) : step.key === "arrived" && eta ? eta : "",
        state: step.status,
      };
    });
}

/** Нэг барааны явц: захиалга, төлбөр нь хамт, ирсэн, авсан нь өөрийнх. */
export function itemTimeline(order: AnyOrder, item: OrderItem): TrackStep[] {
  const steps = timelineOf(order), reached = STEP_AT[item.states?.at(-1)?.state ?? "ORDERED"] ?? 1;
  const own: Partial<Record<string, string | null | undefined>> = { arrived: item.arrivedAt, handed_over: item.handedOverAt };
  return steps.filter((step) => step.key !== "cancelled" || item.cancelled).map((step) => {
    const at = STEP_AT[KEY_STATE[step.key] ?? ""];
    if (at === undefined) return step;
    const state: TrackStep["state"] = reached > at || (reached === at && at === 4) ? "done" : reached === at ? "current" : "pending";
    const eta = step.key === "arrived" && state === "pending" && item.onTheWay ? (etaOf(order) ?? "") : "";
    return { ...step, state, label: STEP_LABEL[step.key as TimelineStep["key"]]?.[state === "pending" ? 1 : 0] ?? step.label, when: state === "pending" ? eta : step.key in own ? (own[step.key] ? dayLabel(own[step.key]!) : "") : step.when };
  });
}
const KEY_STATE: Partial<Record<string, GoodsState>> = { in_transit: "ON_THE_WAY", arrived: "ARRIVED", handed_over: "TAKEN" };
const STEP_AT: Partial<Record<string, number>> = { ORDERED: 1, ON_THE_WAY: 2, ARRIVED: 3, TAKEN: 4 };
