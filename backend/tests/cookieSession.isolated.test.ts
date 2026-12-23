import { randomInt } from 'node:crypto';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { prisma } from '../src/prisma.js';
import { randomIp, startApp } from './helpers/httpApp.js';
import { seedAdmin } from './helpers/seedAdmin.js';

const ORIGIN = 'http://localhost:3000';
const JWT_LIKE = /eyJ[\w-]+\.[\w-]+\.[\w-]+/;
let app: Awaited<ReturnType<typeof startApp>>;

beforeAll(async () => { app = await startApp(); });
afterAll(async () => { await app?.close(); });

type Cookie = { value: string; attrs: string[] };
type Result = { status: number; text: string; json: any; cookies: Record<string, Cookie> };

/** Браузерын адил: токеныг зөвхөн Set-Cookie-оос авна. */
async function call(
  method: string,
  path: string,
  opts: { cookie?: string; origin?: string | null; bearer?: string; body?: unknown } = {},
): Promise<Result> {
  const origin = opts.origin === undefined ? ORIGIN : opts.origin;
  const res = await fetch(app.url + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'X-Forwarded-For': randomIp(),
      ...(origin ? { Origin: origin } : {}),
      ...(opts.cookie ? { Cookie: opts.cookie } : {}),
      ...(opts.bearer ? { Authorization: `Bearer ${opts.bearer}` } : {}),
    },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const cookies: Result['cookies'] = {};
  for (const line of res.headers.getSetCookie()) {
    const [pair, ...attrs] = line.split('; ');
    const at = pair!.indexOf('=');
    cookies[pair!.slice(0, at)] = { value: decodeURIComponent(pair!.slice(at + 1)), attrs: attrs.sort() };
  }
  const text = await res.text();
  return { status: res.status, text, json: JSON.parse(text), cookies };
}

async function freePhone(): Promise<string> {
  for (;;) {
    const phone = `9${String(randomInt(0, 10_000_000)).padStart(7, '0')}`;
    const taken = await prisma.customer.findUnique({ where: { phone } });
    if (!taken && !(await prisma.adminLoginPhone.findUnique({ where: { phone } }))) return phone;
  }
}

async function login(phone: string): Promise<Result> {
  expect((await call('POST', '/api/auth/otp', { body: { phone } })).status).toBe(200);
  const otp = await prisma.phoneOtp.findFirstOrThrow({ where: { phone, usedAt: null } });
  return call('POST', '/api/auth/verify', { body: { phone, code: otp.code } });
}

async function adminLogin(role: 'ADMIN' | 'STAFF' | 'LEASING' | 'OWNER' = 'ADMIN') {
  const { admin } = await seedAdmin(role);
  const { phone } = await prisma.adminLoginPhone.findFirstOrThrow({ where: { adminUserId: admin.id } });
  return { admin, phone, result: await login(phone) };
}

const cookieOf = (result: Result, ...names: string[]) =>
  names.map((name) => `${name}=${encodeURIComponent(result.cookies[name]!.value)}`).join('; ');

