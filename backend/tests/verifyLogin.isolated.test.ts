import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { startFakeVerify, VERIFY_KEY } from './helpers/fakeVerify.js';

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
  helpers = await import('./helpers/httpApp.js');
  app = await helpers.startApp();
});
afterAll(async () => { await app?.close(); await verify?.close(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });
afterEach(async () => {
  verify.reset();
  // Нийт минутын хязгаар тестүүдийг хооронд нь унагаахгүй.
  await prisma.phoneVerification.updateMany({ data: { createdAt: new Date(Date.now() - 2 * 60 * 60_000) } });
});

const phoneOf = () => `99${String(Math.floor(Math.random() * 1e6)).padStart(6, '0')}`;

/** Cookie-гоо санадаг нэг хөтөч. */
function browser(ip = helpers.randomIp()) {
  const jar = new Map<string, string>();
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
    }
    return { status: res.status, ...((await res.json()) as { data?: any; error?: { code: string; message: string } }) };
  };
  return {
    jar, ip,
    post: (path: string, body: unknown = {}) => call('POST', path, body),
    get: (path: string) => call('GET', path),
    start: async (phone: string) => (await call('POST', '/auth/phone/start', { phone })).data,
    finish: (id: string) => call('POST', '/auth/phone/finish', { id }),
  };
}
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
    expect(started.text).toMatch(/^ITGEL NEVTREH [A-HJ-NP-Z2-9]{6}$/);
    expect(started.smsUri).toContain('sms:144773');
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
    await prisma.phoneVerification.update({ where: { id: late.id }, data: { expiresAt: new Date(Date.now() - 5 * 60_000) } });
    expect((await b.finish(late.id)).data).toEqual({ status: 'EXPIRED' });
    expect(b.jar.has('itgel_c')).toBe(false);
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

  it('зэрэг 10 удаа дуусгахад яг нэг амжилттай', async () => {
    const b = browser();
    const phone = phoneOf();
    const started = await b.start(phone);
    verify.receive(started.sessionId);
    const results = await Promise.all(Array.from({ length: 10 }, () => b.finish(started.id)));
    expect(results.filter((r) => r.status === 200 && r.data.status === 'VERIFIED')).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(9);
    expect(await prisma.customer.count({ where: { phone } })).toBe(1);
    expect((await b.finish(started.id)).status).toBe(409);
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
    for (const [status, code] of [[429, 'Too Many Requests'], [409, 'SHORTCODE_NOT_LIVE'], [403, 'RESTRICTED']] as const) {
      verify.reset();
      verify.sessionFaults.push({ status, body: { code } });
      expect((await browser().post('/auth/phone/start', { phone: phoneOf() })).status, code).toBe(503);
      expect(verify.sessionCalls).toHaveLength(1);
    }
    const { headers } = await seed.seedAdmin('ADMIN');
    const cards = async () => ((await (await fetch(`${app.url}/api/admin/work/today`, { headers })).json()) as any).data.cards.map((c: any) => c.key);
    expect(await cards()).toContain('sms_blocked');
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

  it('нэг дугаар цагт 10: зэрэг ирсэн 14-өөс 10 нь л verify.mn-д хүрнэ', async () => {
    const phone = phoneOf();
    const results = await Promise.all(Array.from({ length: 14 }, () => browser().post('/auth/phone/start', { phone })));
    expect(results.filter((r) => r.status === 200)).toHaveLength(10);
    expect(results.filter((r) => r.status === 429)).toHaveLength(4);
    expect(verify.sessionCalls).toHaveLength(10);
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
    expect(started.text).toMatch(/^ITGEL DUGAAR [A-HJ-NP-Z2-9]{6}$/);
    expect((await me.post('/me/phone/finish', { id: started.id })).data).toEqual({ status: 'PENDING' });
    verify.receive(started.sessionId);
    // Дугаар солих баталгаагаар нэвтэрч болохгүй.
    expect((await me.finish(started.id)).status).toBe(400);
    expect((await other.post('/me/phone/finish', { id: started.id })).status).toBe(400);
    expect((await me.post('/me/phone/finish', { id: started.id })).data).toMatchObject({ status: 'VERIFIED', customer: { phone: next } });
    expect((await me.get('/me')).data.phone).toBe(next);
    expect((await other.get('/me')).status).toBe(401);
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
