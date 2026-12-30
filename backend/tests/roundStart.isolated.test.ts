import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startFakeQpay } from './helpers/fakeQpay.js';

/** Урьдчилсан захиалга эхлэх цаг: жагсаалт, шууд холбоос, сагс, захиалга, төлбөр бүгд серверийн цагаар. */
let bank: Awaited<ReturnType<typeof startFakeQpay>>;
let app: { url: string; close: () => Promise<void> };
let prisma: typeof import('../src/prisma.js').prisma;
let seed: typeof import('./helpers/seedAdmin.js');
let jwt: typeof import('../src/lib/jwt.js');
let randomIp: typeof import('./helpers/httpApp.js').randomIp;
type Headers = Record<string, string>;
let admin: Headers;
const HOUR = 3_600_000;

beforeAll(async () => {
  bank = await startFakeQpay();
  bank.stubEnv();
  ({ prisma } = await import('../src/prisma.js'));
  seed = await import('./helpers/seedAdmin.js');
  jwt = await import('../src/lib/jwt.js');
  const http = await import('./helpers/httpApp.js');
  randomIp = http.randomIp;
  app = await http.startApp();
  admin = (await seed.seedAdmin('ADMIN')).headers;
}, 30_000);
afterAll(async () => { await app?.close(); await bank?.close(); vi.unstubAllEnvs(); });

let retries = 0;
beforeEach(() => { retries = 0; vi.spyOn(console, 'warn').mockImplementation((...args) => { if (String(args[0]).includes('[retry]')) retries += 1; }); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); bank.reset(); expect(retries, 'түгжрэл (deadlock)').toBe(0); });

