import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startFakeQpay } from './helpers/fakeQpay.js';

/** «Замд болгох»: гурван хэсэг, дотоод багц өөрөө үүсэх, тоо зөрөх, давхар даралт, буцаах, зэрэгцээ; олон үйлдэлтэй хуучин багц. QPay нь хуурамч. */
let bank: Awaited<ReturnType<typeof startFakeQpay>>;
let app: { url: string; close: () => Promise<void> };
let prisma: typeof import('../src/prisma.js').prisma;
let seed: typeof import('./helpers/seedAdmin.js');
let jwt: typeof import('../src/lib/jwt.js');
let lists: typeof import('../src/modules/batches/list.js');
let randomIp: typeof import('./helpers/httpApp.js').randomIp;
type Headers = Record<string, string>;
type Role = 'ADMIN' | 'ADMIN2' | 'STAFF' | 'OWNER' | 'LEASING';
const who = {} as Record<Role, Headers>;
const HOUR = 3_600_000, DAY = 24 * HOUR, RACES = 60;

beforeAll(async () => {
  bank = await startFakeQpay();
  bank.stubEnv();
  ({ prisma } = await import('../src/prisma.js'));
  seed = await import('./helpers/seedAdmin.js');
  jwt = await import('../src/lib/jwt.js');
  lists = await import('../src/modules/batches/list.js');
  const http = await import('./helpers/httpApp.js');
  randomIp = http.randomIp;
  app = await http.startApp();
  for (const [key, role] of [['ADMIN', 'ADMIN'], ['ADMIN2', 'ADMIN'], ['STAFF', 'STAFF'], ['OWNER', 'OWNER'], ['LEASING', 'LEASING']] as const) who[key] = (await seed.seedAdmin(role)).headers;
});
afterAll(async () => { await app?.close(); await bank?.close(); vi.unstubAllEnvs(); });
afterEach(() => { bank.reset(); vi.restoreAllMocks(); });

