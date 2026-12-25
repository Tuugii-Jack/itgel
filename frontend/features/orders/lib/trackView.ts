import { dayLabel, dayTimeLabel, rangeLabel, refundPayoutLabel } from "@/lib/format";
import { ITEM_FULFILMENT_LABEL } from "@/lib/fulfilment";
import { leasingFeeHold, leasingHoldsGoods } from "@/lib/leasing";
import type { Tone } from "@/components/ui";
import type { MyOrder, OrderItem, OrderStatus, PublicOrder, TimelineStep } from "@/types";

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
  if (order.status === "NEW" && unpaid) return { title: "Төлбөр хүлээж байна", detail };
  if (order.status === "ARRIVED") {
    if (leasingHoldsGoods(order)) return { title: "Бараа тань ирлээ", detail };
    if (restOnTheWay(order)) return { title: "Үлдсэн бараа замд явж байна", detail: waits };
    if (deliveringOnly(order)) return { title: "Хүргэлтээр очно", detail: "Хүргэлтийн компани тантай холбогдоно." };
    return { title: "Бараа тань ирлээ", detail };
  }
  // Бүтэн төлсөн, ажилтан хараахан баталгаажуулаагүй. Бэлэн бараанд ирэх огноо гэж байхгүй.
  if (order.status === "NEW") return { title: "Төлбөр баталгаажсан", detail: isReadyStock(order) && !eta ? detail : waits };
  if (order.status === "IN_TRANSIT" || order.status === "IN_BATCH") return { title: "Замд явж байна", detail: waits };
  return { title: "Захиалга баталгаажсан", detail: waits };
}

/** Хэсэгчлэн ирсэн, олгосон тоог нэг өгүүлбэрээр. `hold` — лизингийн үлдэгдэл дутуу тул ирсэн ч авч болохгүй. */
export function itemStateOf(item: OrderItem, hold = false): { tone: Tone; text: string } {
  const of = (n: number) => (item.qty > 1 ? ` ${n}/${item.qty}` : "");
  const pickable = item.pickableQty ?? 0;
  const waiting = item.waitingQty ?? 0;
  if (item.cancelled || item.itemStatus === "cancelled") return { tone: "danger", text: "Цуцлагдсан" };
  if (item.itemStatus === "handed_over") return { tone: "neutral", text: `Авсан${of(item.handedOverQty ?? item.qty)}` };
  if (pickable > 0 && hold) return { tone: "warn", text: `Ирсэн${of(pickable)}, төлбөр дутуу${waiting > 0 ? `, ${waiting} нь ирээгүй` : ""}` };
  if (pickable > 0) {
    const how = item.fulfilment ? `Ирсэн${of(pickable)}, ${ITEM_FULFILMENT_LABEL[item.fulfilment].toLowerCase()}` : `Авахад бэлэн${of(pickable)}`;
    return { tone: "ok", text: waiting > 0 ? `${how}, ${waiting} нь ирээгүй` : how };
  }
  if ((item.arrivedQty ?? 0) > 0) return { tone: "warn", text: `Авсан${of(item.handedOverQty ?? 0)}, ${waiting} нь ирээгүй` };
  return { tone: "info", text: "Хүлээж байна" };
}

const STEP_LABEL: Record<TimelineStep["key"], [past: string, future: string]> = {
  placed: ["Захиалга өгсөн", "Захиалга өгөх"],
  confirmed: ["Төлбөр баталгаажсан", "Төлбөр баталгаажина"],
  sent_to_supplier: ["Нийлүүлэгчид захиалсан", "Нийлүүлэгчид захиална"],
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
    .filter((step) => !(ready && (step.key === "sent_to_supplier" || step.key === "in_transit")))
    .filter((step) => step.at || step.status === "current" || (step.status === "pending" && order.status !== "CANCELLED"))
    .map((step) => {
      const happened = Boolean(step.at) || step.status !== "pending";
      const exact = step.key === "placed" || step.key === "confirmed" || step.key === "handed_over" || step.key === "cancelled";
      return {
        key: step.key,
        label: STEP_LABEL[step.key]?.[happened ? 0 : 1] ?? step.label,
        when: step.at ? (exact ? dayTimeLabel(step.at) : dayLabel(step.at)) : step.key === "arrived" && eta ? eta : "",
        state: step.status,
      };
    });
}
