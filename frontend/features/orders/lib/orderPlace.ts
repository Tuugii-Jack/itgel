import type { PeopleSub, PeopleTab } from "@/types";

export type OrderPlace =
  /** Хүнээр нэгтгэсэн гурван цэс. `from` — хуучин холбоосоос ирсэн: хаягийг шинэ цэснийхээр солино. */
  | { view: "people"; from?: { tab: PeopleTab; sub: PeopleSub | null } }
  /** «…» → Төлөөгүй, Цуцлагдсан: табгүй энгийн жагсаалт. */
  | { view: "unpaid" | "cancelled" }
  /** Захиалгаар нь харах жагсаалт: шалгах төлбөр, устсан, багцаар, олноор үйлдэл. */
  | { view: "list" };

const PLACE: Record<string, { tab: PeopleTab; sub: PeopleSub | null }> = {
  CONFIRMED: { tab: "ordered", sub: "waiting" }, IN_BATCH: { tab: "ordered", sub: "waiting" }, IN_TRANSIT: { tab: "ordered", sub: "transit" },
  ARRIVED: { tab: "arrived", sub: null }, HANDED_OVER: { tab: "taken", sub: null },
};

/** Хаяг аль хуудсыг нээх вэ. Ижил утгатай цэсгүй хуучин холбоос захиалгаар нь харах жагсаалтдаа үлдэнэ. */
export function orderPlace(get: (key: string) => string | null): OrderPlace {
  if (["list", "batch", "claimed", "deleted"].some(get)) return { view: "list" };
  const status = get("status"), stage = get("stage");
  if (stage === "cancelled" || status === "CANCELLED") return { view: "cancelled" };
  if (status === "NEW") return { view: "unpaid" };
  // «Олгосон, төлбөр дутуу»: «Олгосон» цэс бүтэн төлснийг ч харуулдаг тул таарахгүй.
  if (stage === "active" && status === "HANDED_OVER") return { view: "list" };
  if (stage === "done") return { view: "people", from: PLACE.HANDED_OVER };
  const from = status && Object.hasOwn(PLACE, status) ? PLACE[status] : undefined;
  return from ? { view: "people", from } : { view: status || stage ? "list" : "people" };
}
