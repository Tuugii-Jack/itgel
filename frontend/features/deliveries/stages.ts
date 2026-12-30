import { dayTimeLabel } from "@/lib/format";
import type { AdminDelivery, StageDelivery } from "@/types";
import type { GiveDelivery } from "./api";

export const WARN_HOURS = 48, LATE_HOURS = 72;
export type Age = "ok" | "warn" | "late";
/** Хугацаа эхэлснээс хойш өнгөрсөн бүтэн цаг. */
export const hoursSince = (iso: string, until: number): number => Math.max(0, Math.floor((until - Date.parse(iso)) / 3_600_000));
export const ageOf = (hours: number): Age => (hours >= LATE_HOURS ? "late" : hours >= WARN_HOURS ? "warn" : "ok");
export const ageText = (hours: number): string => (hours < 1 ? "1 цаг болоогүй" : `${hours} цаг болсон`);

/** Хамт өгсөн хүргэлтүүд: хүргэгч, өгсөн цагаар. Мөрийн дараалал (удсан нь дээрээ) хэвээр. */
export type TripGroup = { key: string; name: string; givenAt: string; rows: StageDelivery[] };
export function tripGroups(rows: StageDelivery[]): TripGroup[] {
  const groups = new Map<string, TripGroup>();
  for (const row of rows) {
    const key = `${row.batchId}|${row.courierId ?? row.courierName}`, group = groups.get(key);
    if (group) group.rows.push(row);
    else groups.set(key, { key, name: row.courierName ?? "", givenAt: row.givenAt!, rows: [row] });
  }
  return [...groups.values()];
}

/** Төлбөр хүлээж байна: бүрэн төлөх хүртэл жолоочид өгөхгүй, хугацаа нь эхлээгүй. */
export const unpaid = (row: StageDelivery): boolean => row.stage === "prepare" && row.order.shopDueAmount > 0;
/** Жолоочид өгч болох: хүргэгчтэй, төлбөр нь бүрэн. */
export const givable = (rows: StageDelivery[]): StageDelivery[] => rows.filter((row) => row.courierName && !unpaid(row));
/** Товчны доор: хэд нь яагаад орохгүй вэ. Төлбөр дутуу нь хүргэгчгүй ч байсан нэг л удаа тоологдоно. */
export function leftOutText(rows: StageDelivery[]): string {
  const owing = rows.filter(unpaid).length, free = rows.filter((row) => !row.courierName && !unpaid(row)).length;
  const parts = [free > 0 && `хүргэгчгүй ${free}`, owing > 0 && `төлбөр дутуу ${owing}`].filter(Boolean);
  return parts.length > 0 ? `${parts.join(", ")} нь орохгүй` : "";
}
/** Яг хэвлэсэн ширхэг, хаяг: хооронд нь сонгосон бараа Бэлдэх дотор үлдэнэ. */
export const giveBody = (rows: StageDelivery[]): GiveDelivery[] => rows.map((row) => ({ id: row.id, courierId: row.courierId, district: row.district, khoroo: row.khoroo, addressText: row.addressText, items: row.order.items.map(({ itemId, qty }) => ({ itemId, qty })) }));

/** Одоо ч жолоочид байгаа нь: хүргэгдсэн, буцаж ирсэн, цуцлагдсан нь дахин хэвлэгдэхгүй. */
export const stillOut = (wanted: StageDelivery[], now: StageDelivery[]): StageDelivery[] => {
  const ids = new Set(wanted.map((row) => row.id));
  return now.filter((row) => ids.has(row.id) && row.order.status !== "CANCELLED");
};

export const reprintTitle = (at: Date): string => `Дахин хэвлэсэн, ${dayTimeLabel(at)}`;

/** Хэвлэх загвар өдрийн жагсаалттай нэг: мөрийг түүний хэлбэрт оруулна. */
export const asPrintable = (rows: StageDelivery[]): AdminDelivery[] => rows.map((row) => ({ ...row, scheduledDay: row.chosenAt, status: "ASSIGNED" }));

/** Хайлт: код, нэр, утас, хаяг, хүргэгч, бараа. */
export function findDeliveries(rows: StageDelivery[], q: string): StageDelivery[] {
  const needle = q.trim().toLocaleLowerCase("mn");
  if (!needle) return rows;
  return rows.filter((row) => [row.order.code, row.order.customer.name, row.order.customer.phone, row.addressText, row.courierName, ...row.order.items.map((item) => item.name)].some((text) => text?.toLocaleLowerCase("mn").includes(needle)));
}
