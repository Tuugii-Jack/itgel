import { z } from 'zod';

/** PostgreSQL INTEGER-ийн дээд утга: үүнээс том тоо хадгалагдахгүй. */
export const MAX_INT = 2_147_483_647;

/**
 * Мөнгөн дүн, бүхэл төгрөг. `z.coerce.number()` хоосон нүд, null-ийг 0 болгодог: үнэ бичээгүйг 0₮ гэж хадгалахгүй.
 * Тоог бичвэрээр ('15000') илгээсэн нь болно.
 */
export const priceInput = (label: string, max = MAX_INT) =>
  z.preprocess(
    (value) => (typeof value === 'string' ? (value.trim() === '' ? undefined : Number(value)) : value),
    z.number({ required_error: `${label} бичнэ үү.`, invalid_type_error: `${label} тоогоор бичнэ үү.` })
      .int(`${label} бүхэл төгрөгөөр бичнэ үү.`)
      .min(0, `${label} сөрөг байж болохгүй.`)
      .max(max, `${label} хэт их байна.`),
  );

/** Хугацаа. Санд багтахгүй он (жишээ нь 50000) ирвэл хүлээж авахгүй. */
export const dateInput = z.coerce
  .date()
  .min(new Date('2000-01-01T00:00:00Z'), 'Огноо буруу байна.')
  .max(new Date('2100-01-01T00:00:00Z'), 'Огноо буруу байна.');

/** PostgreSQL бичвэрт хадгалж чаддаггүй \u0000 тэмдэгт утгын аль нэг хэсэгт байна уу. */
export function hasNullCharacter(value: unknown): boolean {
  if (typeof value === 'string') return value.includes('\u0000');
  if (Array.isArray(value)) return value.some(hasNullCharacter);
  if (value && typeof value === 'object') return Object.entries(value).some(([key, inner]) => key.includes('\u0000') || hasNullCharacter(inner));
  return false;
}
