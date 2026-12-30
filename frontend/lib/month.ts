export type Month = { year: number; month: number; key: string };

/** «2026-12». Буруу, байхгүй бол одоогийн сар. */
export function parseMonth(raw: string, today: string): Month {
  const valid = /^20\d\d-(0[1-9]|1[0-2])$/.test(raw) ? raw : today.slice(0, 7);
  return { year: Number(valid.slice(0, 4)), month: Number(valid.slice(5)), key: valid };
}

export function shiftMonth(key: string, delta: number): string {
  const at = Number(key.slice(0, 4)) * 12 + Number(key.slice(5)) - 1 + delta;
  return `${Math.floor(at / 12)}-${String((at % 12) + 1).padStart(2, "0")}`;
}

/** Өнөөдрөөс `ahead` хоногийн зайтай Улаанбаатарын өдөр. */
export function dayAfter(day: string, ahead: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + ahead * 86_400_000).toISOString().slice(0, 10);
}

/** Огнооны түлхүүрийг бусад огнооны туслахуудад: «2026-12-23» → тухайн өдрийн үд. */
export const noonOf = (day: string): string => `${day}T12:00:00+08:00`;

/** URL дахь «2026-12-10,2026-12-20» жагсаалт. Буруу өдрийг хаяна. */
export function parseDays(raw: string): string[] {
  return [...new Set(raw.split(",").filter((day) => /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(Date.parse(day))))].sort();
}
