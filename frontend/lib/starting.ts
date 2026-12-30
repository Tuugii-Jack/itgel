import { dayKey, dayTimeLabel } from "./format";
import { dayAfter } from "./month";

/** Урьдчилсан захиалга эхлэх цаг. React-гүй, тестлэгдэнэ. `now` нь серверийн цаг: `lib/serverTime.ts`. */

export const hasStarted = (startAt: string, now: number): boolean => now >= Date.parse(startAt);

/** «Маргааш 10:00-д», «Өнөөдөр 18:30-д», «1-р сарын 5, 10:00-д». Улаанбаатарын цагаар. */
export function startTime(startAt: string, now: number): string {
  const at = dayTimeLabel(startAt), day = dayKey(startAt), today = dayKey(new Date(now));
  const time = at.slice(at.indexOf(", ") + 2);
  return `${day === today ? `Өнөөдөр ${time}` : day === dayAfter(today, 1) ? `Маргааш ${time}` : at}-д`;
}
export const startsText = (startAt: string, now: number): string => `${startTime(startAt, now)} эхэлнэ`;
/** Кэшлэгдсэн HTML-д «маргааш» гэж бичвэл маргааш нь худал болно: тэнд өдрөөр нь. */
export const startsOn = (startAt: string): string => `${dayTimeLabel(startAt)}-д эхэлнэ`;

const HOUR = 3_600_000;
/** Үлдсэн хугацаа: «18:04:12», хоногоос их бол «2 өдөр 04:12». */
export function startClock(startAt: string, now: number): string {
  const ms = Math.max(0, Date.parse(startAt) - now), two = (n: number) => String(Math.floor(n)).padStart(2, "0");
  const hours = (ms / HOUR) % 24, minutes = (ms / 60_000) % 60;
  return ms >= 24 * HOUR ? `${Math.floor(ms / HOUR / 24)} өдөр ${two(hours)}:${two(minutes)}` : `${two(hours)}:${two(minutes)}:${two((ms / 1000) % 60)}`;
}
