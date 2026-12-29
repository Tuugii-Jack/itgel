// Бүх огноо Asia/Ulaanbaatar цагаар харагдана — backend-тэй ижил.

const TZ = "Asia/Ulaanbaatar";

/** 89000 → "89,000₮" */
export function money(amount: number): string {
  return `${amount.toLocaleString("en-US")}₮`;
}

/** 89000 → "89,000" (тэмдэггүй) */
export function num(amount: number): string {
  return amount.toLocaleString("en-US");
}

/** Өдрийн «-ны» нөхцөл: «1-ний», «28-ны», «4-ний». «12-р сарын 28» гэх мэт өдрөөр төгссөн бичвэрт. */
export const dayOf = (label: string): string => `${label}-${/(^|\D)(1|4|9|[23][149]|1[149])$/.test(label) ? "ний" : "ны"}`;

/** Тооны «-аас» нөхцөл: «6-аас», «2-оос», «4-өөс», «20-иос». Сүүлчийн хэлэгдэх үгийнх нь эгшгээр. */
export function fromCount(n: number): string {
  const ones = ["", "ээс", "оос", "аас", "өөс", "аас", "аас", "оос", "аас", "өөс"][n % 10];
  const tens = ["", "аас", "иос", "аас", "өөс", "иас", "аас", "аас", "аас", "ээс"][Math.floor(n / 10) % 10];
  return `${n}-${ones || tens || (n === 0 ? "ээс" : "аас")}`;
}

