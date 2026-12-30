import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { startFakeVerify, VERIFY_KEY } from './helpers/fakeVerify.js';

/** Хариуны ард явдаг ажлууд: тест тэднийг цагаар таахгүй, дуустал нь хүлээнэ. */
const background = vi.hoisted(() => [] as Promise<unknown>[]);
vi.mock('@vercel/functions', () => ({ waitUntil: (task: Promise<unknown>) => { background.push(task); } }));

let verify: Awaited<ReturnType<typeof startFakeVerify>>;
let app: { url: string; close: () => Promise<void> };
let prisma: typeof import('../src/prisma.js').prisma;
let seed: typeof import('./helpers/seedAdmin.js');
let helpers: typeof import('./helpers/httpApp.js');
let service: typeof import('../src/services/phoneVerification.js');
const logs: string[] = [];
const ORIGIN = 'http://localhost:3000';

beforeAll(async () => {
  verify = await startFakeVerify();
  verify.stubEnv();
  vi.stubEnv('PHONE_AUTH_MODE', 'verify');
  vi.stubEnv('SHOP_OTP_SMS_PROVIDER', 'verify');
  for (const level of ['log', 'info', 'warn', 'error'] as const) {
    vi.spyOn(console, level).mockImplementation((...args) => { logs.push(args.map(String).join(' ')); });
  }
  ({ prisma } = await import('../src/prisma.js'));
  service = await import('../src/services/phoneVerification.js');
  seed = await import('./helpers/seedAdmin.js');
  phoneOf = await (await import('./helpers/phones.js')).phonePool();
  helpers = await import('./helpers/httpApp.js');
  app = await helpers.startApp();
});
afterAll(async () => { await app?.close(); await verify?.close(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });
afterEach(async () => {
  verify.reset();
  // Нийт минутын хязгаар тестүүдийг хооронд нь унагаахгүй.
  await prisma.phoneVerification.updateMany({ data: { createdAt: new Date(Date.now() - 2 * 60 * 60_000) } });
});

let phoneOf: () => string;

/** Cookie-гоо санадаг нэг хөтөч. */
function browser(ip = helpers.randomIp()) {
  const jar = new Map<string, string>();
  const flagsOf = new Map<string, string[]>();
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await fetch(`${app.url}/api${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', Origin: ORIGIN, 'X-Forwarded-For': ip, Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    for (const line of res.headers.getSetCookie()) {
      const [pair, ...flags] = line.split('; ');
      const [name, value] = [pair!.slice(0, pair!.indexOf('=')), pair!.slice(pair!.indexOf('=') + 1)];
      if (flags.includes('Max-Age=0')) jar.delete(name); else jar.set(name, value);
      expect(flags).toContain('HttpOnly');
      flagsOf.set(name, flags);
    }
    return { status: res.status, ...((await res.json()) as { data?: any; error?: { code: string; message: string } }) };
  };
  return {
    jar, ip, flags: flagsOf,
    post: (path: string, body: unknown = {}) => call('POST', path, body),
    get: (path: string) => call('GET', path),
    start: async (phone: string) => (await call('POST', '/auth/phone/start', { phone })).data,
    finish: (id: string) => call('POST', '/auth/phone/finish', { id }),
  };
}
const startedAgo = (id: string, minutes: number) => prisma.phoneVerification.update({
  where: { id }, data: { createdAt: new Date(Date.now() - minutes * 60_000), expiresAt: new Date(Date.now() - (minutes - 5) * 60_000) },
});
async function signedIn(phone = phoneOf()) {
  const b = browser();
  const started = await b.start(phone);
  verify.receive(started.sessionId);
  expect((await b.finish(started.id)).data.status).toBe('VERIFIED');
  return { ...b, phone };
}

describe('мессеж илгээж нэвтрэх', () => {
  it('бичвэр зорилгоо хэлнэ; мессеж ирсний дараа л нэвтэрнэ', async () => {
    const b = browser();
    const phone = phoneOf();
    const started = await b.start(phone);
    expect(started).toMatchObject({ phone, shortcode: '144773', operatorFee: 150 });
    expect(started.text).toMatch(/^itgelshop \d{6}$/);
    expect(decodeURIComponent(started.smsUri)).toBe(`sms:144773?body=${started.text}`);
    expect(new Date(started.expiresAt).getTime()).toBeGreaterThan(Date.now());

    expect((await b.finish(started.id)).data).toEqual({ status: 'PENDING' });
    expect(b.jar.has('itgel_c')).toBe(false);
    verify.receive(started.sessionId);
    const done = await b.finish(started.id);
    expect(done.data).toMatchObject({ status: 'VERIFIED', customer: { phone }, workspace: null });
    expect((await b.get('/me')).data).toMatchObject({ phone });
    expect(await prisma.customer.findUniqueOrThrow({ where: { phone } })).toMatchObject({ phoneVerifiedAt: expect.any(Date) });
  });

  it('хугацаа дууссан бол нэвтрүүлэхгүй: EXPIRED, эсвэл хожуу дуусгасан', async () => {
    const b = browser();
    const started = await b.start(phoneOf());
    verify.sessions.get(started.sessionId)!.status = 'EXPIRED';
    expect((await b.finish(started.id)).data).toEqual({ status: 'EXPIRED' });

    const late = await b.start(phoneOf());
    verify.receive(late.sessionId);
    await startedAgo(late.id, 13);
    expect((await b.finish(late.id)).data).toEqual({ status: 'EXPIRED' });
    expect(b.jar.has('itgel_c')).toBe(false);
  });

  it('мессежээ хугацаандаа илгээсэн хүн 8, 11 дэх минутад буцаж ирсэн ч нэвтэрнэ', async () => {
    for (const minutes of [8, 11]) {
      const b = browser();
      const started = await b.start(phoneOf());
      expect(b.flags.get('itgel_v')).toContain('Max-Age=900');
      verify.receive(started.sessionId);
      await startedAgo(started.id, minutes);
      expect((await b.finish(started.id)).data.status, `${minutes} мин`).toBe('VERIFIED');
    }
  });

  it('өөр хөтөч дугаарыг нь мэдсэн ч дуусгаж чадахгүй', async () => {
    const owner = browser();
    const started = await owner.start(phoneOf());
    verify.receive(started.sessionId);
    const thief = browser();
    for (const id of [started.id, started.sessionId]) expect((await thief.finish(id)).status, id).toBe(400);
    await thief.start(phoneOf());
    expect((await thief.finish(started.id)).status).toBe(400);
    expect(thief.jar.has('itgel_c')).toBe(false);
    expect((await owner.finish(started.id)).data.status).toBe('VERIFIED');
  });

  it('мессеж өөр дугаараас ирсэн бол нэвтрүүлэхгүй', async () => {
    const b = browser();
    const started = await b.start(phoneOf());
    verify.receive(started.sessionId, phoneOf());
    expect((await b.finish(started.id)).status).toBe(400);
    expect(b.jar.has('itgel_c')).toBe(false);
  });

  it('хариу нь алдагдсан бол ижил хөтөч дахин асуухад ижил бүртгэлээр нэвтэрнэ', async () => {
    const b = browser();
    const phone = phoneOf();
    const started = await b.start(phone);
    verify.receive(started.sessionId);
    const first = await b.finish(started.id);
    b.jar.delete('itgel_c');
    // verify.mn унасан ч: аль хэдийн баталсан.
    verify.reads.down = true;
    const again = await b.finish(started.id);
    expect(again.status).toBe(200);
    expect(again.data).toEqual(first.data);
    expect((await b.get('/me')).data).toMatchObject({ phone });
    expect(await prisma.customer.count({ where: { phone } })).toBe(1);

    const thief = browser();
    await thief.start(phoneOf());
    expect((await thief.finish(started.id)).status).toBe(400);
    await prisma.phoneVerification.update({ where: { id: started.id }, data: { usedAt: new Date(Date.now() - 3 * 60_000) } });
    expect((await b.finish(started.id)).status).toBe(409);
  });

  it('зэрэг 10 удаа дуусгахад бүгд ижил нэг бүртгэл, баталгаа нэг л удаа ашиглагдана', async () => {
    const b = browser();
    const phone = phoneOf();
    const started = await b.start(phone);
    verify.receive(started.sessionId);
    const results = await Promise.all(Array.from({ length: 10 }, () => b.finish(started.id)));
    expect(results.map((r) => r.data?.status)).toEqual(Array(10).fill('VERIFIED'));
    expect(new Set(results.map((r) => r.data.customer.id)).size).toBe(1);
    expect(await prisma.customer.count({ where: { phone } })).toBe(1);
  });

  it('гарсны дараа хуучин баталгаагаар буцаж нэвтрэхгүй', async () => {
    const b = await signedIn();
    const again = await b.start(b.phone); verify.receive(again.sessionId); await b.finish(again.id);
    const secret = b.jar.get('itgel_v')!;
    await b.post('/auth/logout');
    expect(b.jar.has('itgel_v')).toBe(false);
    expect((await b.finish(again.id)).status).toBe(400);

    const [one, other] = [browser(), browser()];
    const mine = await one.start(b.phone); verify.receive(mine.sessionId); await one.finish(mine.id);
    const theirs = await other.start(b.phone); verify.receive(theirs.sessionId); await other.finish(theirs.id);
    await other.post('/me/logout-all');
    expect((await one.finish(mine.id)).status, 'бүх төхөөрөмжөөс гаргасан').toBe(409);
    expect(secret).toHaveLength(43);
  });

  it('өөр хөтчийн шинэ хүсэлт өмнөхийг хүчингүй болгохгүй; хоёр хөтөч зэрэг нэг бүртгэлд орно', async () => {
    const [a, b, phone] = [browser(), browser(), phoneOf()];
    const [first, second] = [await a.start(phone), await b.start(phone)];
    verify.receive(first.sessionId); verify.receive(second.sessionId);
    const results = await Promise.all([a.finish(first.id), b.finish(second.id)]);
    expect(results.map((r) => r.data?.status)).toEqual(['VERIFIED', 'VERIFIED']);
    expect(await prisma.customer.count({ where: { phone } })).toBe(1);
  });

  it('ажилтны дугаар байсан ч админы сесс нээгдэхгүй', async () => {
    const { admin } = await seed.seedAdmin('OWNER');
    const { phone } = await prisma.adminLoginPhone.findFirstOrThrow({ where: { adminUserId: admin.id } });
    const b = await signedIn(phone);
    expect(b.jar.has('itgel_a')).toBe(false);
    expect((await b.get('/admin/auth/me')).status).toBe(401);
    expect(await prisma.auditLog.count({ where: { action: 'AUTH_WORKSPACE_LOGIN', entityId: admin.id } })).toBe(0);
  });

  it('кодоор нэвтрэх хуучин зам хаалттай', async () => {
    const b = browser();
    for (const [path, body] of [['/auth/otp', { phone: phoneOf() }], ['/auth/verify', { phone: phoneOf(), code: '123456' }]] as const) {
      expect((await b.post(path, body)).status, path).toBe(404);
    }
    expect(verify.calls).toEqual([]);
  });
});

describe('илгээх бичвэр', () => {
  it('жижиг үсэг, нэг зай, үргэлж 6 орон: 0-ээр эхэлсэн тоо богиносохгүй', () => {
    expect([0, 42, 482_913, 999_999].map((code) => service.messageText('LOGIN', code))).toEqual(['itgelshop 000000', 'itgelshop 000042', 'itgelshop 482913', 'itgelshop 999999']);
    expect(service.messageText('CHANGE_PHONE', 42)).toBe('itgelshop dugaar 000042');
  });
});

describe('verify.mn алдаа', () => {
  it('409: шинэ бичвэрээр 3 хүртэл', async () => {
    verify.sessionFaults.push({ status: 409, body: { code: 'Conflict' } }, { status: 409, body: { code: 'Conflict' } });
    const started = await browser().start(phoneOf());
    expect(started.text).toBe(verify.sessionCalls[2]!.text);
    expect(new Set(verify.sessionCalls.map((call) => call.text)).size).toBe(3);

    verify.reset();
    verify.sessionFaults.push(...Array.from({ length: 5 }, () => ({ status: 409, body: { code: 'Conflict' } })));
    const failed = await browser().post('/auth/phone/start', { phone: phoneOf() });
    expect(failed.status).toBe(503);
    expect(verify.sessionCalls).toHaveLength(3);
  });

  it('5xx, хариугүй: шинэ бичвэрээр ганц удаа', async () => {
    verify.sessionFaults.push({ status: 502 });
    const started = await browser().start(phoneOf());
    expect(verify.sessionCalls).toHaveLength(2);
    expect(verify.sessionCalls[0]!.text).not.toBe(started.text);

    verify.reset();
    verify.sessionFaults.push('hang', 'hang', 'hang');
    const failed = await browser().post('/auth/phone/start', { phone: phoneOf() });
    expect(failed).toMatchObject({ status: 503, error: { message: 'Түр боломжгүй байна. Дараа дахин оролдоно уу.' } });
    expect(verify.sessionCalls).toHaveLength(2);
  }, 12_000);

  it('429, 403, өөр 409: давтахгүй; төслийн саад «Өнөөдрийн ажил»-д гарч, дараагийн амжилтаар арилна', async () => {
    for (const [status, code] of [[429, 'Too Many Requests'], [409, 'SHORTCODE_NOT_LIVE'], [403, 'SCOPE_NOT_ALLOWED']] as const) {
      verify.reset();
      verify.sessionFaults.push({ status, body: { code } });
      expect((await browser().post('/auth/phone/start', { phone: phoneOf() })).status, code).toBe(503);
      expect(verify.sessionCalls).toHaveLength(1);
    }
    const { headers } = await seed.seedAdmin('ADMIN');
    const cards = async () => ((await (await fetch(`${app.url}/api/admin/work/today`, { headers })).json()) as any).data.cards.map((c: any) => c.key);
    expect(await cards()).toContain('sms_blocked');
    const { data } = (await (await fetch(`${app.url}/api/admin/work/today?card=sms_blocked`, { headers })).json()) as any;
    expect(data[0].error).toContain('Verify үйлчилгээ унтраалттай');
    await browser().start(phoneOf());
    expect(await cards()).not.toContain('sms_blocked');
  });

  it('дуусгах үед унасан бол баталгаа алдагдахгүй, дараа нь нэвтэрнэ', async () => {
    const b = browser();
    const started = await b.start(phoneOf());
    verify.receive(started.sessionId);
    verify.reads.down = true;
    expect((await b.finish(started.id)).status).toBe(503);
    verify.reads.down = false;
    expect((await b.finish(started.id)).data.status).toBe('VERIFIED');
  });
});

describe('хязгаар', () => {
  const old = (over: object) => ({ phone: phoneOf(), purpose: 'LOGIN', browserHash: 'x'.repeat(64), expiresAt: new Date(), ...over });

  it('нэг IP нэг дугаараар цагт 10; эзэн нь өөр газраас нэвтэрсэн хэвээр', async () => {
    const phone = phoneOf();
    const attacker = helpers.randomIp();
    const results = await Promise.all(Array.from({ length: 14 }, () => browser(attacker).post('/auth/phone/start', { phone })));
    expect(results.filter((r) => r.status === 200)).toHaveLength(10);
    expect(results.filter((r) => r.status === 429)).toHaveLength(4);
    expect(verify.sessionCalls).toHaveLength(10);
    const owner = browser();
    const started = await owner.start(phone);
    verify.receive(started.sessionId);
    expect((await owner.finish(started.id)).data.status).toBe('VERIFIED');
  });

  it('нэг дугаарт олон газраас нийлээд цагт 60', async () => {
    const phone = phoneOf();
    await prisma.phoneVerification.createMany({ data: Array.from({ length: 59 }, () => old({ phone, ip: helpers.randomIp(), createdAt: new Date(Date.now() - 30 * 60_000) })) });
    expect((await browser().post('/auth/phone/start', { phone })).status).toBe(200);
    expect((await browser().post('/auth/phone/start', { phone })).status).toBe(429);
  });

  it('нэг IP цагт 60, нийт минутад 100', async () => {
    const b = browser();
    const seen = await prisma.phoneVerification.createManyAndReturn({ data: Array.from({ length: 60 }, () => old({ ip: b.ip, createdAt: new Date(Date.now() - 30 * 60_000) })), select: { ip: true } });
    expect(new Set(seen.map((row) => row.ip))).toEqual(new Set([b.ip]));
    expect((await b.post('/auth/phone/start', { phone: phoneOf() })).status).toBe(429);
    expect((await browser().post('/auth/phone/start', { phone: phoneOf() })).status).toBe(200);

    await prisma.phoneVerification.createMany({ data: Array.from({ length: 99 }, () => old({})) });
    expect((await browser().post('/auth/phone/start', { phone: phoneOf() })).status).toBe(429);
    expect(verify.sessionCalls).toHaveLength(1);
  });

  it('7 хоногоос хуучин мөр устаж, шинэ нь үлдэнэ', async () => {
    const [gone, kept] = await prisma.phoneVerification.createManyAndReturn({ data: [
      old({ createdAt: new Date(Date.now() - 8 * 24 * 60 * 60_000) }), old({ createdAt: new Date(Date.now() - 6 * 24 * 60 * 60_000) }),
    ] });
    // Cron-ыг бүхэлд нь дуудахгүй: өдөрт нэг бичдэг тайлан нь backgroundWork-ийн тестэд хэрэгтэй.
    expect((await service.purgePhoneVerifications()).deleted).toBeGreaterThanOrEqual(1);
    expect(await prisma.phoneVerification.findMany({ where: { id: { in: [gone!.id, kept!.id] } }, select: { id: true } })).toEqual([{ id: kept!.id }]);
  });
});

describe('ажилтан', () => {
  const staffPhone = async (active = true) => {
    const { admin } = await seed.seedAdmin('STAFF');
    if (!active) await prisma.adminUser.update({ where: { id: admin.id }, data: { isActive: false } });
    return (await prisma.adminLoginPhone.findFirstOrThrow({ where: { adminUserId: admin.id } })).phone;
  };
  const sentTo = (phone: string) => vi.waitFor(() => { const [call] = verify.to(phone); expect(call).toBeDefined(); return call!; });

  it('кодоор нэвтэрч зөвхөн админы сесс нээнэ', async () => {
    const phone = await staffPhone();
    const b = browser();
    expect((await b.post('/auth/staff/otp', { phone })).status).toBe(200);
    const call = await sentTo(phone);
    expect(call.type).toBe('otp.login');
    const done = await b.post('/auth/staff/verify', { phone, code: call.data.code });
    expect(done.data.workspace.user).toMatchObject({ role: 'STAFF' });
    expect(b.jar.has('itgel_a')).toBe(true);
    expect(b.jar.has('itgel_c')).toBe(false);
    expect((await b.get('/admin/auth/me')).status).toBe(200);
  });

  /** Өөрийнхөө хөтчөөр нэг удаа нэвтэрсэн ажилтан. */
  const familiar = async (phone: string) => {
    const b = browser();
    await b.post('/auth/staff/otp', { phone });
    const { data } = await sentTo(phone);
    expect((await b.post('/auth/staff/verify', { phone, code: data.code })).status).toBe(200);
    verify.reset();
    return b;
  };
  /** Кодны хоорондох 60 секундийг алгасна. */
  const minutePassed = (phone: string) => prisma.phoneOtp.updateMany({ where: { phone, createdAt: { gt: new Date(Date.now() - 60_000) } }, data: { createdAt: new Date(Date.now() - 2 * 60_000) } });
  const ask = async (phone: string, b = browser()) => { const reply = await b.post('/auth/staff/otp', { phone }); await settled(); await minutePassed(phone); return reply; };
  /** Код хариуны ард явдаг тул дуусахыг нь хүлээнэ. */
  const settled = async () => { while (background.length) await Promise.all(background.splice(0)); };

  /** Нэг хөтчид ажилтан, хэрэглэгч хоёулаа. */
  const both = async () => {
    const phone = await staffPhone();
    const b = await familiar(phone);
    const started = await b.start(phoneOf());
    verify.receive(started.sessionId);
    expect((await b.finish(started.id)).data.status).toBe('VERIFIED');
    return { b, phone, adminMe: async () => (await b.get('/admin/auth/me')).status, me: async () => (await b.get('/me')).status };
  };

  it('нэг хөтчид дэлгүүр, админ зэрэг нэвтэрсэн үлдэнэ, аль нь түрүүлсэн ч', async () => {
    const first = await both();
    expect([await first.adminMe(), await first.me()]).toEqual([200, 200]);
    // Дараа нь ажилтан дахин нэвтрэхэд хэрэглэгч хэвээр.
    await minutePassed(first.phone);
    await first.b.post('/auth/staff/otp', { phone: first.phone });
    const { data } = await sentTo(first.phone);
    expect((await first.b.post('/auth/staff/verify', { phone: first.phone, code: data.code })).status).toBe(200);
    expect([await first.adminMe(), await first.me()]).toEqual([200, 200]);
    // Эрх холилдохгүй: хэрэглэгчийн cookie дангаараа админд орохгүй, админынх хэрэглэгч болохгүй.
    const [customerOnly, adminOnly] = [browser(), browser()];
    customerOnly.jar.set('itgel_c', first.b.jar.get('itgel_c')!);
    adminOnly.jar.set('itgel_a', first.b.jar.get('itgel_a')!);
    expect([(await customerOnly.get('/admin/auth/me')).status, (await adminOnly.get('/me')).status]).toEqual([401, 401]);
  });

  it('дэлгүүрээс гарахад зөвхөн хэрэглэгч гарна; бүх төхөөрөмжөөс гарахад ч ажилтан үлдэнэ', async () => {
    for (const path of ['/auth/logout', '/me/logout-all']) {
      const { b, adminMe, me } = await both();
      const copied = b.jar.get('itgel_a')!;
      expect((await b.post(path, { scope: 'customer' })).status).toBe(200);
      expect([await adminMe(), await me()], path).toEqual([200, 401]);
      expect([b.jar.has('itgel_c'), b.jar.has('itgel_v'), b.jar.get('itgel_a')], path).toEqual([false, false, copied]);
    }
  });

  it('ажилтан гарахад бүх төхөөрөмжөөсөө гарч, дэлгүүрийн нэвтрэлт үлдэнэ', async () => {
    const { b, phone, adminMe, me } = await both();
    await minutePassed(phone);
    const phoneDevice = await familiar(phone);
    expect((await phoneDevice.get('/admin/auth/me')).status).toBe(200);
    expect((await b.post('/admin/auth/logout')).status).toBe(200);
    expect([await adminMe(), await me()]).toEqual([401, 200]);
    expect((await phoneDevice.get('/admin/auth/me')).status, 'нөгөө төхөөрөмж').toBe(401);
    expect([b.jar.has('itgel_a'), b.jar.has('itgel_c')]).toEqual([false, true]);
    // Хугацаа нь дууссан, аль хэдийн гарсан хуудсаас дахин дарахад алдаа өгөхгүй, cookie-г арилгана.
    expect((await phoneDevice.post('/admin/auth/logout')).status).toBe(200);
    expect(phoneDevice.jar.has('itgel_a')).toBe(false);
  });

  it('шинэчлэлээс өмнө нээсэн хуудасны «Гарах» өмнөх шигээ хоёуланг гаргана', async () => {
    const { b, adminMe, me } = await both();
    expect((await b.post('/auth/logout')).status).toBe(200);
    expect([await adminMe(), await me()]).toEqual([401, 401]);
  });

  it('хэн ч ажилтны танил хөтчийг түгжиж чадахгүй; танихгүй хүсэлт өөрийн хязгаартай', async () => {
    const phone = await staffPhone();
    const mine = await familiar(phone);
    expect(mine.flags.get('itgel_d')).toContain(`Max-Age=${90 * 24 * 60 * 60}`);

    const attacker = helpers.randomIp();
    const replies = [];
    for (let i = 0; i < 5; i++) replies.push(await ask(phone, browser(attacker)));
    expect(verify.to(phone), 'нэг IP-ээс цагт 3').toHaveLength(3);
    for (let i = 0; i < 12; i++) await ask(phone);
    // Нэвтрэх үеийн код мөн танихгүй хөтчөөс байсан.
    expect(verify.to(phone).length, 'бүх танихгүй хүсэлт нийлээд цагт 10').toBe(9);
    for (const reply of replies) expect(reply).toEqual(replies[0]);

    verify.reset();
    const reply = await ask(phone, mine);
    expect(reply).toEqual(replies[0]);
    const [call] = verify.to(phone);
    expect((await mine.post('/auth/staff/verify', { phone, code: call!.data.code })).status).toBe(200);
    for (let i = 0; i < 6; i++) await ask(phone, mine);
    expect(verify.to(phone), 'танил хөтөч цагт 5').toHaveLength(5);
  });

  it('танихгүй хүний буруу таамаг, шинэ код танил хөтчийн кодыг хүчингүй болгохгүй', async () => {
    const phone = await staffPhone();
    const mine = await familiar(phone);
    await ask(phone, mine);
    const code = verify.to(phone)[0]!.data.code as string;
    const attacker = browser();
    await ask(phone, attacker);
    for (let i = 0; i < 6; i++) await attacker.post('/auth/staff/verify', { phone, code: code === '000000' ? '000001' : '000000' });
    expect((await attacker.post('/auth/staff/verify', { phone, code })).status, 'танил хөтчийн код өөр газар ажиллахгүй').toBe(401);
    expect((await mine.post('/auth/staff/verify', { phone, code })).status).toBe(200);
  });

  it('танил төхөөрөмж: гарсны дараа үлдэнэ; идэвхгүй, эрх нь цуцлагдсан, өөр ажилтан, хуурамч бол хүчингүй', async () => {
    const [phone, otherPhone] = [await staffPhone(), await staffPhone()];
    const mine = await familiar(phone);
    const { adminUserId } = await prisma.adminLoginPhone.findUniqueOrThrow({ where: { phone } });
    /** Танихгүй хүний хязгаар дууссан үед код ирвэл танил гэсэн үг. */
    const known = async (target: string, b: ReturnType<typeof browser>) => {
      await prisma.phoneOtp.createMany({ data: Array.from({ length: 10 }, () => ({ phone: target, code: '1', purpose: 'STAFF_LOGIN', expiresAt: new Date(0), usedAt: new Date(), createdAt: new Date(Date.now() - 5 * 60_000) })) });
      verify.reset();
      await ask(target, b);
      return verify.to(target).length === 1;
    };
    expect(await known(phone, mine)).toBe(true);
    expect(await known(otherPhone, mine), 'өөр ажилтан').toBe(false);
    await mine.post('/admin/auth/logout');
    expect(mine.jar.has('itgel_a')).toBe(false);
    expect(await known(phone, mine), 'өөрөө гарсны дараа').toBe(true);

    const cookie = mine.jar.get('itgel_d')!;
    const forged = browser();
    forged.jar.set('itgel_d', `${cookie.slice(0, -3)}abc`);
    expect(await known(phone, forged), 'гарын үсэг буруу').toBe(false);
    // Танил төхөөрөмжийн тэмдэг өөрөө нэвтрэх эрх биш.
    const session = browser();
    session.jar.set('itgel_a', cookie); session.jar.set('itgel_c', cookie);
    expect((await session.get('/admin/auth/me')).status).toBe(401);
    expect((await session.get('/me')).status).toBe(401);

    await prisma.adminUser.update({ where: { id: adminUserId }, data: { tokenVersion: { increment: 1 } } });
    expect(await known(phone, mine), 'tokenVersion өөрчлөгдсөн').toBe(false);
  });

  it('нэг компьютерээр нэвтэрдэг сүүлийн таван ажилтан бүгд танил; гарсан нь бусдыгаа мартуулахгүй', async () => {
    const shared = browser();
    const phones = [];
    for (let i = 0; i < 6; i++) {
      const phone = await staffPhone();
      phones.push(phone);
      await shared.post('/auth/staff/otp', { phone });
      const { data } = await sentTo(phone);
      expect((await shared.post('/auth/staff/verify', { phone, code: data.code })).status).toBe(200);
      await minutePassed(phone);
    }
    /** Танихгүй хүний хязгаар дууссан үед код ирвэл танил гэсэн үг. */
    const known = async (phone: string) => {
      await prisma.phoneOtp.createMany({ data: Array.from({ length: 10 }, () => ({ phone, code: '1', purpose: 'STAFF_LOGIN', expiresAt: new Date(0), usedAt: new Date(), createdAt: new Date(Date.now() - 5 * 60_000) })) });
      verify.reset();
      await ask(phone, shared);
      return verify.to(phone).length === 1;
    };
    const [first, ...lastFive] = phones as [string, ...string[]];
    for (const phone of lastFive) expect(await known(phone), phone).toBe(true);
    expect(await known(first), 'зургаа дахь нь хамгийн хуучныг шахна').toBe(false);

    // Сүүлд нэвтэрсэн нь гарахад өөрөө ч, бусад нь ч танил хэвээр.
    expect((await shared.post('/auth/logout')).status).toBe(200);
    for (const phone of lastFive) expect(await known(phone), `гарсны дараа ${phone}`).toBe(true);
    // Дахин нэвтрэхэд давхардаж, бусдыг шахахгүй.
    const again = lastFive[0]!;
    verify.reset(); await ask(again, shared);
    expect((await shared.post('/auth/staff/verify', { phone: again, code: verify.to(again)[0]!.data.code })).status).toBe(200);
    for (const phone of lastFive) expect(await known(phone), `дахин нэвтэрсний дараа ${phone}`).toBe(true);
  });

  it('ажилтан биш, идэвхгүй дугаарт SMS явахгүй, хариу ижил', async () => {
    const [real, stranger, inactive] = [await staffPhone(), phoneOf(), await staffPhone(false)];
    const customer = (await signedIn()).phone;
    const replies = [];
    for (const phone of [real, stranger, inactive, customer]) {
      const reply = await browser().post('/auth/staff/otp', { phone });
      expect(reply.data.phone).toBe(phone);
      replies.push({ ...reply, data: { ...reply.data, phone: '' } });
    }
    for (const reply of replies) expect(reply).toEqual(replies[0]);
    await sentTo(real);
    expect(verify.calls.map((call) => call.phone)).toEqual([real]);
    expect(await prisma.phoneOtp.count({ where: { phone: { in: [stranger, inactive, customer] } } })).toBe(0);

    const wrong = await browser().post('/auth/staff/verify', { phone: real, code: '000000' });
    const unknown = await browser().post('/auth/staff/verify', { phone: stranger, code: '000000' });
    expect(wrong.status).toBe(401);
    expect(unknown).toEqual(wrong);
  });

  it('verify.mn гацсан ч хариу хүлээлгэхгүй: хугацаагаар ажилтныг таахгүй', async () => {
    const phone = await staffPhone();
    verify.state.always = 'hang';
    const started = Date.now();
    expect((await browser().post('/auth/staff/otp', { phone })).status).toBe(200);
    expect(Date.now() - started).toBeLessThan(500);
    await sentTo(phone);
  });
});

describe('дугаар солих', () => {
  it('шинэ дугаараас баталж, бусад төхөөрөмж гарна', async () => {
    const me = await signedIn();
    const other = browser();
    const again = await other.start(me.phone); verify.receive(again.sessionId); await other.finish(again.id);
    const next = phoneOf();
    const started = (await me.post('/me/phone/start', { phone: next })).data;
    expect(started.text).toMatch(/^itgelshop dugaar \d{6}$/);
    expect((await me.post('/me/phone/finish', { id: started.id })).data).toEqual({ status: 'PENDING' });
    verify.receive(started.sessionId);
    // Дугаар солих баталгаагаар нэвтэрч болохгүй.
    expect((await me.finish(started.id)).status).toBe(400);
    expect((await other.post('/me/phone/finish', { id: started.id })).status).toBe(400);
    expect((await me.post('/me/phone/finish', { id: started.id })).data).toMatchObject({ status: 'VERIFIED', customer: { phone: next } });
    expect((await me.get('/me')).data.phone).toBe(next);
    expect((await other.get('/me')).status).toBe(401);
  });

  it('солисны хариу алдагдвал хуучин cookie-той хөтөч шинэ сессээ авна; өөр хөтөч авахгүй', async () => {
    const me = await signedIn();
    const before = me.jar.get('itgel_c')!;
    const next = phoneOf();
    const { id, sessionId } = (await me.post('/me/phone/start', { phone: next })).data;
    verify.receive(sessionId);
    const first = await me.post('/me/phone/finish', { id });
    const { tokenVersion } = await prisma.customer.findUniqueOrThrow({ where: { phone: next } });
    // Хариу хүрээгүй: хөтөчид хуучин, хүчингүй болсон cookie л үлдсэн.
    me.jar.set('itgel_c', before);
    expect((await me.get('/me')).status).toBe(401);
    const again = await me.post('/me/phone/finish', { id });
    expect(again.data).toEqual(first.data);
    expect((await me.get('/me')).data.phone).toBe(next);
    expect((await prisma.customer.findUniqueOrThrow({ where: { phone: next } })).tokenVersion).toBe(tokenVersion);

    const thief = await signedIn();
    expect((await thief.post('/me/phone/finish', { id })).status).toBe(400);
    expect((await browser().post('/me/phone/finish', { id })).status).toBe(401);
    me.jar.set('itgel_c', before);
    await prisma.phoneVerification.update({ where: { id }, data: { usedAt: new Date(Date.now() - 3 * 60_000) } });
    expect((await me.post('/me/phone/finish', { id })).status).toBe(401);
  });

  it('өөр хүний баталгаатай дугаар, өөр хэрэглэгчийн хүсэлтийг хүлээж авахгүй', async () => {
    const [me, holder] = [await signedIn(), await signedIn()];
    expect((await me.post('/me/phone/start', { phone: holder.phone })).status).toBe(409);
    expect((await me.post('/me/phone/start', { phone: me.phone })).status).toBe(400);
    const next = phoneOf();
    const mine = (await me.post('/me/phone/start', { phone: next })).data;
    verify.receive(mine.sessionId);
    holder.jar.set('itgel_v', me.jar.get('itgel_v')!);
    expect((await holder.post('/me/phone/finish', { id: mine.id })).status).toBe(400);
    // Эхлүүлсний дараа өөр хүн тэр дугаарыг авсан бол солихгүй, баталгаа ч ашиглагдахгүй.
    const taken = await signedIn(next);
    expect((await me.post('/me/phone/finish', { id: mine.id })).status).toBe(409);
    expect(await prisma.phoneVerification.findUniqueOrThrow({ where: { id: mine.id } })).toMatchObject({ usedAt: null });
    expect((await taken.get('/me')).data.phone).toBe(next);
    for (const path of ['/me/phone/change', '/me/phone/resend']) expect((await me.post(path, { phone: phoneOf() })).status, path).toBe(404);
  });
});

it('вэб аль аргаар нэвтрүүлэхээ асууна', async () => {
  expect((await browser().get('/auth/methods')).data).toEqual({ customer: 'verify', codeFallback: false, operatorFee: 150 });
});

it('логт код, бүтэн дугаар, түлхүүр байхгүй', async () => {
  const phone = phoneOf();
  verify.sessionFaults.push({ status: 403, body: { code: 'RESTRICTED' } });
  const b = browser();
  await b.post('/auth/phone/start', { phone });
  const started = await b.start(phone);
  verify.receive(started.sessionId, '88112233');
  await b.finish(started.id);
  const text = logs.join('\n');
  expect(text).toContain('RESTRICTED');
  const secrets = [VERIFY_KEY, phone, '88112233', started.text, started.sessionId, ...b.jar.values(), ...verify.calls.map((call) => String(call.data.code))];
  for (const secret of secrets) expect(text).not.toContain(secret);
  expect((await prisma.phoneVerification.findUniqueOrThrow({ where: { id: started.id } })).browserHash).not.toBe(b.jar.get('itgel_v'));
  expect(service.PHONE_VERIFICATION_KEEP_MS).toBe(7 * 24 * 60 * 60_000);
});
