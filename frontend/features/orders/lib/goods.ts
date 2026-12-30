import type { Tone } from "@/components/ui";
import { dayLabel, money, refundPayoutLabel } from "@/lib/format";
import type { CustomerGoods, GoodsBalance, GoodsState } from "@/types";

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

/** Замд яваа бараа: ирэх өдөр хэлэхгүй, ирмэгц мэдэгдэнэ. */
export const ON_ARRIVAL = "Ирэхэд SMS очно";

/** Төлөв, огноо нэг мөрөнд: «Ирсэн, 12-р сарын 27», «Замд. Ирэхэд SMS очно», «2 нь ирсэн, 1 нь замд». */
export function goodsLine(row: Pick<CustomerGoods, "state" | "states" | "stateLabel" | "at" | "refundPayoutOn" | "refundPaid">): { tone: Tone; text: string } {
  if (row.states.length === 1 && row.state === "ON_THE_WAY") return { tone: TONE.ON_THE_WAY, text: `${row.stateLabel}. ${ON_ARRIVAL}` };
  const when = row.states.length > 1 ? null : row.at && dayLabel(row.at);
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
  title: row.kind === "GOODS" ? "Төлөх үлдэгдэл" : row.kind === "CARGO" ? (row.atStore ? "Карго, дэлгүүрт төлнө" : "Карго, хураамж") : row.late ? "Лизингийн төлөлт, хугацаа хэтэрсэн" : `Лизингийн төлөлт${row.dueDay ? `, ${dayLabel(row.dueDay)}` : ""}`,
  amount: money(row.amount),
});
