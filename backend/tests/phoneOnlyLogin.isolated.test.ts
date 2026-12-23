import { generateKeyPairSync, randomInt, randomUUID } from 'node:crypto';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

/** Supabase Auth-ийн орлуулагч: хүчинтэй JWKS өгдөг локал сервер. */
const supabaseKey = generateKeyPairSync('ec', { namedCurve: 'P-256' });
let jwksHits = 0;
let clientIp = '';
let jwks: http.Server;
let app: { url: string; close: () => Promise<void> };
let prisma: typeof import('../src/prisma.js').prisma;
let signCustomerToken: typeof import('../src/lib/jwt.js').signCustomerToken;
let seedAdmin: typeof import('./helpers/seedAdmin.js').seedAdmin;

type Json = { data?: any; error?: { code: string; message: string } };

async function call(method: string, path: string, opts: { token?: string; body?: unknown } = {}) {
  const res = await fetch(app.url + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'X-Forwarded-For': clientIp,
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
    },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const cookies = Object.fromEntries(
    res.headers.getSetCookie().map((line) => {
      const pair = line.split(';')[0]!;
      return [pair.slice(0, pair.indexOf('=')), decodeURIComponent(pair.slice(pair.indexOf('=') + 1))];
    }),
  );
  return { status: res.status, json: (await res.json()) as Json, cookies };
}

const mail = () => `${randomUUID()}@login.itgel.test`;

async function freePhone(): Promise<string> {
  for (;;) {
    const phone = `9${String(randomInt(0, 10_000_000)).padStart(7, '0')}`;
    const [customer, admin] = await Promise.all([
      prisma.customer.findUnique({ where: { phone } }),
      prisma.adminLoginPhone.findUnique({ where: { phone } }),
    ]);
    if (!customer && !admin) return phone;
  }
}

async function customerWithToken(data: Record<string, unknown> = {}) {
  const customer = await prisma.customer.create({
    data: { phone: await freePhone(), phoneVerifiedAt: new Date(), name: 'Тест', ...data },
  });
  const token = signCustomerToken({
    sub: customer.id, email: customer.email, phone: customer.phone, tv: customer.tokenVersion,
  });
  return { customer, token };
}

beforeAll(async () => {
  jwks = http.createServer((_req, res) => {
    jwksHits += 1;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({
      keys: [{ ...supabaseKey.publicKey.export({ format: 'jwk' }), kid: 'test', alg: 'ES256', use: 'sig' }],
    }));
  });
  await new Promise<void>((resolve) => jwks.listen(0, '127.0.0.1', resolve));
  const addr = jwks.address();
  if (!addr || typeof addr === 'string') throw new Error('no address');
  // env.ts уншихаас өмнө тавина — тиймээс src-ийг ашигладаг бүхнийг динамикаар ачаална.
  vi.stubEnv('SUPABASE_JWKS_URL', `http://127.0.0.1:${addr.port}/jwks.json`);
  ({ prisma } = await import('../src/prisma.js'));
  ({ signCustomerToken } = await import('../src/lib/jwt.js'));
  ({ seedAdmin } = await import('./helpers/seedAdmin.js'));
  const { randomIp, startApp } = await import('./helpers/httpApp.js');
  clientIp = randomIp();
  app = await startApp();
});

afterAll(async () => {
  await app?.close();
  await new Promise<void>((resolve) => jwks.close(() => resolve()));
  vi.unstubAllEnvs();
});

