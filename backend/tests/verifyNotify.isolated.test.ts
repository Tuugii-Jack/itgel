import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { startFakeVerify, VERIFY_KEY } from './helpers/fakeVerify.js';

let verify: Awaited<ReturnType<typeof startFakeVerify>>;
let callpro: { url: string; seen: string[]; close: () => Promise<void> };
let app: { url: string; close: () => Promise<void> };
let prisma: typeof import('../src/prisma.js').prisma;
let sms: typeof import('../src/services/sms.js');
let dispatchSms: typeof import('../src/services/smsDispatch.js').dispatchSms;
let poll: typeof import('../src/services/smsDeliveryJob.js').pollSmsDeliveries;
let seed: typeof import('./helpers/seedAdmin.js');
let helpers: typeof import('./helpers/httpApp.js');
let admin: Awaited<ReturnType<typeof seed.seedAdmin>>;
const logs: string[] = [];

async function startFakeCallPro() {
  const seen: string[] = [];
  const server = http.createServer((req, res) => {
    seen.push(`${req.method} ${req.url}`);
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(req.method === 'GET' ? { status: 'delivered' } : { message_id: randomUUID(), status: 'queued' }));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/v1/sms`;
  return { url, seen, close: () => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }) };
}

beforeAll(async () => {
  verify = await startFakeVerify();
  callpro = await startFakeCallPro();
  verify.stubEnv();
  vi.stubEnv('SHOP_OTP_SMS_PROVIDER', 'verify');
  vi.stubEnv('SHOP_ARRIVAL_SMS_PROVIDER', 'verify');
  vi.stubEnv('SHOP_SMS_API_KEY', 'callpro-test');
  vi.stubEnv('SHOP_SMS_FROM', '72000000');
  vi.stubEnv('SHOP_SMS_API_URL', callpro.url);
  for (const level of ['log', 'info', 'warn', 'error'] as const) {
    vi.spyOn(console, level).mockImplementation((...args) => { logs.push(args.map(String).join(' ')); });
  }
  ({ prisma } = await import('../src/prisma.js'));
  sms = await import('../src/services/sms.js');
  ({ dispatchSms } = await import('../src/services/smsDispatch.js'));
  ({ pollSmsDeliveries: poll } = await import('../src/services/smsDeliveryJob.js'));
  seed = await import('./helpers/seedAdmin.js');
  phoneOf = await (await import('./helpers/phones.js')).phonePool();
  helpers = await import('./helpers/httpApp.js');
  app = await helpers.startApp();
  admin = await seed.seedAdmin('ADMIN');
});
afterAll(async () => {
  await app?.close(); await verify?.close(); await callpro?.close();
  vi.unstubAllEnvs(); vi.restoreAllMocks();
});
afterEach(() => { verify.reset(); callpro.seen.length = 0; });

let phoneOf: () => string;
async function post(path: string, body: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(`${app.url}/api${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': helpers.randomIp(), ...headers }, body: JSON.stringify(body),
  });
  return { status: res.status, ...((await res.json()) as { data?: any; error?: { code: string; message: string } }) };
}
const get = async (path: string) => ((await (await fetch(`${app.url}/api${path}`, { headers: admin.headers })).json()) as any);
const lastDispatch = (phone: string) => prisma.smsDispatch.findFirstOrThrow({ where: { phone }, orderBy: { createdAt: 'desc' } });

async function arrivedBatch(count: number) {
  const batch = await prisma.batch.create({ data: { name: `V-${randomUUID()}`, stage: 'AT_WAREHOUSE' } });
  const orders = [];
  for (let i = 0; i < count; i++) {
    const c = await seed.seedCatalog();
    const order = await prisma.order.create({ data: {
      code: `PV-${randomUUID().slice(0, 6).toUpperCase()}`, customerId: c.customer.id, status: 'ARRIVED', batchId: batch.id, subtotal: 20_000, paidAmount: 20_000, dueAmount: 0,
      items: { create: { productId: c.product.id, roundId: c.round.id, nameSnapshot: c.product.name, costPriceSnapshot: 10_000, unitPrice: 20_000, qty: 1, arrivedQty: 1, arrivedAt: new Date() } },
    } });
    orders.push({ ...order, phone: c.customer.phone! });
  }
  const preview = async () => (await get(`/admin/batches/${batch.id}/arrival-sms/preview`)).data as {
    template: boolean; priceEach: number; previewToken: string; recipients: { orderId: string; text: string }[]; skipped: { orderId: string; reason: string }[];
  };
  const send = async (body: object = {}) => {
    const draft = await preview();
    return post(`/admin/batches/${batch.id}/arrival-sms`, { previewToken: draft.previewToken, sendKey: randomUUID(), ...body }, admin.headers);
  };
  return { batch, orders, preview, send };
}

