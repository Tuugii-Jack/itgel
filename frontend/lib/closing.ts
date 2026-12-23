/** Захиалга хаагдах хугацаа. Бичвэр нь өөрчлөгдөх үед л дэлгэц дахин зурагдана: `useClosing`. */
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const left = (closeAt: string, now: number) => new Date(closeAt).getTime() - now;
const two = (n: number) => String(n).padStart(2, "0");

export const isClosed = (closeAt: string, now = Date.now()): boolean => left(closeAt, now) <= 0;

/** Картын шошго: «2 өдөр үлдлээ», «6 цаг үлдлээ», «12 минут үлдлээ». */
export function closingLabel(closeAt: string, now = Date.now()): string {
  const ms = left(closeAt, now);
  if (ms <= 0) return "Хаагдсан";
  if (ms >= DAY) return `${Math.floor(ms / DAY)} өдөр үлдлээ`;
  if (ms >= HOUR) return `${Math.floor(ms / HOUR)} цаг үлдлээ`;
  return `${Math.max(1, Math.floor(ms / MINUTE))} минут үлдлээ`;
}

/** Барааны хуудасны цаг: «2 өдөр 04:12», сүүлийн өдөр секундтэй «04:12:09». */
export function closingClock(closeAt: string, now = Date.now()): string {
  const ms = left(closeAt, now);
  if (ms <= 0) return "Хаагдсан";
  const hours = Math.floor((ms % DAY) / HOUR);
  const minutes = Math.floor((ms % HOUR) / MINUTE);
  if (ms >= DAY) return `${Math.floor(ms / DAY)} өдөр ${two(hours)}:${two(minutes)}`;
  return `${two(hours)}:${two(minutes)}:${two(Math.floor((ms % MINUTE) / 1000))}`;
}