/** Үүсгэхэд удаан тул нэг удаа: жагсаалтын мөр бүрд дуудагдана. */
const PARTS = new Intl.DateTimeFormat("en-CA", {
  timeZone: TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function parts(iso: string | Date) {
  const date = typeof iso === "string" ? new Date(iso) : iso;
  const map: Record<string, string> = {};
  for (const p of PARTS.formatToParts(date)) map[p.type] = p.value;
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: map.hour === "24" ? "00" : map.hour,
    minute: map.minute,
  };
}

/** "9-р сарын 12" */
export function dayLabel(iso: string | Date): string {
  const p = parts(iso);
  return `${p.month}-р сарын ${p.day}`;
}

/** "9-р сарын 12, 14:20" */
export function dayTimeLabel(iso: string | Date): string {
  const p = parts(iso);
  return `${p.month}-р сарын ${p.day}, ${p.hour}:${p.minute}`;
}

/** «Өнөөдөр 10:12», «Өчигдөр 19:20», түүнээс хуучин бол «12-р сарын 9». Улаанбаатарын цагаар. */
export function recentLabel(iso: string | Date, now: Date = new Date()): string {
  const p = parts(iso);
  const at = `${p.hour}:${p.minute}`;
  if (dayLabel(iso) === dayLabel(now) && Math.abs(now.getTime() - new Date(iso).getTime()) < 2 * 86_400_000) return `Өнөөдөр ${at}`;
  const yesterday = new Date(now.getTime() - 86_400_000);
  if (dayLabel(iso) === dayLabel(yesterday) && now.getTime() - new Date(iso).getTime() < 2 * 86_400_000) return `Өчигдөр ${at}`;
  return dayLabel(iso);
}

/** Өгүүлбэр дунд: «Хэрэглэгч өнөөдөр 10:12 шилжүүлсэн». */
export const recentInline = (iso: string | Date, now?: Date): string => {
  const text = recentLabel(iso, now);
  return text.charAt(0).toLowerCase() + text.slice(1);
};

/** "9-р сарын 12-16" — нэг сард бол өдрийг л давтана. */
export function rangeLabel(fromIso: string, toIso: string): string {
  const a = parts(fromIso);
  const b = parts(toIso);
  if (a.month === b.month && a.day === b.day) return dayLabel(fromIso);
  if (a.month === b.month) return `${a.month}-р сарын ${a.day}-${b.day}`;
  return `${dayLabel(fromIso)} – ${dayLabel(toIso)}`;
}

/** "2026-08-12" (input[type=date] болон API-д) */
export function dayKey(iso: string | Date): string {
  const p = parts(iso);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

/** "2026-08-10" → хүлээгдэж байвал өдөр, орсон бол «Буцаалт орсон» */
export function refundPayoutLabel(
  payoutDay: string,
  paid = false,
): string {
  if (paid) return "Буцаалт орсон";
  const p = parts(`${payoutDay}T12:00:00+08:00`);
  return `${p.month}-р сарын ${p.day}-нд буцаалт тань орно`;
}

/** "2026-08-12T14:30" — input[type=datetime-local], UB цагаар. */
export function datetimeLocalKey(iso: string | Date): string {
  const p = parts(iso);
  return `${dayKey(iso)}T${p.hour}:${p.minute}`;
}

/** datetime-local утгыг UB (+08:00) ISO болгоно. */
export function fromDatetimeLocal(value: string): string {
  const v = value.trim();
  if (!v) return "";
  // "2026-08-12T14:30" эсвэл "2026-08-12T14:30:00"
  const withSec = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v) ? `${v}:00` : v;
  return new Date(`${withSec}+08:00`).toISOString();
}

const WEEKDAY_NAMES = ["Ням", "Даваа", "Мягмар", "Лхагва", "Пүрэв", "Баасан", "Бямба"];

/** «12-р сарын 23, Лхагва». Хөтөч бүрд монгол гарагийн нэр байдаггүй: Chrome англиар гаргадаг. */
export function todayLabel(date: Date = new Date()): string {
  return `${dayLabel(date)}, ${WEEKDAY_NAMES[new Date(`${dayKey(date)}T00:00:00Z`).getUTCDay()]}`;
}

const WEEKDAYS: Record<string, string> = {
  Sun: "Ня",
  Mon: "Да",
  Tue: "Мя",
  Wed: "Лх",
  Thu: "Пү",
  Fri: "Ба",
  Sat: "Бя",
};

/** "Пү" — UB цагаар. */
export function weekdayShort(iso: string | Date): string {
  const date = typeof iso === "string" ? new Date(iso) : iso;
  const en = new Intl.DateTimeFormat("en-US", {
    timeZone: TZ,
    weekday: "short",
  }).format(date);
  return WEEKDAYS[en] ?? "";
}

/** UB цагаар өдрийн зөрүү (a − b), календарийн хоногоор. */
export function daysBetween(a: string | Date, b: string | Date = new Date()): number {
  const pa = parts(a);
  const pb = parts(b);
  const ua = Date.UTC(pa.year, pa.month - 1, pa.day);
  const ub = Date.UTC(pb.year, pb.month - 1, pb.day);
  return Math.round((ua - ub) / 86_400_000);
}

/** "Өнөөдөр" / "Маргааш" / "9-р сарын 12" */
export function relativeDay(iso: string): string {
  const diff = daysBetween(iso);
  if (diff === 0) return "Өнөөдөр";
  if (diff === 1) return "Маргааш";
  if (diff === -1) return "Өчигдөр";
  return dayLabel(iso);
}

/** Захиалга хаагдах хүртэл: "1 хоног 3 цаг 12 мин 5 сек үлдсэн", "Хаагдсан" */
export function countdown(iso: string | null, now: Date = new Date()): string {
  if (!iso) return "";
  const ms = new Date(iso).getTime() - now.getTime();
  if (ms <= 0) return "Хаагдсан";

  const totalSeconds = Math.floor(ms / 1000);
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (days > 0) {
    return `${days} хоног ${hours} цаг ${minutes} мин ${seconds} сек үлдсэн`;
  }
  if (hours > 0) return `${hours} цаг ${minutes} мин ${seconds} сек үлдсэн`;
  if (minutes > 0) return `${minutes} мин ${seconds} сек үлдсэн`;
  return `${seconds} сек үлдсэн`;
}

/** Гарт очих огноо — бэлэн бараанд "Маргааш". */
export function arrivalLabel(product: {
  type: "order" | "ready";
  arriveFrom: string;
  arriveTo: string;
}): string {
  if (product.type === "ready") return relativeDay(product.arriveFrom);
  return rangeLabel(product.arriveFrom, product.arriveTo);
}

/** Хоосон нэрийг админд "Нэргүй" гэж харуулна — DB-д хуурамч нэр бичихгүй. */
export function customerNameLabel(name: string | null | undefined): string {
  const trimmed = name?.trim() ?? "";
  return trimmed || "Нэргүй";
}

/** "99112233" → "9911-2233" */
export function phoneLabel(phone: string | null | undefined): string {
  if (!phone) return "—";
  const digits = phone.replace(/\D/g, "");
  return digits.length === 8 ? `${digits.slice(0, 4)}-${digits.slice(4)}` : phone;
}

/** Календарийн сарын нэр — хүлээлгэн өгөх, хүргэлт, буцаалт, архив. */
export const MONTH_LABELS = [
  "1-р сар",
  "2-р сар",
  "3-р сар",
  "4-р сар",
  "5-р сар",
  "6-р сар",
  "7-р сар",
  "8-р сар",
  "9-р сар",
  "10-р сар",
  "11-р сар",
  "12-р сар",
] as const;

/** "2026-03" → "3-р сар" */
export function monthLabel(key: string): string {
  const month = Number(key.split("-")[1]);
  return `${month}-р сар`;
}
