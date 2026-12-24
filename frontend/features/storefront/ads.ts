import { SITE_URL } from "@/lib/seo";

/** Зургаа хүлээж буй ноорог зар. Сервер зургийг зөвхөн үүссэн зарт хүлээж авдаг тул эхлээд үүгээр үүсгэнэ. */
export const PENDING_IMAGE = "https://placehold.co/1200x400?text=Uploading";
export const hasImage = (ad: { imageUrl: string }) => Boolean(ad.imageUrl) && ad.imageUrl !== PENDING_IMAGE;

export const AD_TARGETS = [
  { id: "none", label: "Хаашаа ч орохгүй" }, { id: "order", label: "Захиалгын бараа" }, { id: "ready", label: "Бэлэн бараа" }, { id: "other", label: "Өөр холбоос" },
] as const;
export type AdTarget = (typeof AD_TARGETS)[number]["id"];
const PRESET: Partial<Record<AdTarget, string>> = { order: "/order", ready: "/#ready" };

/** Дэлгүүрийн өөрийн хаягийг богиноор: «https://itgelshop.mn/order» → «/order». */
const short = (url: string) => (url.startsWith(`${SITE_URL}/`) ? url.slice(SITE_URL.length) : url);

export function readLink(url: string | null): { target: AdTarget; other: string } {
  const text = short(url?.trim() ?? "");
  if (!text) return { target: "none", other: "" };
  if (text === PRESET.order) return { target: "order", other: "" };
  if (text === PRESET.ready) return { target: "ready", other: "" };
  return { target: "other", other: url!.trim() };
}

/** Серверт илгээх холбоос. Сервер зөвхөн бүтэн хаяг авдаг тул «/p/…»-г бүтэн болгоно. `undefined` — буруу хаяг. */
export function writeLink(target: AdTarget, other: string): string | null | undefined {
  const text = PRESET[target] ?? (target === "other" ? other.trim() : "");
  if (!text) return target === "none" ? null : undefined;
  if (text.startsWith("/")) return SITE_URL + text;
  if (!/^https?:\/\/\S+\.\S+$/.test(text)) return undefined;
  // `URL.canParse` iOS 16-д байхгүй.
  try {
    new URL(text);
    return text;
  } catch {
    return undefined;
  }
}

export function linkLabel(url: string | null): string {
  const { target, other } = readLink(url);
  if (target === "none") return "Холбоосгүй";
  return target === "other" ? short(other).replace(/^https?:\/\//, "") : `${AD_TARGETS.find((entry) => entry.id === target)!.label} руу`;
}
