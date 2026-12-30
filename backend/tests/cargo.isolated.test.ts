import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { startFakeQpay } from './helpers/fakeQpay.js';
import { startFakeVerify } from './helpers/fakeVerify.js';

/** «Ачаа» цэс: Хэвлэх, Замд, Ирсэн, SMS. Багцын шат, нэр хаана ч хэрэггүй. QPay, verify.mn хоёулаа хуурамч. */
let bank: Awaited<ReturnType<typeof startFakeQpay>>;
let verify: Awaited<ReturnType<typeof startFakeVerify>>;
let app: { url: string; close: () => Promise<void> };
let prisma: typeof import('../src/prisma.js').prisma;
let seed: typeof import('./helpers/seedAdmin.js');
let randomIp: typeof import('./helpers/httpApp.js').randomIp;
let parts: typeof import('../src/lib/arrivedParts.js');
let handover: typeof import('../src/modules/orders/handover.js');
let dates: typeof import('../src/lib/date.js');
type Headers = Record<string, string>;
const who = {} as Record<'ADMIN' | 'ADMIN2' | 'OWNER' | 'STAFF' | 'LEASING', Headers>;
const DAY = 86_400_000, PRICE = 20_000, RED = { Өнгө: 'Улаан' }, BLUE = { Өнгө: 'Хөх' };
const ago = (days: number) => new Date(Date.now() - days * DAY);