describe('устгасан нэвтрэх замууд', () => {
  it.each([
    ['/api/auth/register', { email: 'x@login.itgel.test', password: 'secret1' }],
    ['/api/auth/login', { login: 'x@login.itgel.test', password: 'secret1' }],
    ['/api/auth/email/verify', { email: 'x@login.itgel.test', code: '123456' }],
    ['/api/auth/email/resend', { email: 'x@login.itgel.test' }],
    ['/api/auth/password/forgot', { email: 'x@login.itgel.test' }],
    ['/api/auth/password/reset', { email: 'x@login.itgel.test', code: '123456', password: 'secret1' }],
  ])('POST %s — 404', async (path, body) => {
    expect((await call('POST', path, { body })).status).toBe(404);
  });

  it('POST /api/me/password — нэвтэрсэн хэрэглэгчид ч 404', async () => {
    const { token } = await customerWithToken();
    const res = await call('POST', '/api/me/password', {
      token,
      body: { currentPassword: 'secret1', newPassword: 'secret2' },
    });
    expect(res.status).toBe(404);
  });

  it('хүчинтэй гарын үсэгтэй Supabase токен 401 авна, хэрэглэгч үүсгэхгүй', async () => {
    const { customer } = await customerWithToken({ email: mail() });
    const newcomer = mail();
    for (const email of [customer.email!, newcomer]) {
      const token = jwt.sign({ email }, supabaseKey.privateKey, {
        algorithm: 'ES256', keyid: 'test', audience: 'authenticated', subject: randomUUID(), expiresIn: '5m',
      });
      expect((await call('GET', '/api/me', { token })).status, email).toBe(401);
    }
    expect(await prisma.customer.count({ where: { email: newcomer } })).toBe(0);
    expect(jwksHits).toBe(0);
  });
});

describe('утасны OTP ба админы нэвтрэлт хэвээр', () => {
  async function loginByOtp(phone: string) {
    expect((await call('POST', '/api/auth/otp', { body: { phone } })).status).toBe(200);
    const otp = await prisma.phoneOtp.findFirstOrThrow({ where: { phone, usedAt: null } });
    return call('POST', '/api/auth/verify', { body: { phone, code: otp.code } });
  }

  it('хэрэглэгч OTP-оор нэвтэрч, профайлаа уншина', async () => {
    const phone = await freePhone();
    const login = await loginByOtp(phone);
    expect(login.status).toBe(200);
    expect(login.json.data.workspace).toBeNull();
    const me = await call('GET', '/api/me', { token: login.cookies.itgel_c });
    expect(me.status).toBe(200);
    expect(me.json.data.phone).toBe(phone);
    expect(me.json.data).not.toHaveProperty('hasPassword');
  });

  it('админ нэвтрэх утсаараа OTP-оор удирдлагад орно', async () => {
    const { admin } = await seedAdmin('ADMIN');
    const { phone } = await prisma.adminLoginPhone.findFirstOrThrow({ where: { adminUserId: admin.id } });
    const login = await loginByOtp(phone);
    expect(login.status).toBe(200);
    const me = await call('GET', '/api/admin/auth/me', { token: login.cookies.itgel_a });
    expect(me.status).toBe(200);
    expect(me.json.data).toMatchObject({ id: admin.id, role: 'ADMIN' });
  });
});

