import type { AdminDelivery, DeliveryHistory } from "@/types";

/** Сарын хүснэгтийн нүд: Даваагаас эхэлнэ, хоосон нүд нь null. */
export function monthCells(year: number, month: number): (number | null)[] {
  const last = new Date(year, month, 0).getDate();
  const lead = (new Date(year, month - 1, 1).getDay() + 6) % 7;
  const cells: (number | null)[] = [...Array<number | null>(lead).fill(null), ...Array.from({ length: last }, (_, i) => i + 1)];
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

/** Мэдэгдэж байгаа хүргэгчдийн нэр: бичихэд санал болгоно. Сервер тусдаа жагсаалтгүй. */
export function courierNames(history: DeliveryHistory | null, rows: AdminDelivery[]): string[] {
  const names = new Set<string>();
  for (const day of history?.days ?? []) for (const courier of day.couriers) names.add(courier.name);
  for (const row of rows) if (row.courierName?.trim()) names.add(row.courierName.trim());
  return [...names].sort((a, b) => a.localeCompare(b, "mn"));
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
