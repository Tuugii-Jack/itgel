import type { Settings } from "@/types";

export const SECTIONS = [
  { id: "store", label: "Дэлгүүр" }, { id: "payment", label: "Төлбөр, агуулах" }, { id: "delivery", label: "Хүргэлт" }, { id: "automation", label: "Автомат үйлдэл" },
  { id: "account", label: "Ажилтнууд" }, { id: "sms", label: "SMS" }, { id: "history", label: "Өөрчлөлтийн түүх" },
] as const;
export type SectionId = (typeof SECTIONS)[number]["id"];

type TextKey = "storeName" | "phone" | "address" | "workHours" | "facebookUrl" | "bankName" | "bankAccountNumber" | "bankAccountName" | "paymentNote";
type NumberKey = "unpaidCancelHours" | "storageFreeDays" | "storageFeePerDay";
export type SettingsForm = Record<TextKey | NumberKey, string> & {
  autoCloseOnDeadline: boolean;
  /** Хоосон — хариуцагчгүй. */
  leasingSettlementAdminId: string;
  districts: string[];
  /** Гараар бичиж буй дүүргүүд: хадгалахад `districts`-тэй нийлнэ. */
  moreDistricts: string[];
};
/** Зөвхөн энэ хүний өөрчилсөн талбарууд. Бусад нь серверийнхээр үлдэж, хадгалахад илгээгдэхгүй. */
export type SettingsEdits = Partial<SettingsForm>;

const NUMBERS: Record<NumberKey, { label: string; max: number }> = {
  unpaidCancelHours: { label: "Төлөөгүй захиалгыг цуцлах хугацаа", max: 720 },
  storageFreeDays: { label: "Үнэгүй хадгалах хоног", max: 365 },
  storageFeePerDay: { label: "Хадгалалтын хураамж", max: 1_000_000 },
};
const SECTION_OF: Record<keyof SettingsForm, SectionId> = {
  storeName: "store", phone: "store", address: "store", workHours: "store", facebookUrl: "store",
  bankName: "payment", bankAccountNumber: "payment", bankAccountName: "payment", paymentNote: "payment", unpaidCancelHours: "payment", storageFreeDays: "payment", storageFeePerDay: "payment", leasingSettlementAdminId: "payment",
  districts: "delivery", moreDistricts: "delivery", autoCloseOnDeadline: "automation",
};

const districtsOf = (settings: Settings) => Object.keys(settings.deliveryFees ?? {});

export function settingsForm(saved: Settings, edits: SettingsEdits): SettingsForm {
  return {
    storeName: saved.storeName, phone: saved.phone, address: saved.address, workHours: saved.workHours, facebookUrl: saved.facebookUrl,
    bankName: saved.bankName, bankAccountNumber: saved.bankAccountNumber, bankAccountName: saved.bankAccountName, paymentNote: saved.paymentNote,
    unpaidCancelHours: String(saved.unpaidCancelHours), storageFreeDays: String(saved.storageFreeDays), storageFeePerDay: saved.storageFeePerDay.toLocaleString("en-US"),
    autoCloseOnDeadline: saved.autoCloseOnDeadline, leasingSettlementAdminId: saved.leasingSettlementAdminId ?? "", districts: districtsOf(saved), moreDistricts: [], ...edits,
  };
}

/** «1,500», «1500». Хоосон, бутархай, хасах тоо — null: хоосон талбар цуцлалт, хураамжийг чимээгүй унтраахгүй. */
export function wholeNumber(text: string, max: number): number | null {
  const plain = text.trim();
  if (!/^\d+$/.test(plain) && !/^\d{1,3}(,\d{3})+$/.test(plain)) return null;
  const value = Number(plain.replaceAll(",", ""));
  return value <= max ? value : null;
}

/**
 * Хадгалах бие: зөвхөн өөрчлөгдсөн талбар. Бусдыг илгээвэл өөр ажилтны энэ хооронд хийсэн өөрчлөлтийг хуучин
 * утгаар дарж бичнэ. `problem` — илгээж болохгүй утга.
 */
export function settingsChanges(saved: Settings, edits: SettingsEdits): { body: Partial<Settings>; sections: SectionId[]; problem: string | null } {
  const body: Partial<Settings> = {};
  const sections = new Set<SectionId>();
  let problem: string | null = null;
  const form = settingsForm(saved, edits);
  for (const key of Object.keys(edits) as (keyof SettingsForm)[]) {
    if (key === "districts" || key === "moreDistricts") {
      const names = [...new Set([...form.districts, ...form.moreDistricts].map((name) => name.trim()).filter(Boolean))];
      const before = new Set(districtsOf(saved));
      if (names.length === before.size && names.every((name) => before.has(name))) continue;
      body.deliveryFees = Object.fromEntries(names.map((name) => [name, 0]));
    } else if (key in NUMBERS) {
      const { label, max } = NUMBERS[key as NumberKey];
      const value = wholeNumber(form[key as NumberKey], max);
      if (value === saved[key as NumberKey]) continue;
      if (value === null) problem ??= `${label}: 0-ээс ${max.toLocaleString("en-US")} хүртэл бүхэл тоо бичнэ үү.`;
      else body[key as NumberKey] = value;
    } else if (key === "autoCloseOnDeadline") {
      if (form[key] === saved[key]) continue;
      body[key] = form[key];
    } else if (key === "leasingSettlementAdminId") {
      if (form[key] === (saved[key] ?? "")) continue;
      body[key] = form[key] || null;
    } else {
      const text = key as TextKey;
      if (form[text] === saved[text]) continue;
      body[text] = form[text];
    }
    sections.add(SECTION_OF[key]);
  }
  return { body, sections: SECTIONS.map((section) => section.id).filter((id) => sections.has(id)), problem };
}

/** Хадгалагдсан талбарыг хасна. Хадгалж байх хугацаанд дахин бичсэн нь үлдэнэ. */
export function withoutSaved(edits: SettingsEdits, sent: SettingsEdits): SettingsEdits {
  return Object.fromEntries(Object.entries(edits).filter(([key, value]) => value !== sent[key as keyof SettingsForm])) as SettingsEdits;
}
