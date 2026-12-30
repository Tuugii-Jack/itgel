import type { AdminDelivery, Courier } from "@/types";

/** Хүргэгчгүй мөрийн түлхүүр. */
export const NO_COURIER = "none";
/** Шүүлт, бүлэглэлтийн түлхүүр: бүртгэлтэй хүргэгч, өмнө бичсэн нэр, эсвэл хуваарилаагүй. */
export const courierKey = (row: Pick<AdminDelivery, "courierId" | "courierName">): string => row.courierId ?? (row.courierName?.trim() ? `name:${row.courierName.trim()}` : NO_COURIER);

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

/** Хариуцах газрыг товчоор: аймаг бүгд нэг хүнд бол нэг үгээр. */
export function areasText(areas: string[], aimags: string[]): string {
  const all = aimags.length > 0 && aimags.every((place) => areas.includes(place));
  return [...areas.filter((place) => !all || !aimags.includes(place)), ...(all ? ["бүх аймаг"] : [])].join(", ");
}