describe('загвар, түлхүүр', () => {
  it('нэвтрэх код otp.login-оор, код текст хэлбэрээр явна', async () => {
    const phone = phoneOf();
    expect((await post('/auth/otp', { phone })).status).toBe(200);
    const [call] = verify.to(phone);
    const otp = await prisma.phoneOtp.findFirstOrThrow({ where: { phone } });
    expect(call).toMatchObject({ type: 'otp.login', data: { code: otp.code, minutes: 5 } });
    expect(typeof call!.data.code).toBe('string');
    const row = await lastDispatch(phone);
    expect(row).toMatchObject({ provider: 'verify', status: 'queued', errorCode: null, deliveredAt: null });
    expect(call!.key).toBe(`${row.id}-1`);
    expect(call!.key.length).toBeLessThanOrEqual(128);
    expect(callpro.seen).toEqual([]);
  });

  it('PHONE_AUTH_MODE өгөөгүй бол мессежээр нэвтрэх зам хаалттай, код хэвээр ажиллана', async () => {
    for (const path of ['/auth/phone/start', '/auth/phone/finish', '/auth/staff/otp', '/auth/staff/verify']) {
      expect((await post(path, { phone: phoneOf(), id: 'x', code: '123456' })).status, path).toBe(404);
    }
    expect((await get('/auth/methods')).data).toEqual({ customer: 'code', codeFallback: false, operatorFee: 150 });
    const { admin: staff } = await seed.seedAdmin('STAFF');
    const { phone } = await prisma.adminLoginPhone.findFirstOrThrow({ where: { adminUserId: staff.id } });
    await post('/auth/otp', { phone });
    const done = await post('/auth/verify', { phone, code: verify.to(phone)[0]!.data.code });
    expect(done.data).toMatchObject({ customer: { phone }, workspace: { user: { role: 'STAFF' } } });
    expect(await prisma.phoneVerification.count({ where: { phone } })).toBe(0);
  });

  it('ажилтны дугаар нэмэх, дугаар солих код otp.signup-аар явна: otp.confirm «гүйлгээний код» гэдэг', async () => {
    const owner = await seed.seedAdmin('OWNER');
    const { issueAdminLoginPhoneOtp } = await import('../src/services/adminLoginPhone.js');
    const phone = phoneOf();
    await issueAdminLoginPhoneOtp({ targetAdminId: owner.admin.id, phone, actorAdminId: owner.admin.id, actorRole: 'OWNER' });
    expect(verify.to(phone)[0]).toMatchObject({ type: 'otp.signup', data: { minutes: 5 } });
    const { customer } = await seed.seedCatalog();
    const { issuePhoneChange } = await import('../src/services/phoneChange.js');
    const next = phoneOf();
    await issuePhoneChange(customer, next);
    expect(verify.to(next)[0]).toMatchObject({ type: 'otp.signup', data: { minutes: 5 } });
  });

  it('загваргүй мессежийг verify.mn рүү огт явуулахгүй', async () => {
    const result = await sms.smsProviderOf('shop', 'arrival').send({ phone: '99112233', text: 'чөлөөт бичвэр', idempotencyKey: 'k' });
    expect(result).toMatchObject({ accepted: false, status: 'failed', code: 'TEMPLATE_REQUIRED' });
    expect(verify.calls).toEqual([]);
  });
});

