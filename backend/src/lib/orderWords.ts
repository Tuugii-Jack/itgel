import { normalizePhone, PHONE_RE } from './code.js';

type Named = { nameSnapshot: string; cancelledAt?: Date | null };

/** Захиалгыг хүнд нэрлэх бичвэр: «Модон ор», «Модон ор ба 1 бараа». Дотоод код хүнд харагдахгүй. */
export function goodsLabel(items: readonly Named[]): string {
  const live = items.filter((item) => !item.cancelledAt);
  const names = [...new Set((live.length > 0 ? live : items).map((item) => item.nameSnapshot.trim()).filter(Boolean))];
  return names.length > 1 ? `${names[0]} ба ${names.length - 1} бараа` : (names[0] ?? 'Бараа');
}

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
