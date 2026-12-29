import type { Tone } from "@/components/ui";
import { dayLabel, money, refundPayoutLabel } from "@/lib/format";
import { goodsLabel } from "@/lib/orderName";
import { itemNeedsFulfilment } from "@/lib/fulfilment";
import { leasingFeeHold, leasingHoldsGoods } from "@/lib/leasing";
import type { MyOrder, OrderItem } from "@/types";
import { etaOf } from "./trackView";

export const GOODS_SECTIONS = [
  { key: "pay", title: "Төлөх" },
  { key: "ready", title: "Авахад бэлэн" },
  { key: "delivering", title: "Хүргэлтээр очиж байгаа" },
  { key: "coming", title: "Замд яваа" },
  { key: "ordered", title: "Захиалсан" },
  { key: "taken", title: "Авсан" },
  { key: "cancelled", title: "Цуцлагдсан ба буцаалт" },
] as const;
export type GoodsKey = (typeof GOODS_SECTIONS)[number]["key"];
/** Нэг мөрийн нэг байдалтай ширхэг. Хэсэгчлэн ирсэн, авсан мөр хэд хэд болж хуваагдана. */
export type GoodsRow = { order: MyOrder; item: OrderItem; qty: number; delivery?: "prepare" | "out" };

/** Энэ төлбөрийг төлтөл ирээгүй бараа нь урагшлахгүй: барааны үнэ, лизингийн шимтгэл, хугацаа нь болсон хуваарь. */
export const needsPayment = (order: MyOrder): boolean =>
  order.isLeasing
    ? leasingFeeHold(order) || Boolean(order.payPlan?.overdue || order.payPlan?.dueToday)
    : order.dueAmount > 0 && order.paidAmount - order.refundedAmount < order.subtotal;

/** Мөр бүрийн ширхгийг байдлаар нь хуваана. Нийлбэр нь захиалсан тоотой үргэлж тэнцүү. */
export function goodsSections(orders: MyOrder[]): Record<GoodsKey, GoodsRow[]> {
  const sections: Record<GoodsKey, GoodsRow[]> = { pay: [], ready: [], delivering: [], coming: [], ordered: [], taken: [], cancelled: [] };
  for (const order of orders) {
    const waitingIn: GoodsKey | null = needsPayment(order) ? "pay" : null;
    for (const item of order.items) {
      const put = (key: GoodsKey, qty: number, delivery?: GoodsRow["delivery"]) => { if (qty > 0) sections[key].push({ order, item, qty, ...(delivery && { delivery }) }); };
      if (item.cancelled || order.status === "CANCELLED") { put("cancelled", item.qty); continue; }
      const taken = Math.min(item.qty, item.itemStatus === "handed_over" ? item.qty : (item.handedOverQty ?? 0));
      const here = Math.min(item.qty - taken, item.pickableQty ?? 0);
      const out = Math.min(here, order.withCourier?.[item.id] ?? 0);
      if (item.fulfilment !== "DELIVERY") put("ready", here);
      // Шатыг мэдэхгүй бол ялгахгүй: «Хүргэлтээр очно».
      else if (!order.withCourier) put("delivering", here);
      else { put("delivering", out, "out"); put("delivering", here - out, "prepare"); }
      put(waitingIn ?? (item.onTheWay ? "coming" : "ordered"), item.qty - taken - here);
      put("taken", taken);
    }
  }
  return sections;
}

/** Авах аргыг нь одоо сонгож болох мөр. Лизингийн үлдэгдэлтэй бараа сонгогдохгүй. */
export const canPick = ({ order, item }: GoodsRow): boolean => order.canChooseFulfilment && itemNeedsFulfilment(item) && !leasingHoldsGoods(order);

/** Энэ захиалгын бэлдэж байгаа, гараагүй бараа: шинэ хаяг бичвэл тийш хамт очно. Ижил хаяг бол хоосон. */
export function movedGoods(order: MyOrder, place: { district: string | null; khoroo: string; address: string }): string[] {
  const now = order.delivery;
  if (!now || (now.district === place.district && (now.khoroo ?? "") === place.khoroo.trim() && (now.addressText ?? "") === place.address.trim())) return [];
  return goodsSections([order]).delivering.filter((row) => row.delivery !== "out").map((row) => row.item.name);
}

export function goodsState(key: GoodsKey, { order, item, delivery }: GoodsRow): { tone: Tone; text: string } {
  if (key === "cancelled") return item.refundPayoutOn ? { tone: item.refundPaid ? "ok" : "neutral", text: refundPayoutLabel(item.refundPayoutOn, item.refundPaid) } : { tone: "neutral", text: "Цуцлагдсан" };
  if (key === "taken") return { tone: "neutral", text: item.handedOverAt ? `${dayLabel(item.handedOverAt)}-нд авсан` : "Авсан" };
  if (key === "ready") {
    if (leasingHoldsGoods(order)) return { tone: "warn", text: `Лизингийн үлдэгдэл ${money(order.leasingPrincipalDue ?? order.dueAmount)} дутуу. Төлсний дараа авна.` };
    return { tone: "ok", text: item.fulfilment === "PICKUP" ? "Дэлгүүрээс очиж авна" : "Авах аргаа сонгоно" };
  }
  if (key === "delivering") return delivery === "out" ? { tone: "ok", text: "Жолоочид өгсөн" } : delivery === "prepare" ? { tone: "info", text: "Бэлдэж байна" } : { tone: "ok", text: "Хүргэлтээр очно" };
  if (key === "pay") return order.payPlan?.overdue ? { tone: "danger", text: "Төлбөрийн хугацаа хэтэрсэн" } : { tone: "warn", text: "Төлбөр хүлээж байна" };
  const eta = etaOf(order);
  if (key === "coming") return { tone: "info", text: eta ? `${eta}-нд ирнэ` : "Замд явж байна" };
  return { tone: "info", text: "Захиалга баталгаажсан" };
}

/** Юуны төлбөр вэ: «Модон ор, карго». Төлбөр худалдан авалт бүрээрээ тусдаа. */
export function billLabel(order: MyOrder): string {
  const what = order.isLeasing
    ? leasingFeeHold(order) ? "лизингийн шимтгэл" : (order.leasingPrincipalDue ?? 0) > 0 ? "лизингийн төлөлт" : "карго"
    : order.paidAmount - order.refundedAmount < order.subtotal ? "барааны төлбөр" : [(order.cargoFee ?? 0) > 0 && "карго", (order.storageFee ?? 0) > 0 && "агуулахын хураамж"].filter(Boolean).join(", ") || "үлдэгдэл";
  return `${goodsLabel(order)}, ${what}`;
}

/** Захиалгын одоо төлөх дүн. Төлбөр захиалгаараа: мөр бүрд хуваахгүй. */
export const payNow = (order: MyOrder): number => (order.dueAmount > 0 && order.status !== "CANCELLED" ? (order.nextAction?.nextPayAmount ?? order.dueAmount) : 0);
