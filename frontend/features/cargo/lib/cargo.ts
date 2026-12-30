import { dayKey, dayLabel, daysBetween, recentLabel } from "@/lib/format";
import type { CargoDay, CargoPerson, CargoSmsState, CargoStage } from "@/types";

/** «Ачаа»-гийн дүрэм, бичвэр. React-гүй, тестлэгдэнэ. */
export type CargoTab = CargoStage | "sms";
export const CARGO_TABS: readonly { id: CargoTab; label: string }[] = [{ id: "print", label: "Хэвлэх" }, { id: "transit", label: "Замд" }, { id: "arrived", label: "Ирсэн" }, { id: "sms", label: "SMS" }];
export const cargoTabOf = (raw: string): CargoTab => CARGO_TABS.find((tab) => tab.id === raw)?.id ?? "print";
export const cargoHref = (stage: CargoTab, roundId?: string): string => `/workspace/shop/cargo?stage=${stage}${roundId ? `&good=${encodeURIComponent(roundId)}` : ""}`;

/** «Бараагаар»-т тэр бараа, захиалсан хүмүүс нь нээлттэй. */
export const productHref = (roundId: string): string => `/workspace/shop/orders/by-product?state=closed&good=${encodeURIComponent(roundId)}`;

const noon = (day: string) => new Date(`${day}T12:00:00+08:00`);
const DONE: Record<CargoTab, string> = { print: "хаагдсан", transit: "гарсан", arrived: "ирсэн", sms: "ирсэн" };
/** «Өчигдөр хаагдсан», «12-р сарын 9-нд хаагдсан». Замд яваа нь хоногоороо: «15 хоносон». */
export function dayTitle(stage: CargoTab, day: string | null, now: Date = new Date()): string {
  if (day === null) return stage === "sms" || stage === "arrived" ? "Ирсэн огноо нь бүртгэгдээгүй" : "Огноогүй";
  const ago = -daysBetween(noon(day), now);
  if (stage === "transit" && ago > 0) return `${ago} хоносон`;
  return `${ago === 0 ? "Өнөөдөр" : ago === 1 ? "Өчигдөр" : `${dayLabel(noon(day))}-нд`} ${DONE[stage]}`;
}
/** Замд яваа мөрийн хоёр дахь хэсэг: хэзээ гарсан. */
export const shippedText = (day: string | null, now: Date = new Date()): string => (day && daysBetween(noon(day), now) < 0 ? `${dayLabel(noon(day))}-нд гарсан` : "");

export const piecesIn = (goods: readonly { qty: number }[]): number => goods.reduce((sum, one) => sum + one.qty, 0);
export const countText = (goods: readonly { qty: number }[]): string => `${goods.length} бараа, ${piecesIn(goods)} ш`;
export const goodsOf = (days: readonly CargoDay[]): CargoDay["goods"] => days.flatMap((day) => day.goods);
export const dayId = (day: string | null): string => day ?? "none";
/** Барааны холбоос гаргалтаар нь: ирсэн хэсэгт нэг гаргалт хэд хэдэн ирэлттэй. */
export const isGood = (id: string, roundId: string): boolean => id === roundId || id.split(":")[1] === roundId;

/** Нэг хүсэлтэд багтах хэсгүүд. */
export function chunksOf<T>(rows: readonly T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(rows.length / size) }, (_, i) => rows.slice(i * size, (i + 1) * size));
}

/** Хүлээсэн хугацаа: «Сая», «3 цаг», «5 хоног». Хоног нь хуанлийн өдрөөр: агуулахын мөнгө ч тэгж тоологдоно. */
export function waitedText(since: string | null, now: Date = new Date()): string {
  if (!since) return "Огноогүй";
  const hours = Math.floor((now.getTime() - new Date(since).getTime()) / 3_600_000), days = -daysBetween(since, now);
  return hours < 1 ? "Сая" : hours < 24 ? `${hours} цаг` : `${Math.max(1, days)} хоног`;
}
export function smsText(person: Pick<CargoPerson, "sms" | "smsAt" | "smsFailed">, now: Date = new Date()): string {
  const text: Record<CargoSmsState, string> = { none: person.smsFailed ? "Явсангүй" : "Яваагүй", new: "Шинэ бараанд яваагүй", sent: person.smsAt ? recentLabel(person.smsAt, now) : "Явсан", waiting: "Явсан эсэх тодорхойгүй", no_phone: "Утасгүй" };
  return text[person.sms];
}
/** Агуулахын мөнгө: дүн, эсвэл үлдсэн үнэгүй хоног. Хүргүүлэх бараанд байхгүй. */
export function storageText(person: Pick<CargoPerson, "storageDue" | "freeDaysLeft" | "delivery">, money: (amount: number) => string): string {
  if (person.storageDue > 0) return money(person.storageDue);
  if (person.freeDaysLeft === null) return person.delivery ? "Хүргэлтээр" : "Үнэгүй";
  return person.freeDaysLeft > 0 ? `${person.freeDaysLeft} хоног үнэгүй` : "Үнэгүй хоног дууссан";
}
/** «Модон ор, 2 ш», олон бол «3 бараа, 4 ш». */
export const goodsText = (person: Pick<CargoPerson, "names" | "pieces">): string => `${person.names.length === 1 ? person.names[0] : `${person.names.length} бараа`}, ${person.pieces} ш`;

export type PeopleFilter = "" | "unsent" | "storage";
export const PEOPLE_FILTERS: readonly { id: PeopleFilter; label: string }[] = [{ id: "", label: "Бүгд" }, { id: "unsent", label: "SMS яваагүй" }, { id: "storage", label: "Агуулахын мөнгөтэй" }];
/** Одоо SMS явуулж болох: огт яваагүй, эсвэл дараа нь шинэ бараа нь ирсэн. */
export const unsent = (person: Pick<CargoPerson, "sms">): boolean => person.sms === "none" || person.sms === "new";
const digits = (text: string) => text.replace(/\D/g, "");
export function filterPeople(people: readonly CargoPerson[], filter: PeopleFilter, q: string): CargoPerson[] {
  const terms = q.trim().toLocaleLowerCase("mn").split(/\s+/).filter(Boolean), phone = digits(q);
  return people.filter((person) => (filter === "unsent" ? unsent(person) : filter === "storage" ? person.storageDue > 0 : true)
    && (terms.length === 0 || (phone.length > 2 && phone.length === q.replace(/[\s-]/g, "").length && digits(person.phone ?? "").includes(phone))
      || terms.every((term) => `${person.name ?? ""} ${person.phone ?? ""} ${person.names.join(" ")}`.toLocaleLowerCase("mn").includes(term))));
}
/** Сүүлд бараа нь ирсэн өдрөөр, шинэ нь эхэндээ. Өдөр дотроо удаан хүлээсэн нь эхэндээ. */
export function peopleByDay(people: readonly CargoPerson[]): { day: string | null; people: CargoPerson[] }[] {
  const days = new Map<string | null, CargoPerson[]>();
  for (const person of people) days.set(person.day, [...(days.get(person.day) ?? []), person]);
  return [...days].sort(([a], [b]) => (b ?? "").localeCompare(a ?? "")).map(([day, own]) => ({ day, people: [...own].sort((a, b) => (a.since ?? "").localeCompare(b.since ?? "") || a.id.localeCompare(b.id)) }));
}
export const today = (now: Date = new Date()): string => dayKey(now);
