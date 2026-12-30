import { dayTitle } from "@/features/cargo/lib/cargo";
import { dayLabel, daysBetween } from "@/lib/format";
import type { OrdersByProductRow, ProductTab } from "@/types";

/** «Бараагаар» хуудасны дүрэм, бичвэр. React-гүй, тестлэгдэнэ. */
export const PRODUCT_TABS: readonly { id: ProductTab; label: string }[] = [{ id: "open", label: "Захиалга авч байгаа" }, { id: "closed", label: "Хаагдсан" }];
/** Анхдагч нь «Захиалга авч байгаа». Хуучин холбоосын «Замд гараагүй», «Замд», «Бүгд» нь «Хаагдсан»-д. */
export const productTabOf = (state: string, closed = ""): ProductTab => (state === "closed" || state === "waiting" || state === "transit" || state === "all" || (state === "" && closed !== "" && closed !== "open") ? "closed" : "open");

/** Өдрийн мөр: «Маргааш хаагдана», «Өчигдөр хаагдсан». */
export function productDayTitle(tab: ProductTab, day: string | null, now: Date = new Date()): string {
  if (day === null) return "Бэлэн бараа";
  if (tab === "closed") return dayTitle("print", day, now);
  const at = new Date(`${day}T12:00:00+08:00`), ahead = daysBetween(at, now);
  return `${ahead === 0 ? "Өнөөдөр" : ahead === 1 ? "Маргааш" : `${dayLabel(at)}-нд`} хаагдана`;
}

/** «Одоо хаана»: «Ачаа»-гийн алхмын дугаар, нэрээр. Захиалга авч байгаа, бэлэн бараа ачаанд байхгүй. */
export function placeOf(row: Pick<OrdersByProductRow, "state" | "arrivedQty">): { stage: "print" | "transit" | "arrived"; text: string } | null {
  if (row.state === "waiting") return { stage: "print", text: "1. Хэвлэх" };
  if (row.state === "transit") return { stage: "transit", text: row.arrivedQty > 0 ? `2. Замд, ${row.arrivedQty} ирсэн` : "2. Замд" };
  return row.state === "arrived" ? { stage: "arrived", text: "3. Ирсэн" } : null;
}
