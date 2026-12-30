import { badRequest, conflict } from './errors.js';
import { selectionsOf, variantKey, type OptionVariant, type ProductOption } from './options.js';

/**
 * Барааны хослол бүрийн үнэ, зураг, «Байхгүй». `Product.combos`-д зөвхөн бөглөсөн нь хадгалагдана.
 * Үнэ нь шинэ гаргалтад санал болгох үнэ: гарсан гаргалтын үнэд нөлөөлөхгүй. «Байхгүй», зураг нь тэр дороо үйлчилнэ.
 */
export type Combo = { selections: Record<string, string>; price?: number; image?: string; unavailable?: true };

/** Санд байгаа нь эвдэрсэн байсан ч бараа харагдана. */
export function combosOf(raw: unknown): Combo[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((row: unknown) => {
    if (!row || typeof row !== 'object') return [];
    const { selections: picked, price, image, unavailable } = row as Record<string, unknown>;
    const selections = selectionsOf(picked);
    if (Object.keys(selections).length === 0) return [];
    return [{
      selections,
      ...(typeof price === 'number' && Number.isInteger(price) && price > 0 && { price }),
      ...(typeof image === 'string' && image && { image }),
      ...(unavailable === true && { unavailable: true as const }),
    }];
  });
}

const find = (raw: unknown, selections: Record<string, string>): Combo | undefined => {
  const key = variantKey(selections);
  return combosOf(raw).find((combo) => variantKey(combo.selections) === key);
};

/** Олон мөрийг нэг дор шалгахад: жагсаалт бүрд 400 хослолыг 400 удаа уншихгүй. */
export function unavailableIn(raw: unknown): (selections: unknown) => boolean {
  const keys = new Set(combosOf(raw).filter((combo) => combo.unavailable).map((combo) => variantKey(combo.selections)));
  return (selections) => keys.size > 0 && keys.has(variantKey(selectionsOf(selections)));
}

/** «Байхгүй» хослолыг сагс, захиалга, гар захиалга, засвар хаанаас ч авахгүй. `selections` — төрөл бүр сонгогдсон. */
export function assertComboExists(product: { name: string; combos?: unknown }, selections: Record<string, string>): void {
  if (!find(product.combos, selections)?.unavailable) return;
  throw conflict(`"${product.name}" — ${Object.values(selections).join(', ')} байхгүй. Өөр сонголт авна уу.`, { code: 'COMBO_UNAVAILABLE', selections });
}

/**
 * Захиалгын мөрийн зураг: хослолынх нь, байхгүй бол сонгосон утгынх нь (хоёр төрөл зурагтай бол эхний төрлийнх), байхгүй бол
 * барааны эхний зураг. frontend/lib/options.ts `selectionImage`-тэй ижил дүрэм: сагс, захиалга хоёр нэг зурагтай.
 */
export function selectionImage(
  product: { images?: string[]; variants?: OptionVariant[]; combos?: unknown } | null | undefined,
  selections: Record<string, string>,
): string | null {
  const own = find(product?.combos, selections)?.image;
  if (own) return own;
  const linked = (product?.variants ?? [])
    .filter((row) => row.imageUrl && selections[row.kind] === row.value)
    .sort((a, b) => a.sortOrder - b.sortOrder)[0];
  return linked?.imageUrl ?? product?.images?.[0] ?? null;
}

const comboCount = (options: ProductOption[]) => options.reduce((count, option) => count * new Set(option.values).size, 1);

/**
 * Хадгалах хослолууд. `given` — маягтаас ирсэн; ирээгүй бол (шинэчлэлээс өмнө нээсэн хуудас) өмнөх нь. Одоогийн сонголтод байхгүй
 * хослол хаягдана: хассан утгынх, хассан төрлийнх. `images` — барааны зургууд: өөр зураг холбохгүй.
 */
export function savedCombos(options: ProductOption[], images: string[], given: Combo[] | undefined, before: unknown = []): Combo[] {
  const own = new Set(images), values = new Map(options.map((option) => [option.name, new Set(option.values)]));
  const real = ({ selections }: Combo) => Object.keys(selections).length === values.size && Object.entries(selections).every(([kind, value]) => values.get(kind)?.has(value));
  const byKey = new Map<string, Combo>();
  for (const combo of combosOf(given ?? before)) {
    if (values.size === 0 || !real(combo)) continue;
    if (given && combo.image && !own.has(combo.image)) {
      throw badRequest(`«${Object.values(combo.selections).join(', ')}»-д холбосон зураг энэ барааных биш. Зургаа эхлээд энэ бараанд оруулна уу.`);
    }
    const { image, ...rest } = combo;
    const kept = { ...rest, ...(image && own.has(image) && { image }) };
    if (kept.price || kept.image || kept.unavailable) byKey.set(variantKey(combo.selections), kept);
  }
  const combos = [...byKey.values()];
  if (combos.filter((combo) => combo.unavailable).length >= comboCount(options)) {
    throw badRequest('Бүх хослол «Байхгүй» байна. Дор хаяж нэгийг үлдээнэ үү.');
  }
  return combos;
}
