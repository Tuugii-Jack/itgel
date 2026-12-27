import { parseMoneyInput } from "@/lib/moneyInput";
import type { ProductCombo, ProductOption } from "@/types";

/**
 * Барааны маягтын хослолууд: үнэ, зураг, «Байхгүй». React-гүй, тестлэгдэнэ. Утгыг төрлийн нэрээр биш, `options`-ийн дарааллаар нь
 * барина: төрөл, утгын нэрийг солиход бичсэн зүйл өөрөө дагана.
 */
export type ComboInfo = { price: string; image: string | null; unavailable: boolean };
/** `values[i]` — i-р төрлийн утга. Утгагүй (дөнгөж нэмсэн) төрөлд null. Зөвхөн бөглөсөн хослол. */
export type ComboRow = ComboInfo & { values: (string | null)[] };

/** Сервер нэг бараанд 400 хослол хүлээж авна. */
export const COMBO_MAX = 400;
const BLANK: ComboInfo = { price: "", image: null, unavailable: false };
const blank = (row: ComboInfo) => !row.price.trim() && !row.image && !row.unavailable;
const same = (a: readonly (string | null)[], b: readonly (string | null)[]) => a.length === b.length && a.every((value, i) => value === b[i]);

/** Хэдэн хослол гарах вэ. Үржүүлээд л мэднэ: олон төрөлтэй бараанд бүгдийг нь зохиохгүй. */
export const comboCount = (options: readonly ProductOption[]): number => {
  const filled = options.filter((option) => option.values.length > 0);
  return filled.length === 0 ? 0 : filled.reduce((count, option) => count * option.values.length, 1);
};

/** Бүх хослол, маягтад гарах дарааллаар. */
export const comboValues = (options: readonly ProductOption[]): (string | null)[][] =>
  comboCount(options) === 0 || comboCount(options) > COMBO_MAX ? []
    : options.reduce<(string | null)[][]>((all, option) => all.flatMap((row) => (option.values.length > 0 ? option.values : [null]).map((value) => [...row, value])), [[]]);

export function seedCombos(options: readonly ProductOption[], saved: readonly ProductCombo[] | undefined): ComboRow[] {
  return (saved ?? []).flatMap(({ selections, price, image, unavailable }) => {
    const values = options.map((option) => selections[option.name] ?? null);
    const row = { values, price: price ? String(price) : "", image: image ?? null, unavailable: unavailable === true };
    return blank(row) || Object.keys(selections).length !== options.length || values.some((value, i) => value === null || !options[i]!.values.includes(value)) ? [] : [row];
  });
}

export const comboInfo = (rows: readonly ComboRow[], values: readonly (string | null)[]): ComboInfo => rows.find((row) => same(row.values, values)) ?? BLANK;

/** Нэг буюу хэд хэдэн хослолыг засна. Хоосон болсон нь жагсаалтаас гарна. */
export function editCombos(rows: readonly ComboRow[], targets: readonly (readonly (string | null)[])[], next: Partial<ComboInfo>): ComboRow[] {
  const rest = rows.filter((row) => !targets.some((values) => same(row.values, values)));
  return [...rest, ...targets.map((values) => ({ ...comboInfo(rows, values), ...next, values: [...values] })).filter((row) => !blank(row))];
}

