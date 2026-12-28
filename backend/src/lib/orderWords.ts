import { normalizePhone, PHONE_RE } from './code.js';
import { ubDateString } from './date.js';

type Named = { nameSnapshot: string; cancelledAt?: Date | null };

/** Захиалгыг хүнд нэрлэх бичвэр: «Модон ор», «Модон ор ба 1 бараа». Дотоод код хүнд харагдахгүй. */
export function goodsLabel(items: readonly Named[]): string {
  const live = items.filter((item) => !item.cancelledAt);
  const names = [...new Set((live.length > 0 ? live : items).map((item) => item.nameSnapshot.trim()).filter(Boolean))];
  return names.length > 1 ? `${names[0]} ба ${names.length - 1} бараа` : (names[0] ?? 'Бараа');
}

/** «12-р сарын 28», Улаанбаатарын өдрөөр. */
export function dayWords(date: Date): string {
  const [, month, day] = ubDateString(date).split('-');
  return `${Number(month)}-р сарын ${Number(day)}`;
}

/** Хуучин автомат тэмдэглэл «PH-…: шалтгаан» гэж эхэлдэг байсан: кодыг нь дэлгэцэд гаргахгүй. */
export const withoutCode = <T extends string | null>(text: T): T => (text?.replace(/^PH-[A-Z0-9]{6}: /, '') ?? null) as T;

type Dated = { createdAt: Date; items: readonly Named[] };
/** Захиалгын гарчиг: «Модон ор ба 1 бараа, 12-р сарын 28». Дэлгэцийн тал: frontend/lib/orderName.ts. */
export const orderTitle = (order: Dated): string => `${goodsLabel(order.items)}, ${dayWords(order.createdAt)}`;
/** Гарчигт хэрэгтэй талбарууд. */
export const TITLE_ITEMS = { select: { nameSnapshot: true, cancelledAt: true }, orderBy: { id: 'asc' } } as const;

/** QPay-ийн `invoice_description` 255 хүртэл. Кирилл үсэг байтаар хоёр тоологдсон ч багтана. */
const QPAY_TEXT_MAX = 120;

/**
 * Банкны хуулгад гарах утга: «Итгэл 99112233, Модон ор». Хуулга тулгахад утас нь хэрэгтэй тул түрүүнд: банк бичвэрийг төгсгөлөөс нь тасалдаг.
 * Төлбөрийг нэхэмжлэлийн дугаараар таньдаг, энэ бичвэрийг систем уншихгүй.
 */
export function qpayDescription(title: string, customer: { name: string | null; phone: string | null }, items: readonly Named[]): string {
  const phone = normalizePhone(customer.phone ?? '');
  const who = PHONE_RE.test(phone) ? phone : customer.name?.trim();
  const text = `${[title, who].filter(Boolean).join(' ')}, ${goodsLabel(items)}`;
  return [...text].length <= QPAY_TEXT_MAX ? text : `${[...text].slice(0, QPAY_TEXT_MAX - 1).join('').trimEnd()}…`;
}
