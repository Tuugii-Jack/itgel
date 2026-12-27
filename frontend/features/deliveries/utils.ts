import { areaOf } from "@/lib/locations";
import type { AdminDelivery, Courier } from "@/types";

/** Сарын хүснэгтийн нүд: Даваагаас эхэлнэ, хоосон нүд нь null. */
export function monthCells(year: number, month: number): (number | null)[] {
  const last = new Date(year, month, 0).getDate();
  const lead = (new Date(year, month - 1, 1).getDay() + 6) % 7;
  const cells: (number | null)[] = [...Array<number | null>(lead).fill(null), ...Array.from({ length: last }, (_, i) => i + 1)];
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

/** Хүргэгчгүй мөрийн түлхүүр. */
export const NO_COURIER = "none";
/** Шүүлт, бүлэглэлтийн түлхүүр: бүртгэлтэй хүргэгч, өмнө бичсэн нэр, эсвэл хуваарилаагүй. */
export const courierKey = (row: Pick<AdminDelivery, "courierId" | "courierName">): string => row.courierId ?? (row.courierName?.trim() ? `name:${row.courierName.trim()}` : NO_COURIER);

/** Жагсаалтын хүргэгчийн шүүлт. «Хуваарилаагүй» нь хүргэгч хүлээж байгааг л: хүргэгдсэнд оноох юм үлдээгүй. */
export const ofCourier = (rows: AdminDelivery[], key: string, status: StatusFilter): AdminDelivery[] =>
  rows.filter((row) => courierKey(row) === key && (key !== NO_COURIER || status === "DELIVERED" || row.status !== "DELIVERED"));

export type CourierGroup = { key: string; name: string; rows: AdminDelivery[] };
/** Хүргэгч бүрээр, нэрийн дарааллаар. «Хуваарилаагүй» төгсгөлд. `couriers` — мөргүй байсан ч гарах хүмүүс. */
export function groupByCourier(rows: AdminDelivery[], couriers: readonly Pick<Courier, "id" | "name">[] = []): CourierGroup[] {
  const groups = new Map<string, CourierGroup>(couriers.map(({ id, name }) => [id, { key: id, name, rows: [] }]));
  for (const row of rows) {
    const key = courierKey(row), group = groups.get(key);
    if (group) group.rows.push(row);
    else groups.set(key, { key, name: key === NO_COURIER ? "Хуваарилаагүй" : row.courierName!.trim(), rows: [row] });
  }
  return [...groups.values()].sort((a, b) => Number(a.key === NO_COURIER) - Number(b.key === NO_COURIER) || a.name.localeCompare(b.name, "mn"));
}

/** «Баянгол 2, Налайх 1»: хүргэгч хүлээж байгаа хүргэлтүүд дүүргээр. */
export function waitingPlaces(rows: AdminDelivery[]): { place: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const row of rows) if (row.status !== "DELIVERED" && courierKey(row) === NO_COURIER) counts.set(areaOf(row.district), (counts.get(areaOf(row.district)) ?? 0) + 1);
  return [...counts].map(([place, count]) => ({ place, count })).sort((a, b) => b.count - a.count || a.place.localeCompare(b.place, "mn"));
}

/** Хариуцах газрыг товчоор: аймаг бүгд нэг хүнд бол нэг үгээр. */
export function areasText(areas: string[], aimags: string[]): string {
  const all = aimags.length > 0 && aimags.every((place) => areas.includes(place));
  return [...areas.filter((place) => !all || !aimags.includes(place)), ...(all ? ["бүх аймаг"] : [])].join(", ");
}

export type StatusFilter = "" | "OPEN" | "PENDING" | "ASSIGNED" | "DELIVERED";
export type DeliveryFilter = { status: StatusFilter; zone: "" | "city" | "aimag"; q: string };

/** Дүүргийн шүүлтээс өмнөх мөрүүд: дүүрэг бүрийн тоо эндээс гарна. */
export function filterDeliveries(rows: AdminDelivery[], { status, zone, q }: DeliveryFilter, zoneOf: (district: string) => string): AdminDelivery[] {
  const needle = q.trim().toLowerCase();
  return rows.filter((row) => (status !== "OPEN" || row.status !== "DELIVERED") && (!zone || zoneOf(row.district) === zone)
    && (!needle || [row.order.code, row.order.customer.name, row.order.customer.phone, row.addressText, row.courierName].some((text) => text?.toLowerCase().includes(needle))));
}

/** Хүргэх хүнд өгөх жагсаалт: хүргэсэн нь орохгүй. Зөвхөн хүргэснийг харж байгаа бол тэр чигээрээ. */
export const printable = (rows: AdminDelivery[]) => (rows.every((row) => row.status === "DELIVERED") ? rows : rows.filter((row) => row.status !== "DELIVERED"));
