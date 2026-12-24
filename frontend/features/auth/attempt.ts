/**
 * Эхлүүлсэн мессежийн оролдлого. Мессеж апп руу шилжихэд утас хуудсыг хааж болдог: буцаж ирэхэд үргэлжилнэ, дахин 150₮
 * төлөхгүй. Нууц биш: энэ хөтөч мөн эсэхийг HttpOnly cookie батална.
 */
export type Attempt = {
  id: string;
  sessionId: string;
  phone: string;
  shortcode: string;
  text: string;
  smsUri: string;
  expiresAt: string;
  operatorFee: number;
};
type Stored = Attempt & { startedAt: number };
export type AttemptPurpose = "LOGIN" | "CHANGE_PHONE";

/** Мессежээ илгээгээд хожуу буцсан хүнийг сервер эхэлснээс хойш ийм хугацаанд хүлээнэ (backend: FINISH_WITHIN_MS). */
const KEEP_MS = 12 * 60_000;
const keyOf = (purpose: AttemptPurpose) => `itgel.auth.${purpose === "LOGIN" ? "login" : "phone"}`;

export function saveAttempt(purpose: AttemptPurpose, attempt: Attempt, now = Date.now()): void {
  try {
    sessionStorage.setItem(keyOf(purpose), JSON.stringify({ ...attempt, startedAt: now }));
  } catch {
    // Хувийн горим: хуудас хаагдахгүй бол ажиллана.
  }
}

export function readAttempt(purpose: AttemptPurpose, now = Date.now()): Attempt | null {
  try {
    const { startedAt, ...attempt } = JSON.parse(sessionStorage.getItem(keyOf(purpose)) ?? "null") as Stored;
    const fresh = now - startedAt < KEEP_MS && startedAt <= now;
    return fresh && [attempt.id, attempt.sessionId, attempt.text, attempt.smsUri].every((value) => typeof value === "string") ? attempt : null;
  } catch {
    return null;
  }
}

export function forgetAttempt(purpose: AttemptPurpose): void {
  try {
    sessionStorage.removeItem(keyOf(purpose));
  } catch {
    // Хадгалаагүй байсан.
  }
}
