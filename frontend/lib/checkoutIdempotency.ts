const STORAGE_KEY = "itgel.checkout.idempotency";

let memoryKey: string | null = null;

function storage(): Storage | null {
  try {
    if (typeof sessionStorage === "undefined") return null;
    return sessionStorage;
  } catch {
    return null;
  }
}

/** Эхний оролдлогоос серверийн хариу хүртэл нэг түлхүүр: хариу нь тасарвал, хуудас дахин ачаалбал ч ижил. */
export function checkoutIdempotencyKey(): string {
  if (memoryKey) return memoryKey;
  const stored = storage()?.getItem(STORAGE_KEY);
  if (stored) {
    memoryKey = stored;
    return stored;
  }
  const created = crypto.randomUUID();
  memoryKey = created;
  storage()?.setItem(STORAGE_KEY, created);
  return created;
}

/** Хариу нь хүрээгүй хүсэлтийн түлхүүр. Шинээр үүсгэхгүй. */
export const pendingCheckoutKey = (): string | null => memoryKey ?? storage()?.getItem(STORAGE_KEY) ?? null;

export function clearCheckoutIdempotencyKey(): void {
  memoryKey = null;
  storage()?.removeItem(STORAGE_KEY);
}