describe('давталт', () => {
  it('5xx, 409 IN_PROGRESS үед яг ижил түлхүүр, биеэр давтаж, нэг SMS үүснэ', async () => {
    const phone = phoneOf();
    verify.faults.push({ status: 500, body: { code: 'INTERNAL_ERROR' } }, { status: 409, body: { code: 'IDEMPOTENCY_IN_PROGRESS' } });
    expect((await post('/auth/otp', { phone })).status).toBe(200);
    const calls = verify.to(phone);
    expect(calls).toHaveLength(3);
    expect(new Set(calls.map((call) => call.key)).size).toBe(1);
    expect(new Set(calls.map((call) => call.raw)).size).toBe(1);
    expect(verify.delivered(phone)).toBe(1);
    expect((await lastDispatch(phone)).status).toBe('queued');
  });

  it('хариу ирээгүй ч хүлээн авсан мессежийг давтахад давхар SMS үүсэхгүй', async () => {
    const phone = phoneOf();
    verify.faults.push('accept-then-hang');
    expect((await post('/auth/otp', { phone })).status).toBe(200);
    expect(verify.to(phone)).toHaveLength(2);
    expect(verify.delivered(phone)).toBe(1);
  }, 10_000);

  it('хариугүй үлдсэн «бараа ирлээ»-г админ дахин дарахад ижил түлхүүрээр асууна', async () => {
    const { orders, preview, send } = await arrivedBatch(1);
    const { phone, id } = orders[0]!;
    verify.state.always = { status: 502 };
    expect((await send()).data).toMatchObject({ sent: 0, failedCount: 0, unknown: 1 });
    expect(await lastDispatch(phone)).toMatchObject({ status: 'unknown', providerMessageId: null });
    verify.state.always = null;
    expect((await preview()).recipients.map((row) => row.orderId)).toEqual([id]);
    expect((await send()).data).toMatchObject({ sent: 1 });
    expect(new Set(verify.to(phone).map((call) => call.key)).size).toBe(1);
    expect(await prisma.smsDispatch.count({ where: { phone } })).toBe(1);
  });

  it('FAILED болсны дараах дахин илгээлт шинэ түлхүүртэй', async () => {
    const { orders, send } = await arrivedBatch(1);
    const { phone, id } = orders[0]!;
    await send();
    const message = [...verify.messages.values()].find((m) => m.phone === phone)!;
    message.status = 'FAILED'; message.reason = 'EXPIRED';
    await poll(new Date(Date.now() + 1000), 8_000, { includeScheduled: true });
    expect(await lastDispatch(phone)).toMatchObject({ status: 'failed', error: expect.stringContaining('Хугацаа нь дууссан') });
    expect((await send({ orderId: id, resend: true })).data).toMatchObject({ sent: 1 });
    const keys = verify.to(phone).map((call) => call.key);
    expect(new Set(keys).size).toBe(2);
  });
});