describe('холбоо барих и-мэйл', () => {
  it('нэвтрээгүй хүн баталгаажуулж чадахгүй', async () => {
    const res = await call('POST', '/api/me/email/verify', { body: { email: mail(), code: '123456' } });
    expect(res.status).toBe(401);
  });

  it('нууц үггүйгээр солино, токен олгохгүй, өөр хүний кодыг хүлээж авахгүй', async () => {
    const email = mail();
    // Хуучин нууц үгтэй бүртгэл ч нууц үг асуулгүй ажиллана.
    const owner = await customerWithToken({ email: mail(), emailVerifiedAt: new Date(), passwordHash: 'old-hash' });
    const other = await customerWithToken();
    expect((await call('POST', '/api/me/email/change', { token: owner.token, body: { email } })).status).toBe(200);
    const otp = await prisma.emailOtp.findFirstOrThrow({ where: { email, usedAt: null } });

    const stolen = await call('POST', '/api/me/email/verify', { token: other.token, body: { email, code: otp.code } });
    expect(stolen.status).toBe(400);

    const done = await call('POST', '/api/me/email/verify', { token: owner.token, body: { email, code: otp.code } });
    expect(done.status).toBe(200);
    expect(done.json.data).toMatchObject({ id: owner.customer.id, email, emailVerified: true });
    expect(done.json.data).not.toHaveProperty('token');

    const saved = await prisma.customer.findUniqueOrThrow({ where: { id: owner.customer.id } });
    expect(saved.email).toBe(email);
    // Хуучин өгөгдлийг устгахгүй.
    expect(saved.passwordHash).toBe('old-hash');
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: other.customer.id } })).email).toBeNull();
  });

  it('одоогийн баталгаажаагүй и-мэйлээ баталгаажуулж болно, баталгаажсаныг дахин явуулахгүй', async () => {
    const email = mail();
    const { token } = await customerWithToken({ email });
    expect((await call('POST', '/api/me/email/change', { token, body: { email } })).status).toBe(200);
    const otp = await prisma.emailOtp.findFirstOrThrow({ where: { email, usedAt: null } });
    const done = await call('POST', '/api/me/email/verify', { token, body: { email, code: otp.code } });
    expect(done.status).toBe(200);
    expect(done.json.data).toMatchObject({ email, emailVerified: true });
    expect((await call('POST', '/api/me/email/change', { token, body: { email } })).status).toBe(400);
  });
});

describe('админы хэрэглэгчийн хэсэг', () => {
  it('нууц үг тавихгүй, хуучныг өөрчлөхгүй', async () => {
    const { jwt: token } = await seedAdmin('ADMIN');
    const created = await call('POST', '/api/admin/customers', {
      token, body: { email: mail(), name: 'Шинэ', password: 'secret1' },
    });
    expect(created.status).toBe(201);
    expect(created.json.data).not.toHaveProperty('hasPassword');
    const id = created.json.data.id as string;
    expect((await prisma.customer.findUniqueOrThrow({ where: { id } })).passwordHash).toBeNull();

    await prisma.customer.update({ where: { id }, data: { passwordHash: 'old-hash' } });
    expect((await call('PATCH', `/api/admin/customers/${id}`, { token, body: { password: 'secret2' } })).status).toBe(400);
    expect((await call('PATCH', `/api/admin/customers/${id}`, { token, body: { name: 'Нэр', password: 'secret2' } })).status).toBe(200);
    expect((await prisma.customer.findUniqueOrThrow({ where: { id } })).passwordHash).toBe('old-hash');
  });

  it('«Утас баталгаажаагүй» шүүлтүүр утасгүй ба баталгаажаагүйг л харуулна', async () => {
    const tag = `filter-${randomUUID()}`;
    const { jwt: token } = await seedAdmin('STAFF');
    const [none, unverified] = await Promise.all([
      prisma.customer.create({ data: { email: mail(), name: tag } }),
      prisma.customer.create({ data: { phone: await freePhone(), name: tag } }),
    ]);
    const verified = await prisma.customer.create({
      data: { phone: await freePhone(), phoneVerifiedAt: new Date(), name: tag },
    });
    const list = async (extra: string) => {
      const res = await call('GET', `/api/admin/customers?q=${tag}${extra}`, { token });
      expect(res.status).toBe(200);
      return res.json.data as { id: string; phoneVerified: boolean }[];
    };
    const all = await list('');
    expect(all.map((c) => c.id).sort()).toEqual([none.id, unverified.id, verified.id].sort());
    expect(all.find((c) => c.id === verified.id)!.phoneVerified).toBe(true);
    const filtered = await list('&phone=unverified');
    expect(filtered.map((c) => c.id).sort()).toEqual([none.id, unverified.id].sort());
    expect(filtered.every((c) => c.phoneVerified === false)).toBe(true);
    expect((await call('GET', '/api/admin/customers?phone=other', { token })).status).toBe(400);
  });
});
