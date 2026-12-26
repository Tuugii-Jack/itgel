import type { PageMeta } from "@/types";
import {
  adminMemoGetKey,
  catalogCacheTtlMs,
} from "./cacheTtl";
import {
  ApiError,
  REQUEST_TIMEOUT_MS,
  send,
  tooManyRequests,
  UPLOAD_TIMEOUT_MS,
  type HttpResult,
} from "./http";
import { endSession, readSession, type SessionKind } from "./sessionMarker";

export { ApiError, catalogCacheTtlMs };
export { endSession, readSession, startSession, watchOtherTabs } from "./sessionMarker";

export const API_BASE =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api";

export interface Envelope<T> {
  data: T;
  meta?: PageMeta & Record<string, unknown>;
}

export type Query = Record<string, string | number | boolean | undefined | null>;

function qs(query?: Query): string {
  if (!query) return "";
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === "") continue;
    params.set(key, String(value));
  }
  const s = params.toString();
  return s ? `?${s}` : "";
}

export interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  body?: unknown;
  query?: Query;
  headers?: Record<string, string>;
  /** Аль сессийн хүсэлт вэ — кэшийг хүн бүрээр тусгаарлана. Токеныг хөтөч cookie-оор илгээнэ. */
  auth?: SessionKind;
  /** POST боловч юу ч өөрчлөхгүй асуулт (сагсны үнэ): өмнөх уншилтуудыг хүчингүй болгохгүй. */
  onlyAsks?: boolean;
  /** Server component-ээс дуудахад кэш хийхгүй. */
  cache?: RequestCache;
}

function parseEnvelope<T>(res: HttpResult): Envelope<T> {
  const { text } = res;
  let json: Record<string, unknown> = {};
  if (text) {
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      json = {};
    }
  }

  if (!res.ok) {
    const error = json.error as
      | { code?: string; message?: string; details?: unknown }
      | undefined;
    if (!error && res.status === 429) throw tooManyRequests(res.retryAfterSec);
    throw new ApiError(
      res.status,
      error?.code ?? "ERROR",
      error?.message ??
        (res.status >= 502 && res.status <= 504
          ? "Сервер түр ажиллахгүй байна. Хэдэн минутын дараа дахин оролдоно уу."
          : "Алдаа гарлаа."),
      error?.details,
      res.retryAfterSec,
    );
  }

  return json as unknown as Envelope<T>;
}

function requestKey(path: string, options: RequestOptions): string {
  const session = options.auth ? (readSession(options.auth) ?? "") : "";
  if ((options.method ?? "GET") === "GET" && options.auth === "admin") {
    return adminMemoGetKey(session, path, qs(options.query));
  }
  return `${options.method ?? "GET"}:${options.auth ?? ""}:${session}:${path}${qs(options.query)}`;
}

function getTtlMs(path: string, options: RequestOptions): number {
  if (options.auth === "admin") return catalogCacheTtlMs(path, "admin");
  if (path === "/auth/methods") return 60_000;
  if (path === "/store" || path === "/categories" || path === "/ads") return 30_000;
  if (path === "/home" || path === "/products" || path.startsWith("/products/")) return 5_000;
  return 0;
}

/**
 * Явж байгаа GET. Ижил GET зэрэг гарвал нэг хүсэлтэд нийлнэ, гэхдээ хооронд нь бичсэн бол үгүй: `writes` нь эхлэх үеийн
 * `writeMark`. `newer` — бичсэний дараа ижил хаягаар дахин асуусан нь, `answer` — ирсэн хариу.
 */
type Reading = { writes: number; promise: Promise<Envelope<unknown>>; newer?: Reading; answer?: Envelope<unknown> };
const inflightGets = new Map<string, Reading>();
const memoGets = new Map<string, { at: number; value: Envelope<unknown> }>();
/** Бичих хүсэлт эхлэх, дуусах бүрд нэмэгдэнэ. Өөр тоотой үед эхэлсэн уншилтын хариуг дахин ашиглахгүй. */
let writeMark = 0;
/** Уншилтаа өөрөө нийлүүлдэг газар (`lib/trackedOrders.ts`) бичсэнийг эндээс мэднэ. */
export const writesSoFar = (): number => writeMark;

