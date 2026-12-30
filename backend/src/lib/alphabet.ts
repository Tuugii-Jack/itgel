/**
 * Монгол А-Я: Ө нь О-ийн, Ү нь У-ийн дараа, том жижиг үсэг хамаагүй, «Ширээ 2» нь «Ширээ 10»-аас өмнө. Сангийн
 * `ORDER BY name` үүнийг хийхгүй: Ө, Ү бүх үсгийн ард гардаг.
 */
const MONGOLIAN = new Intl.Collator('mn', { numeric: true });
/** Ё нь монголд Е-ийн дараах тусдаа үсэг, ICU-д Е-ийн хувилбар. U+FFFF бүх үсгийн ард эрэмбэлэгддэг: «Ё…» нь бүх «Е…»-ийн ард. */
const letters = (name: string) => name.normalize('NFC').replaceAll('ё', 'е\uffff').replaceAll('Ё', 'Е\uffff');

export const compareNames = (a: string, b: string): number => MONGOLIAN.compare(letters(a), letters(b));

/** Ижил нэртэй нь үргэлж нэг дараалалтай: хуудас хооронд давхардахгүй, алгасахгүй. */
export const byName = (a: { id: string; name: string }, b: { id: string; name: string }): number =>
  compareNames(a.name, b.name) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
