import type { Request, Response } from 'express';
import { env, isProd } from '../env.js';

export const CUSTOMER_SESSION_COOKIE = 'itgel_c';
export const ADMIN_SESSION_COOKIE = 'itgel_a';
/** Мессежээр нэвтрэлтийг эхлүүлсэн хөтчийг таних нууц. */
export const PHONE_VERIFY_COOKIE = 'itgel_v';

const CUSTOMER_MAX_AGE_SEC = 30 * 24 * 60 * 60;
/** Админ, ажилтан, лизинг: нэвтэрснээс хойш тогтмол 7 хоног, сунахгүй. `JWT_ADMIN_TTL`-тэй ижил. */
export const ADMIN_MAX_AGE_SEC = 7 * 24 * 60 * 60;
/** Дуусгах боломжтой 12 минутаас урт. */
const PHONE_VERIFY_MAX_AGE_SEC = 15 * 60;

/** Локал http хөгжүүлэлтээс бусад үед үргэлж Secure. */
function cookieSecure(req: Request): boolean {
  if (isProd || req.secure) return true;
  if (req.headers['x-forwarded-proto'] === 'https') return true;
  const host = (req.hostname || '').toLowerCase();
  return host === 'localhost' || host === '127.0.0.1';
}

/**
 * itgelshop.mn, admin.itgelshop.mn, api.itgelshop.mn нь same-site тул Lax хангалттай.
 * Domain тавихгүй — cookie зөвхөн API host руу буцна.
 */
export function cookieHeader(name: string, value: string, req: Request, maxAge: number): string {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAge}`,
    'SameSite=Lax',
  ];
  if (cookieSecure(req)) parts.push('Secure');
  return parts.join('; ');
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const key = part.slice(0, idx).trim();
    const raw = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(raw);
    } catch {
      out[key] = raw;
    }
  }
  return out;
}

export function setSessionCookies(
  req: Request,
  res: Response,
  tokens: { customer?: string | null; admin?: string | null },
): void {
  if (tokens.customer) {
    res.append('Set-Cookie', cookieHeader(CUSTOMER_SESSION_COOKIE, tokens.customer, req, CUSTOMER_MAX_AGE_SEC));
  } else if (tokens.customer === null) {
    res.append('Set-Cookie', cookieHeader(CUSTOMER_SESSION_COOKIE, '', req, 0));
  }
  if (tokens.admin) {
    res.append('Set-Cookie', cookieHeader(ADMIN_SESSION_COOKIE, tokens.admin, req, ADMIN_MAX_AGE_SEC));
  } else if (tokens.admin === null) {
    res.append('Set-Cookie', cookieHeader(ADMIN_SESSION_COOKIE, '', req, 0));
  }
}

export function readPhoneVerifyCookie(req: Request): string | undefined {
  const value = parseCookies(req.headers.cookie)[PHONE_VERIFY_COOKIE];
  return value && /^[\w-]{43}$/.test(value) ? value : undefined;
}

export function setPhoneVerifyCookie(req: Request, res: Response, secret: string): void {
  res.append('Set-Cookie', cookieHeader(PHONE_VERIFY_COOKIE, secret, req, PHONE_VERIFY_MAX_AGE_SEC));
}

/** Гарсны дараа энэ хөтөч өмнөх баталгаагаараа буцаж нэвтрэхгүй. */
export function clearPhoneVerifyCookie(req: Request, res: Response): void {
  res.append('Set-Cookie', cookieHeader(PHONE_VERIFY_COOKIE, '', req, 0));
}

/** CORS_ORIGIN тодорхой биш үед production-д зөвшөөрөх цорын ганц хоёр хаяг. */
const PRODUCTION_WEB_ORIGINS = ['https://itgelshop.mn', 'https://admin.itgelshop.mn'];

const configuredOrigins = env.CORS_ORIGIN.split(',')
  .map((origin) => origin.trim().replace(/\/+$/, ''))
  .filter(Boolean);

const wildcard = configuredOrigins.includes('*');

/** Зөвхөн хөгжүүлэлтэд. Production-д `*` бүх origin-ийг нээхгүй. */
export function allowsAnyOrigin(): boolean {
  return !isProd && wildcard;
}

export function allowedWebOrigins(): string[] {
  if (isProd && (wildcard || configuredOrigins.length === 0)) return PRODUCTION_WEB_ORIGINS;
  const allowed = new Set(configuredOrigins.filter((origin) => origin !== '*'));
  if (!isProd) {
    for (const host of ['localhost', '127.0.0.1']) {
      for (const port of [3000, 3001, 3002, 3003, 3004, 4000, 4001]) {
        allowed.add(`http://${host}:${port}`);
      }
    }
  }
  return [...allowed];
}

/** Тохиргоо дутуу ч сервер ажиллана — анхааруулаад аюулгүй жагсаалтыг хэрэглэнэ. */
export function warnUnsafeCorsConfig(): void {
  if (!isProd || (!wildcard && configuredOrigins.length > 0)) return;
  console.warn(
    `[cors] CORS_ORIGIN хоосон эсвэл "*" байна. Зөвхөн ${PRODUCTION_WEB_ORIGINS.join(', ')} зөвшөөрнө.`,
  );
}

/** Cookie-оор нэвтэрсэн бичих хүсэлт бүр зөвшөөрөгдсөн Origin-оос ирнэ. */
export function cookieMutationAllowed(req: Request, usedCookie: boolean): boolean {
  if (!usedCookie) return true;
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
  if (!origin) return false;
  if (allowedWebOrigins().includes(origin)) return true;
  return allowsAnyOrigin();
}
