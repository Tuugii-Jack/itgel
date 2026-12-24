/** Чөлөөт SMS: дугаар, бичвэрийн хэмжээ (backend/src/routes/leasing/sms.ts, lib/smsCompose.ts). React-гүй, тестлэгдэнэ. */
export const MAX_CHARS = 210;
export const MAX_PHONES = 40;
export const isMobile = (phone: string): boolean => /^[5-9]\d{7}$/.test(phone);

/** Таслал, зай, мөрөөр тусгаарласан дугаарууд. «+976 9911-2233» ч болно. */
export function parsePhones(raw: string): { phones: string[]; invalid: string[]; repeated: boolean } {
  // «9911 2233», «9911-2233», «+976 99112233» нэг дугаар: оронгийн хоорондын ганц зай, зураасыг нийлүүлнэ.
  const joined = raw.replace(/\+?976[\s-]?(?=[5-9]\d{3}[\s-]?\d{4}(?!\d))/g, "").replace(/(^|\D)([5-9]\d{3})[ -](\d{4})(?!\d)/g, "$1$2$3");
  const phones = new Set<string>(), invalid: string[] = [];
  let repeated = false;
  for (const part of joined.split(/[\s,;]+/).filter(Boolean)) {
    const phone = part.replace(/\D/g, "");
    if (!isMobile(phone)) invalid.push(part);
    else if (phones.has(phone)) repeated = true;
    else phones.add(phone);
  }
  return { phones: [...phones], invalid, repeated };
}

/** Кирилл мессеж 70 тэмдэгт, дараагийнх нь 67. Латин 160, 153. */
export function smsSize(text: string): { chars: number; segments: number } {
  const chars = [...text].length, [first, next] = /[^\u0000-\u007F]/.test(text) ? [70, 67] : [160, 153];
  return { chars, segments: chars === 0 ? 0 : chars <= first! ? 1 : Math.ceil(chars / next!) };
}