/** Төрөл хасагдахад түүний бүх утганд ижил байсан нь л үлдэнэ: аль нэгийнх нь үнийг таамаглахгүй. */
function merge(rows: ComboRow[], index: number, count: number, keep: (values: (string | null)[]) => (string | null)[]): ComboRow[] {
  const groups = new Map<string, ComboRow[]>();
  for (const row of rows) {
    const key = JSON.stringify(row.values.filter((_, i) => i !== index));
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return [...groups.values()].flatMap((group) => {
    const all = <K extends keyof ComboInfo>(key: K): ComboInfo[K] => (group.length === count && group.every((row) => row[key] === group[0]![key]) ? group[0]![key] : BLANK[key]);
    const row = { price: all("price"), image: all("image"), unavailable: all("unavailable"), values: keep(group[0]!.values) };
    return blank(row) ? [] : [row];
  });
}

/** Сонголтын засвар бүрийн дараа: нэр солигдвол дагана, шинэ төрөл нэмэгдвэл утга бүрд нь хуулагдана, хассан утгынх нь арилна. */
export function carryCombos(rows: readonly ComboRow[], before: readonly ProductOption[], after: readonly ProductOption[]): ComboRow[] {
  let next = [...rows];
  if (after.length < before.length) {
    const kept = new Set(after);
    for (let i = before.length - 1; i >= 0; i -= 1) {
      if (!kept.has(before[i]!)) next = merge(next, i, Math.max(1, before[i]!.values.length), (values) => values.filter((_, at) => at !== i));
    }
    return next;
  }
  after.forEach(({ values: now }, i) => {
    const was = before[i]?.values;
    if (!was) next = next.map((row) => ({ ...row, values: [...row.values, null] }));
    const old = was ?? [];
    if (now === was) return;
    const put = (row: ComboRow, value: string | null) => ({ ...row, values: row.values.map((entry, at) => (at === i ? value : entry)) });
    if (old.length === 0) {
      if (now.length > 0) next = next.flatMap((row) => now.map((value) => put(row, value)));
    } else if (now.length === 0) next = merge(next, i, old.length, (values) => values.map((value, at) => (at === i ? null : value)));
    else {
      const changed = old.flatMap((value, at) => (value === now[at] ? [] : [at]));
      // Нэрийг нь солиод зэрэг шинэ утга нэмсэн байж болно.
      const renamed = now.length >= old.length && changed.length === 1 && !now.includes(old[changed[0]!]!) && !old.includes(now[changed[0]!]!) ? changed[0]! : null;
      next = next.flatMap((row) => {
        const value = row.values[i]!;
        if (renamed !== null && value === old[renamed]) return [put(row, now[renamed]!)];
        return now.includes(value) ? [row] : [];
      });
    }
  });
  return next;
}

/** Сервер рүү явах хослолууд. Барааны зургаас хасагдсаныг холбохгүй. */
export function comboBody(options: readonly ProductOption[], rows: readonly ComboRow[], images: readonly string[]): ProductCombo[] {
  return comboValues(options).flatMap((values) => {
    const row = comboInfo(rows, values), price = parseMoneyInput(row.price) ?? 0;
    const body = { ...(price > 0 && { price }), ...(row.image && images.includes(row.image) && { image: row.image }), ...(row.unavailable && { unavailable: true }) };
    if (Object.keys(body).length === 0) return [];
    return [{ selections: Object.fromEntries(values.flatMap((value, i) => (value === null || !options[i]!.name.trim() ? [] : [[options[i]!.name.trim(), value.trim()]]))), ...body }];
  });
}

export const comboLabel = (values: readonly (string | null)[]): string => values.filter(Boolean).join(", ");

export function comboProblem(options: readonly ProductOption[], rows: readonly ComboRow[]): string | null {
  const all = comboValues(options);
  if (all.length === 0) return null;
  const bad = all.find((values) => { const { price } = comboInfo(rows, values); return price.trim() && parseMoneyInput(price) === null; });
  if (bad) return `«${comboLabel(bad)}» хослолын үнийг бүхэл тоогоор зөв оруулна уу.`;
  return all.every((values) => comboInfo(rows, values).unavailable) ? "Бүх хослол «Байхгүй» байна. Дор хаяж нэгийг үлдээнэ үү." : null;
}

/** Энэ зурагтай хослолууд: зургийг хасахын өмнө хэлнэ. */
export const combosWith = (options: readonly ProductOption[], rows: readonly ComboRow[], url: string): string[] =>
  rows.filter((row) => row.image === url && row.values.length === options.length).map((row) => comboLabel(row.values));