describe('төлөв', () => {
  it('SENT нь «оператор хүлээж авсан»: хүргэгдсэн биш, эцсийн, дахин илгээхгүй', async () => {
    const { orders, preview, send } = await arrivedBatch(1);
    const { phone, id } = orders[0]!;
    await send();
    [...verify.messages.values()].find((m) => m.phone === phone)!.status = 'SENT';
    await poll(new Date(Date.now() + 1000), 8_000, { includeScheduled: true });
    const row = await lastDispatch(phone);
    expect(row).toMatchObject({ status: 'sent', deliveredAt: null, nextCheckAt: null });
    expect(sms.smsStatusLabel('sent')).toBe('Оператор хүлээж авсан');

    verify.reset();
    await poll(new Date(Date.now() + 2000), 8_000, { includeScheduled: true });
    expect(verify.state.statusChecks).not.toContain(row.providerMessageId);
    // Мэдэгдсэн тэмдэг алга болсон ч оператор авсан мессежийг давтахгүй.
    await prisma.order.update({ where: { id }, data: { arrivalNotifiedAt: null } });
    expect((await preview()).recipients).toEqual([]);
    const again = await dispatchSms({ channel: 'shop', purpose: 'arrival', phone, text: 'x', template: { type: 'order.ready', data: { orderId: orders[0]!.code } }, relatedType: 'order', relatedId: id });
    expect(again.skipped).toBe(true);
    expect(verify.calls).toEqual([]);
  });

  it('UNKNOWN тодорхойгүй хэвээр, хүргэгдсэн болохгүй', async () => {
    const { orders, send } = await arrivedBatch(1);
    await send();
    [...verify.messages.values()].find((m) => m.phone === orders[0]!.phone)!.status = 'UNKNOWN';
    await poll(new Date(Date.now() + 1000), 8_000, { includeScheduled: true });
    expect(await lastDispatch(orders[0]!.phone)).toMatchObject({ status: 'unknown', deliveredAt: null });
  });

  it('үйлчилгээ сольсны дараа хуучин CallPro мессежийг CallPro-оос асууна', async () => {
    const phone = phoneOf();
    const id = `cp-${randomUUID()}`;
    const row = await prisma.smsDispatch.create({ data: {
      channel: 'shop', purpose: 'arrival', provider: 'callpro', phone, providerMessageId: id, status: 'queued',
      idempotencyKey: randomUUID(), nextCheckAt: new Date(0), acceptedAt: new Date(),
    } });
    await poll(new Date(), 8_000, { includeScheduled: true });
    expect(callpro.seen).toContain(`GET /v1/sms/${id}`);
    expect(verify.state.statusChecks).not.toContain(id);
    expect((await prisma.smsDispatch.findUniqueOrThrow({ where: { id: row.id } })).status).toBe('delivered');
  });
});

describe('данс, төслийн алдаа', () => {
  const cases = [
    [403, 'SCOPE_NOT_ALLOWED', 'Notify үйлчилгээ унтраалттай'], [402, 'INSUFFICIENT_BALANCE', 'үлдэгдэл'], [403, 'BRAND_PENDING', 'брэнд'], [403, 'IP_NOT_ALLOWED', 'IP'],
    [409, 'BRAND_NOT_SET', 'нэр'], [423, 'ACCOUNT_FROZEN', 'хаалттай'],
  ] as const;
  for (const [status, code, word] of cases) {
    it(`${status} ${code}: хэрэглэгчид ерөнхий үг, админд шалтгаан`, async () => {
      const phone = phoneOf();
      verify.faults.push({ status, body: { code } });
      const reply = await post('/auth/otp', { phone });
      expect(reply.status).toBe(503);
      expect(reply.error?.message).toBe('Түр боломжгүй байна. Дараа дахин оролдоно уу.');
      expect(verify.to(phone)).toHaveLength(1);
      expect(await lastDispatch(phone)).toMatchObject({ status: 'failed', errorCode: code, error: expect.stringContaining(word) });

      const cards = (await get('/admin/work/today')).data.cards as { key: string; count: number }[];
      expect(cards.find((card) => card.key === 'sms_blocked')).toMatchObject({ count: 1 });
      expect((await get('/admin/work/today?card=sms_blocked')).data[0]).toMatchObject({ errorCode: code, error: expect.stringContaining(word) });

      // Засагдмагц дараагийн код явж, анхааруулга арилна. 60 секунд хүлээлгэхгүй.
      expect((await post('/auth/otp', { phone })).status).toBe(200);
      const after = (await get('/admin/work/today')).data.cards as { key: string }[];
      expect(after.some((card) => card.key === 'sms_blocked')).toBe(false);
    });
  }

  it('429: код илгээгээгүй гэж тэмдэглэнэ, зогссон анхааруулга биш', async () => {
    const phone = phoneOf();
    verify.state.always = { status: 429, body: { code: 'Too Many Requests' } };
    expect((await post('/auth/otp', { phone })).status).toBe(503);
    expect(await lastDispatch(phone)).toMatchObject({ status: 'unsent', errorCode: 'RATE_LIMITED', providerMessageId: null });
    const cards = (await get('/admin/work/today')).data.cards as { key: string }[];
    expect(cards.some((card) => card.key === 'sms_blocked')).toBe(false);
  });
});

