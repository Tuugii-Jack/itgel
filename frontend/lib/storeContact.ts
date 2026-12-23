import type { StoreContact } from "@/features/catalog/sections";

/**
 * Толгой, хөлд гарах утас, хаяг. Сагс, профайл зэрэг хуудас цэвэр статик: серверээс юу ч хүлээхгүй,
 * харин сүүлд мэдсэн утас, хаягаа хөтөчдөө санаж, цагт нэгээс олонгүй шинэчилнэ.
 *
 * Каталогийн хуудас өөрөө 10 минут хүртэл хуучин байж болох тул энд 50 минут: нийт 1 цаг.
 */
const KEEP_MS = 50 * 60_000;
const KEY = "itgel.store.v1";

type Known = { at: number; contact: StoreContact };

const listeners = new Set<() => void>();
let known: Known | null | undefined;

function parse(raw: string | null): Known | null {
  try {
    const value = JSON.parse(raw ?? "null") as Known | null;
    return value && typeof value.at === "number" && typeof value.contact?.phone === "string" ? value : null;
  } catch {
    return null;
  }
}

function current(): Known | null {
  if (known === undefined) {
    try {
      known = parse(window.localStorage.getItem(KEY));
    } catch {
      known = null;
    }
  }
  return known;
}

export function subscribeStoreContact(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const knownStoreContact = (): StoreContact | null => current()?.contact ?? null;

export const storeContactIsOld = (now = Date.now()): boolean => {
  const last = current();
  return !last || now - last.at > KEEP_MS || last.at > now;
};

export function rememberStoreContact({ storeName, address, workHours, phone, facebookUrl }: StoreContact, now = Date.now()): void {
  known = { at: now, contact: { storeName, address, workHours, phone, facebookUrl } };
  try {
    window.localStorage.setItem(KEY, JSON.stringify(known));
  } catch {
    // Хувийн горим: зөвхөн энэ хуудас нээлттэй байх хугацаанд санана.
  }
  listeners.forEach((listener) => listener());
}