const send = async (headers: Headers, method: string, path: string, body?: unknown, key: string = randomUUID()) => {
  const response = await fetch(`${app.url}/api${path}`, { method, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': randomIp(), 'Idempotency-Key': key, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = (await response.json()) as { data: any; meta?: any; error?: { message: string; details?: any } };
  return { status: response.status, data: json.data, meta: json.meta, message: json.error?.message ?? '', details: json.error?.details, code: json.error?.details?.code as string | undefined };
};
const color = (value: string) => ({ Өнгө: value });

type Goods = Awaited<ReturnType<typeof goods>>;
async function goods({ closeAt = new Date(Date.now() - DAY) as Date | null, status = 'CLOSED' as 'CLOSED' | 'ACTIVE' | 'HIDDEN' | 'ARCHIVED', tag = '' } = {}) {
  const { round, product, t } = await seed.seedCatalog(), name = `Ор ${tag}${t}`;
  await prisma.product.update({ where: { id: product.id }, data: { name, variants: { create: ['Улаан', 'Хар'].map((value, sortOrder) => ({ kind: 'Өнгө', value, sortOrder })) } } });
  await prisma.productRound.update({ where: { id: round.id }, data: { status, closeAt } });
  const list = async (query = '') => (await send(who.ADMIN, 'GET', `/admin/orders/by-product?q=${encodeURIComponent(name)}${query}`));
  return {
    id: round.id, productId: product.id, name,
    row: async (query = '') => (await list(query)).data[0], list,
    batch: async () => (await prisma.productRound.findUniqueOrThrow({ where: { id: round.id } })).batchId,
  };
}
async function order(items: { item: Goods; qty?: number; value?: string }[], { paid = true, status = 'CONFIRMED' as const } = {}) {
  const { customer, t } = await seed.seedCatalog(), total = items.reduce((sum, row) => sum + (row.qty ?? 1) * 20_000, 0), paidAmount = paid ? total : 5_000;
  const made = await prisma.order.create({ data: {
    code: `SP-${t.toUpperCase()}`, customerId: customer.id, status: paid ? status : 'NEW', subtotal: total, paidAmount, shopPaidAmount: paidAmount, dueAmount: total - paidAmount,
    payments: { create: { kind: 'PAYMENT', amount: paidAmount, method: 'CASH', payeeKind: 'SHOP', actor: 'admin:test' } },
    items: { create: items.map(({ item, qty = 1, value = 'Улаан' }) => ({ roundId: item.id, productId: item.productId, nameSnapshot: item.name, selections: color(value), color: value, qty, unitPrice: 20_000, costPriceSnapshot: 10_000 })) },
  } });
  const buyer: Headers = { Authorization: `Bearer ${jwt.signCustomerToken({ sub: customer.id, email: null, phone: customer.phone, tv: customer.tokenVersion })}` };
  const row = () => prisma.order.findUniqueOrThrow({ where: { id: made.id }, include: { items: { orderBy: { id: 'asc' } } } });
  return { id: made.id, row, status: async () => (await row()).status, mine: async () => (await send(buyer, 'GET', '/me/goods')).data as any[], pay: async () => { const { dueAmount } = await row(); return send(who.ADMIN, 'POST', `/admin/orders/${made.id}/payments`, { method: 'CASH', amount: dueAmount, due: dueAmount }); } };
}
/** Дэлгэцэд харагдсан тоо. */
const seenOf = async (list: Goods[]) => Promise.all(list.map(async (item) => { const row = await item.row(); return { roundId: item.id, qty: row?.qty ?? 0, variants: (row?.byVariant ?? []).map((one: any) => ({ selections: one.selections, qty: one.qty })) }; }));
const ETA = { etaFrom: '2027-01-10T00:00:00.000Z', etaTo: '2027-01-15T00:00:00.000Z' };
const ship = async (list: Goods[], { by = who.ADMIN, key = randomUUID() as string, rounds = null as unknown } = {}) => send(by, 'POST', '/admin/cargo/ship', { rounds: rounds ?? (await seenOf(list)) }, key);
const batchOf = async (shipmentId: string) => (await prisma.batchShipment.findUniqueOrThrow({ where: { id: shipmentId }, include: { batch: true } })).batch;
/** «Замд болгоод» дотоод багцыг нь авна. `into` — урьд нь байгаа ачаанд нэмдэг байсан: нэг багцад хэд хэдэн үйлдэлтэй хуучин бүртгэл. */
const shipped = async (list: Goods[], { into }: { into?: string } = {}) => {
  const done = await ship(list);
  expect([done.status, done.message]).toEqual([201, '']);
  const { shipmentId, pieces } = done.data as { shipmentId: string; goods: number; pieces: number }, own = await batchOf(shipmentId);
  if (!into) return { shipmentId, pieces, batch: own };
  await prisma.productRound.updateMany({ where: { batchId: own.id }, data: { batchId: into } });
  await prisma.order.updateMany({ where: { batchId: own.id }, data: { batchId: into } });
  await prisma.batchShipment.update({ where: { id: shipmentId }, data: { batchId: into, createdBatch: false } });
  await prisma.batch.update({ where: { id: own.id }, data: { deletedAt: new Date() } });
  return { shipmentId, pieces, batch: await batchOf(shipmentId) };
};
/** Багцаас гараар хасах зам хаагдсан: урьд нь хассан бараа. */
const takenOut = async (item: Goods) => {
  await prisma.order.updateMany({ where: { items: { some: { roundId: item.id } } }, data: { batchId: null, status: 'CONFIRMED', inTransitAt: null } });
  await prisma.productRound.update({ where: { id: item.id }, data: { batchId: null } });
};
const undo = (id: string, by = who.ADMIN) => send(by, 'POST', `/admin/cargo/shipments/${id}/undo`);
const removed = async (batchId: string) => (await prisma.batch.findUniqueOrThrow({ where: { id: batchId } })).deletedAt !== null;
/** Шатыг гараар урагшлуулах зам хаагдсан: урьд нь агуулахад оруулсан ачаа. */
const legacyStage = (id: string) => prisma.batch.update({ where: { id }, data: { stage: 'AT_WAREHOUSE' } });
/** Багцын хуудас = Бараагаар = захиалсан ширхэг. */
async function sameCounts(batchId: string, list: Goods[]) {
  const detail = (await send(who.ADMIN, 'GET', `/admin/batches/${batchId}`)).data, qty = (await lists.qtyByBatchIds([batchId])).get(batchId);
  let all = 0;
  for (const item of list) {
    const items = await prisma.orderItem.findMany({ where: { roundId: item.id, cancelledAt: null, order: { deletedAt: null, status: { notIn: ['CANCELLED', 'NEW'] } } } }), real = items.reduce((sum, row) => sum + row.qty, 0);
    const page = detail.products.find((row: any) => row.roundId === item.id);
    expect([(await item.row())?.qty ?? 0, page.orderedQty, page.variants.reduce((sum: number, row: any) => sum + row.orderedQty, 0)], item.name).toEqual([real, real, real]);
    all += real;
  }
  expect([detail.linkedQty, detail.unlinkedQty, qty?.linkedQty ?? 0]).toEqual([all, 0, all]);
  return detail;
}

describe('бараа аль хэсэгт байна', () => {
  it('авч байгаа, замд гараагүй, замд; бэлэн, бүрэн ирсэн нь «Бүгд»-д л; тоо, хайлт, огноо, хуучин шүүлт', async () => {
    const tag = randomUUID().slice(0, 6), open = await goods({ tag, status: 'ACTIVE', closeAt: new Date(Date.now() + 3 * DAY) }), waiting = await goods({ tag }), late = await goods({ tag, status: 'ACTIVE', closeAt: new Date(Date.now() - HOUR) });
    const going = await goods({ tag }), done = await goods({ tag }), ready = await goods({ tag, status: 'ACTIVE', closeAt: null }), all = [open, waiting, late, going, done, ready];
    const orders = [];
    for (const item of all) orders.push(await order([{ item, qty: 2 }]));
    await shipped([going]);
    const { batch } = await shipped([done]);
    expect((await send(who.ADMIN, 'POST', `/admin/batches/${batch.id}/arrivals`, { lines: [{ roundId: done.id, selections: color('Улаан'), arrivedQty: 2 }] })).message).toBe('');
    const list = async (query: string) => { const reply = await send(who.STAFF, 'GET', `/admin/orders/by-product?q=${encodeURIComponent(`Ор ${tag}`)}${query}`); return { ids: reply.data.map((row: any) => row.roundId).sort(), counts: reply.meta.counts, total: reply.meta.total, states: Object.fromEntries(reply.data.map((row: any) => [row.roundId, row.state])) }; };
    const ids = (...items: Goods[]) => items.map((item) => item.id).sort(), counts = { open: 1, waiting: 2, transit: 1 };
    expect(await list('&state=open')).toMatchObject({ ids: ids(open), counts, total: 1 });
    expect(await list('&state=waiting')).toMatchObject({ ids: ids(waiting, late), counts, total: 2 });
    expect(await list('&state=transit')).toMatchObject({ ids: ids(going), counts, total: 1 });
    const every = await list('');
    expect(every.ids).toEqual(ids(...all));
    expect(every.states).toEqual({ [open.id]: 'open', [waiting.id]: 'waiting', [late.id]: 'waiting', [going.id]: 'transit', [done.id]: 'arrived', [ready.id]: 'ready' });
    expect((await list('&closed=open')).ids).toEqual(ids(open, ready));
    const [day] = (await send(who.ADMIN, 'GET', '/admin/orders/by-product/dates?state=waiting')).data;
    expect(day).toMatchObject({ date: expect.any(String), count: expect.any(Number) });
    expect((await send(who.ADMIN, 'GET', '/admin/orders/by-product?state=other')).status).toBe(400);
  });

  it('хэсэгчлэн ирсэн нь «Замд» хэвээр; захиалга нь өөрөө багцтай хуучин бүртгэл ч «Замд»', async () => {
    const part = await goods(), old = await goods();
    await order([{ item: part, qty: 3 }]);
    const legacy = await order([{ item: old }]), { batch } = await shipped([part]);
    await send(who.ADMIN, 'POST', `/admin/batches/${batch.id}/arrivals`, { lines: [{ roundId: part.id, selections: color('Улаан'), arrivedQty: 1 }] });
    expect(await part.row('&state=transit')).toMatchObject({ qty: 3, arrivedQty: 1, batch: { id: batch.id, name: batch.name } });
    expect(await old.row('&state=waiting')).toMatchObject({ state: 'waiting' });
    await prisma.order.update({ where: { id: legacy.id }, data: { batchId: batch.id } });
    expect([(await old.list('&state=waiting')).data, (await old.row('&state=transit')).state]).toEqual([[], 'transit']);
  });
});

describe('замд болгох', () => {
  it('багц, бараа, захиалга нэг дор, нэр асуухгүй; хэрэглэгчид «Замд», ирэх өдөргүй; SMS явахгүй; тоо гурвуулаа тэнцүү; түүхэнд хэн', async () => {
    const [bed, table] = [await goods(), await goods({ status: 'ACTIVE', closeAt: new Date(Date.now() - HOUR) })];
    const both = await order([{ item: bed, qty: 2 }, { item: table, value: 'Хар' }]), one = await order([{ item: bed, value: 'Хар' }]), sms = await prisma.smsDispatch.count();
    const done = await ship([bed, table]);
    expect(done).toMatchObject({ status: 201, data: { shipmentId: expect.any(String), goods: 2, pieces: 4 } });
    const made = await batchOf(done.data.shipmentId), batch = made.id;
    expect(made).toMatchObject({ name: expect.stringMatching(/^Ачаа, /), stage: 'IN_TRANSIT', etaFrom: null, etaTo: null });
    expect([await bed.batch(), await table.batch(), await both.status(), await one.status()]).toEqual([batch, batch, 'IN_TRANSIT', 'IN_TRANSIT']);
    expect((await prisma.productRound.findUniqueOrThrow({ where: { id: table.id } })).status).toBe('CLOSED');
    expect((await both.mine()).map((row) => row.stateLabel)).toEqual(['Замд', 'Замд']);
    const detail = await sameCounts(batch, [bed, table]);
    expect(detail.products.map((row: any) => row.addedQty)).toEqual([0, 0]);
    expect(await prisma.smsDispatch.count()).toBe(sms);
    const log = (await send(who.ADMIN, 'GET', `/admin/batches/${batch}/audit`)).data.find((row: any) => row.action === 'BATCH_SHIP');
    expect(log).toMatchObject({ actor: expect.stringMatching(/^admin:/), after: { created: true, pieces: 4 }, createdAt: expect.any(String) });
  });

  it('нэр, ирэх өдөр, байгаа ачаа сонгодог хуучин хаяг хаагдсан: 410, юу ч хөдлөхгүй', async () => {
    const [first, second] = [await goods(), await goods()], buyer = await order([{ item: second }]);
    await order([{ item: first }]);
    const { batch, shipmentId } = await shipped([first]), rounds = await seenOf([second]), before = await prisma.batch.count();
    for (const body of [{ rounds, name: 'Шинэ ачаа', ...ETA }, { rounds, batchId: batch.id }]) {
      const reply = await send(who.ADMIN, 'POST', '/admin/batches/ship', body);
      expect([reply.status, reply.message.includes('«Ачаа» цэсээс')]).toEqual([410, true]);
    }
    expect((await send(who.ADMIN, 'POST', `/admin/batches/shipments/${shipmentId}/undo`)).status).toBe(410);
    expect([await second.batch(), await buyer.status(), await first.batch(), await prisma.batch.count()]).toEqual([null, 'CONFIRMED', batch.id, before]);
    // Илүү талбар илгээсэн ч шинэ хаяг өөр ачаанд нэмэхгүй, нэрлэхгүй.
    const done = await send(who.ADMIN, 'POST', '/admin/cargo/ship', { rounds, batchId: batch.id, name: 'Өөр нэр', ...ETA });
    expect(done.status).toBe(201);
    expect(await batchOf(done.data.shipmentId)).toMatchObject({ id: expect.not.stringMatching(batch.id), name: expect.stringMatching(/^Ачаа, /), etaFrom: null });
  });

  it('аль нэг нь болохгүй бол юу ч өөрчлөгдөхгүй, шалтгаан бүрийг нэрлэнэ; хоосон, давхардсан бол 400', async () => {
    const [good, open, ready, gone] = [await goods(), await goods({ status: 'ACTIVE', closeAt: new Date(Date.now() + DAY) }), await goods({ status: 'ACTIVE', closeAt: null }), await goods()], buyer = await order([{ item: good }]);
    for (const item of [open, ready, gone]) await order([{ item }]);
    await shipped([gone]);
    const before = await prisma.batch.count();
    const refused = await ship([good, open, ready, gone]);
    expect(refused).toMatchObject({ status: 409, code: 'NOT_SHIPPABLE' });
    expect(refused.details.rounds.map((row: any) => [row.roundId, row.reason]).sort()).toEqual([[open.id, 'захиалга авч байгаа'], [ready.id, 'бэлэн бараа, ачаанд орохгүй'], [gone.id, 'аль хэдийн замд гарсан']].sort());
    expect([await good.batch(), await buyer.status(), await prisma.batch.count()]).toEqual([null, 'CONFIRMED', before]);
    for (const rounds of [[], [...(await seenOf([good])), ...(await seenOf([good]))]]) expect((await ship([], { rounds })).status).toBe(400);
    expect(await prisma.batch.count()).toBe(before);
  });

  it('хэвлэснээс хойш тоо өөрчлөгдсөн бол зөрүүг сонголт бүрээр хэлж, юу ч өөрчлөхгүй; шинэ тоогоор болно', async () => {
    const item = await goods(), first = await order([{ item, qty: 2 }]), rounds = await seenOf([item]);
    await order([{ item, value: 'Хар' }]);
    await prisma.orderItem.updateMany({ where: { orderId: first.id }, data: { qty: 1 } });
    const refused = await ship([item], { rounds });
    expect(refused).toMatchObject({ status: 409, code: 'COUNT_CHANGED' });
    expect(refused.details.changes).toEqual(expect.arrayContaining([{ roundId: item.id, name: item.name, label: 'Улаан', seen: 2, now: 1 }, { roundId: item.id, name: item.name, label: 'Хар', seen: 0, now: 1 }]));
    expect(refused.details.changes).toHaveLength(2);
    expect(await item.batch()).toBeNull();
    expect((await shipped([item])).pieces).toBe(2);
  });

  it('эрх нь багц өөрчлөхтэй ижил: ADMIN, OWNER; STAFF, LEASING, хэрэглэгч үгүй', async () => {
    const item = await goods();
    await order([{ item }]);
    const rounds = await seenOf([item]);
    for (const by of [who.STAFF, who.LEASING]) expect((await ship([item], { by, rounds })).status).toBe(403);
    expect((await ship([item], { by: {}, rounds })).status).toBe(401);
    const done = await ship([item], { by: who.OWNER, rounds });
    expect(done.status).toBe(201);
    for (const by of [who.STAFF, who.LEASING]) expect((await undo(done.data.shipmentId, by)).status).toBe(403);
    expect((await undo(done.data.shipmentId, who.OWNER)).status).toBe(200);
  });

  it('ачаа гарсны дараа төлөгдсөн ширхэг багцын хуудсанд тусдаа тоогоор; буцааж хасагдвал арилна', async () => {
    const item = await goods(), late = await order([{ item, qty: 2 }], { paid: false });
    await order([{ item }]);
    const { batch } = await shipped([item]);
    expect((await sameCounts(batch.id, [item])).products[0].addedQty).toBe(0);
    expect((await late.pay()).message).toBe('');
    expect(await late.status()).toBe('IN_TRANSIT');
    expect((await sameCounts(batch.id, [item])).products[0]).toMatchObject({ orderedQty: 3, addedQty: 2, shippedAt: expect.any(String) });
    expect((await send(who.ADMIN, 'PATCH', `/admin/orders/${late.id}/status`, { status: 'CANCELLED', reason: 'тест' })).message).toBe('');
    expect((await sameCounts(batch.id, [item])).products[0]).toMatchObject({ orderedQty: 1, addedQty: 0 });
  });
});

describe('буцаах', () => {
  it('«Замд гараагүй» руу, ирэх өдөр урьдынхаараа, үүссэн хоосон багц арилна; дахин дарахад ижил хариу; дахин замд болгож болно', async () => {
    const [bed, table] = [await goods(), await goods()], both = await order([{ item: bed }, { item: table }]);
    const own = new Date('2027-03-03T00:00:00.000Z');
    await prisma.orderItem.updateMany({ where: { orderId: both.id, roundId: bed.id }, data: { arriveFrom: own, arriveTo: own } });
    const done = await shipped([bed, table]);
    expect(await undo(done.shipmentId)).toMatchObject({ status: 200, data: { goods: 2, already: false } });
    const row = await both.row();
    expect([row.status, row.batchId, row.inTransitAt, row.items.map((item) => item.arriveFrom?.toISOString() ?? null).sort()]).toEqual(['CONFIRMED', null, null, [own.toISOString(), null].sort()]);
    expect([await bed.batch(), await table.batch(), (await bed.row('&state=waiting')).qty]).toEqual([null, null, 1]);
    expect((await prisma.batch.findUniqueOrThrow({ where: { id: done.batch.id } })).deletedAt).not.toBeNull();
    expect((await both.mine()).map((item) => item.stateLabel)).toEqual(['Захиалсан', 'Захиалсан']);
    expect((await undo(done.shipmentId)).data).toMatchObject({ already: true });
    const logs = await prisma.auditLog.findMany({ where: { entity: 'Batch', entityId: done.batch.id, action: 'BATCH_SHIP_UNDO' } });
    expect(logs).toHaveLength(1);
    expect((await shipped([bed, table])).pieces).toBe(2);
    expect((await undo('байхгүй')).status).toBe(404);
  });

  it('аль нэг нь ирсэн бол буцаахгүй; дараа нь өөр бараа нэмсэн, эсвэл байсан хуучин багц арилахгүй; урьд нь гараар хассаныг хөндөхгүй; багцын шат хамаагүй', async () => {
    const [a, b, c, d] = [await goods(), await goods(), await goods(), await goods()];
    for (const item of [a, b, c, d]) await order([{ item }]);
    const first = await shipped([a, b]);
    await send(who.ADMIN, 'POST', `/admin/batches/${first.batch.id}/arrivals`, { lines: [{ roundId: a.id, selections: color('Улаан'), arrivedQty: 1 }] });
    const refused = await undo(first.shipmentId);
    expect(refused).toMatchObject({ status: 409, code: 'ALREADY_ARRIVED', details: { rounds: [{ roundId: a.id, name: a.name }] } });
    expect(refused.message).toBe(`«${a.name}» ирсэн гэж бүртгэгдсэн тул буцаахгүй.`);
    expect([await a.batch(), await b.batch()]).toEqual([first.batch.id, first.batch.id]);

    const second = await shipped([c]), third = await shipped([d], { into: second.batch.id });
    expect((await undo(second.shipmentId)).data).toMatchObject({ goods: 1 });
    expect([await c.batch(), await d.batch(), await removed(second.batch.id)]).toEqual([null, second.batch.id, false]);
    // Байсан багцад нэмсэн үйлдлийг буцаахад багц нь үлдэнэ.
    expect((await undo(third.shipmentId)).data).toMatchObject({ goods: 1 });
    expect(await removed(second.batch.id)).toBe(false);

    const fourth = await shipped([c, d]);
    await takenOut(c);
    const other = await shipped([c]);
    expect((await undo(fourth.shipmentId)).data).toMatchObject({ goods: 1 });
    expect([await c.batch(), await d.batch(), await removed(fourth.batch.id)]).toEqual([other.batch.id, null, true]);
    await legacyStage(other.batch.id);
    expect((await undo(other.shipmentId)).data).toMatchObject({ goods: 1 });
    expect([await c.batch(), await removed(other.batch.id)]).toEqual([null, true]);
  });
});

describe('өөр өөр ачаанд: захиалга бараагаа дагана', () => {
  const labels = async (one: Awaited<ReturnType<typeof order>>) => (await one.mine()).map((item) => item.stateLabel);

  it('гаргалтын багцыг гараар солих, салгах зам хаагдсан: 410, юу ч хөдлөхгүй; хуучин хуудасны ижил утга саад болохгүй', async () => {
    const item = await goods(), one = await order([{ item }]), other = await prisma.batch.create({ data: { name: `Өөр ${randomUUID().slice(0, 6)}`, stage: 'IN_TRANSIT' } }), { batch } = await shipped([item]);
    const put = (batchId: string | null) => send(who.ADMIN, 'PATCH', `/admin/rounds/${item.id}`, { batchId });
    expect([(await put(other.id)).status, (await put(null)).status, (await put(batch.id)).status]).toEqual([410, 410, 200]);
    expect([await item.batch(), (await one.row()).batchId, await one.status()]).toEqual([batch.id, batch.id, 'IN_TRANSIT']);
  });

  it('хоёр бараа нь хоёр ачаанд: нэгийг нь буцаахад нөгөө ачаандаа, хоёуланг нь буцаахад «Захиалсан», ачаагүй', async () => {
    const [x, y] = [await goods(), await goods()], both = await order([{ item: x }, { item: y }]), only = await order([{ item: x }]);
    const a = await shipped([x]), b = await shipped([y]);
    expect([(await both.row()).batchId, (await only.row()).batchId]).toEqual([a.batch.id, a.batch.id]);
    await undo(a.shipmentId);
    expect([(await both.row()).batchId, await both.status(), (await only.row()).batchId, await only.status()]).toEqual([b.batch.id, 'IN_TRANSIT', null, 'CONFIRMED']);
    expect((await labels(both)).sort()).toEqual(['Замд', 'Захиалсан'].sort());
    await undo(b.shipmentId);
    expect([(await both.row()).batchId, await both.status(), await labels(both)]).toEqual([null, 'CONFIRMED', ['Захиалсан', 'Захиалсан']]);
  });

  it('нэг ачаанд хоёр удаа орсон хоёр бараа: нэгийг нь өөр ачаанд шилжүүлэхэд захиалга үлдсэн барааныхаа ачаанд', async () => {
    const [x, y] = [await goods(), await goods()], both = await order([{ item: x }, { item: y }]), first = await shipped([x]), second = await shipped([y], { into: first.batch.id });
    expect((await both.row()).batchId).toBe(first.batch.id);
    await undo(first.shipmentId);
    const third = await shipped([x]);
    expect([(await both.row()).batchId, await both.status()]).toEqual([first.batch.id, 'IN_TRANSIT']);
    await undo(second.shipmentId);
    expect([(await both.row()).batchId, await both.status()]).toEqual([third.batch.id, 'IN_TRANSIT']);
  });

  it('«Замд болгох»-ыг буцаасны дараа өөр ачаанд бараатай захиалга тэр ачаандаа; төлөөгүй, багцаас хассан захиалгыг холбохгүй', async () => {
    const [x, y] = [await goods(), await goods()], both = await order([{ item: x }, { item: y }]), left = await order([{ item: x }, { item: y }]), unpaid = await order([{ item: x }, { item: y }], { paid: false });
    const first = await shipped([x]), second = await shipped([y]);
    expect((await both.row()).batchId).toBe(first.batch.id);
    await prisma.order.update({ where: { id: left.id }, data: { batchOmittedAt: new Date() } });
    expect((await undo(first.shipmentId)).status).toBe(200);
    expect([(await both.row()).batchId, await both.status()]).toEqual([second.batch.id, 'IN_TRANSIT']);
    expect((await labels(both)).sort()).toEqual(['Замд', 'Захиалсан'].sort());
    expect([(await left.row()).batchId, (await unpaid.row()).batchId]).toEqual([null, null]);
    const third = await shipped([x]);
    await undo(second.shipmentId);
    expect([(await both.row()).batchId, await both.status()]).toEqual([third.batch.id, 'IN_TRANSIT']);
    await undo(third.shipmentId);
    expect([(await both.row()).batchId, await both.status(), await labels(both)]).toEqual([null, 'CONFIRMED', ['Захиалсан', 'Захиалсан']]);
  });
});

/** Нэг давталтад хоёр хүсэлт яг зэрэг. Бүгд 5xx-гүй. */
async function race<T>(times: number, run: (i: number) => Promise<T>, width = 6): Promise<T[]> {
  const results: T[] = [];
  for (let start = 0; start < times; start += width) results.push(...(await Promise.all(Array.from({ length: Math.min(width, times - start) }, (_, k) => run(start + k)))));
  return results;
}
const calm = (...replies: { status: number; message: string }[]) => { for (const reply of replies) expect(reply.status, reply.message).toBeLessThan(500); };

describe('зэрэгцээ', () => {
  // Дөнгөж дүүрсэн санд статистик байхгүй тул жагсаалтын асуулга удааширна: жинхэнэ сан шиг нь болгоно.
  beforeEach(async () => { await prisma.$executeRawUnsafe('ANALYZE'); });

  it(`давхар даралт, хоёр админ: ${RACES} удаа бүрд яг нэг багц, хүн бүр ойлгомжтой хариу`, async () => {
    const won = await race(RACES, async (i) => {
      const [a, b] = [await goods(), await goods()], buyer = await order([{ item: a }, { item: b, qty: 2 }]), rounds = await seenOf([a, b]), key = randomUUID();
      // Тэгш нь нэг хүний 4 даралт, сондгой нь хоёр админ хоёр дахин дарсан.
      const twin = i % 2 === 0, other = randomUUID();
      const replies = await Promise.all([0, 1, 2, 3].map((k) => ship([], { rounds, by: twin || k < 2 ? who.ADMIN : who.ADMIN2, key: twin || k < 2 ? key : other })));
      calm(...replies);
      const made = await prisma.$queryRaw<{ id: string }[]>`SELECT "batchId" AS id FROM "BatchShipment" WHERE lines @> ${JSON.stringify([{ roundId: a.id }])}::jsonb`;
      expect(made).toHaveLength(1);
      const good = replies.filter((reply) => reply.status === 201);
      expect(good).toHaveLength(twin ? 4 : 2);
      expect(new Set(good.map((reply) => reply.data.shipmentId)).size).toBe(1);
      for (const reply of replies.filter((one) => one.status !== 201)) expect(reply).toMatchObject({ status: 409, code: 'NOT_SHIPPABLE' });
      expect([await a.batch(), await b.batch(), await buyer.status()]).toEqual([made[0]!.id, made[0]!.id, 'IN_TRANSIT']);
      expect(await prisma.batchShipment.count({ where: { batchId: made[0]!.id } })).toBe(1);
      return true;
    });
    expect(won).toHaveLength(RACES);
  }, 120_000);

  it('нэг түлхүүртэй өөр хоёр сонголт яг зэрэг: нэг нь болж, нөгөө нь 409', async () => {
    const results = await race(30, async () => {
      const [a, b] = [await goods(), await goods()], key = randomUUID();
      await Promise.all([order([{ item: a }]), order([{ item: b }])]);
      const replies = await Promise.all([ship([a], { key }), ship([b], { key })]);
      return { statuses: replies.map((reply) => reply.status).sort(), code: replies.find((reply) => reply.status === 409)?.code, batches: [await a.batch(), await b.batch()].filter(Boolean).length };
    });
    for (const result of results) expect(result).toEqual({ statuses: [201, 409], code: 'IDEMPOTENCY_KEY_REUSED', batches: 1 });
  });

  it(`буцаах ба ирэлт бүртгэх зэрэг: ${RACES} удаа, аль нэг нь л болно`, async () => {
    const outcomes = await race(RACES, async () => {
      const item = await goods(), buyer = await order([{ item, qty: 2 }]), done = await shipped([item]);
      const [back, arrived] = await Promise.all([undo(done.shipmentId), send(who.ADMIN2, 'POST', `/admin/batches/${done.batch.id}/arrivals`, { lines: [{ roundId: item.id, selections: color('Улаан'), arrivedQty: 1 }] })]);
      calm(back, arrived);
      expect([back.status === 200, arrived.status < 300].filter(Boolean), `${back.message} | ${arrived.message}`).toHaveLength(1);
      const row = await buyer.row();
      if (back.status === 200) expect([await item.batch(), row.status, row.items[0]!.arrivedQty]).toEqual([null, 'CONFIRMED', 0]);
      else { expect(back.code).toBe('ALREADY_ARRIVED'); expect([await item.batch(), row.items[0]!.arrivedQty]).toEqual([done.batch.id, 1]); }
      return back.status === 200;
    });
    expect(outcomes).toHaveLength(RACES);
  }, 120_000);

  it(`замд болгох ба солих, цуцлах, төлөх зэрэг: тус бүр ${RACES} удаа, тоо үргэлж тэнцүү`, async () => {
    const kinds = { swap: 0, cancel: 0, pay: 0 };
    await race(RACES * 3, async (i) => {
      const kind = (['swap', 'cancel', 'pay'] as const)[i % 3]!, item = await goods(), stay = await order([{ item }]), moving = await order([{ item, qty: 2 }], { paid: kind !== 'pay' }), rounds = await seenOf([item]);
      let act: () => ReturnType<typeof send>;
      if (kind === 'cancel') act = () => send(who.ADMIN2, 'PATCH', `/admin/orders/${moving.id}/status`, { status: 'CANCELLED', reason: 'тест' });
      else if (kind === 'pay') act = () => moving.pay();
      else {
        const { data } = await send(who.ADMIN2, 'GET', `/admin/orders/${moving.id}`), swap = { itemId: (await moving.row()).items[0]!.id, qty: 1, reason: 'REQUEST', arrival: 'LATER', roundId: item.id, selections: color('Хар') };
        const preview = await send(who.ADMIN2, 'POST', `/admin/orders/${moving.id}/swap/preview`, { version: data.edit.version, swap });
        expect(preview.message).toBe('');
        act = () => send(who.ADMIN2, 'POST', `/admin/orders/${moving.id}/swap`, { version: data.edit.version, swap, expected: { total: preview.data.after.total, dueAmount: preview.data.after.dueAmount, waiting: preview.data.swap.waiting.length } });
      }
      let [done, other] = await Promise.all([ship([item], { rounds }), act()]);
      calm(done, other);
      // Тоо нь өөрчлөгдсөн бол юу ч болоогүй: шинэ тоогоор дахин.
      if (done.status !== 201) { expect(done.code, done.message).toBe('COUNT_CHANGED'); expect(await item.batch()).toBeNull(); done = await ship([item]); }
      expect([done.status, done.message]).toEqual([201, '']);
      // Солих нь багц өөрчлөгдсөнийг мэдэж болно: дахин ачаалахыг хэлнэ, бараа алдагдахгүй.
      if (other.status >= 300) expect([400, 409], `${kind}: ${other.message}`).toContain(other.status);
      await sameCounts((await batchOf(done.data.shipmentId)).id, [item]);
      expect(await stay.status()).toBe('IN_TRANSIT');
      const row = await moving.row(), live = row.items.filter((line) => !line.cancelledAt).reduce((sum, line) => sum + line.qty, 0);
      if (kind === 'cancel' && other.status < 300) expect(row.status).toBe('CANCELLED');
      else if (kind === 'pay' && other.status >= 300) expect(row.status).toBe('NEW');
      else expect([row.status, live]).toEqual(['IN_TRANSIT', 2]);
      kinds[kind] += 1;
    });
    expect(kinds).toEqual({ swap: RACES, cancel: RACES, pay: RACES });
  }, 240_000);
});

describe('багцын хуудаснаас буцаах', () => {
  const rows = async (batchId: string, by = who.ADMIN) => (await send(by, 'GET', `/admin/batches/${batchId}`)).data.shipments as any[];

  it('үйлдэл бүр огноо, бараа, ширхэгтэй, шинэ нь эхэндээ; ирсэн, гарсан бол шалтгаантай, багцын шат хамаагүй; буцаах нь ижил шалтгаан хэлнэ', async () => {
    const [a, b, c, d] = [await goods(), await goods(), await goods(), await goods()];
    for (const item of [a, b, c, d]) await order([{ item, qty: 2 }]);
    const first = await shipped([a, b]), id = first.batch.id, second = await shipped([c], { into: id }), third = await shipped([d], { into: id });
    const seen = await rows(id);
    expect(seen.map((row) => [row.id, row.goods, row.pieces, row.left, row.undoneAt, row.reason])).toEqual([[third.shipmentId, 1, 2, 1, null, null], [second.shipmentId, 1, 2, 1, null, null], [first.shipmentId, 2, 4, 2, null, null]]);
    for (const row of seen) { expect(Date.now() - Date.parse(row.createdAt)).toBeLessThan(60_000); expect(row.by).toBeTruthy(); }

    await send(who.ADMIN, 'POST', `/admin/batches/${id}/arrivals`, { lines: [{ roundId: a.id, selections: color('Улаан'), arrivedQty: 1 }] });
    await takenOut(d);
    expect((await undo(second.shipmentId, who.OWNER)).status).toBe(200);
    const [late, middle, early] = await rows(id);
    expect([late.left, late.reason]).toEqual([0, 'Бараа нь энэ ачаанаас аль хэдийн гарсан.']);
    expect([middle.reason, typeof middle.undoneAt]).toEqual([null, 'string']);
    expect(early.reason).toBe(`«${a.name}» ирсэн гэж бүртгэгдсэн тул буцаахгүй.`);
    expect((await undo(first.shipmentId)).message).toBe(early.reason);

    const other = await shipped([c]);
    await legacyStage(other.batch.id);
    const [closed] = await rows(other.batch.id);
    expect(closed.reason).toBeNull();
    expect((await undo(other.shipmentId)).status).toBe(200);
  });

  it('STAFF харна, буцаахгүй; LEASING харахгүй ч', async () => {
    const item = await goods();
    await order([{ item }]);
    const done = await shipped([item]);
    expect(await rows(done.batch.id, who.STAFF)).toHaveLength(1);
    expect((await undo(done.shipmentId, who.STAFF)).status).toBe(403);
    expect([(await send(who.LEASING, 'GET', `/admin/batches/${done.batch.id}`)).status, (await undo(done.shipmentId, who.LEASING)).status]).toEqual([403, 403]);
    expect(await item.batch()).toBe(done.batch.id);
  });
});