describe('нэвтрэх хариу', () => {
  it('токеныг зөвхөн HttpOnly cookie-оор өгнө, хариунд бичихгүй', async () => {
    const { result } = await adminLogin();
    expect(result.status).toBe(200);
    expect(result.text).not.toMatch(JWT_LIKE);
    expect(result.json.data).not.toHaveProperty('token');
    expect(result.json.data.workspace).toEqual({ user: expect.objectContaining({ role: 'ADMIN' }) });

    expect(result.cookies.itgel_c!.value).toMatch(JWT_LIKE);
    expect(result.cookies.itgel_a!.value).toMatch(JWT_LIKE);
    // Domain байхгүй — зөвхөн API host-д буцаж очно.
    expect(result.cookies.itgel_c!.attrs).toEqual(['HttpOnly', 'Max-Age=2592000', 'Path=/', 'SameSite=Lax', 'Secure']);
    expect(result.cookies.itgel_a!.attrs).toEqual(['HttpOnly', 'Max-Age=43200', 'Path=/', 'SameSite=Lax', 'Secure']);
  });

  it('энгийн хэрэглэгч нэвтрэхэд өмнөх админы cookie арилна', async () => {
    const result = await login(await freePhone());
    expect(result.json.data.workspace).toBeNull();
    expect(result.cookies.itgel_a).toMatchObject({ value: '', attrs: expect.arrayContaining(['Max-Age=0']) });
  });

  it('утас солиход cookie шинэчлэгдэнэ, хариунд токен байхгүй', async () => {
    const session = cookieOf(await login(await freePhone()), 'itgel_c');
    const phone = await freePhone();
    expect((await call('POST', '/api/me/phone/change', { cookie: session, body: { phone } })).status).toBe(200);
    const otp = await prisma.phoneOtp.findFirstOrThrow({ where: { phone, usedAt: null } });
    const done = await call('POST', '/api/me/phone/verify', { cookie: session, body: { phone, code: otp.code } });
    expect(done.status).toBe(200);
    expect(done.text).not.toMatch(JWT_LIKE);
    expect(done.json.data).toMatchObject({ customer: { phone } });
    expect(done.json.data).not.toHaveProperty('token');
    expect((jwt.decode(done.cookies.itgel_c!.value) as { phone: string }).phone).toBe(phone);
    expect((await call('GET', '/api/me', { cookie: cookieOf(done, 'itgel_c') })).json.data.phone).toBe(phone);
  });

  it('админы нэвтрэх утас нэмэх хариунд ч токен байхгүй', async () => {
    const { result } = await adminLogin('OWNER');
    const cookie = cookieOf(result, 'itgel_a');
    const phone = await freePhone();
    expect((await call('POST', '/api/admin/auth/login-phone/otp', { cookie, body: { phone } })).status).toBe(200);
    const otp = await prisma.phoneOtp.findFirstOrThrow({ where: { phone, usedAt: null } });
    const done = await call('POST', '/api/admin/auth/login-phone/verify', { cookie, body: { phone, code: otp.code } });
    expect(done.status).toBe(200);
    expect(done.text).not.toMatch(JWT_LIKE);
    expect((await call('GET', '/api/admin/auth/me', { cookie })).text).not.toMatch(JWT_LIKE);
  });
});

describe('cookie-оор бичих хүсэлт Origin шалгуулна', () => {
  it('зөв origin 200; буруу эсвэл байхгүй origin 401; унших хүсэлтэд шаардахгүй', async () => {
    const { result } = await adminLogin();
    const customer = cookieOf(result, 'itgel_c');
    const patch = (origin: string | null, bearer?: string) =>
      call('PATCH', '/api/me', { cookie: customer, origin, bearer, body: { name: 'Нэр' } });

    expect((await patch(ORIGIN)).status).toBe(200);
    expect((await patch('https://evil.example')).status).toBe(401);
    expect((await patch(null)).status).toBe(401);
    expect((await call('GET', '/api/me', { cookie: customer, origin: null })).status).toBe(200);
  });

  it('буруу Bearer нэмж Origin шалгалтыг тойрч болохгүй', async () => {
    const { result } = await adminLogin();
    const customer = cookieOf(result, 'itgel_c');
    const admin = cookieOf(result, 'itgel_a');
    for (const origin of ['https://evil.example', null]) {
      const me = await call('PATCH', '/api/me', { cookie: customer, origin, bearer: 'garbage', body: { name: 'Халдагч' } });
      expect(me.status, `customer ${origin}`).toBe(401);
      const category = await call('POST', '/api/admin/categories', { cookie: admin, origin, bearer: 'garbage', body: { name: 'x' } });
      expect(category.status, `admin ${origin}`).toBe(401);
    }
    // Зөв origin-оос буруу Bearer ирвэл cookie-гоор үргэлжилнэ.
    expect((await call('PATCH', '/api/me', { cookie: customer, bearer: 'garbage', body: { name: 'Нэр' } })).status).toBe(200);
  });

  it('скриптийн хүчинтэй Bearer origin-гүй ажиллана', async () => {
    const { result } = await adminLogin();
    const res = await call('PATCH', '/api/me', { bearer: result.cookies.itgel_c!.value, origin: null, body: { name: 'Нэр' } });
    expect(res.status).toBe(200);
  });
});

