import type { SectionData } from "./sections";

/**
 * Барааны хуудаснаас буцахад «Цааш үзэх» дарж нээсэн жагсаалт, гүйлгэсэн байрлал хэвээр байна.
 * Зөвхөн энэ хуудас нээлттэй байх хугацаанд, санах ойд: үнэ, үлдэгдэл удаан хуучрахгүй.
 */
const KEEP_MS = 5 * 60_000;
const kept = new Map<string, { data: SectionData; at: number }>();

export function rememberList(key: string, data: SectionData, now = Date.now()): void {
  kept.set(key, { data, at: now });
}

export function recallList(key: string, now = Date.now()): SectionData | null {
  const found = kept.get(key);
  if (!found) return null;
  if (now - found.at <= KEEP_MS) return found.data;
  kept.delete(key);
  return null;
}

/** Хуудаслах хооронд бараа хаагдвал дараагийн хуудас нэг бараагаар шилждэг: давхардлыг хасна. */
export function appendPage(shown: SectionData, next: SectionData): SectionData {
  const have = new Set(shown.items.map((product) => product.id));
  return { ...next, items: [...shown.items, ...next.items.filter((product) => !have.has(product.id))] };
}
