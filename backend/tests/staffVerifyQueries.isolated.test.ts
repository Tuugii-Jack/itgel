import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { startFakeVerify } from './helpers/fakeVerify.js';

/** Хариуны хугацаагаар ажилтны дугаарыг таахгүйн тулд буруу код бүрд яг ижил query явна. */
let verify: Awaited<ReturnType<typeof startFakeVerify>>;
let app: { url: string; close: () => Promise<void> };
let seed: typeof import('./helpers/seedAdmin.js');
let randomIp: () => string;
const sql: string[] = [];
const client = new PrismaClient({ log: [{ emit: 'event', level: 'query' }] });

beforeAll(async () => {
  verify = await startFakeVerify();
  verify.stubEnv();
  vi.stubEnv('PHONE_AUTH_MODE', 'verify');
  vi.stubEnv('SHOP_OTP_SMS_PROVIDER', 'verify');
  client.$on('query', (event) => { sql.push(event.query); });
  (globalThis as unknown as { prisma?: PrismaClient }).prisma = client;
  vi.resetModules();
  seed = await import('./helpers/seedAdmin.js');
  phoneOf = await (await import('./helpers/phones.js')).phonePool();
  const http = await import('./helpers/httpApp.js');
  randomIp = http.randomIp;
  app = await http.startApp();
});
afterAll(async () => {
  await app?.close(); await verify?.close(); await client.$disconnect();
  delete (globalThis as unknown as { prisma?: PrismaClient }).prisma;
  vi.unstubAllEnvs();
});

let phoneOf: () => string;
const staff = async (active = true) => {
  const { admin } = await seed.seedAdmin('STAFF');
  if (!active) await client.adminUser.update({ where: { id: admin.id }, data: { isActive: false } });
  return (await client.adminLoginPhone.findFirstOrThrow({ where: { adminUserId: admin.id } })).phone;
};
/** Бүртгэл хариунаас хойш ирж болно: дараалалд нь тэмдэг явуулж, түүнээс өмнөх бүгдийг авна. */
const queriesOf = async (work: () => Promise<void>): Promise<string[]> => {
  const mark = async (name: string) => {
    await client.$queryRawUnsafe(`SELECT '${name}'`);
    await vi.waitFor(() => expect(sql.some((query) => query.includes(name))).toBe(true));
    return sql.findIndex((query) => query.includes(name));
  };
  const id = Math.random().toString(36).slice(2);
  const from = await mark(`from-${id}`);
  await work();
  return sql.slice(from + 1, await mark(`to-${id}`));
};
const code = (phone: string, more: object = {}) => client.phoneOtp.create({ data: { phone, code: '111111', purpose: 'STAFF_LOGIN', expiresAt: new Date(Date.now() + 60_000), ...more } });

it('буруу код: ажилтан, ажилтан биш, идэвхгүй, кодгүй, хугацаа дууссан, түгжигдсэн бүгд ижил query', async () => {
  const waiting = await staff(); await code(waiting);
  const expired = await staff(); await code(expired, { expiresAt: new Date(0) });
  const locked = await staff(); await code(locked, { attempts: 5 });
  const legacy = phoneOf();
  const { admin } = await seed.seedAdmin('STAFF');
  await client.adminLoginPhone.deleteMany({ where: { adminUserId: admin.id } });
  await client.adminUser.update({ where: { id: admin.id }, data: { phone: legacy, phoneVerifiedAt: new Date() } });
  const phones = { waiting, expired, locked, legacy, noCode: await staff(), inactive: await staff(false), stranger: phoneOf() };

  const shapes: Record<string, string[]> = {};
  for (const [name, phone] of Object.entries(phones)) {
    const queries = await queriesOf(async () => {
      const reply = await fetch(`${app.url}/api/auth/staff/verify`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': randomIp() }, body: JSON.stringify({ phone, code: '000000' }),
      });
      expect(reply.status, name).toBe(401);
    });
    shapes[name] = queries.map((query) => `${query.split(' ')[0]} ${/"public"\."(\w+)"/.exec(query)?.[1] ?? ''}`);
  }
  expect(shapes.waiting!.length).toBeGreaterThan(3);
  for (const [name, shape] of Object.entries(shapes)) expect(shape, name).toEqual(shapes.waiting);
  expect(await client.phoneOtp.findFirstOrThrow({ where: { phone: waiting } })).toMatchObject({ attempts: 1, usedAt: null });
});