describe('сессийн төгсгөл', () => {
  it('гарахад хоёр cookie арилж, админы хуучин токен хүчингүй болно', async () => {
    const { result } = await adminLogin();
    const cookie = cookieOf(result, 'itgel_c', 'itgel_a');
    expect((await call('GET', '/api/admin/auth/me', { cookie })).status).toBe(200);
    const out = await call('POST', '/api/auth/logout', { cookie });
    expect(out.status).toBe(200);
    for (const name of ['itgel_c', 'itgel_a']) {
      expect(out.cookies[name], name).toEqual({
        value: '', attrs: ['HttpOnly', 'Max-Age=0', 'Path=/', 'SameSite=Lax', 'Secure'],
      });
    }
    expect((await call('GET', '/api/admin/auth/me', { cookie })).status).toBe(401);
  });

  it('12 цагийн дараа админ дахин нэвтэрнэ, хэрэглэгч хэвээр', async () => {
    const { result } = await adminLogin();
    const cookie = cookieOf(result, 'itgel_c', 'itgel_a');
    const { iat, exp } = jwt.decode(result.cookies.itgel_a!.value) as { iat: number; exp: number };
    expect(exp - iat).toBe(12 * 60 * 60);
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 12 * 60 * 60 * 1000 - 60_000 });
    try {
      expect((await call('GET', '/api/admin/auth/me', { cookie })).status).toBe(200);
      vi.setSystemTime(Date.now() + 2 * 60_000);
      expect((await call('GET', '/api/admin/auth/me', { cookie })).status).toBe(401);
      expect((await call('GET', '/api/me', { cookie })).status).toBe(200);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('production CORS', () => {
  const allowOrigin = async (corsOrigin: string, origins: string[]) => {
    vi.resetModules();
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('CORS_ORIGIN', corsOrigin);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { createApp } = await import('../src/app.js');
    const server = http.createServer(createApp());
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as { port: number };
    try {
      const result: Record<string, string | null> = {};
      for (const origin of origins) {
        const res = await fetch(`http://127.0.0.1:${port}/health`, { headers: { Origin: origin } });
        expect(res.status).toBe(200);
        result[origin] = res.headers.get('access-control-allow-origin');
      }
      return { result, warned: warn.mock.calls.flat().join(' ') };
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      warn.mockRestore();
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  };
  const SHOP = 'https://itgelshop.mn';
  const ADMIN = 'https://admin.itgelshop.mn';
  const EVIL = 'https://evil.example';

  it.each(['*', '', '  ', `${SHOP},*`])('CORS_ORIGIN="%s" бол бүгдийг нээхгүй, анхааруулна', async (value) => {
    const { result, warned } = await allowOrigin(value, [SHOP, ADMIN, EVIL, ORIGIN]);
    expect(result).toEqual({ [SHOP]: SHOP, [ADMIN]: ADMIN, [EVIL]: null, [ORIGIN]: null });
    expect(warned).toContain('CORS_ORIGIN');
  });

  it('тодорхой жагсаалтыг хэвээр хэрэглэнэ', async () => {
    const { result, warned } = await allowOrigin(`${SHOP}, ${ADMIN}/`, [SHOP, ADMIN, EVIL]);
    expect(result).toEqual({ [SHOP]: SHOP, [ADMIN]: ADMIN, [EVIL]: null });
    expect(warned).not.toContain('CORS_ORIGIN');
  });
});