describe('«бараа ирлээ» багц', () => {
  it('загвар, үнэ харуулна; бичвэр засуулахгүй', async () => {
    const { batch, orders, preview, send } = await arrivedBatch(2);
    const draft = await preview();
    expect(draft).toMatchObject({ template: true, priceEach: 70 });
    expect(draft.recipients.map((row) => row.text).sort()).toEqual(orders.map((o) => `Tany ${o.code} dugaartai zahialga belen bolloo.`).sort());
    expect((await post(`/admin/batches/${batch.id}/arrival-sms/preview`, { commonText: 'өөр' }, admin.headers)).status).toBe(400);
    expect((await send({ commonText: 'өөр' })).status).toBe(400);
    expect(verify.calls).toEqual([]);
    expect((await send()).data).toMatchObject({ sent: 2, pending: 2, delivered: 0, unsent: 0, stopped: null });
    expect(verify.calls.map((call) => [call.type, call.data.orderId]).sort()).toEqual(orders.map((o) => ['order.ready', o.code]).sort());
  });

  it('самбар нээгдэхэд хүлээгдэж буй мессежийн төлөвийг шууд асууна, cron хүлээхгүй', async () => {
    const { orders, preview, send } = await arrivedBatch(3);
    await send();
    const message = (i: number) => [...verify.messages.values()].find((m) => m.phone === orders[i]!.phone)!;
    message(0).status = 'SENT'; message(1).status = 'FAILED';
    const { skipped } = await preview();
    const of = (i: number) => skipped.find((row) => row.orderId === orders[i]!.id) as unknown as { status: string; error: string | null };
    expect(of(0)).toMatchObject({ status: 'sent', error: null });
    expect(of(1)).toMatchObject({ status: 'failed', error: expect.stringContaining('оператор') });
    expect(of(2)).toMatchObject({ status: 'queued' });
    // Олон удаа нээсэн нь cron-ы оролдлогын тоог идэхгүй: хожим ч төлөв нь мэдэгдэнэ.
    for (let i = 0; i < 10; i++) await preview();
    expect(await lastDispatch(orders[2]!.phone)).toMatchObject({ status: 'queued', checkCount: 0 });
    message(2).status = 'SENT';
    verify.state.statusChecks.length = 0;
    await preview();
    expect(verify.state.statusChecks).toEqual([message(2).id]);
  });

  it('самбар verify.mn гацсан ч 4 секундэд багтаж, 20-оос олныг асуухгүй', async () => {
    const { orders, batch, preview } = await arrivedBatch(1);
    const extra = await Promise.all(Array.from({ length: 24 }, async (_, i) => {
      const c = await seed.seedCatalog();
      return prisma.order.create({ data: { code: `PQ-${randomUUID().slice(0, 6).toUpperCase()}`, customerId: c.customer.id, status: 'ARRIVED', batchId: batch.id, subtotal: 1, paidAmount: 1, dueAmount: 0, items: { create: { productId: c.product.id, roundId: c.round.id, nameSnapshot: 'x', costPriceSnapshot: 1, unitPrice: 1, qty: 1, arrivedQty: 1, arrivedAt: new Date() } } } });
    }));
    await prisma.smsDispatch.createMany({ data: [...extra, ...orders].map((order) => ({ channel: 'shop', purpose: 'arrival', provider: 'verify', phone: '99000000', providerMessageId: randomUUID(), status: 'queued', relatedType: 'order', relatedId: order.id, idempotencyKey: randomUUID(), acceptedAt: new Date() })) });
    await preview();
    expect(verify.state.statusChecks).toHaveLength(20);
    verify.state.statusHang = true;
    const started = Date.now();
    expect((await preview()).skipped).toHaveLength(25);
    expect(Date.now() - started).toBeLessThan(4_800);
    verify.state.statusHang = false;
  }, 12_000);

  it('429 ирвэл зогсож, үлдсэнийг илгээгээгүй үлдээнэ; дараа нь үргэлжилж, хэнд ч давхар явахгүй', async () => {
    const { orders, preview, send } = await arrivedBatch(8);
    const accepted = verify.messages.size;
    // Эхний хоёр нь явна, дараагийнх нь өдрийн хязгаарт хүрнэ.
    const limit = http.STATUS_CODES[429];
    let served = 0;
    const always = { status: 429, body: { code: limit } };
    Object.defineProperty(verify.state, 'always', { configurable: true, get: () => (served++ < 2 ? null : always), set: () => {} });
    const first = await send();
    Object.defineProperty(verify.state, 'always', { configurable: true, writable: true, value: null });
    expect(first.status).toBe(200);
    expect(first.data.sent).toBe(verify.messages.size - accepted);
    expect(first.data.stopped).toContain('хязгаарт хүрсэн');
    expect(first.data.failedCount).toBe(0);
    expect(first.data.sent + first.data.unsent).toBe(8);
    expect(new Set(verify.calls.map((call) => call.phone)).size).toBeLessThan(8);

    const held = await prisma.smsDispatch.findMany({ where: { phone: { in: orders.map((o) => o.phone) }, status: 'unsent' } });
    expect(held.length).toBeGreaterThan(0);
    expect((await preview()).recipients).toHaveLength(8 - first.data.sent);
    const second = await send();
    expect(second.data).toMatchObject({ sent: 8 - first.data.sent, unsent: 0, stopped: null });
    for (const order of orders) expect(verify.delivered(order.phone), order.code).toBe(1);
    for (const row of held) expect(new Set(verify.to(row.phone).map((call) => call.key)), row.phone).toEqual(new Set([`${row.id}-1`]));
  }, 20_000);

  it('үлдэгдэл дуусвал үлдсэн хүмүүст амжилтгүй мөр үүсгэхгүй зогсоно', async () => {
    const { orders, send } = await arrivedBatch(8);
    verify.state.always = { status: 402, body: { code: 'INSUFFICIENT_BALANCE' } };
    const result = await send();
    expect(result.data.stopped).toContain('үлдэгдэл дууссан');
    expect(result.data.sent).toBe(0);
    expect(verify.calls.length).toBeLessThanOrEqual(4);
    expect(await prisma.smsDispatch.count({ where: { phone: { in: orders.map((o) => o.phone) } } })).toBeLessThanOrEqual(4);
  });
});

