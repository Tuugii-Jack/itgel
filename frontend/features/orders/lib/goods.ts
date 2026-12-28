import type { Tone } from "@/components/ui";
import { dayLabel, money, rangeLabel, refundPayoutLabel } from "@/lib/format";
import { itemNeedsFulfilment } from "@/lib/fulfilment";
import { leasingHoldsGoods } from "@/lib/leasing";
import type { CustomerGoods, GoodsBalance, GoodsState, MyOrder, OrderItem } from "@/types";

/** «Миний захиалга»-ын 4 нүд. «Захиалсан» дотор Замд яваа бараа орно. Цуцлагдсан зөвхөн «Бүгд»-д. Тоог сервер бодно. */
export const GOODS_TABS = [
  { key: "all", label: "Бүгд" },
  { key: "ordered", label: "Захиалсан" },
  { key: "arrived", label: "Ирсэн" },
  { key: "taken", label: "Авсан" },
] as const;
export type GoodsTab = (typeof GOODS_TABS)[number]["key"];
export const goodsTabOf = (raw: string): GoodsTab => GOODS_TABS.find((tab) => tab.key === raw)?.key ?? "all";
export const EMPTY_TAB: Record<GoodsTab, string> = { all: "Одоогоор захиалга алга.", ordered: "Захиалаад ирээгүй бараа алга.", arrived: "Ирсэн, аваагүй бараа алга.", taken: "Авсан бараа алга." };

/** Явцын зурвасын дөрвөн хэсэг. */
export const GOODS_STEPS = ["Захиалсан", "Замд", "Ирсэн", "Авсан"] as const;

const TONE: Record<GoodsState, Tone> = { UNPAID: "warn", ORDERED: "info", ON_THE_WAY: "info", ARRIVED: "ok", TAKEN: "neutral", CANCELLED: "neutral" };

/** Төлөв, огноо нэг мөрөнд: «Ирсэн, 12-р сарын 27», «Замд, 1-р сарын 5-нд ирнэ», «2 нь ирсэн, 1 нь замд». */
export function goodsLine(row: Pick<CustomerGoods, "state" | "states" | "stateLabel" | "at" | "eta" | "refundPayoutOn" | "refundPaid">): { tone: Tone; text: string } {
  const eta = row.eta && `${row.eta.to ? rangeLabel(row.eta.from, row.eta.to) : dayLabel(row.eta.from)}-нд ирнэ`;
  const when = row.states.length > 1 ? eta : (eta ?? (row.at && dayLabel(row.at)));
  const refund = row.state === "CANCELLED" && row.refundPayoutOn ? refundPayoutLabel(row.refundPayoutOn, row.refundPaid) : null;
  return { tone: refund && row.refundPaid ? "ok" : TONE[row.state], text: [row.stateLabel, refund ?? when].filter(Boolean).join(", ") };
}

/** Хүргүүлэхээр сонгосон ширхэг хаана явна. */
export function deliveryLine({ delivery }: Pick<CustomerGoods, "delivery">): string | null {
  if (!delivery) return null;
  if (delivery.out === 0) return "Хүргэлтэд бэлдэж байна";
  return delivery.out >= delivery.qty ? "Жолоочид өгсөн" : `${delivery.out} нь жолоочид өгсөн, ${delivery.qty - delivery.out} нь бэлдэгдэж байна`;
}

/** «Төлөх үлдэгдэл», карго, лизингийн ойрын төлөлт. */
export const balanceText = (row: GoodsBalance): { title: string; amount: string } => ({
  title: row.kind === "GOODS" ? "Төлөх үлдэгдэл" : row.kind === "CARGO" ? "Карго, хураамж" : row.late ? "Лизингийн төлөлт, хугацаа хэтэрсэн" : `Лизингийн төлөлт${row.dueDay ? `, ${dayLabel(row.dueDay)}` : ""}`,
  amount: money(row.amount),
});

/** Авах аргыг нь одоо сонгож болох мөр. Лизингийн үлдэгдэлтэй бараа сонгогдохгүй. */
export const canPick = (order: MyOrder, item: OrderItem): boolean => order.canChooseFulfilment && itemNeedsFulfilment(item) && !leasingHoldsGoods(order);

/** Энэ захиалгын бэлдэж байгаа, гараагүй бараа: шинэ хаяг бичвэл тийш хамт очно. Ижил хаяг бол хоосон. */
export function movedGoods(order: MyOrder, place: { district: string | null; khoroo: string; address: string }): string[] {
  const now = order.delivery;
  if (!now || (now.district === place.district && (now.khoroo ?? "") === place.khoroo.trim() && (now.addressText ?? "") === place.address.trim())) return [];
  return order.items.filter((item) => !item.cancelled && item.fulfilment === "DELIVERY" && (item.pickableQty ?? 0) > (order.withCourier?.[item.id] ?? 0)).map((item) => item.name);
}
