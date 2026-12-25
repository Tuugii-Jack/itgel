/**
 * Нэвтрэлтийн токен HttpOnly cookie-д байдаг — JavaScript уншиж чадахгүй.
 * Энд хадгалдаг тэмдэг нууц биш: «нэвтэрсэн» гэдгийг л заана. Нэвтрэх бүрд шинэ санамсаргүй
 * утга авдаг тул кэшийн түлхүүр болон tab хоорондын шалгалтад токены оронд орно.
 */
export type SessionKind = "customer" | "admin";

const MARKER_KEYS: Record<SessionKind, string> = {
  customer: "itgel.customer.session",
  admin: "itgel.admin.session",
};

/** Серверийн токен, cookie-ийн хугацаатай ижил: backend/tests/staffWeek.isolated.test.ts тулгана. */
export const SESSION_MAX_AGE_SEC: Record<SessionKind, number> = {
  customer: 30 * 24 * 60 * 60,
  admin: 7 * 24 * 60 * 60,
};

/** Өмнөх хувилбар токеныг энд хадгалдаг байсан. */
const LEGACY_TOKEN_KEYS = ["itgel.customer.token", "itgel.admin.token"];

/** proxy.ts унших cookie — токен биш, зөвхөн «нэвтэрсэн эсэх» тэмдэг. */
export const ADMIN_SESSION_COOKIE = "itgel_admin_session";

/** Энэ tab-ийн мэддэг тэмдэг — өөр tab өөрчилсөн эсэхийг ялгана. */
const known: Partial<Record<SessionKind, string | null>> = {};

export function readSession(kind: SessionKind): string | null {
  if (typeof window === "undefined") return null;
  const marker = window.localStorage.getItem(MARKER_KEYS[kind]);
  const expiresAt = Number(marker?.split(".")[0]);
  return marker && expiresAt > Date.now() ? marker : null;
}

function writeSession(kind: SessionKind, marker: string | null): void {
  if (typeof window === "undefined") return;
  if (marker) window.localStorage.setItem(MARKER_KEYS[kind], marker);
  else window.localStorage.removeItem(MARKER_KEYS[kind]);
  known[kind] = marker;
  if (kind === "admin") writeAdminCookie(Boolean(marker));
}

function writeAdminCookie(active: boolean): void {
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  const maxAge = active ? SESSION_MAX_AGE_SEC.admin : 0;
  document.cookie = `${ADMIN_SESSION_COOKIE}=${active ? "1" : ""}; Path=/; Max-Age=${maxAge}; SameSite=Lax${secure}`;
}

/** Амжилттай нэвтрэх бүрд дуудна. */
export function startSession(kind: SessionKind): void {
  const id = [...crypto.getRandomValues(new Uint32Array(4))].map((n) => n.toString(36)).join("");
  writeSession(kind, `${Date.now() + SESSION_MAX_AGE_SEC[kind] * 1000}.${id}`);
}

export function endSession(kind: SessionKind): void {
  writeSession(kind, null);
}

export function dropLegacyTokens(): void {
  if (typeof window === "undefined") return;
  try {
    for (const key of LEGACY_TOKEN_KEYS) window.localStorage.removeItem(key);
  } catch {
    /* storage хаалттай хөтөч */
  }
}

dropLegacyTokens();

/**
 * Cookie бүх tab-д дундын: өөр tab дээр хүн солигдвол энэ tab-ийн дараагийн хүсэлт шинэ хүнийх
 * болно. Тиймээс тэр мөчид дэлгэц дээрх өмнөх хүний өгөгдлийг цэвэрлэх ёстой.
 */
export function watchOtherTabs(kinds: readonly SessionKind[], onChange: () => void): () => void {
  for (const kind of kinds) known[kind] = readSession(kind);
  const check = () => {
    let changed = false;
    for (const kind of kinds) {
      const current = readSession(kind);
      if (current === known[kind]) continue;
      known[kind] = current;
      changed = true;
    }
    if (changed) onChange();
  };
  window.addEventListener("storage", check);
  // Back/forward cache-аас сэргэсэн хуудас storage event авдаггүй.
  window.addEventListener("pageshow", check);
  return () => {
    window.removeEventListener("storage", check);
    window.removeEventListener("pageshow", check);
  };
}
