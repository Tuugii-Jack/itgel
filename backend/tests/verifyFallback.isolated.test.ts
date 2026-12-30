import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { startFakeVerify } from './helpers/fakeVerify.js';

/** Мессежээр нэвтрэх үндсэн үед кодоор нэвтрэх нөөц зам: PHONE_CODE_FALLBACK=on. */
let verify: Awaited<ReturnType<typeof startFakeVerify>>;
let app: { url: string; close: () => Promise<void> };
let prisma: typeof import('../src/prisma.js').prisma;
let seed: typeof import('./helpers/seedAdmin.js');
let helpers: typeof import('./helpers/httpApp.js');

beforeAll(async () => {
  verify = await startFakeVerify();
  verify.stubEnv();
  vi.stubEnv('PHONE_AUTH_MODE', 'verify');
  vi.stubEnv('PHONE_CODE_FALLBACK', 'on');
  vi.stubEnv('SHOP_OTP_SMS_PROVIDER', 'verify');
  ({ prisma } = await import('../src/prisma.js'));
  seed = await import('./helpers/seedAdmin.js');
  phoneOf = await (await import('./helpers/phones.js')).phonePool();
  helpers = await import('./helpers/httpApp.js');
  app = await helpers.startApp();
});
afterAll(async () => { await app?.close(); await verify?.close(); vi.unstubAllEnvs(); });
beforeEach(async () => {
  verify.reset();
  await prisma.phoneOtp.updateMany({ data: { createdAt: new Date(Date.now() - 48 * 60 * 60_000) } });
});

const HOUR = 60 * 60_000;
let phoneOf: () => string;
const used = (over: object) => ({ phone: phoneOf(), code: '111111', purpose: 'LOGIN', expiresAt: new Date(0), usedAt: new Date(), createdAt: new Date(Date.now() - 3 * HOUR), ...over });
async function post(path: string, body: unknown, ip = helpers.randomIp()) {
  const res = await fetch(`${app.url}/api${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip }, body: JSON.stringify(body) });
  return { status: res.status, cookies: res.headers.getSetCookie(), ...((await res.json()) as { data?: any; error?: { message: string } }) };
}

it('кодоор нэвтэрнэ, гэхдээ ажилтны дугаар байсан ч админы сесс нээгдэхгүй', async () => {
  const { admin } = await seed.seedAdmin('ADMIN');
  const { phone } = await prisma.adminLoginPhone.findFirstOrThrow({ where: { adminUserId: admin.id } });
  expect((await post('/auth/otp', { phone })).status).toBe(200);
  const done = await post('/auth/verify', { phone, code: verify.to(phone)[0]!.data.code });
  expect(done.data).toMatchObject({ customer: { phone }, workspace: null });
  expect(done.cookies.some((line) => /^itgel_a=[^;]/.test(line))).toBe(false);
  expect(done.cookies.some((line) => /^itgel_c=[^;]/.test(line))).toBe(true);
});

it('нөөц код нээлттэйг вэбд хэлнэ', async () => {
  const reply = (await (await fetch(`${app.url}/api/auth/methods`)).json()) as { data: unknown };
  expect(reply.data).toEqual({ customer: 'verify', codeFallback: true, operatorFee: 150 });
});

it('дугаарт өдөрт 3, IP-д өдөрт 10 код', async () => {
  const phone = phoneOf();
  const ip = helpers.randomIp();
  await prisma.phoneOtp.createMany({ data: [...Array.from({ length: 2 }, () => used({ phone })), ...Array.from({ length: 10 }, () => used({ ip }))] });
  expect((await post('/auth/otp', { phone })).status).toBe(200);
  await prisma.phoneOtp.updateMany({ where: { phone }, data: { createdAt: new Date(Date.now() - 2 * HOUR), usedAt: new Date() } });
  expect(await post('/auth/otp', { phone })).toMatchObject({ status: 429, error: { message: expect.stringContaining('Мессеж илгээж нэвтэрнэ үү') } });
  expect((await post('/auth/otp', { phone: phoneOf() }, ip)).status).toBe(429);
  expect(verify.calls).toHaveLength(1);
});

it('нийт өдөрт 200: зэрэг ирсэн хүсэлт давж гарахгүй; ажилтны код үүнд хамаарахгүй', async () => {
  await prisma.phoneOtp.createMany({ data: Array.from({ length: 199 }, () => used({})) });
  const results = await Promise.all(Array.from({ length: 6 }, () => post('/auth/otp', { phone: phoneOf() })));
  expect(results.filter((r) => r.status === 200)).toHaveLength(1);
  expect(results.filter((r) => r.status === 429)).toHaveLength(5);

  const { admin } = await seed.seedAdmin('STAFF');
  const { phone } = await prisma.adminLoginPhone.findFirstOrThrow({ where: { adminUserId: admin.id } });
  expect((await post('/auth/staff/otp', { phone })).status).toBe(200);
  await vi.waitFor(() => expect(verify.to(phone)).toHaveLength(1));
});