const send = async (headers: Headers, method: string, path: string, body?: unknown) => {
  const response = await fetch(`${app.url}/api${path}`, { method, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': randomIp(), 'Idempotency-Key': randomUUID(), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await response.text(), json = JSON.parse(text) as { data: any; meta?: any; error?: { message: string; details?: any } };
  return { status: response.status, text, data: json.data, meta: json.meta, message: json.error?.message ?? '', details: json.error?.details, headers: response.headers };
};
/** Серверийн цагийг тогтооно. */
const clock = (at: number) => { vi.useRealTimers(); vi.useFakeTimers({ toFake: ['Date'], now: at }); };

type Data = Parameters<typeof prisma.productRound.update>[0]['data'];
async function goods(data: Data = {}) {
  const { round, product, category, t } = await seed.seedCatalog();
  await prisma.product.update({ where: { id: product.id }, data: { images: [`https://img.itgel.test/${t}.webp`] } });
  await prisma.productRound.update({ where: { id: round.id }, data: { closeAt: new Date(Date.now() + 96 * HOUR), ...data } });
  return {
    id: round.id, productId: product.id, name: product.name, categoryId: category.id,
    row: () => prisma.productRound.findUniqueOrThrow({ where: { id: round.id } }),
    listed: async () => (await send({}, 'GET', `/products?type=order&q=${product.name}`)).data.map((row: any) => row.id) as string[],
    quote: async () => (await send({}, 'POST', '/cart/quote', { items: [{ productId: round.id }] })).data[0],
  };
}
type Goods = Awaited<ReturnType<typeof goods>>;
async function buyer() {
  const { customer } = await seed.seedCatalog();
  const headers = { Authorization: `Bearer ${jwt.signCustomerToken({ sub: customer.id, email: null, phone: customer.phone, tv: customer.tokenVersion })}` };
  return { id: customer.id, headers, order: (item: Goods, extra: object = {}) => send(headers, 'POST', '/orders', { items: [{ productId: item.id, qty: 1 }], ...extra }), orders: () => prisma.order.count({ where: { customerId: customer.id } }) };
}
const start = (ids: string[], startAt: Date | null, extra: object = {}, headers = admin) => send(headers, 'POST', '/admin/rounds/start', { ids, startAt, ...extra });
const inHours = (hours: number) => new Date(Date.now() + hours * HOUR);

describe('эхлэхээс 1 секундийн өмнө, яг цагтаа, дараа нь', () => {
  it('«эхлэхээс өмнө харуулах»: үнэ, зураг, эхлэх цагтай харагдана, харин сагс, захиалга цагаасаа л нээгдэнэ', async () => {
    const at = inHours(20), item = await goods({ startAt: at, showBeforeStart: true }), one = await buyer();
    clock(at.getTime() - 1000);
    expect(await item.listed()).toEqual([item.id]);
    const early = (await send({}, 'GET', `/products/${item.id}`)).data;
    expect(early).toMatchObject({ startAt: at.toISOString(), price: 20_000, status: 'ACTIVE', images: [expect.stringContaining('img.itgel.test')] });
    expect(await item.quote()).toMatchObject({ available: false, price: null, reason: 'NOT_STARTED', startAt: at.toISOString() });
    // Товчийг алгасаж API руу шууд илгээсэн ч.
    const refused = await one.order(item);
    expect([refused.status, refused.details.code, refused.details.startAt]).toEqual([409, 'ROUND_NOT_STARTED', at.toISOString()]);
    expect(refused.message).toMatch(new RegExp(`"${item.name}" барааны захиалга (өнөөдөр|маргааш) \\d\\d:\\d\\d-д эхэлнэ\\.`));
    expect((await one.order(item, { leasing: true })).status).toBe(409);
    expect(await one.orders()).toBe(0);

    clock(at.getTime());
    expect((await send({}, 'GET', `/products/${item.id}`)).data.startAt).toBeNull();
    expect(await item.quote()).toMatchObject({ available: true, price: 20_000 });
    expect((await one.order(item)).status).toBe(201);
    clock(at.getTime() + 1000);
    expect((await one.order(item)).status).toBe(201);
  });

  it('харуулахгүй бол жагсаалт, ангилал, нүүр, шууд холбоос, сагс, захиалгын аль нь ч барааг хэлэхгүй', async () => {
    const at = inHours(20), item = await goods({ startAt: at }), one = await buyer();
    clock(at.getTime() - 1000);
    expect(await item.listed()).toEqual([]);
    const page = await send({}, 'GET', `/products/${item.id}`), home = await send({}, 'GET', '/home');
    expect([page.status, page.text.includes(item.name)]).toEqual([404, false]);
    expect(home.text).not.toContain(item.name);
    expect((await send({}, 'GET', '/categories')).data.map((row: any) => row.id)).not.toContain(item.categoryId);
    // Нээлттэй хуудас хэзээ шинэчлэхээ мэднэ: зөвхөн цаг, бараа нь биш.
    const { meta } = await send({}, 'GET', '/products?type=order');
    expect(Date.parse(meta.nextStartAt)).toBeLessThanOrEqual(at.getTime());
    expect(home.data.order.meta.nextStartAt).toBe(meta.nextStartAt);
    expect(home.data.ready.meta.nextStartAt).toBeUndefined();
    expect(await item.quote()).toEqual({ productId: item.id, selections: {}, available: false, price: null, stock: null });
    const refused = await one.order(item);
    expect([refused.status, refused.text.includes(item.name), await one.orders()]).toEqual([400, false, 0]);

    clock(at.getTime());
    expect(await item.listed()).toEqual([item.id]);
    expect((await send({}, 'GET', `/products/${item.id}`)).status).toBe(200);
    expect((await send({}, 'GET', '/categories')).data.map((row: any) => row.id)).toContain(item.categoryId);
    expect((await one.order(item)).status).toBe(201);
  });

  it('эхлэх цаггүй хуучин гаргалт өмнөх шигээ шууд нээлттэй', async () => {
    const item = await goods(), one = await buyer();
    expect([await item.listed(), (await send({}, 'GET', `/products/${item.id}`)).data.startAt, (await one.order(item)).status]).toEqual([[item.id], null, 201]);
  });

  it('төлбөр: эхлээгүй бараатай захиалгад QR гарахгүй, цагтаа гарна', async () => {
    const item = await goods({ startAt: inHours(-1) }), one = await buyer(), { code } = (await one.order(item)).data;
    // Цуцлаад, гаргалтыг хойшлуулаад, дараа нь захиалгаа сэргээсэн үеийн байдал.
    const at = inHours(5);
    await prisma.productRound.update({ where: { id: item.id }, data: { startAt: at } });
    clock(at.getTime() - 1000);
    const qr = await send(one.headers, 'POST', `/orders/${code}/qpay/invoice`);
    expect([qr.status, qr.details.code, await prisma.qpayInvoice.count({ where: { order: { code } } })]).toEqual([409, 'ROUND_NOT_STARTED', 0]);
    expect((await send(one.headers, 'GET', '/me/cart')).data.orders[0].blocked).toMatch(/эхэлнэ\. Тэр болтол төлөх боломжгүй/);
    clock(at.getTime());
    expect((await send(one.headers, 'POST', `/orders/${code}/qpay/invoice`)).status).toBeLessThan(300);
    expect((await send(one.headers, 'GET', '/me/cart')).data.orders[0].blocked).toBeNull();
  });

  it('ажилтан ч эхлээгүй гаргалтад захиалга оруулахгүй, байгаа захиалгад нэмэхгүй', async () => {
    const at = inHours(5), item = await goods({ startAt: at }), open = await goods(), one = await buyer();
    const place = (id: string) => send(admin, 'POST', '/admin/orders', { customerId: one.id, status: 'CONFIRMED', items: [{ productId: id, qty: 1 }] });
    const refused = await place(item.id);
    expect([refused.status, refused.details.code, refused.message.includes(item.name)]).toEqual([409, 'ROUND_NOT_STARTED', true]);
    const made = (await place(open.id)).data;
    const { edit } = (await send(admin, 'GET', `/admin/orders/${made.id}`)).data;
    const lines = [{ itemId: made.items[0].id, qty: 1 }, { productId: item.id, qty: 1 }];
    expect((await send(admin, 'POST', `/admin/orders/${made.id}/edit/preview`, { version: edit.version, lines })).details.code).toBe('ROUND_NOT_STARTED');
    clock(at.getTime());
    expect((await send(admin, 'POST', `/admin/orders/${made.id}/edit/preview`, { version: edit.version, lines })).status).toBe(200);
    expect((await place(item.id)).status).toBe(201);
  });
});

describe('олон барааг нэг дор эхлүүлэх, цаг тавих', () => {
  it('зөвхөн дэлгүүрийн админ', async () => {
    const item = await goods(), one = await buyer(), at = inHours(3);
    for (const role of ['STAFF', 'LEASING'] as const) expect((await start([item.id], at, {}, (await seed.seedAdmin(role)).headers)).status, role).toBe(403);
    expect((await start([item.id], at, {}, one.headers)).status).toBeGreaterThanOrEqual(401);
    expect((await start([item.id], at, {}, {})).status).toBe(401);
    expect((await item.row()).startAt).toBeNull();
  });

  it('цаг тавихад ноорог, нуусан нь ч тэр цагт өөрөө гарна; «Одоо эхлэх» бүгдийг шууд нээнэ', async () => {
    const items = [await goods(), await goods({ status: 'DRAFT' }), await goods({ status: 'HIDDEN' })], ids = items.map((item) => item.id), at = inHours(3);
    expect((await start(ids, at, { showBeforeStart: true })).data).toEqual({ rounds: 3, published: 2 });
    for (const item of items) expect(await item.row()).toMatchObject({ status: 'ACTIVE', startAt: at, showBeforeStart: true });
    // Давтан дарахад юу ч өөрчлөгдөхгүй, түүх давхардахгүй.
    expect((await start(ids, at, { showBeforeStart: true })).data).toEqual({ rounds: 0, published: 0 });
    expect(await prisma.auditLog.count({ where: { entity: 'ProductRound', entityId: { in: ids } } })).toBe(3);
    // «Цагаа солих».
    const later = inHours(5);
    expect((await start(ids, later)).data.rounds).toBe(3);
    expect(await items[0]!.row()).toMatchObject({ startAt: later, showBeforeStart: true });
    expect((await start(ids, null)).data).toEqual({ rounds: 3, published: 0 });
    for (const item of items) { expect((await item.row()).startAt).toBeNull(); expect(await item.listed()).toEqual([item.id]); }
  });

  it('нэг нь болохгүй бол аль нь ч өөрчлөгдөхгүй, аль бараа болохыг хэлнэ', async () => {
    const fine = await goods(), one = await buyer(), at = inHours(3);
    const ready = await goods({ closeAt: null }), closed = await goods({ closeAt: inHours(-1) }), soon = await goods({ closeAt: inHours(3) }), taken = await goods();
    // Төлөөгүй ч захиалга.
    expect((await one.order(taken)).status).toBe(201);
    for (const [bad, code] of [[ready, 'ROUND_READY'], [closed, 'ROUND_CLOSED'], [soon, 'START_AFTER_CLOSE'], [taken, 'ROUND_HAS_ORDERS']] as const) {
      const refused = await start([fine.id, bad.id], new Date(Math.max(at.getTime(), (bad === soon ? (await soon.row()).closeAt! : at).getTime())));
      expect([refused.status, refused.details.code, refused.details.ids, refused.message.includes(bad.name)], code).toEqual([409, code, [bad.id], true]);
    }
    expect((await start([fine.id, 'байхгүй'], at)).status).toBe(404);
    expect((await start([fine.id], inHours(-1))).status).toBe(400);
    expect((await start([], at)).status).toBe(400);
    expect((await send(admin, 'POST', '/admin/rounds/start', { ids: [fine.id] })).status).toBe(400);
    expect(await fine.row()).toMatchObject({ startAt: null });
    // Захиалга нь цуцлагдсан бол хойшлуулж болно.
    await prisma.order.updateMany({ where: { customerId: one.id }, data: { status: 'CANCELLED' } });
    expect((await start([taken.id], at)).status).toBe(200);
  });

  it('захиалга, хойшлуулалт зэрэг ирвэл нэг нь л болно: эхлээгүй гаргалтад захиалга үлдэхгүй', async () => {
    const results = await Promise.all(Array.from({ length: 12 }, async (_, i) => {
      const item = await goods(), one = await buyer();
      const [order, moved] = await Promise.all([one.order(item), new Promise((done) => setTimeout(done, i * 2)).then(() => start([item.id], inHours(3)))]);
      return { order: order.status, moved: moved.status, orders: await one.orders(), waits: (await item.row()).startAt !== null };
    }));
    for (const row of results) {
      expect(row.orders === 1 && row.waits, JSON.stringify(row)).toBe(false);
      expect([row.order === 201, row.moved === 200]).toEqual([row.orders === 1, row.waits]);
      expect((row.order === 201) !== (row.moved === 200), JSON.stringify(row)).toBe(true);
    }
  });
});

describe('гаргалт үүсгэх, засах', () => {
  const patch = (item: Goods, body: object) => send(admin, 'PATCH', `/admin/rounds/${item.id}`, body);

  it('шинэ гаргалтад эхлэх цаг: хаагдахаас өмнө, ирээдүйд, зөвхөн урьдчилсанд', async () => {
    const { productId } = await goods(), at = inHours(3), make = (body: object) => send(admin, 'POST', `/admin/products/${productId}/rounds`, { status: 'ACTIVE', ...body });
    const made = await make({ closeAt: inHours(9), startAt: at, showBeforeStart: true });
    expect(made.status).toBe(201);
    expect(made.data.rounds[0]).toMatchObject({ startAt: at.toISOString(), showBeforeStart: true });
    for (const body of [{ closeAt: at, startAt: at }, { closeAt: inHours(9), startAt: inHours(-1) }, { closeAt: null, startAt: at }]) expect((await make(body)).status).toBe(400);
    expect((await make({ closeAt: inHours(9) })).data.rounds[0]).toMatchObject({ startAt: null, showBeforeStart: false });
  });

  it('засахад: хаах цаг эхлэхээс өмнө болохгүй, захиалгатайг хойшлуулахгүй, бэлэн болговол эхлэх цаг арилна', async () => {
    const at = inHours(5), item = await goods({ startAt: at }), one = await buyer();
    expect((await patch(item, { closeAt: inHours(4) })).status).toBe(400);
    expect((await patch(item, { startAt: inHours(200) })).status).toBe(400);
    expect((await patch(item, { startAt: inHours(-2) })).status).toBe(400);
    // Хуучин цагийг нь хэвээр илгээх, үнэ засах саадгүй.
    expect((await patch(item, { startAt: at, sellPrice: 21_000 })).data).toMatchObject({ sellPrice: 21_000, startAt: at.toISOString() });
    expect((await patch(item, { showBeforeStart: true, startAt: inHours(6) })).data.showBeforeStart).toBe(true);
    expect((await patch(item, { startAt: null })).data.startAt).toBeNull();
    expect((await one.order(item)).status).toBe(201);
    const late = await patch(item, { startAt: inHours(6) });
    expect([late.status, late.details.code]).toEqual([409, 'ROUND_HAS_ORDERS']);
    const other = await goods({ startAt: at });
    expect((await patch(other, { closeAt: null })).data).toMatchObject({ type: 'ready', startAt: null });
  });
});

it('серверийн цаг: нэвтрэхгүй уншина, кэшлэгдэхгүй, өөр юу ч хэлэхгүй', async () => {
  const at = Date.parse('2026-12-31T02:00:00.000Z');
  clock(at);
  const reply = await send({}, 'GET', '/time');
  expect([reply.status, reply.data, reply.headers.get('cache-control')]).toEqual([200, { now: new Date(at).toISOString() }, 'no-store']);
});
