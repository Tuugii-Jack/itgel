import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { startFakeVerify } from './helpers/fakeVerify.js';

/** SMS-ийн тоо, зардал: илгээхээс өмнө, илгээсний дараа, сарын дүн, үлдэгдлийн анхааруулга. Жинхэнэ үйлчилгээ рүү юу ч гарахгүй. */
let verify: Awaited<ReturnType<typeof startFakeVerify>>;
let app: { url: string; close: () => Promise<void> };
let prisma: typeof import('../src/prisma.js').prisma;
let seed: typeof import('./helpers/seedAdmin.js');
let dates: typeof import('../src/lib/date.js');
let admin: Awaited<ReturnType<typeof seed.seedAdmin>>;
beforeAll(async () => {
  verify = await startFakeVerify();
  verify.stubEnv();
  vi.stubEnv('SHOP_OTP_SMS_PROVIDER', 'verify');
  vi.stubEnv('SHOP_ARRIVAL_SMS_PROVIDER', 'verify');
  for (const level of ['info', 'warn'] as const) vi.spyOn(console, level).mockImplementation(() => {});
  ({ prisma } = await import('../src/prisma.js'));
  dates = await import('../src/lib/date.js');
  seed = await import('./helpers/seedAdmin.js');
  app = await (await import('./helpers/httpApp.js')).startApp();
  admin = await seed.seedAdmin('ADMIN');
});
afterAll(async () => { await app?.close(); await verify?.close(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });
afterEach(() => verify.reset());

const call = async (method: string, path: string, body?: unknown, headers = admin.headers) => {
  const response = await fetch(`${app.url}/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: response.status, data: ((await response.json()) as { data: any }).data };
};

/** Нэг мөр — нэг захиалга. `who` ижил бол нэг хүн. */
type Row = { who: string; phone?: null; arrived?: false; handed?: true; notified?: true };
async function batchOf(rows: Row[]) {
  const batch = await prisma.batch.create({ data: { name: `C-${randomUUID()}`, stage: 'AT_WAREHOUSE' } });
  const people = new Map<string, Awaited<ReturnType<typeof seed.seedCatalog>>>();
  for (const row of rows) {
    if (!people.has(row.who)) {
      const made = await seed.seedCatalog();
      await prisma.customer.update({ where: { id: made.customer.id }, data: { name: row.who, ...(row.phone === null && { phone: null }) } });
      people.set(row.who, made);
    }
    const { customer, product, round } = people.get(row.who)!, arrived = row.arrived !== false;
    await prisma.order.create({ data: {
      code: `PC-${randomUUID().slice(0, 6).toUpperCase()}`, customerId: customer.id, status: row.handed ? 'HANDED_OVER' : arrived ? 'ARRIVED' : 'IN_TRANSIT', batchId: batch.id, subtotal: 1, paidAmount: 1,
      arrivalNotifiedAt: row.notified ? new Date() : null,
      items: { create: { productId: product.id, roundId: round.id, nameSnapshot: 'x', costPriceSnapshot: 1, unitPrice: 1, qty: 1, arrivedQty: arrived ? 1 : 0, arrivedAt: arrived ? new Date() : null, handedOverQty: row.handed ? 1 : 0, handedOverAt: row.handed ? new Date() : null } },
    } });
  }
  const path = `/admin/batches/${batch.id}/arrival-sms`;
  const preview = async () => (await call('GET', `${path}/preview`)).data;
  const send = async (sendKey: string = randomUUID()) => call('POST', path, { previewToken: (await preview()).previewToken, sendKey });
  return { preview, send, path };
}

describe('бараа ирсэн SMS', () => {
  it('хүн, дугаар, SMS-ийг ялгаж тоолох өгөгдөл, алгасах шалтгаан', async () => {
    const { preview } = await batchOf([
      { who: 'Болд' }, { who: 'Болд' }, { who: 'Болд' }, { who: 'Сувд' },
      { who: 'Утасгүй', phone: null }, { who: 'Илгээсэн', notified: true }, { who: 'Ирээгүй', arrived: false }, { who: 'Ирээгүй', arrived: false }, { who: 'Авсан', handed: true },
    ]);
    const draft = await preview();
    expect(draft).toMatchObject({ priceEach: 70, template: true, lowBalance: false });
    expect(draft.recipients).toHaveLength(4);
    expect(new Set(draft.recipients.map((row: any) => row.customerId)).size).toBe(2);
    expect(new Set(draft.recipients.map((row: any) => row.phone)).size).toBe(2);
    const kinds: Record<string, Set<string>> = {};
    for (const row of draft.skipped) (kinds[row.kind] ??= new Set()).add(row.customerId);
    expect(Object.fromEntries(Object.entries(kinds).map(([kind, ids]) => [kind, ids.size]))).toEqual({ no_phone: 1, already_sent: 1, not_arrived: 1, handed_over: 1 });
    expect(draft.skipped.filter((row: any) => row.kind === 'not_arrived')).toHaveLength(2);
  });

  it('дууссаны дараа явсан, яваагүй, тодорхойгүй, зарцуулсан дүн тус тусдаа', async () => {
    const { preview, send } = await batchOf([{ who: 'А' }, { who: 'Б' }, { who: 'В' }]);
    verify.faults.push({ status: 400, body: { code: 'VALIDATION_FAILED' } });
    expect((await send()).data).toMatchObject({ pending: 2, delivered: 0, failedCount: 1, unknown: 0, unsent: 0, spent: 140 });

    // Хариу ирээгүй нь «яваагүй» биш: явсан байж болно. Зардалд ч оруулахгүй.
    const quiet = await batchOf([{ who: 'Г' }]);
    verify.state.always = { status: 502 };
    const key = randomUUID();
    expect((await quiet.send(key)).data).toMatchObject({ sent: 0, failed: [], failedCount: 0, unknown: 1, spent: 0 });
    verify.state.always = null;
    expect((await quiet.preview()).recipients, 'дахин асууж болно, давхар явахгүй').toHaveLength(1);
    expect((await quiet.send(key)).data).toMatchObject({ sent: 1, unknown: 0, spent: 70 });
    expect((await quiet.preview()).recipients).toHaveLength(0);
    expect((await preview()).recipients).toHaveLength(1);
  });

  it('өмнө нь явсан SMS-ийг энэ удаагийн зардалд дахин тоолохгүй', async () => {
    const { send } = await batchOf([{ who: 'Д' }]);
    const key = randomUUID();
    expect((await send(key)).data.spent).toBe(70);
    // Хариу нь тасарч захиалгад тэмдэглэгдээгүй: өөр түлхүүрээр дахин дарсан.
    const last = await prisma.smsDispatch.findFirstOrThrow({ where: { idempotencyKey: { contains: key } } });
    await prisma.order.update({ where: { id: last.relatedId! }, data: { arrivalNotifiedAt: null } });
    await prisma.smsDispatch.update({ where: { id: last.id }, data: { status: 'sent' } });
    const { notifyArrival } = await import('../src/modules/orders/notify.js');
    const order = await prisma.order.findUniqueOrThrow({ where: { id: last.relatedId! } });
    expect(await notifyArrival(order, { confirmKey: randomUUID() })).toMatchObject({ ok: true, charged: false });
    expect(verify.delivered(last.phone)).toBe(1);
  });
});

describe('сарын зардал', () => {
  const usage = async () => (await call('GET', '/admin/settings/sms-usage')).data;
  const row = (at: Date, extra: Record<string, unknown> = {}) => ({ channel: 'shop', purpose: 'arrival', provider: 'verify', phone: '99000000', status: 'sent', idempotencyKey: randomUUID(), createdAt: at, acceptedAt: at, providerMessageId: randomUUID(), ...extra });

  it('энэ, өнгөрсөн сар, зориулалтаар; яваагүй зардалгүй, тодорхойгүй тусдаа; өөр үйлчилгээ орохгүй', async () => {
    const start = dates.startOfUbMonth(new Date()), last = dates.addUbMonths(start, -1);
    const now = new Date(start.getTime() + 60_000), edge = new Date(start.getTime() - 1), old = new Date(last.getTime() - 1);
    const before = await usage();
    await prisma.smsDispatch.createMany({ data: [
      row(now), row(now, { status: 'queued' }), row(now, { status: 'pending' }), row(now, { purpose: 'otp_login' }), row(now, { purpose: 'otp_change', status: 'delivered' }),
      // Яваагүй: татгалзсан, оператор аваагүй (мөнгө нь буцдаг), огт илгээгээгүй.
      row(now, { status: 'failed', acceptedAt: null }), row(now, { status: 'failed' }), row(now, { status: 'unsent', acceptedAt: null, purpose: 'otp_login' }),
      row(now, { status: 'unknown', acceptedAt: null }), row(now, { status: 'unknown' }), row(now, { status: 'pending', acceptedAt: null, purpose: 'otp_login' }),
      row(edge), row(edge, { purpose: 'otp_login' }), row(old),
      // Өнгөрсөн сард үүсэж, энэ сард явсан: мөнгө нь энэ сард хасагдсан.
      row(edge, { acceptedAt: now }),
      row(now, { provider: 'callpro', channel: 'leasing', purpose: 'leasing_custom' }), row(now, { provider: 'console' }), row(now, { provider: 'callpro' }),
    ] });
    const after = await usage();
    expect(after.priceEach).toBe(70);
    expect(after.months.map((month: any) => month.month)).toEqual([dates.ubMonthKey(start), dates.ubMonthKey(last)]);
    const added = (i: number, part: string) => Object.fromEntries(['sent', 'spent', 'failed', 'unknown'].map((key) => [key, after.months[i][part][key] - before.months[i][part][key]]));
    expect(added(0, 'total')).toEqual({ sent: 6, spent: 420, failed: 3, unknown: 3 });
    expect(added(0, 'login')).toEqual({ sent: 2, spent: 140, failed: 1, unknown: 1 });
    expect(added(0, 'arrival')).toEqual({ sent: 4, spent: 280, failed: 2, unknown: 2 });
    expect(added(1, 'total')).toEqual({ sent: 2, spent: 140, failed: 0, unknown: 0 });
    expect(added(1, 'login')).toEqual({ sent: 1, spent: 70, failed: 0, unknown: 0 });
  });

  it('OWNER, ADMIN харна; STAFF, LEASING үгүй; үлдэгдлийн тоо зохиохгүй', async () => {
    for (const [role, status] of [['OWNER', 200], ['ADMIN', 200], ['STAFF', 403], ['LEASING', 403]] as const) {
      expect((await call('GET', '/admin/settings/sms-usage', undefined, (await seed.seedAdmin(role)).headers)).status, role).toBe(status);
    }
    expect(Object.keys(await usage()).sort()).toEqual(['lowBalance', 'months', 'priceEach']);
  });

  it('сүүлийн SMS үлдэгдэл дууссанаас унасан бол анхааруулна, дараагийн явсан SMS-ээр арилна', async () => {
    const ok = await batchOf([{ who: 'Е' }]);
    await ok.send();
    expect((await usage()).lowBalance).toBe(false);
    const sent = [...verify.messages.values()].at(-1)!;

    const poor = await batchOf([{ who: 'Ё' }]);
    verify.state.always = { status: 402, body: { code: 'INSUFFICIENT_BALANCE' } };
    expect((await poor.send()).data).toMatchObject({ sent: 0, failedCount: 1, spent: 0, stopped: expect.stringContaining('үлдэгдэл') });
    verify.state.always = null;
    expect((await usage()).lowBalance).toBe(true);
    expect((await poor.preview()).lowBalance, 'илгээх хэсэгт ч').toBe(true);
    // Өмнө явсан мессежийн төлөв одоо ирсэн нь «цэнэглэсэн» гэсэн үг биш.
    sent.status = 'SENT';
    await ok.preview();
    expect((await usage()).lowBalance).toBe(true);

    expect((await poor.send()).data).toMatchObject({ sent: 1, spent: 70 });
    expect((await usage()).lowBalance).toBe(false);
    // Өөр шалтгаантай уналт үлдэгдлийн анхааруулга болохгүй.
    const other = await batchOf([{ who: 'Ж' }]);
    verify.faults.push({ status: 403, body: { code: 'BRAND_PENDING' } });
    await other.send();
    expect((await usage()).lowBalance).toBe(false);
  });
});