function forgetReads(): void {
  writeMark += 1;
  memoGets.clear();
}

/** Бүх бичих хүсэлт эндээр явна. Алдаатай дууссан, хариу нь тасарсан ч сервер дээр өөрчлөгдсөн байж болно. */
async function writing<T>(run: () => Promise<T>): Promise<T> {
  forgetReads();
  try {
    return await run();
  } finally {
    forgetReads();
  }
}

export function clearRequestCache(): void {
  forgetReads();
  inflightGets.clear();
}

/** Нэг хөтчид дэлгүүр, админ зэрэг нэвтэрсэн байж болно: гарсан талынх нь л тэмдгийг арилгана. */
export function clearSessionClientState(kind: SessionKind): void {
  endSession(kind);
  clearRequestCache();
}

async function fetchEnvelope<T>(
  path: string,
  options: RequestOptions = {},
): Promise<Envelope<T>> {
  const headers: Record<string, string> = { ...options.headers };
  if (options.body !== undefined) headers["content-type"] = "application/json";

  const method = options.method ?? "GET";
  const res = await send(
    `${API_BASE}${path}${qs(options.query)}`,
    {
      method,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      cache: options.cache ?? "no-store",
      credentials: "include",
    },
    { timeoutMs: REQUEST_TIMEOUT_MS, purpose: method === "GET" ? "read" : "write" },
  );

  return parseEnvelope<T>(res);
}

export async function request<T>(
  path: string,
  options: RequestOptions = {},
): Promise<Envelope<T>> {
  const method = options.method ?? "GET";
  if (options.onlyAsks) return fetchEnvelope<T>(path, options);
  if (method !== "GET") return writing(() => fetchEnvelope<T>(path, options));

  const ttl = getTtlMs(path, options);
  const key = requestKey(path, options);
  if (ttl > 0) {
    const hit = memoGets.get(key);
    if (hit && Date.now() - hit.at < ttl) return hit.value as Envelope<T>;
  }
  const pending = inflightGets.get(key);
  if (pending?.writes === writeMark) return pending.promise as Promise<Envelope<T>>;

  const reading: Reading = { writes: writeMark, promise: fetchEnvelope<unknown>(path, options) };
  reading.promise = reading.promise.then((value) => {
    if (ttl > 0 && reading.writes === writeMark) memoGets.set(key, { at: Date.now(), value });
    reading.answer = value;
    return newestAnswer(reading) ?? value;
  }, (error: unknown) => {
    const newest = newestAnswer(reading);
    if (newest) return newest;
    throw error;
  }).finally(() => {
    // Бичсэний дараа ижил хаягаар шинэ хүсэлт гарсан бол бүртгэл нь түүнийх.
    if (inflightGets.get(key) === reading) inflightGets.delete(key);
  });
  if (pending) pending.newer = reading;
  inflightGets.set(key, reading);
  return reading.promise as Promise<Envelope<T>>;
}

/** Шинэ хүсэлт түрүүлж хариу авсан бол хоцорсон хуучин нь түүнийхийг өгнө: хуудас хуучин мэдээллээр дарагдахгүй. */
function newestAnswer(reading: Reading): Envelope<unknown> | undefined {
  let newest: Envelope<unknown> | undefined;
  for (let next = reading.newer; next; next = next.newer) newest = next.answer ?? newest;
  return newest;
}

/** Админ зураг — JSON биш, түүхий файл илгээнэ. */
export async function uploadBinary<T>(path: string, file: Blob): Promise<Envelope<T>> {
  const headers: Record<string, string> = {
    "content-type": file.type || "application/octet-stream",
  };
  return writing(async () => parseEnvelope<T>(await send(
    `${API_BASE}${path}`,
    { method: "POST", headers, body: file, cache: "no-store", credentials: "include" },
    { timeoutMs: UPLOAD_TIMEOUT_MS, purpose: "upload" },
  )));
}

/** Сесс хүчингүй болсон эсэх — дахин нэвтрүүлэхэд ашиглана. */
export const isAuthError = (error: unknown): boolean =>
  error instanceof ApiError && (error.status === 401 || error.status === 403);


export const adminAuth = { auth: "admin" as const };