beforeAll(async () => {
  bank = await startFakeQpay();
  bank.stubEnv();
  verify = await startFakeVerify();
  verify.stubEnv();
  vi.stubEnv('SHOP_ARRIVAL_SMS_PROVIDER', 'verify');
  for (const level of ['info', 'warn'] as const) vi.spyOn(console, level).mockImplementation(() => {});
  ({ prisma } = await import('../src/prisma.js'));
  seed = await import('./helpers/seedAdmin.js');
  parts = await import('../src/lib/arrivedParts.js');
  handover = await import('../src/modules/orders/handover.js');
  dates = await import('../src/lib/date.js');
  const http = await import('./helpers/httpApp.js');
  randomIp = http.randomIp;
  app = await http.startApp();
  for (const [key, role] of [['ADMIN', 'ADMIN'], ['ADMIN2', 'ADMIN'], ['OWNER', 'OWNER'], ['STAFF', 'STAFF'], ['LEASING', 'LEASING']] as const) who[key] = (await seed.seedAdmin(role)).headers;
}, 30_000);
afterAll(async () => { await app?.close(); await bank?.close(); await verify?.close(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

const made: string[] = [];
/** Тест бүрийн дараа: хуваарилсан ширхэг = ирсэн тоо, нийт нэхсэн = нийт төлөх ёстой. */
afterEach(async () => {
  bank.reset();
  verify.reset();
  for (const id of made.splice(0)) {
    const order = await read(id), net = order.payments.reduce((sum, row) => sum + (row.kind === 'PAYMENT' ? row.amount : -row.amount), 0);
    for (const item of order.items) {
      expect(parts.arrivedParts(item).reduce((sum, part) => sum + part.qty, 0)).toBe(item.arrivedQty);
      expect(item.arrivals.reduce((sum, row) => sum + row.qty, 0)).toBeLessThanOrEqual(item.arrivedQty);
    }
    expect(order.dueAmount).toBe(order.subtotal + order.leasingFee + order.cargoFee + order.storageFee - net - order.writtenOffAmount);
  }
});
const read = (id: string) => prisma.order.findUniqueOrThrow({ where: { id }, include: { items: { orderBy: { id: 'asc' }, include: parts.FEE_INCLUDE }, payments: true } });

const send = async (headers: Headers, method: string, path: string, body?: unknown, key: string = randomUUID()) => {
  const response = await fetch(`${app.url}/api${path}`, { method, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': randomIp(), 'Idempotency-Key': key, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = (await response.json()) as { data: any; error?: { message: string; details?: any } };
  return { status: response.status, data: json.data, message: json.error?.message ?? '', details: json.error?.details, code: json.error?.details?.code as string | undefined };
};
const get = async (path: string) => { const reply = await send(who.ADMIN, 'GET', path); expect([reply.status, reply.message]).toEqual([200, '']); return reply.data; };

type Goods = Awaited<ReturnType<typeof goods>>;
/** Хаагдсан урьдчилсан бараа. `shipped` — хэдэн хоногийн өмнө замд гарсан; `null` бол гараагүй. */
async function goods({ shipped = 3 as number | null, stage = 'IN_TRANSIT' as 'IN_TRANSIT' | 'AT_WAREHOUSE' | 'DONE', fee = 0, closed = 5, tag = '' } = {}) {
  const { category, t } = await seed.seedCatalog(), name = `Гутал ${tag}${t}`;
  const product = await prisma.product.create({ data: { name, images: [`https://img.test/${t}.jpg`], categoryId: category.id, variants: { create: ['Улаан', 'Хөх'].map((value, sortOrder) => ({ kind: 'Өнгө', value, sortOrder })) } } });
  const batch = shipped === null ? null : await prisma.batch.create({ data: { name: `Ачаа ${t}`, stage, createdAt: ago(shipped) } });
  const round = await prisma.productRound.create({ data: { productId: product.id, roundNo: 1, costPrice: 10_000, sellPrice: PRICE, cargoFee: fee, status: 'CLOSED', closeAt: ago(closed), batchId: batch?.id } });
  return { id: round.id, productId: product.id, batchId: batch?.id ?? null, name };
}
async function person(name = `Хүн ${randomUUID().slice(0, 6)}`) {
  const { customer } = await seed.seedCatalog();
  await prisma.customer.update({ where: { id: customer.id }, data: { name } });
  return { id: customer.id, name, phone: customer.phone! };
}
async function order(item: Goods, qty: number, { by, value = RED, at = new Date(), paid }: { by?: { id: string }; value?: Record<string, string>; at?: Date; paid?: number } = {}) {
  const buyer = by ?? (await person()), subtotal = qty * PRICE, amount = paid ?? subtotal;
  const row = await prisma.order.create({
    data: {
      code: `CG-${randomUUID().slice(0, 8).toUpperCase()}`, customerId: buyer.id, status: item.batchId ? 'IN_TRANSIT' : 'CONFIRMED', batchId: item.batchId, createdAt: at, subtotal, paidAmount: amount, shopPaidAmount: amount, dueAmount: subtotal - amount,
      payments: { create: { kind: 'PAYMENT', amount, method: 'CASH', payeeKind: 'SHOP', actor: 'test' } },
      items: { create: { roundId: item.id, productId: item.productId, nameSnapshot: item.name, qty, unitPrice: PRICE, costPriceSnapshot: 10_000, selections: value } },
    }, include: { items: true },
  });
  made.push(row.id);
  return { id: row.id, itemId: row.items[0]!.id, customerId: buyer.id };
}
const give = (itemId: string, qty: number, handed = 0) => handover.handOverItems({ lines: [{ itemId, qty, expectedHandedQty: handed }], actor: 'admin:test', idempotencyKey: randomUUID() });
const pay = async (orderId: string, amount: number) => (await import('../src/services/payments.js')).recordPayment({ orderId, kind: 'PAYMENT', amount, method: 'CASH', payeeKind: 'SHOP', actor: 'test' });

type Line = { roundId: string; selections: Record<string, string>; seen: number; add: number; cargoFee: number | null };
const line = (item: Goods, add: number, cargoFee: number | null = 3_000, seen = 0, selections: Record<string, string> = RED): Line => ({ roundId: item.id, selections, seen, add, cargoFee });
const receive = (lines: Line[], { by = who.ADMIN, key = randomUUID() as string, zeroOk = undefined as boolean | undefined } = {}) => send(by, 'POST', '/admin/cargo/receive', { lines, zeroOk }, key);
const received = async (lines: Line[]) => { const done = await receive(lines); expect([done.status, done.message]).toEqual([201, '']); return done.data as { groupId: string; goods: number; pieces: number; people: number }; };
const undo = (groupId: string, roundId?: string, by = who.ADMIN) => send(by, 'POST', '/admin/cargo/arrivals/undo', { groupId, roundId });
const days = (stage: string, item: Goods | string) => get(`/admin/cargo/days?stage=${stage}&q=${encodeURIComponent(typeof item === 'string' ? item : item.name)}`);
const rows = (stage: string, ids: string[]) => get(`/admin/cargo/goods?stage=${stage}&ids=${encodeURIComponent(ids.join(','))}`);
const qtyOf = async (id: string) => { const { items, status, cargoFee, dueAmount } = await read(id); return { arrived: items[0]!.arrivedQty, status, cargoFee, dueAmount }; };

describe('эрх', () => {
  it('бүх зам: ADMIN, OWNER орно; STAFF, LEASING 403, нэвтрээгүй 401', async () => {
    const paths: [string, string, unknown?][] = [
      ['GET', '/days?stage=print'], ['GET', '/goods?stage=transit&ids=x'], ['GET', '/goods/x'], ['POST', '/ship', { rounds: [{ roundId: 'x', qty: 1, variants: [] }] }], ['POST', '/shipments/x/undo'],
      ['POST', '/receive', { lines: [{ roundId: 'x', selections: {}, seen: 0, add: 1, cargoFee: 1 }] }], ['POST', '/arrivals/undo', { groupId: 'x' }], ['GET', '/people'], ['POST', '/people/of', { arrivals: ['x:y'] }],
      ['POST', '/sms/preview', { customerIds: ['x'] }], ['POST', '/sms', { customerIds: ['x'], orderIds: ['x'], previewToken: 'xxxxxxxx', sendKey: 'xxxxxxxx' }],
    ];
    for (const [method, path, body] of paths) {
      const at = `/admin/cargo${path}`, codes = await Promise.all([who.STAFF, who.LEASING, {}, who.ADMIN, who.OWNER].map(async (headers) => (await send(headers as Headers, method, at, body)).status));
      expect(codes.slice(0, 3), at).toEqual([403, 403, 401]);
      for (const code of codes.slice(3)) expect([200, 404, 409], `${at} ${code}`).toContain(code);
    }
  });

  it('хуучин замууд 410: шат ахиулах, буцаах, гараар нэмэх, хасах, шинэ багц; юу ч өөрчлөхгүй', async () => {
    const item = await goods({ stage: 'AT_WAREHOUSE' }), one = await order(item, 2), base = `/admin/batches/${item.batchId}`;
    await received([line(item, 2)]);
    for (const [method, path, body] of [['POST', `${base}/advance`, {}], ['POST', `${base}/stage/revert`, {}], ['POST', `${base}/orders`, { remove: [one.id] }], ['POST', `${base}/orders/${one.id}/omit`], ['POST', `${base}/orders/${one.id}/reinstate`], ['POST', `${base}/products`, { roundId: item.id }], ['DELETE', `${base}/products/${item.id}`], ['POST', '/admin/batches', { name: 'Шинэ' }]] as const) {
      const reply = await send(who.ADMIN, method, path, body);
      expect([reply.status, reply.message.includes('«Ачаа» цэсээс')], path).toEqual([410, true]);
    }
    expect(await qtyOf(one.id)).toMatchObject({ arrived: 2, status: 'ARRIVED' });
    expect((await prisma.batch.findUniqueOrThrow({ where: { id: item.batchId! } })).stage).toBe('AT_WAREHOUSE');
  });

  it('гаргалтын маягтаар ачаанд холбохгүй, салгахгүй; байсан утгаа илгээсэн хуучин хуудас хадгална', async () => {
    const item = await goods(), other = await goods({ shipped: null });
    for (const [id, batchId] of [[item.id, null], [other.id, item.batchId]] as const) expect((await send(who.ADMIN, 'PATCH', `/admin/rounds/${id}`, { batchId, sellPrice: 1 })).status).toBe(410);
    expect((await send(who.ADMIN, 'POST', `/admin/products/${other.productId}/rounds`, { batchId: item.batchId, sellPrice: 1 })).status).toBe(410);
    expect((await prisma.productRound.findMany({ where: { id: { in: [item.id, other.id] } }, select: { batchId: true, sellPrice: true }, orderBy: { sellPrice: 'asc' } })).map((row) => row.sellPrice)).toEqual([PRICE, PRICE]);
    expect((await send(who.ADMIN, 'PATCH', `/admin/rounds/${item.id}`, { batchId: item.batchId, sellPrice: 21_000 })).status).toBe(200);
    expect(await prisma.productRound.findUniqueOrThrow({ where: { id: item.id } })).toMatchObject({ batchId: item.batchId, sellPrice: 21_000 });
  });
});

describe('1 Хэвлэх → 2 Замд', () => {
  it('хаагдсан өдрөөр; нэр, ирэх өдөр асуухгүй; дараа нь буцаана', async () => {
    const tag = randomUUID().slice(0, 6), a = await goods({ shipped: null, closed: 1, tag }), b = await goods({ shipped: null, closed: 1, tag }), c = await goods({ shipped: null, closed: 4, tag }), empty = await goods({ shipped: null, tag });
    await order(a, 2); await order(a, 1, { value: BLUE }); await order(b, 5); const last = await order(c, 1);
    const day = (n: number) => dates.ubDateString(ago(n)), list = await days('print', tag);
    expect(list.days.map((row: any) => [row.day, row.goods.map((one: any) => one.qty).sort(), row.images.length])).toEqual([[day(1), [3, 5], 2], [day(4), [1], 1]]);
    expect(JSON.stringify(list)).not.toContain(empty.id);
    const [row] = await rows('print', [a.id]);
    expect(row).toMatchObject({ roundId: a.id, name: a.name, qty: 3, state: 'waiting' });

    const body = { rounds: [{ roundId: a.id, qty: 3, variants: row.byVariant.map((one: any) => ({ selections: one.selections, qty: one.qty })) }, { roundId: c.id, qty: 1, variants: [{ selections: RED, qty: 1 }] }] }, key = randomUUID();
    const [first, again] = await Promise.all([send(who.ADMIN, 'POST', '/admin/cargo/ship', body, key), send(who.ADMIN, 'POST', '/admin/cargo/ship', body, key)]);
    expect([first.status, first.data, again.data]).toEqual([201, { shipmentId: expect.any(String), goods: 2, pieces: 4 }, first.data]);
    expect((await days('print', tag)).days.map((one: any) => one.goods.map((good: any) => good.id))).toEqual([[b.id]]);
    const going = await days('transit', tag);
    expect(going.days).toHaveLength(1);
    expect(going.days[0]).toMatchObject({ day: day(0) });
    expect(await prisma.batch.count({ where: { shipments: { some: { id: first.data.shipmentId } } } })).toBe(1);
    expect((await qtyOf(last.id)).status).toBe('IN_TRANSIT');

    expect((await send(who.ADMIN2, 'POST', `/admin/cargo/shipments/${first.data.shipmentId}/undo`)).data).toEqual({ goods: 2, already: false });
    expect((await days('print', tag)).days.flatMap((one: any) => one.goods)).toHaveLength(3);
    expect((await qtyOf(last.id)).status).toBe('CONFIRMED');
  });

  it('хэвлэснээс хойш тоо өөрчлөгдсөн бол замд гарахгүй', async () => {
    const item = await goods({ shipped: null });
    await order(item, 2);
    const seen = { rounds: [{ roundId: item.id, qty: 2, variants: [{ selections: RED, qty: 2 }] }] };
    await order(item, 1);
    expect(await send(who.ADMIN, 'POST', '/admin/cargo/ship', seen)).toMatchObject({ status: 409, code: 'COUNT_CHANGED' });
    expect((await prisma.productRound.findUniqueOrThrow({ where: { id: item.id } })).batchId).toBeNull();
  });

  it('ирсэн бараатай «Замд болгох»-ыг буцаахгүй; багцын шат нөлөөгүй', async () => {
    const item = await goods({ shipped: null });
    await order(item, 2);
    const { data } = await send(who.ADMIN, 'POST', '/admin/cargo/ship', { rounds: [{ roundId: item.id, qty: 2, variants: [{ selections: RED, qty: 2 }] }] });
    const batchId = (await prisma.productRound.findUniqueOrThrow({ where: { id: item.id } })).batchId!;
    await prisma.batch.update({ where: { id: batchId }, data: { stage: 'AT_WAREHOUSE' } });
    const { groupId } = await received([line(item, 1)]), path = `/admin/cargo/shipments/${data.shipmentId}/undo`;
    expect((await send(who.ADMIN, 'POST', path)).status).toBe(409);
    await undo(groupId);
    expect((await send(who.ADMIN, 'POST', path)).data).toEqual({ goods: 1, already: false });
  });
});

describe('2 Замд → 3 Ирсэн', () => {
  it('удаан яваа нь дээрээ; үлдсэн тоо, сүүлийн карго; аль ч шатны багцын ирээгүй бараа гарна', async () => {
    const tag = randomUUID().slice(0, 6), fresh = await goods({ tag, shipped: 2 }), old = await goods({ tag, shipped: 15, stage: 'DONE', fee: 4_000 }), full = await goods({ tag, shipped: 20 });
    await order(fresh, 3); await order(old, 4); await order(old, 2, { value: BLUE }); await order(full, 1);
    await received([line(full, 1), line(old, 1, 4_500)]);
    const list = await days('transit', tag);
    expect(list.days.map((row: any) => [dates.diffUbDays(new Date(), dates.parseUbDay(row.day)), row.goods])).toEqual([[15, [{ id: old.id, qty: 5 }]], [2, [{ id: fresh.id, qty: 3 }]]]);
    const [row] = await rows('transit', [old.id]);
    expect(row).toMatchObject({ ordered: 6, arrived: 1, waiting: 5, people: 2 });
    expect(row.variants).toEqual([{ selections: RED, ordered: 4, arrived: 1, waiting: 3, cargoFee: 4_500 }, { selections: BLUE, ordered: 2, arrived: 0, waiting: 2, cargoFee: 4_500 }]);
    expect(await rows('transit', [full.id, fresh.id])).toHaveLength(1);
  });

  it('өөр өөр ачааны гурван барааг нэг дор; нэг нь болохгүй бол аль нь ч үгүй', async () => {
    const list = [await goods(), await goods({ stage: 'AT_WAREHOUSE' }), await goods()] as const, orders = [await order(list[0], 2), await order(list[1], 3), await order(list[2], 1)];
    const lines = [line(list[0], 2, 1_000), line(list[1], 3, 2_000), line(list[2], 2, 3_000)];
    const refused = await receive(lines);
    expect([refused.status, refused.message.includes(list[2].name)]).toEqual([400, true]);
    for (const one of orders) expect(await qtyOf(one.id)).toMatchObject({ arrived: 0, cargoFee: 0, status: 'IN_TRANSIT' });
    expect(await prisma.arrival.count({ where: { roundId: { in: list.map((item) => item.id) } } })).toBe(0);

    expect(await received([...lines.slice(0, 2), line(list[2], 1, 3_000)])).toMatchObject({ goods: 3, pieces: 6, people: 3 });
    expect(await Promise.all(orders.map((one) => qtyOf(one.id)))).toMatchObject([{ arrived: 2, cargoFee: 2_000, dueAmount: 2_000, status: 'ARRIVED' }, { arrived: 3, cargoFee: 6_000 }, { arrived: 1, cargoFee: 3_000 }]);
  });

  it('дутуу ирсэн, сонголт бүр өөр карготой; үлдсэн нь «Замд» хэвээр, дараагийнх нь өөр үнээр', async () => {
    const item = await goods(), red = await order(item, 3, { at: ago(3) }), blue = await order(item, 2, { value: BLUE, at: ago(2) });
    await received([line(item, 2, 1_000), line(item, 1, 1_500, 0, BLUE)]);
    expect([await qtyOf(red.id), await qtyOf(blue.id)]).toMatchObject([{ arrived: 2, cargoFee: 2_000 }, { arrived: 1, cargoFee: 1_500 }]);
    expect((await days('transit', item)).days[0].goods).toEqual([{ id: item.id, qty: 2 }]);
    const [row] = await rows('transit', [item.id]);
    expect(row.variants.map((one: any) => one.cargoFee)).toEqual([1_000, 1_500]);
    await received([line(item, 1, 2_000, 2), line(item, 1, 2_000, 1, BLUE)]);
    expect([await qtyOf(red.id), await qtyOf(blue.id)]).toMatchObject([{ arrived: 3, cargoFee: 4_000 }, { arrived: 2, cargoFee: 3_500 }]);
    expect((await days('transit', item)).days).toEqual([]);
  });

  it('карго хоосон бол хадгалахгүй, 0 бол дахин асууна', async () => {
    const item = await goods(), one = await order(item, 1);
    expect(await receive([line(item, 1, null)])).toMatchObject({ status: 400, code: 'CARGO_EMPTY' });
    expect(await receive([line(item, 1, 0)])).toMatchObject({ status: 400, code: 'CARGO_ZERO' });
    expect((await qtyOf(one.id)).arrived).toBe(0);
    expect((await receive([line(item, 1, 0)], { zeroOk: true })).status).toBe(201);
    expect(await qtyOf(one.id)).toMatchObject({ arrived: 1, cargoFee: 0 });
  });

  it('давхар дарах, хоёр админ зэрэг дарахад нэг л удаа бүртгэнэ', async () => {
    for (let round = 0; round < 12; round += 1) {
      const item = await goods(), second = await goods(), one = await order(item, 4), two = await order(second, 4), lines = [line(item, 2), line(second, 2)], key = randomUUID();
      const replies = await Promise.all([receive(lines, { key }), receive(lines, { key }), receive([...lines].reverse(), { by: who.ADMIN2 })]);
      expect([await qtyOf(one.id), await qtyOf(two.id)]).toMatchObject([{ arrived: 2, cargoFee: 6_000 }, { arrived: 2, cargoFee: 6_000 }]);
      const ok = replies.filter((reply) => reply.status === 201), no = replies.filter((reply) => reply.status !== 201);
      expect(new Set(ok.map((reply) => reply.data.groupId)).size).toBe(1);
      for (const reply of no) expect([reply.status, reply.code]).toEqual([409, 'ARRIVAL_CHANGED']);
      expect(await prisma.arrival.count({ where: { roundId: item.id } })).toBe(1);
    }
  }, 30_000);

  it('замд гараагүй, бэлэн барааг хүлээн авахгүй', async () => {
    const item = await goods({ shipped: null });
    await order(item, 1);
    expect(await receive([line(item, 1)])).toMatchObject({ status: 409, code: 'NOT_SHIPPED' });
  });
});

describe('3 Ирсэн: буцаах', () => {
  it('ирэлт бүр нэг мөр; сүүлийнхийг буцаахад өмнөх нь хэвээр', async () => {
    const item = await goods(), one = await order(item, 5);
    const first = await received([line(item, 2, 1_000)]), second = await received([line(item, 3, 2_000, 2)]);
    const list = await days('arrived', item), id = (group: { groupId: string }) => `${group.groupId}:${item.id}`;
    expect(list.days.map((row: any) => row.goods.map((good: any) => good.qty).sort())).toEqual([[2, 3]]);
    const shown = await rows('arrived', [id(second), id(first)]);
    expect(shown).toMatchObject([{ qty: 3, people: 1, source: 'ARRIVAL', variants: [{ selections: RED, qty: 3, cargoFee: 2_000 }] }, { qty: 2, variants: [{ cargoFee: 1_000 }] }]);
    expect(await qtyOf(one.id)).toMatchObject({ arrived: 5, cargoFee: 8_000 });
    expect((await undo(second.groupId)).data).toEqual({ goods: 1, pieces: 3, told: 0, already: false });
    expect(await qtyOf(one.id)).toMatchObject({ arrived: 2, cargoFee: 2_000, status: 'ARRIVED' });
    expect((await undo(second.groupId)).data).toMatchObject({ already: true, pieces: 0 });
    expect(await qtyOf(one.id)).toMatchObject({ arrived: 2, cargoFee: 2_000 });
    await undo(first.groupId);
    expect(await qtyOf(one.id)).toMatchObject({ arrived: 0, cargoFee: 0, dueAmount: 0, status: 'IN_TRANSIT' });
    expect((await get(`/admin/cargo/goods/${item.id}`)).arrivals.map((row: any) => [row.qty, Boolean(row.undoneAt)])).toEqual([[null, true], [null, true]]);
  });

  it('нэг дор бүртгэснийг бүхэлд нь, эсвэл нэг барааг нь', async () => {
    const [a, b] = [await goods(), await goods()], one = await order(a, 1), two = await order(b, 1), { groupId } = await received([line(a, 1), line(b, 1)]);
    expect((await undo(groupId, a.id)).data).toMatchObject({ goods: 1, pieces: 1 });
    expect([(await qtyOf(one.id)).arrived, (await qtyOf(two.id)).arrived]).toEqual([0, 1]);
    expect((await undo(groupId)).data).toMatchObject({ goods: 1, pieces: 1 });
    expect((await qtyOf(two.id)).arrived).toBe(0);
  });

  it('олгосон, карго нь төлөгдсөн бол буцаахгүй, хэн гэдгийг хэлнэ; өмнөх ирэлтээс гарсан бол дараагийнхыг буцаана', async () => {
    const item = await goods(), buyer = await person('Туяа'), one = await order(item, 3, { by: buyer });
    const first = await received([line(item, 1, 1_000)]);
    await pay(one.id, 1_000);
    expect(await undo(first.groupId)).toMatchObject({ status: 409, code: 'CARGO_PAID', message: expect.stringContaining('Туяа') });
    await give(one.itemId, 1);
    expect(await undo(first.groupId)).toMatchObject({ status: 409, code: 'HANDED_OVER', message: expect.stringContaining('Туяа') });
    const second = await received([line(item, 2, 2_000, 1)]);
    expect((await undo(second.groupId)).data).toMatchObject({ pieces: 2 });
    expect(await qtyOf(one.id)).toMatchObject({ arrived: 1, cargoFee: 1_000, dueAmount: 0 });
  });

  it('зэрэг буцаах, олгох: аль нэг нь л болно', async () => {
    for (let round = 0; round < 10; round += 1) {
      const item = await goods(), one = await order(item, 1), { groupId } = await received([line(item, 1, 0 + 500)]);
      const [back, given] = await Promise.all([undo(groupId), give(one.itemId, 1).then(() => true, () => false)]), row = (await read(one.id)).items[0]!;
      expect(back.status === 200, `буцаасан ${back.status}, олгосон ${given}`).toBe(!given);
      expect([row.arrivedQty, row.handedOverQty]).toEqual(given ? [1, 1] : [0, 0]);
    }
  }, 30_000);

  it('холбоосоор: `good` өгвөл зөвхөн тэр барааны ирэлтүүд, хайлтгүй', async () => {
    const [a, b] = [await goods(), await goods()];
    await order(a, 2);
    await order(b, 1);
    const first = await received([line(a, 1), line(b, 1)]), second = await received([line(a, 1, 500, 1)]);
    const own = await get(`/admin/cargo/days?stage=arrived&good=${a.id}`);
    expect(own.days.flatMap((day: any) => day.goods.map((good: any) => good.id)).sort()).toEqual([`${first.groupId}:${a.id}`, `${second.groupId}:${a.id}`].sort());
    expect((await get(`/admin/cargo/days?stage=arrived&good=${'x'.repeat(20)}`)).days).toEqual([]);
  });

  it('мөрийн «…»: тоо, карго зассан түүх хэн, яагаад зассантай нь; өөр барааных холилдохгүй', async () => {
    const [a, b] = [await goods(), await goods()], one = await order(a, 3);
    await order(b, 2);
    const batchId = (await prisma.productRound.findUniqueOrThrow({ where: { id: a.id } })).batchId!;
    await prisma.productRound.update({ where: { id: b.id }, data: { batchId } });
    await received([line(a, 3, 1_000), line(b, 1)]);
    const post = async (path: string, body: object) => { const reply = await send(who.ADMIN, 'POST', `/admin/batches/${batchId}${path}`, body); expect([reply.status < 300, reply.message]).toEqual([true, '']); };
    await post('/arrivals', { lines: [{ roundId: a.id, selections: RED, arrivedQty: 2 }], reason: 'Буруу тоолсон' });
    await post('/cargo-fees', { items: [{ roundId: a.id, cargoFee: 1_500, variants: [{ selections: RED, cargoFee: 1_500 }] }] });
    // Зөвхөн тэмдэглэл: тоо хөдлөөгүй тул засвар биш, «Гэмтэл, зөрүү»-д гарна.
    await post('/arrivals', { lines: [{ roundId: a.id, selections: RED, arrivedQty: 2 }], notes: [{ roundId: a.id, selections: RED, kind: 'DAMAGED', qty: 1, note: 'Хагарсан' }] });
    const detail = await get(`/admin/cargo/goods/${a.id}`);
    expect(detail.changes.map((row: any) => [row.title, row.lines])).toEqual([['Карго үнэ зассан', ['Улаан: 1,500₮']], ['Ирсэн тоог зассан', ['Улаан: нийт 2 ш', 'Шалтгаан: Буруу тоолсон']]]);
    expect(detail.changes.every((row: any) => typeof row.by === 'string' && row.by.length > 0)).toBe(true);
    expect(detail.notes).toHaveLength(1);
    expect((await get(`/admin/cargo/goods/${b.id}`)).changes).toEqual([]);
    expect(await qtyOf(one.id)).toMatchObject({ arrived: 2, cargoFee: 3_000 });
  });

  it('бүртгэлээс өмнө ирсэн хуучин бараа өдрөөрөө гарна, «Буцаах»-гүй', async () => {
    const item = await goods({ fee: 2_500 }), one = await order(item, 2);
    await prisma.orderItem.update({ where: { id: one.itemId }, data: { arrivedQty: 2, arrivedAt: ago(9) } });
    await prisma.order.update({ where: { id: one.id }, data: { status: 'ARRIVED', arrivedAt: ago(9), cargoFee: 5_000, dueAmount: 5_000 } });
    const [day] = (await days('arrived', item)).days;
    expect(day).toMatchObject({ day: dates.ubDateString(ago(9)), goods: [{ id: `old:${item.id}:${dates.ubDateString(ago(9))}`, qty: 2 }] });
    expect(await rows('arrived', [day.goods[0].id])).toMatchObject([{ source: 'OLD', groupId: null, qty: 2, people: 1, variants: [{ cargoFee: 2_500, qty: 2 }] }]);
  });
});

describe('4 SMS', () => {
  const people = async (...ids: string[]) => { const list = (await get('/admin/cargo/people')) as any[]; return ids.map((id) => list.find((row) => row.id === id)); };
  const preview = async (customerIds: string[], resend?: boolean) => (await send(who.ADMIN, 'POST', '/admin/cargo/sms/preview', { customerIds, resend })).data;
  const sms = async (customerIds: string[], { resend, sendKey = randomUUID() as string }: { resend?: boolean; sendKey?: string } = {}) => {
    const draft = await preview(customerIds, resend);
    return { draft, reply: await send(who.ADMIN, 'POST', '/admin/cargo/sms', { customerIds, orderIds: draft.recipients.map((row: any) => row.orderId), resend, previewToken: draft.previewToken, sendKey }) };
  };

  it('нэг хүн нэг мөр; автал үлдэнэ; шинэ бараа ирвэл «Шинэ бараанд яваагүй»', async () => {
    const [a, b] = [await goods({ stage: 'DONE' }), await goods()], buyer = await person(), one = await order(a, 2, { by: buyer }), two = await order(b, 1, { by: buyer });
    expect(await people(buyer.id)).toEqual([undefined]);
    await received([line(a, 2, 500)]);
    expect((await people(buyer.id))[0]).toMatchObject({ name: buyer.name, phone: buyer.phone, names: [a.name], pieces: 2, sms: 'none', smsAt: null, storageDue: 0, delivery: false, day: dates.ubDateString(new Date()) });
    expect((await sms([buyer.id])).reply.data).toMatchObject({ sent: 1 });
    expect((await people(buyer.id))[0]).toMatchObject({ sms: 'sent', smsAt: expect.any(String) });
    await received([line(b, 1, 500)]);
    expect((await people(buyer.id))[0]).toMatchObject({ sms: 'new', pieces: 3, names: expect.arrayContaining([a.name, b.name]), images: expect.any(Array) });
    for (const row of [one, two]) await pay(row.id, (await read(row.id)).dueAmount);
    await give(one.itemId, 2);
    expect((await people(buyer.id))[0]).toMatchObject({ pieces: 1, names: [b.name] });
    await give(two.itemId, 1);
    expect(await people(buyer.id)).toEqual([undefined]);
  });

  it('хоёр өөр ачаанд бараатай хүнд нэг SMS; давхар даралт, дараагийн илгээлт дахин явуулахгүй', async () => {
    const [a, b] = [await goods(), await goods()], buyer = await person(), other = await person();
    await order(a, 1, { by: buyer }); await order(b, 1, { by: buyer }); await order(b, 1, { by: other });
    const { groupId } = await received([line(a, 1), line(b, 2)]);
    expect((await send(who.ADMIN, 'POST', '/admin/cargo/people/of', { arrivals: [`${groupId}:${a.id}`] })).data).toEqual([buyer.id]);
    expect((await send(who.ADMIN, 'POST', '/admin/cargo/people/of', { arrivals: [`${groupId}:${a.id}`, `${groupId}:${b.id}`] })).data.sort()).toEqual([buyer.id, other.id].sort());
    const draft = await preview([buyer.id, other.id]), body = { customerIds: [buyer.id, other.id], orderIds: draft.recipients.map((row: any) => row.orderId), previewToken: draft.previewToken, sendKey: randomUUID() };
    expect(draft).toMatchObject({ priceEach: 70, recipients: [{ orders: expect.any(Array) }, {}] });
    const replies = await Promise.all([send(who.ADMIN, 'POST', '/admin/cargo/sms', body), send(who.ADMIN2, 'POST', '/admin/cargo/sms', body)]);
    expect(replies.map((reply) => reply.status).sort().at(0)).toBe(200);
    expect([buyer.phone, other.phone].map(verify.delivered)).toEqual([1, 1]);
    expect((await preview([buyer.id, other.id])).recipients).toEqual([]);
  });

  it('өмнө нь явсан хүнд зөвхөн «Дахин явуулах»-аар; түлхүүр нь энгийнхээс өөр', async () => {
    const item = await goods(), buyer = await person();
    await order(item, 1, { by: buyer });
    await received([line(item, 1)]);
    await sms([buyer.id]);
    const count = () => verify.delivered(buyer.phone);
    expect(count()).toBe(1);
    const draft = await preview([buyer.id], true), body = { customerIds: [buyer.id], orderIds: draft.recipients.map((row: any) => row.orderId), previewToken: draft.previewToken, sendKey: randomUUID() };
    expect(draft.recipients).toHaveLength(1);
    expect((await send(who.ADMIN, 'POST', '/admin/cargo/sms', body)).status, 'дахин гэж хэлээгүй').toBe(409);
    expect(count()).toBe(1);
    expect((await send(who.ADMIN, 'POST', '/admin/cargo/sms', { ...body, sendKey: randomUUID(), resend: true })).data.failed[0].error, 'дөнгөж сая явсан').toContain('нэг минут');
    expect(count()).toBe(1);
    await prisma.smsDispatch.updateMany({ where: { relatedType: 'customer', relatedId: buyer.id }, data: { createdAt: ago(1) } });
    expect((await send(who.ADMIN, 'POST', '/admin/cargo/sms', { ...body, resend: true })).data).toMatchObject({ sent: 1 });
    expect((await send(who.ADMIN, 'POST', '/admin/cargo/sms', { ...body, resend: true })).data).toMatchObject({ sent: 1 });
    expect(count(), 'ижил түлхүүрээр дахин дарсан').toBe(2);
  });

  it('утасгүй хүн, хүлээсэн хоног, нэмэгдсэн агуулахын мөнгө', async () => {
    const item = await goods(), late = await person(), quiet = await person(), one = await order(item, 2, { by: late });
    await order(item, 1, { by: quiet });
    await prisma.customer.update({ where: { id: quiet.id }, data: { phone: null } });
    await received([line(item, 3, 0 + 100)]);
    const settings = await prisma.setting.findFirstOrThrow(), waited = settings.storageFreeDays + 3;
    await prisma.arrivalAllocation.updateMany({ where: { orderItemId: one.itemId }, data: { arrivedAt: ago(waited) } });
    await prisma.orderItem.updateMany({ where: { roundId: item.id }, data: { arrivedAt: ago(waited) } });
    const [slow, noPhone] = await people(late.id, quiet.id);
    expect(dates.diffUbDays(new Date(), new Date(slow.since))).toBe(waited);
    expect(slow).toMatchObject({ freeDaysLeft: 0, storageDue: expect.any(Number) });
    if (settings.storageFeePerDay > 0) expect(slow.storageDue).toBeGreaterThan(0);
    expect(noPhone).toMatchObject({ sms: 'no_phone', phone: null });
  });
});

describe('«Өнөөдрийн ажил»', () => {
  it('дутуу ирсэн бараа «Ачаа»-гийн «Замд» хэсэг рүү хөтөлнө', async () => {
    const item = await goods({ shipped: 400 });
    await order(item, 2);
    await received([line(item, 1)]);
    const card = (await get('/admin/work/today')).cards.find((row: any) => row.key === 'short_cargo');
    expect(card).toMatchObject({ label: 'Дутуу ирсэн бараа', href: '/workspace/shop/cargo?stage=transit' });
    expect(card.count).toBeGreaterThan(0);
    expect(await get('/admin/work/today?card=short_cargo')).toContainEqual({ id: item.id, title: item.name, amount: 1, href: `/workspace/shop/cargo?stage=transit&good=${item.id}` });
  });
});
