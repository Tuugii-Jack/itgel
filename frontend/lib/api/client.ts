import type { PageMeta } from "@/types";
import {
  adminMemoGetKey,
  catalogCacheTtlMs,
  isAdminCatalogMemoKey,
  isAdminCatalogWritePath,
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
  const method = options.method ?? "GET";
  if (method !== "GET") return -1;
  if (options.auth === "admin") return catalogCacheTtlMs(path, "admin");
  if (path === "/auth/methods") return 60_000;
  if (path === "/store" || path === "/categories" || path === "/ads") return 30_000;
  if (path === "/home" || path === "/products" || path.startsWith("/products/")) return 5_000;
  return 0;
}

const inflightGets = new Map<string, Promise<Envelope<unknown>>>();
const memoGets = new Map<string, { at: number; value: Envelope<unknown> }>();
let catalogMemoEpoch = 0;

function invalidateAdminCatalogCache(path: string): void {
  if (!isAdminCatalogWritePath(path)) return;
  catalogMemoEpoch += 1;
  for (const key of [...memoGets.keys()]) {
    if (isAdminCatalogMemoKey(key)) memoGets.delete(key);
  }
  for (const key of [...inflightGets.keys()]) {
    if (isAdminCatalogMemoKey(key)) inflightGets.delete(key);
  }
}

export function clearRequestCache(): void {
  catalogMemoEpoch += 1;
  inflightGets.clear();
  memoGets.clear();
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
  if (method !== "GET") invalidateAdminCatalogCache(path);
  const ttl = getTtlMs(path, options);
  if (ttl < 0) return fetchEnvelope<T>(path, options);

  const key = requestKey(path, options);
  if (ttl > 0) {
    const hit = memoGets.get(key);
    if (hit && Date.now() - hit.at < ttl) return hit.value as Envelope<T>;
  }
  const pending = inflightGets.get(key);
  if (pending) return pending as Promise<Envelope<T>>;

  const epoch = catalogMemoEpoch;
  const p = fetchEnvelope<T>(path, options)
    .then((value) => {
      if (ttl > 0 && epoch === catalogMemoEpoch) memoGets.set(key, { at: Date.now(), value });
      return value;
    })
    .finally(() => {
      inflightGets.delete(key);
    });
  inflightGets.set(key, p as Promise<Envelope<unknown>>);
  return p;
}

/** Админ зураг — JSON биш, түүхий файл илгээнэ. */
export async function uploadBinary<T>(path: string, file: Blob): Promise<Envelope<T>> {
  const headers: Record<string, string> = {
    "content-type": file.type || "application/octet-stream",
  };
  const res = await send(
    `${API_BASE}${path}`,
    { method: "POST", headers, body: file, cache: "no-store", credentials: "include" },
    { timeoutMs: UPLOAD_TIMEOUT_MS, purpose: "upload" },
  );

  return parseEnvelope<T>(res);
}

/** Сесс хүчингүй болсон эсэх — дахин нэвтрүүлэхэд ашиглана. */
export const isAuthError = (error: unknown): boolean =>
  error instanceof ApiError && (error.status === 401 || error.status === 403);


export const adminAuth = { auth: "admin" as const };
