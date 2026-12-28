import type { PublicOrder } from "@/types";

/** Хүргэлтийн нөхцөл. Тодорхой өдөр, цаг хаана ч амлахгүй: дэлгүүр даяар энэ л бичвэр. */
export const DELIVERY_TERMS = "Каргогоо төлсний дараа 24–72 цагт хүргэнэ. Яг хэдэн цагт очихыг урьдчилж хэлэх боломжгүй. Ачаалал ихтэй үед 72 цагаас удаж болно.";
export const DELIVERY_BUSY = "Одоо хүргэлтийн ачаалал ихтэй байна. Хүргэлт 72 цагаас удаж болно.";
/** Захиалга нэг хүргэлтийн хаягтай: шинэ хаяг бичвэл бэлдэж байгаа, гараагүй бараа нь ч тийш очно. */
export function movedAlong(order: Pick<PublicOrder, "deliveries">, place: { district: string | null; khoroo: string; address: string }): string[] {
  const waiting = order.deliveries?.find((row) => row.stage === "chosen");
  if (!waiting || (waiting.district === place.district && (waiting.khoroo ?? "") === place.khoroo.trim() && (waiting.addressText ?? "") === place.address.trim())) return [];
  return waiting.items.map((item) => item.name);
}
export const DELIVERY_STEPS = ["Хүргэлт сонгосон", "Жолоочид өгсөн", "Таны гарт очсон"] as const;