describe('лизинг, нууцлал', () => {
  it('лизингийн SMS verify.mn рүү явах боломжгүй', async () => {
    for (const purpose of ['leasing_custom', 'leasing_schedule', 'leasing_pay', 'arrival', 'otp_login']) {
      expect(sms.smsProviderOf('leasing', purpose)).toBe(sms.leasingSms);
    }
    expect(sms.leasingSms.name).toBe('console');
    expect(sms.buildSmsProvider({ channel: 'leasing', provider: 'verify', apiKey: VERIFY_KEY, apiUrl: verify.url, sender: '' }).name).toBe('disabled');
    expect(sms.smsProviderForRow({ channel: 'leasing', provider: 'verify' })).toBeNull();
    await dispatchSms({ channel: 'leasing', purpose: 'leasing_custom', phone: '99112233', text: 'Төлбөрийн сануулга', relatedType: 'custom', relatedId: randomUUID() });
    expect(verify.calls).toEqual([]);
  });

  it('түлхүүргүй бол илгээхгүй, ойлгомжтой алдаа', async () => {
    const provider = sms.buildSmsProvider({ channel: 'shop', provider: 'verify', apiUrl: verify.url, sender: '' });
    expect(await provider.send({ phone: '99112233', text: 'x' })).toMatchObject({ accepted: false, status: 'failed', code: 'NOT_CONFIGURED', error: expect.stringContaining('VERIFY_API_KEY') });
    expect(verify.calls).toEqual([]);
  });

  it('логт код, бүтэн дугаар, түлхүүр байхгүй', async () => {
    const phone = phoneOf();
    verify.faults.push({ status: 402, body: { code: 'INSUFFICIENT_BALANCE' } });
    await post('/auth/otp', { phone });
    await post('/auth/otp', { phone });
    const codes = (await prisma.phoneOtp.findMany({ where: { phone } })).map((row) => row.code);
    const text = logs.join('\n');
    for (const secret of [VERIFY_KEY, phone, ...codes]) expect(text).not.toContain(secret);
    // Консол үйлчилгээ ч дугаарыг бүтнээр бичихгүй.
    expect(text).not.toContain('99112233');
  });
});
