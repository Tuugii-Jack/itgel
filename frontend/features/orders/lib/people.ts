import { daysBetween, money, recentInline } from "@/lib/format";
import type { PeopleSub, PeopleTab, PersonRow } from "@/types";

/** Админы «Захиалга»: нэг хүн нэг мөр. Бичвэрүүд нэг газар, React-гүй. */
export const PEOPLE_TABS: readonly PeopleTab[] = ["ordered", "arrived", "taken"];
export const TAB_LABEL: Record<PeopleTab, string> = { ordered: "Захиалсан", arrived: "Ирсэн", taken: "Олгосон" };
export const SUB_LABEL: Record<PeopleSub, string> = { waiting: "Замд гараагүй", transit: "Замд", none: "Аргаа сонгоогүй", pickup: "Дэлгүүрээс авна", delivery: "Хүргэлтэд" };
export const SUBS_OF: Record<PeopleTab, readonly PeopleSub[]> = { ordered: ["waiting", "transit"], arrived: ["none", "pickup", "delivery"], taken: [] };

export const tabOf = (value: string): PeopleTab => PEOPLE_TABS.find((tab) => tab === value) ?? "ordered";
export const subOf = (tab: PeopleTab, value: string): PeopleSub | null => SUBS_OF[tab].find((sub) => sub === value) ?? null;

/** «2 замд гараагүй, 1 замд». Олгосонд дэд төлөв байхгүй. */
export const partsText = (row: Pick<PersonRow, "parts" | "pieces">): string =>
  row.parts.length > 0 ? row.parts.map(({ key, qty }) => `${qty} ${SUB_LABEL[key].toLowerCase()}`).join(", ") : `${row.pieces} ширхэг`;

/** «Захиалсан өнөөдөр 10:12», «3 хоног хүлээсэн», «Олгосон 12-р сарын 20». */
export function whenText(tab: PeopleTab, at: string, now: Date = new Date()): string {
  if (tab === "arrived") {
    const days = daysBetween(now, at);
    return days > 0 ? `${days} хоног хүлээсэн` : "Өнөөдөр ирсэн";
  }
  return `${tab === "taken" ? "Олгосон" : "Захиалсан"} ${recentInline(at, now)}`;
}

/** Дэлгүүрт авах нь эхэндээ. Лизингийн үлдэгдлийг дэлгүүрийнхтэй хольж нэрлэхгүй. */
export function payText(row: Pick<PersonRow, "due" | "shopDue" | "leasingDue">): { label: string; owes: boolean } {
  if (row.due <= 0) return { label: "Бүрэн төлсөн", owes: false };
  return { label: row.shopDue <= 0 && row.leasingDue > 0 ? `Лизингийн үлдэгдэл ${money(row.leasingDue)}` : `Үлдэгдэл ${money(row.due)}`, owes: true };
}

/** Дэлгүүрээс олгох зүйлтэй: зөвхөн хүргэлтийнхийг эндээс олгохгүй. */
export const toHand = (row: Pick<PersonRow, "parts">): boolean => row.parts.some((part) => part.key === "none" || part.key === "pickup");

export const EMPTY_TEXT: Record<PeopleTab, string> = { ordered: "Захиалсан бараатай хүн алга.", arrived: "Ирээд олгоогүй бараа алга.", taken: "Олгосон бараа алга." };
