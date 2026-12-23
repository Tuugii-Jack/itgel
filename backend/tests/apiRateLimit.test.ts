import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import {
  API_RATE_LIMIT,
  apiRateLimit,
  isApiRateLimitExempt,
  MAX_RATE_LIMIT_KEYS,
  RateLimiter,
} from '../src/lib/rateLimit.js';

describe('RateLimiter түлхүүрийн дээд хязгаар', () => {
  it('олон өөр түлхүүр ирэхэд санах ой хязгаартай, хамгийн хуучныг хасна', () => {
    const limiter = new RateLimiter(1, 1000, 3);
    for (const key of ['a', 'b', 'c']) expect(limiter.hit(key, 0).allowed).toBe(true);
    expect(limiter.hit('d', 1).allowed).toBe(true);
    expect(limiter.size).toBe(3);
    // Сүүлийн түлхүүрүүдийн тоолуур хэвээр, хамгийн хуучин `a` л мартагдсан.
    expect(limiter.hit('b', 2).allowed).toBe(false);
    expect(limiter.hit('d', 2).allowed).toBe(false);
    expect(limiter.hit('a', 2).allowed).toBe(true);
  });

  it('цонх нь шинэчлэгдсэн түлхүүр хамгийн хуучинд тооцогдохгүй', () => {
    const limiter = new RateLimiter(1, 1000, 2);
    limiter.hit('a', 0);
    limiter.hit('b', 500);
    expect(limiter.hit('a', 1000).allowed).toBe(true);
    limiter.hit('c', 1001);
    expect(limiter.hit('a', 1002).allowed).toBe(false);
  });

  it('өгөгдмөл дээд хязгаартай', () => {
    const limiter = new RateLimiter(1, 1000);
    for (let i = 0; i < MAX_RATE_LIMIT_KEYS + 50; i += 1) limiter.hit(`k${i}`, 0);
    expect(limiter.size).toBe(MAX_RATE_LIMIT_KEYS);
  });
});

describe('ерөнхий хязгаараас хасах зам', () => {
  it('зөвхөн QPay-ийн хоёр callback болон cron', () => {
    for (const path of [
      '/orders/qpay/callback',
      '/orders/qpay/callback/',
      '/Orders/Leasing-QPay/Callback',
      '/cron/sms-delivery',
      '/cron/unpaid-cancel',
    ]) {
      expect(isApiRateLimitExempt(path), path).toBe(true);
    }
    for (const path of ['/orders/ABC/qpay/invoice', '/orders/qpay/callback/x', '/cronjobs', '/home', '/']) {
      expect(isApiRateLimitExempt(path), path).toBe(false);
    }
  });
});

describe('/api ерөнхий хязгаар', () => {
  let server: http.Server;
  let base = '';
  const call = (path: string, ip: string, init: RequestInit = {}) =>
    fetch(`${base}${path}`, {
      ...init,
      headers: { 'x-forwarded-for': ip, origin: 'http://localhost:3000', ...init.headers },
    });

  beforeAll(async () => {
    server = http.createServer(createApp());
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('no address');
    base = `http://127.0.0.1:${addr.port}`;
  });
  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  it('300 хүсэлт өнгөрч, 301 дэх нь 429 + Retry-After; хасах замууд ажилласаар байна', async () => {
    expect(API_RATE_LIMIT).toBe(300);
    const ip = '203.0.113.10';
    const statuses = new Set<number>();
    for (let i = 0; i < 300; i += 1) statuses.add((await call('/api/no-such-path', ip)).status);
    expect([...statuses]).toEqual([404]);

    const blocked = await call('/api/no-such-path', ip);
    expect(blocked.status).toBe(429);
    const retry = Number(blocked.headers.get('retry-after'));
    expect(retry).toBeGreaterThan(0);
    expect(retry).toBeLessThanOrEqual(60);
    // CORS header байхгүй бол браузер 429-ийн мессежийг уншиж чадахгүй.
    expect(blocked.headers.get('access-control-allow-origin')).toBeTruthy();
    expect(((await blocked.json()) as { error: { code: string } }).error.code).toBe('TOO_MANY_REQUESTS');

    // Хязгаарт хүрсэн IP-ээс ч банкны callback, cron, health хаагдахгүй.
    for (const path of ['/api/orders/qpay/callback', '/api/orders/leasing-qpay/callback']) {
      expect((await call(path, ip)).status, `GET ${path}`).toBe(200);
      expect((await call(path, ip, { method: 'POST' })).status, `POST ${path}`).toBe(200);
    }
    expect((await call('/api/cron/unpaid-cancel', ip)).status).toBe(401);
    expect((await call('/health', ip)).status).toBe(200);

    // Өөр IP-д нөлөөлөхгүй.
    expect((await call('/api/no-such-path', '203.0.113.11')).status).toBe(404);
  });

  it('хасах зам хэрэглэгчийн тоолуурыг зарцуулахгүй', async () => {
    const limited = apiRateLimit(1, 60_000);
    const run = (path: string) => {
      let error: unknown = null;
      limited(
        { path, ip: '203.0.113.20' } as never,
        { setHeader: () => undefined } as never,
        (e?: unknown) => (error = e ?? null),
      );
      return error;
    };
    for (let i = 0; i < 5; i += 1) expect(run('/orders/qpay/callback')).toBeNull();
    expect(run('/home')).toBeNull();
    expect(run('/home')).toMatchObject({ status: 429 });
  });
});
