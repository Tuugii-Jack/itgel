import { wholeNumber } from "@/features/settings/form";
import type { LeasingSettings } from "@/types";

export const SECTIONS = [
  { id: "terms", label: "Шимтгэл, хуваарь" }, { id: "contact", label: "Холбоо барих" }, { id: "payment", label: "Данс" }, { id: "copy", label: "Нөхцөл" }, { id: "sms", label: "SMS загвар" }, { id: "preview", label: "Тооцоо турших" },
] as const;
export type SectionId = (typeof SECTIONS)[number]["id"];

type Tier = LeasingSettings["feeTiers"][number];
export type TierRow = { min: string; rate: string };
/** Текст талбар бүр: хэсэг, нэр, серверийн хязгаар (backend/src/routes/leasing/settings.ts). */
const TEXTS = {
  publicName: ["contact", "Харагдах нэр", 80], contactPhone: ["contact", "Утас", 20], chatUrl: ["contact", "Чатын холбоос", 300],
  bankName: ["payment", "Банк", 60], bankAccountNumber: ["payment", "Дансны дугаар", 40], bankAccountName: ["payment", "Хүлээн авагч", 80], paymentNote: ["payment", "Нэмэлт заавар", 300],
  choiceHint: ["copy", "Сагсан дээрх тайлбар", 400], termsTitle: ["copy", "Гарчиг", 80], termsBody: ["copy", "Дэлгэрэнгүй", 2000],
  smsDueToday: ["sms", "Өнөөдөр төлөх", 400], smsOverdue: ["sms", "Хоцорсон", 400], smsArrivedUnpaid: ["sms", "Бараа ирсэн, төлөөгүй", 400],
} as const satisfies Record<string, readonly [SectionId, string, number]>;
export type TextKey = keyof typeof TEXTS;
export const maxOf = (key: TextKey): number => TEXTS[key][2];
export const nameOf = (key: TextKey): string => TEXTS[key][1];

export type LeasingForm = Record<TextKey, string> & { tiers: TierRow[]; gaps: string[] };
export type LeasingEdits = Partial<LeasingForm>;
export type LeasingBody = Partial<Record<TextKey, string>> & { feeTiers?: Tier[]; payGaps?: number[] };

const MIN_MAX = 100_000_000, TIERS_MAX = 12, GAP_MAX = 60, DAYS = { min: 7, max: 90 };
export const tierRows = (tiers: Tier[]): TierRow[] => [...tiers].sort((a, b) => b.minAmount - a.minAmount).map((tier) => ({ min: tier.minAmount.toLocaleString("en-US"), rate: String(tier.ratePercent) }));

export function leasingForm(saved: LeasingSettings, edits: LeasingEdits): LeasingForm {
  const texts = Object.fromEntries((Object.keys(TEXTS) as TextKey[]).map((key) => [key, saved[key] ?? ""])) as Record<TextKey, string>;
  return { ...texts, tiers: tierRows(saved.feeTiers), gaps: saved.payGaps.map(String), ...edits };
}

/** Хоосон, буруу бичсэн нүдийг 0 гэж ойлгохгүй: шимтгэл, хугацаа чимээгүй өөрчлөгдөхгүй. */
export function readTiers(rows: TierRow[]): { tiers: Tier[] } | { problem: string } {
  const tiers: Tier[] = [];
  for (const { min, rate } of rows) {
    const minAmount = wholeNumber(min, MIN_MAX), text = rate.trim().replace(",", ".");
    if (minAmount === null) return { problem: `Шатлалын үнийг 0-ээс ${MIN_MAX.toLocaleString("en-US")} хүртэл бүхэл тоогоор бичнэ үү.` };
    const ratePercent = /^\d{1,3}(\.\d+)?$/.test(text) ? Number(text) : 0;
    if (ratePercent < 0.1 || ratePercent > 100) return { problem: "Шимтгэлийн хувийг 0.1-ээс 100 хүртэл бичнэ үү." };
    if (tiers.some((tier) => tier.minAmount === minAmount)) return { problem: `${minAmount.toLocaleString("en-US")}₮-өөс дээш гэсэн хоёр мөр байна.` };
    tiers.push({ minAmount, ratePercent });
  }
  if (tiers.length > TIERS_MAX) return { problem: `Шатлал ${TIERS_MAX}-оос олон байна.` };
  return tiers.some((tier) => tier.minAmount === 0) ? { tiers } : { problem: "0₮-өөс эхэлсэн мөр заавал байна: хамгийн бага үнийн хувь." };
}

export function readGaps(texts: string[]): { gaps: number[] } | { problem: string } {
  const gaps = texts.map((text) => wholeNumber(text, GAP_MAX));
  if (gaps.some((days) => days === null || days < 1)) return { problem: `Хоног бүрийг 1-ээс ${GAP_MAX} хүртэл бүхэл тоогоор бичнэ үү.` };
  const total = (gaps as number[]).reduce((sum, days) => sum + days, 0);
  return total < DAYS.min || total > DAYS.max ? { problem: `Нийт хугацаа ${DAYS.min}-оос ${DAYS.max} хоног байна. Одоо ${total} хоног.` } : { gaps: gaps as number[] };
}

const sorted = (tiers: Tier[]) => JSON.stringify([...tiers].sort((a, b) => b.minAmount - a.minAmount).map((tier) => [tier.minAmount, tier.ratePercent]));

/** Хадгалах бие: зөвхөн өөрчлөгдсөн талбар. Бусдыг илгээвэл өөр хүний энэ хооронд хийсэн өөрчлөлтийг дарж бичнэ. */
export function leasingChanges(saved: LeasingSettings, edits: LeasingEdits): { body: LeasingBody; sections: SectionId[]; problem: string | null } {
  const body: LeasingBody = {};
  const sections = new Set<SectionId>();
  let problem: string | null = null;
  for (const key of Object.keys(edits) as (keyof LeasingForm)[]) {
    if (key === "tiers") {
      const read = readTiers(edits.tiers!);
      if ("tiers" in read && sorted(read.tiers) === sorted(saved.feeTiers)) continue;
      if ("problem" in read) problem ??= read.problem; else body.feeTiers = read.tiers;
      sections.add("terms");
    } else if (key === "gaps") {
      const read = readGaps(edits.gaps!);
      if ("gaps" in read && JSON.stringify(read.gaps) === JSON.stringify(saved.payGaps)) continue;
      if ("problem" in read) problem ??= read.problem; else body.payGaps = read.gaps;
      sections.add("terms");
    } else {
      const text = edits[key]!, [section, name, max] = TEXTS[key];
      if (text === (saved[key] ?? "")) continue;
      if (text.length > max) problem ??= `«${name}» ${max} тэмдэгтээс урт байна. Одоо ${text.length}.`;
      body[key] = text;
      sections.add(section);
    }
  }
  return { body, sections: SECTIONS.map((section) => section.id).filter((id) => sections.has(id)), problem };
}
