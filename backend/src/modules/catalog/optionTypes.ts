import { audit } from '../../lib/audit.js';
import { forbidden, notFound } from '../../lib/errors.js';
import { byName } from '../../lib/alphabet.js';
import { prisma } from '../../prisma.js';

/**
 * Барааны төрлийн бэлэн жагсаалт: үндсэн нэрс ба ADMIN-ы нэмсэн нь. Зөвхөн санал болгох нэрс: барааны төрөл `ProductVariant`-д
 * өөрөө хадгалагддаг тул жагсаалтаас хасахад аль ч бараа өөрчлөгдөхгүй. Үндсэн нэрс frontend/lib/options.ts-тэй ижил.
 */
export const OPTION_PRESETS = ['Хэмжээ', 'Өнгө', 'Код', 'Багтаамж', 'Материал', 'Загвар', 'Амт'] as const;
/** `id` байхгүй нь үндсэн нэр: хасахгүй. */
export type OptionTypeRow = { id: string | null; name: string };

const tidy = (name: string) => name.normalize('NFC').replace(/\s+/g, ' ').trim();
/** Том, жижиг үсэг, илүү зайгаар ялгаатай нэр нэг төрөл. */
export const optionTypeKey = (name: string): string => tidy(name).toLowerCase();
const presetOf = (key: string) => OPTION_PRESETS.find((name) => optionTypeKey(name) === key);

export async function listOptionTypes(): Promise<OptionTypeRow[]> {
  const own = await prisma.optionType.findMany({ select: { id: true, name: true, key: true } });
  return [...OPTION_PRESETS.map((name) => ({ id: null, name })), ...own.filter((row) => !presetOf(row.key)).sort(byName).map(({ id, name }) => ({ id, name }))];
}

function adminOnly(role: string | undefined): void {
  if (role !== 'ADMIN') throw forbidden('Төрлийн жагсаалтыг зөвхөн үндсэн ADMIN өөрчилнө.');
}

/** Байгаа нэрийг дахин нэмбэл анхны бичлэгийг нь буцаана: хоёр админ зэрэг нэмсэн ч нэг л мөр. */
export async function addOptionType(input: string, actor: string, role: string | undefined): Promise<{ row: OptionTypeRow; created: boolean }> {
  adminOnly(role);
  const name = tidy(input), key = optionTypeKey(name), preset = presetOf(key);
  if (preset) return { row: { id: null, name: preset }, created: false };
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.optionType.createMany({ data: [{ name, key, createdBy: actor }], skipDuplicates: true });
    // Яг энэ мөчид өөр хүн хасаж байвал мөр алга байж болно: нэр нь бараанд хэвээр хэрэглэгдэнэ.
    const row = await tx.optionType.findUnique({ where: { key }, select: { id: true, name: true } });
    if (count > 0 && row) await audit({ actor, action: 'CREATE', entity: 'OptionType', entityId: row.id, after: { name } }, tx);
    return { row: row ?? { id: null, name }, created: count > 0 };
  });
}

export async function removeOptionType(id: string, actor: string, role: string | undefined): Promise<void> {
  adminOnly(role);
  await prisma.$transaction(async (tx) => {
    const row = await tx.optionType.findUnique({ where: { id } });
    if (!row || (await tx.optionType.deleteMany({ where: { id } })).count === 0) throw notFound('Энэ төрөл жагсаалтад алга. Хуудсаа шинэчилнэ үү.');
    await audit({ actor, action: 'DELETE', entity: 'OptionType', entityId: id, before: { name: row.name } }, tx);
  });
}
