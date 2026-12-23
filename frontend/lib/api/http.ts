/**
 * Сүлжээний давхарга: хүсэлт бүр хугацаатай, юу ч мөнхөд хүлээхгүй.
 * Зөвхөн GET-ийг нэг удаа дахин оролдоно. Бичих хүсэлтийг ХЭЗЭЭ Ч автоматаар давтахгүй —
 * хариу ирээгүй ч сервер дээр хийгдсэн байж болно.
 */
export const REQUEST_TIMEOUT_MS = 15_000;
export const UPLOAD_TIMEOUT_MS = 60_000;
const RETRY_DELAY_MS = 400;
const RETRY_STATUS = new Set([502, 503, 504]);

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;
  /** 429 үед сервер хэдэн секунд хүлээхийг хэлсэн бол. */
  readonly retryAfterSec?: number;

  constructor(status: number, code: string, message: string, details?: unknown, retryAfterSec?: number) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
    this.retryAfterSec = retryAfterSec;
  }
}

export interface HttpResult {
  ok: boolean;
  status: number;
  text: string;
  retryAfterSec?: number;
}

export type RequestPurpose = "read" | "write" | "upload";

// Нэвтрэх кодын дэлгэц "хугацаа" гэсэн үгийг кодын хугацаа гэж ойлгодог тул энд хэрэглэхгүй.
const TIMEOUT_MESSAGE: Record<RequestPurpose, string> = {
  read: "Сервер хариу өгөхгүй байна. Түр хүлээгээд дахин оролдоно уу.",
  write:
    "Сервер хариу өгсөнгүй. Үйлдэл хийгдсэн байж магадгүй тул хуудсаа шинэчилж шалгаад, шаардлагатай бол дахин оролдоно уу.",
  upload: "Зураг илгээж дуусаагүй байна. Интернэтээ шалгаад дахин оролдоно уу.",
};

async function attempt(url: string, init: RequestInit, timeoutMs: number, purpose: RequestPurpose): Promise<HttpResult> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    // Header ирээд бие нь гацаж болох тул уншиж дуустал хугацаа үргэлжилнэ.
    const text = await res.text();
    const wait = Number(res.headers.get("retry-after"));
    return { ok: res.ok, status: res.status, text, retryAfterSec: wait > 0 ? wait : undefined };
  } catch {
    if (timedOut) throw new ApiError(0, "TIMEOUT", TIMEOUT_MESSAGE[purpose]);
    throw new ApiError(0, "NETWORK", "Сервертэй холбогдож чадсангүй. Интернэтээ шалгана уу.");
  } finally {
    clearTimeout(timer);
  }
}

/** 429 авсан GET-ийг Retry-After дуустал сервер рүү дахин явуулахгүй (автомат шинэчлэлт хамаарна). */
const heldGets = new Map<string, number>();

function assertNotHeld(url: string): void {
  const until = heldGets.get(url);
  if (until === undefined) return;
  const left = Math.ceil((until - Date.now()) / 1000);
  if (left > 0) throw tooManyRequests(left);
  heldGets.delete(url);
}

export function tooManyRequests(retryAfterSec?: number): ApiError {
  return new ApiError(
    429,
    "TOO_MANY_REQUESTS",
    retryAfterSec
      ? `Хэт олон хүсэлт илгээлээ. ${retryAfterSec} секундын дараа дахин оролдоно уу.`
      : "Хэт олон хүсэлт илгээлээ. Түр хүлээгээд дахин оролдоно уу.",
    undefined,
    retryAfterSec,
  );
}

export async function send(
  url: string,
  init: RequestInit,
  opts: { timeoutMs: number; purpose: RequestPurpose },
): Promise<HttpResult> {
  const read = opts.purpose === "read";
  if (!read) return attempt(url, init, opts.timeoutMs, opts.purpose);

  assertNotHeld(url);
  let result: HttpResult | null = null;
  try {
    result = await attempt(url, init, opts.timeoutMs, "read");
  } catch {
    /* сүлжээний алдаа, timeout — доор нэг удаа дахин оролдоно */
  }
  if (!result || RETRY_STATUS.has(result.status)) {
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    result = await attempt(url, init, opts.timeoutMs, "read");
  }
  if (result.status === 429 && result.retryAfterSec) heldGets.set(url, Date.now() + result.retryAfterSec * 1000);
  return result;
}
