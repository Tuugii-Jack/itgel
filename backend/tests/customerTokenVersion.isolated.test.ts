import { randomInt } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { env } from '../src/env.js';
import { prisma } from '../src/prisma.js';
import { randomIp, startApp } from './helpers/httpApp.js';
import { seedAdmin } from './helpers/seedAdmin.js';

const ORIGIN = 'http://localhost:3000';
let app: Awaited<ReturnType<typeof startApp>>;
beforeAll(async () => { app = await startApp(); });
afterAll(async () => { await app?.close(); });

async function call(method: string, path: string, opts: { cookie?: string; bearer?: string; body?: unknown } = {}) {
  const res = await fetch(app.url + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Origin: ORIGIN,
      'X-Forwarded-For': randomIp(),
      ...(opts.cookie ? { Cookie: opts.cookie } : {}),
      ...(opts.bearer ? { Authorization: `Bearer ${opts.bearer}` } : {}),
    },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const cookies: Record<string, string> = {};
  for (const line of res.headers.getSetCookie()) {
    const pair = line.split(';')[0]!;
    cookies[pair.slice(0, pair.indexOf('='))] = pair;
  }
  return { status: res.status, json: (await res.json()) as any, cookies };
}

async function freePhone(): Promise<string> {
  for (;;) {
    const phone = `9${String(randomInt(0, 10_000_000)).padStart(7, '0')}`;
    const taken = await prisma.customer.findUnique({ where: { phone }, select: { id: true } });
    if (!taken && !(await prisma.adminLoginPhone.findUnique({ where: { phone } }))) return phone;
  }
}

/** Нэг төхөөрөмж = нэг OTP нэвтрэлт. */
async function device(phone: string) {
  expect((await call('POST', '/api/auth/otp', { body: { phone } })).status).toBe(200);
  const otp = await prisma.phoneOtp.findFirstOrThrow({ where: { phone, purpose: 'LOGIN', usedAt: null } });
  const res = await call('POST', '/api/auth/verify', { body: { phone, code: otp.code } });
  expect(res.status).toBe(200);
  return { cookie: res.cookies.itgel_c!, admin: res.cookies.itgel_a!, id: res.json.data.customer.id as string };
}

const me = async (cookie: string) => (await call('GET', '/api/me', { cookie })).status;

describe('хэрэглэгчийн токены хувилбар', () => {
  it('tv-гүй хуучин токен, буруу tv 401', async () => {
    const { id } = await device(await freePhone());
    const sign = (extra: object) => jwt.sign({ sub: id, email: null, phone: null, role: 'CUSTOMER', ...extra }, env.JWT_SECRET);
    expect((await call('GET', '/api/me', { bearer: sign({ tv: 0 }) })).status).toBe(200);
    for (const extra of [{}, { tv: 1 }, { tv: -1 }, { tv: '0' }, { tv: null }]) {
      expect((await call('GET', '/api/me', { bearer: sign(extra) })).status, JSON.stringify(extra)).toBe(401);
    }
  });

  it('устсан хэрэглэгчийн токен 401', async () => {
    const { cookie, id } = await device(await freePhone());
    expect(await me(cookie)).toBe(200);
    await prisma.customer.delete({ where: { id } });
    expect(await me(cookie)).toBe(401);
  });

  it('энгийн гарах нь зөвхөн тухайн төхөөрөмжийг гаргана', async () => {
    const phone = await freePhone();
    const first = await device(phone);
    const second = await device(phone);
    const out = await call('POST', '/api/auth/logout', { cookie: first.cookie });
    expect(out.cookies.itgel_c).toBe('itgel_c=');
    expect(await me(second.cookie)).toBe(200);
  });

  it('logout-all бүх төхөөрөмжийг гаргаж, дахин нэвтрэхэд ажиллана; бусдад нөлөөлөхгүй', async () => {
    const phone = await freePhone();
    const first = await device(phone);
    const second = await device(phone);
    const stranger = await device(await freePhone());
    expect((await call('POST', '/api/me/logout-all')).status).toBe(401);
    expect(await me(second.cookie)).toBe(200);

    const out = await call('POST', '/api/me/logout-all', { cookie: first.cookie });
    expect(out.status).toBe(200);
    expect(out.cookies).toMatchObject({ itgel_c: 'itgel_c=', itgel_a: 'itgel_a=' });
    expect(await me(first.cookie)).toBe(401);
    expect(await me(second.cookie)).toBe(401);
    expect(await me(stranger.cookie)).toBe(200);
    expect(await me((await device(phone)).cookie)).toBe(200);
  });

  it('logout-all энэ төхөөрөмжийн админы сессийг мөн хаана', async () => {
    const { admin } = await seedAdmin('ADMIN');
    const { phone } = await prisma.adminLoginPhone.findFirstOrThrow({ where: { adminUserId: admin.id } });
    const session = await device(phone);
    const cookie = `${session.cookie}; ${session.admin}`;
    expect((await call('GET', '/api/admin/auth/me', { cookie })).status).toBe(200);
    expect((await call('POST', '/api/me/logout-all', { cookie })).status).toBe(200);
    expect((await call('GET', '/api/admin/auth/me', { cookie })).status).toBe(401);
  });

  it('утсаа өөрөө солиход тэр төхөөрөмж үлдэж, бусад нь гарна', async () => {
    const phone = await freePhone();
    const first = await device(phone);
    const second = await device(phone);
    const next = await freePhone();
    expect((await call('POST', '/api/me/phone/change', { cookie: first.cookie, body: { phone: next } })).status).toBe(200);
    const otp = await prisma.phoneOtp.findFirstOrThrow({ where: { phone: next, usedAt: null } });
    const done = await call('POST', '/api/me/phone/verify', { cookie: first.cookie, body: { phone: next, code: otp.code } });
    expect(done.status).toBe(200);
    expect(await me(done.cookies.itgel_c!)).toBe(200);
    expect(await me(first.cookie)).toBe(401);
    expect(await me(second.cookie)).toBe(401);
  });

  it.each(['ADMIN', 'LEASING'] as const)('%s утсыг нь солих, хасахад гарна; бусад засвар гаргахгүй', async (role) => {
    const { admin, jwt: bearer } = await seedAdmin(role);
    const phone = await freePhone();
    const session = await device(phone);
    if (role === 'LEASING') {
      await prisma.order.create({
        data: { code: `TV-${session.id.slice(-8)}`, customerId: session.id, isLeasing: true, status: 'CONFIRMED', leasingOperatorAdminId: admin.id, subtotal: 0 },
      });
    }
    const path = `/api/${role === 'ADMIN' ? 'admin' : 'leasing'}/customers/${session.id}`;
    const patch = async (body: object) => expect((await call('PATCH', path, { bearer, body })).status, JSON.stringify(body)).toBe(200);

    // UI утсыг үргэлж хамт илгээдэг — ижил дугаар бол гаргахгүй.
    await patch({ name: 'Шинэ нэр', phone });
    expect(await me(session.cookie)).toBe(200);
    const next = await freePhone();
    await patch({ phone: next });
    expect(await me(session.cookie)).toBe(401);
    const again = await device(next);
    expect(again.id).toBe(session.id);
    await patch({ phone: null });
    expect(await me(again.cookie)).toBe(401);
  });
});
