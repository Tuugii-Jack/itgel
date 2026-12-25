import type { NextFunction, Request, Response } from 'express';
import { tooManyRequests } from './errors.js';

interface Bucket {
  count: number;
  resetAt: number;
}

/** Нэг limiter-ийн санах ойд зэрэг хадгалах түлхүүрийн дээд тоо. */
export const MAX_RATE_LIMIT_KEYS = 10_000;

/**
 * Санах ойд суурилсан энгийн rate limiter. Тоолуур instance бүрд тусдаа:
 * N instance зэрэг ажиллавал бодит хязгаар N дахин хүртэл сул болно.
 * Нэгдсэн тоолуур хэрэгтэй бол Redis рүү шилжүүлнэ — интерфейс нь адил.
 */
export class RateLimiter {
  private buckets = new Map<string, Bucket>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly maxKeys = MAX_RATE_LIMIT_KEYS,
  ) {}

  get size(): number {
    return this.buckets.size;
  }

  /** Хязгаарт хүрээгүй бол true. */
  hit(key: string, now = Date.now()): { allowed: boolean; retryAfterSec: number; remaining: number } {
    const bucket = this.buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      // Map нь оруулсан дарааллаа хадгалдаг, цонхны урт ижил тул эхнийх нь хамгийн түрүүнд дуусна.
      this.buckets.delete(key);
      if (this.buckets.size >= this.maxKeys) {
        const oldest = this.buckets.keys().next();
        if (!oldest.done) this.buckets.delete(oldest.value);
      }
      this.buckets.set(key, { count: 1, resetAt: now + this.windowMs });
      return { allowed: true, retryAfterSec: 0, remaining: this.limit - 1 };
    }
    if (bucket.count >= this.limit) {
      return {
        allowed: false,
        retryAfterSec: Math.ceil((bucket.resetAt - now) / 1000),
        remaining: 0,
      };
    }
    bucket.count += 1;
    return { allowed: true, retryAfterSec: 0, remaining: this.limit - bucket.count };
  }

  reset(key: string): void {
    this.buckets.delete(key);
  }

  /** Хугацаа нь дууссан bucket-уудыг цэвэрлэнэ (cron дуудна). */
  sweep(now = Date.now()): void {
    for (const [key, bucket] of this.buckets) {
      if (bucket.resetAt <= now) this.buckets.delete(key);
    }
  }
}

/**
 * Үүсгэгдсэн бүх limiter — cron эдгээрийг тогтмол цэвэрлэнэ.
 * Эс бөгөөс хугацаа нь дууссан bucket-ууд санах ойд хуримтлагдана.
 */
export const ipLimiters: RateLimiter[] = [];

/** Бүх limiter-ийн хугацаа нь дууссан бичлэгийг цэвэрлэнэ. */
export function sweepAll(now = Date.now()): void {
  for (const limiter of ipLimiters) limiter.sweep(now);
}

/** IP-ээр хязгаарлах middleware үүсгэгч. */
export function ipRateLimit(limit: number, windowMs: number) {
  return rateLimitBy((req) => req.ip ?? 'unknown', limit, windowMs);
}

/**
 * Нэвтэрсэн хэрэглэгч бүрийг тусад нь тоолно: `requireCustomer`-ийн ДАРАА залгана. Гар утасны сүлжээнд олон
 * хэрэглэгч нэг IP хуваалцдаг тул захиалга, төлбөрийг IP-аар тоолбол нэг нь нөгөөгөө хаана.
 */
export function customerRateLimit(limit: number, windowMs: number) {
  return rateLimitBy((req) => (req.auth ? `customer:${req.auth.sub}` : (req.ip ?? 'unknown')), limit, windowMs);
}

function rateLimitBy(keyOf: (req: Request) => string, limit: number, windowMs: number) {
  const limiter = new RateLimiter(limit, windowMs);
  ipLimiters.push(limiter);
  return (req: Request, res: Response, next: NextFunction) => {
    const result = limiter.hit(keyOf(req));
    if (!result.allowed) {
      res.setHeader('Retry-After', String(result.retryAfterSec));
      next(
        tooManyRequests(
          `Хэт олон хүсэлт илгээлээ. ${result.retryAfterSec} секундын дараа дахин оролдоно уу.`,
        ),
      );
      return;
    }
    next();
  };
}

/** Нэг IP-ийн минутын хязгаар. Мобайл операторын хэрэглэгчид нэг IP хуваалцдаг тул бүү багасга. */
export const API_RATE_LIMIT = 300;
export const API_RATE_WINDOW_MS = 60_000;

/** /api доторх, ерөнхий хязгаарт орохгүй зам: QPay-ийн callback болон Vercel cron. */
export function isApiRateLimitExempt(path: string): boolean {
  // Express том/жижиг үсэг, төгсгөлийн `/`-г ялгахгүй тул энд мөн адил.
  const p = path.toLowerCase().replace(/\/+$/, '');
  return (
    p === '/orders/qpay/callback' ||
    p === '/orders/leasing-qpay/callback' ||
    p === '/cron' ||
    p.startsWith('/cron/')
  );
}

/** `/api` дээр залгах ерөнхий хязгаар. */
export function apiRateLimit(limit = API_RATE_LIMIT, windowMs = API_RATE_WINDOW_MS) {
  const limited = ipRateLimit(limit, windowMs);
  return (req: Request, res: Response, next: NextFunction) => {
    if (isApiRateLimitExempt(req.path)) next();
    else limited(req, res, next);
  };
}
