import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { startFakeQpay } from './helpers/fakeQpay.js';
import { shipGoods } from './helpers/shipGoods.js';

/** Барааны төлөв, «Захиалсан» болох дүрэм, сагсны төлөөгүй захиалга, «Миний захиалга»-ын жагсаалт. QPay нь хуурамч. */
let bank: Awaited<ReturnType<typeof startFakeQpay>>;
let app: { url: string; close: () => Promise<void> };
let prisma: typeof import('../src/prisma.js').prisma;
let seed: typeof import('./helpers/seedAdmin.js');
let jwt: typeof import('../src/lib/jwt.js');
let orders: typeof import('../src/modules/orders/index.js');
let cron: typeof import('../src/cron/index.js');
let randomIp: typeof import('./helpers/httpApp.js').randomIp;
type Headers = Record<string, string>;
type Role = 'ADMIN' | 'STAFF' | 'OWNER' | 'LEASING';
const who = {} as Record<Role, Headers>;
const ids = {} as Record<Role, string>;

beforeAll(async () => {
  bank = await startFakeQpay();
  bank.stubEnv();
  ({ prisma } = await import('../src/prisma.js'));
  seed = await import('./helpers/seedAdmin.js');
  jwt = await import('../src/lib/jwt.js');
  orders = await import('../src/modules/orders/index.js');
  cron = await import('../src/cron/index.js');
  const http = await import('./helpers/httpApp.js');
  randomIp = http.randomIp;
  app = await http.startApp();
  for (const role of ['ADMIN', 'STAFF', 'OWNER', 'LEASING'] as const) { const made = await seed.seedAdmin(role); who[role] = made.headers; ids[role] = made.admin.id; }
});
afterAll(async () => { await app?.close(); await bank?.close(); vi.unstubAllEnvs(); });
afterEach(() => { bank.reset(); vi.restoreAllMocks(); });

const send = async (headers: Headers, method: string, path: string, body?: unknown) => {
  const response = await fetch(`${app.url}/api${path}`, { method, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': randomIp(), 'Idempotency-Key': randomUUID(), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = (await response.json()) as { data: any; meta?: any; arrived?: any; balances?: any; error?: { message: string; details?: any } };
  return { status: response.status, ...json, message: json.error?.message ?? '', code: json.error?.details?.code as string | undefined };
};
const HOUR = 3_600_000;

type Goods = Awaited<ReturnType<typeof goods>>;
async function goods({ name = 'Ширээ', closed = false, ready = false, price = 20_000 } = {}) {
  const { round, product, t } = await seed.seedCatalog(), label = `${name} ${t}`;
  await prisma.product.update({ where: { id: product.id }, data: { name: label } });
  await prisma.productRound.update({ where: { id: round.id }, data: { sellPrice: price, status: closed ? 'CLOSED' : 'ACTIVE', closeAt: ready ? null : new Date(Date.now() + (closed ? -HOUR : 48 * HOUR)), ...(ready && { stock: 5, available: 5 }) } });
  return {
    id: round.id, name: label,
    /** Хугацаа нь дуусаж хаагдана. */
    close: () => prisma.productRound.update({ where: { id: round.id }, data: { status: 'CLOSED', closeAt: new Date(Date.now() - HOUR) } }),
    byProduct: async () => (await send(who.ADMIN, 'GET', `/admin/orders/by-product?closed=all&q=${encodeURIComponent(label)}`)).data[0] as { qty: number; unpaidQty: number } | undefined,
  };
}
async function person() {
  const { customer } = await seed.seedCatalog();
  const buyer: Headers = { Authorization: `Bearer ${jwt.signCustomerToken({ sub: customer.id, email: null, phone: customer.phone, tv: customer.tokenVersion })}` };
  return { id: customer.id, buyer, cart: async () => (await send(buyer, 'GET', '/me/cart')).data as { orders: any[]; placed: any[] }, goods: (query = '') => send(buyer, 'GET', `/me/goods${query}`) };
}
type Person = Awaited<ReturnType<typeof person>>;
const track = (id: string, code: string, buyer: Headers) => ({
  id, code, buyer,
  row: () => prisma.order.findUniqueOrThrow({ where: { id }, include: { items: { orderBy: { id: 'asc' } }, payments: true } }),
  status: async () => (await prisma.order.findUniqueOrThrow({ where: { id } })).status,
  qr: () => send(buyer, 'POST', `/orders/${code}/qpay/invoice`),
  verify: () => send(buyer, 'POST', `/orders/${code}/qpay/verify`),
  shown: async () => (await send(who.ADMIN, 'GET', `/admin/orders/${id}`)).data as { statusLabel: string; items: { id: string; stateLabel: string }[]; dueAmount: number },
  hand: (itemId: string, qty = 1) => send(who.STAFF, 'POST', '/admin/handover/partial', { items: [{ itemId, qty, expectedHandedQty: 0 }] }),
});
type Tracked = ReturnType<typeof track>;
const lines = (list: Goods[], qty = 1) => list.map((item) => ({ productId: item.id, qty }));
/** Админ утсаар шивсэн. */
async function typed(one: Person, list: Goods[], { qty = 1, ...extra }: Record<string, unknown> & { qty?: number } = {}): Promise<Tracked> {
  const made = await send(who.ADMIN, 'POST', '/admin/orders', { customerId: one.id, items: lines(list, qty), status: 'NEW', ...extra });
  expect(`${made.status} ${made.message}`).toBe('201 ');
  return track(made.data.id, made.data.code, one.buyer);
}
/** Хэрэглэгч сагсаасаа. */
async function bought(one: Person, list: Goods[], headers: Headers = {}): Promise<Tracked> {
  const made = await send({ ...one.buyer, ...headers }, 'POST', '/orders', { items: lines(list) });
  expect(`${made.status} ${made.message}`).toBe('201 ');
  return track((await prisma.order.findUniqueOrThrow({ where: { code: made.data.code } })).id, made.data.code, one.buyer);
}
const cash = async (order: Tracked, amount: number) => send(who.ADMIN, 'POST', `/admin/orders/${order.id}/payments`, { method: 'CASH', amount, due: (await order.row()).dueAmount });
const place = (order: Tracked, by: Headers = who.ADMIN, force = true) => send(by, 'PATCH', `/admin/orders/${order.id}/status`, { status: 'CONFIRMED', force, reason: 'Дараа төлнө' });
async function batchWith(item: Goods) {
  await item.close();
  const done = await shipGoods((method, path, body) => send(who.ADMIN, method, `/admin${path}`, body), [item.id]);
  expect(done.message).toBe('');
  const batch = (await prisma.productRound.findUniqueOrThrow({ where: { id: item.id } })).batchId!;
  return {
    id: batch,
    arrive: async (arrivedQty: number) => expect((await send(who.ADMIN, 'POST', `/admin/batches/${batch}/arrivals`, { lines: [{ roundId: item.id, selections: {}, arrivedQty }] })).message).toBe(''),
    unlink: () => send(who.ADMIN, 'POST', `/admin/cargo/shipments/${done.data.shipmentId}/undo`),
    ordered: async () => { const { summarizeRoundArrivals } = await import('../src/services/batchArrival.js'); return (await summarizeRoundArrivals(prisma, [item.id])).get(item.id)?.reduce((sum, row) => sum + row.orderedQty, 0) ?? 0; },
  };
}

describe('хэзээ «Захиалсан» болох', () => {
  it('карт, бэлэн, данс: бүтэн төлөгдмөгц шууд; хэсэгчлэн бол «Төлөөгүй»', async () => {
    const one = await person(), item = await goods();
    for (const extra of [{ method: 'CARD' }, { method: 'CASH' }, { method: 'BANK_TRANSFER', reference: `ХБ ${randomUUID().slice(0, 8)}` }]) {
      const order = await typed(one, [item]);
      expect((await order.shown()).statusLabel).toBe('Төлөөгүй');
      expect((await send(who.ADMIN, 'POST', `/admin/orders/${order.id}/payments`, { ...extra, amount: 20_000, due: 20_000 })).message).toBe('');
      expect([await order.status(), (await order.shown()).statusLabel]).toEqual(['CONFIRMED', 'Захиалсан']);
    }
    const part = await typed(one, [item]);
    await cash(part, 5_000);
    expect([await part.status(), (await part.shown()).statusLabel]).toEqual(['NEW', 'Төлөөгүй']);
    await cash(part, 15_000);
    expect(await part.status()).toBe('CONFIRMED');
  });

  it('дутуу төлсөн захиалгыг ADMIN-аас бусад нь аль ч замаар оруулж чадахгүй', async () => {
    const one = await person(), item = await goods(), order = await typed(one, [item]);
    await cash(order, 5_000);
    const tries = async (by: Headers) => [
      (await place(order, by)).status, (await place(order, by, false)).status,
      ...(await Promise.all([true, false].map(async (force) => { const row = await send(by, 'POST', '/admin/orders/bulk-status', { ids: [order.id], status: 'CONFIRMED', force }); return row.status === 200 ? row.data.succeeded : row.status; }))),
      (await send(by, 'POST', '/admin/orders', { customerId: one.id, items: lines([item]), status: 'CONFIRMED' })).status,
    ];
    for (const role of ['STAFF', 'LEASING'] as const) expect(await tries(who[role]), role).toEqual(Array(5).fill(403));
    // OWNER бусад үйлдлээ хийдэг ч хүчээр оруулж чадахгүй: бүтэн төлөгдөөгүй гэсэн хариу авна.
    expect(await tries(who.OWNER)).toEqual([403, 409, 403, 0, 403]);
    expect(await tries(one.buyer)).toEqual(Array(5).fill(401));
    expect(await order.status()).toBe('NEW');
    // ADMIN ч санамсаргүй биш: дутууг нь хэлж, `force`-оор л.
    expect((await place(order, who.ADMIN, false)).status).toBe(409);
    expect((await place(order)).status).toBe(200);
    expect(await order.row()).toMatchObject({ status: 'CONFIRMED', placedByAdmin: `admin:${ids.ADMIN}`, placedByAdminAt: expect.any(Date), paidAmount: 5_000, dueAmount: 15_000 });
    expect(await prisma.auditLog.findFirst({ where: { entityId: order.id, action: 'STATUS_CHANGE' }, orderBy: { createdAt: 'desc' } })).toMatchObject({ actor: `admin:${ids.ADMIN}`, after: { status: 'CONFIRMED', reason: 'Дараа төлнө' } });
    // Эргүүлэхийг ч ADMIN л.
    expect((await send(who.STAFF, 'POST', `/admin/orders/${order.id}/status/revert`, {})).status).toBe(403);
    expect((await send(who.ADMIN, 'POST', `/admin/orders/${order.id}/status/revert`, {})).status).toBe(200);
    expect(await order.row()).toMatchObject({ status: 'NEW', placedByAdminAt: null, placedByAdmin: null });
  });

  it('лизинг: LEASING ажилтан шимтгэлгүй захиалгыг хүчээр оруулж чадахгүй; шимтгэл ормогц өөрөө болно', async () => {
    const { customer, round, product, t } = await seed.seedCatalog();
    await prisma.productRound.update({ where: { id: round.id }, data: { closeAt: new Date(Date.now() + HOUR) } });
    const made = await prisma.order.create({ data: {
      code: `OS-${t.toUpperCase()}`, customerId: customer.id, subtotal: 20_000, dueAmount: 22_000, isLeasing: true, payeeKind: 'LEASING', leasingFee: 2_000, leasingOperatorAdminId: ids.LEASING, paidAmount: 1, payments: { create: { kind: 'PAYMENT', amount: 1, method: 'QPAY', payeeKind: 'LEASING', actor: 'test' } },
      items: { create: { roundId: round.id, productId: product.id, nameSnapshot: 'Гутал', qty: 1, unitPrice: 20_000, costPriceSnapshot: 1 } },
    } });
    expect((await send(who.LEASING, 'PATCH', `/leasing/orders/${made.id}/status`, { status: 'CONFIRMED', force: true })).status).toBe(403);
    expect((await send(who.LEASING, 'POST', '/leasing/orders/bulk-status', { ids: [made.id], status: 'CONFIRMED', force: true })).status).toBe(403);
    expect((await send(who.LEASING, 'PATCH', `/leasing/orders/${made.id}/status`, { status: 'CONFIRMED' })).status).toBe(409);
    const status = async () => (await prisma.order.findUniqueOrThrow({ where: { id: made.id } })).status;
    expect(await status()).toBe('NEW');
    await prisma.payment.create({ data: { orderId: made.id, kind: 'PAYMENT', amount: 1_999, method: 'QPAY', payeeKind: 'LEASING', actor: 'test' } });
    await prisma.order.update({ where: { id: made.id }, data: { paidAmount: 2_000, dueAmount: 20_000 } });
    await cron.confirmPaidOrders();
    expect(await status()).toBe('CONFIRMED');
  });

  it('ADMIN оруулсан дутуу захиалга Бараагаар, багц, ирэлтэд тоологдоно; төлөх хүртэл олгох, жолоочид өгөх боломжгүй', async () => {
    const one = await person(), item = await goods(), order = await typed(one, [item]), waiting = await typed(await person(), [item]);
    await cash(order, 5_000);
    expect(await item.byProduct()).toBeUndefined();
    await place(order);
    expect(await item.byProduct()).toMatchObject({ qty: 1, unpaidQty: 1 });
    const batch = await batchWith(item);
    expect([await order.status(), (await order.shown()).statusLabel, await batch.ordered()]).toEqual(['IN_TRANSIT', 'Замд', 1]);
    // Төлөөгүй захиалга тойрог хаагдахад цуцлагдсан хэвээр.
    expect(await waiting.status()).toBe('CANCELLED');
    await batch.arrive(1);
    const [line] = (await order.row()).items;
    expect(line).toMatchObject({ arrivedQty: 1 });
    expect((await order.shown()).statusLabel).toBe('Ирсэн');
    const refused = await order.hand(line!.id);
    expect([refused.status, (await order.row()).items[0]!.handedOverQty]).toEqual([409, 0]);
    await prisma.orderItem.update({ where: { id: line!.id }, data: { fulfilment: 'DELIVERY' } });
    const courier = await prisma.courier.create({ data: { name: `Х ${randomUUID()}`, phone: '70000000', isActive: true } });
    const delivery = await prisma.delivery.create({ data: { orderId: order.id, district: 'Баянгол', khoroo: '3', addressText: 'Байр 1', scheduledDay: new Date(), courierId: courier.id, courierName: courier.name, courierManual: true } });
    const give = () => send(who.ADMIN, 'POST', '/admin/deliveries/give', { deliveries: [{ id: delivery.id, courierId: courier.id, district: 'Баянгол', khoroo: '3', addressText: 'Байр 1', items: [{ itemId: line!.id, qty: 1 }] }] });
    const held = await give();
    expect(held.message || held.data.failed[0]?.message).toContain('дутуу');
    expect((await cash(order, 15_000)).message).toBe('');
    const given = await give();
    expect([given.message, given.data.failed]).toEqual(['', []]);
  });
});

describe('«Замд» зөвхөн багцаар', () => {
  it('тойрог хаагдахад болохгүй, багцад ороход болно, багцаас гаргахад буцна', async () => {
    const one = await person(), item = await goods(), order = await typed(one, [item]);
    await cash(order, 20_000);
    await item.close();
    await orders.finalizeRoundClose(item.id, 'system');
    expect([await order.status(), (await order.shown()).statusLabel]).toEqual(['CONFIRMED', 'Захиалсан']);
    const batch = await batchWith(item);
    expect([await order.status(), (await order.shown()).statusLabel, (await one.goods()).data[0].stateLabel]).toEqual(['IN_TRANSIT', 'Замд', 'Замд']);
    expect((await batch.unlink()).status).toBe(200);
    expect(await order.row()).toMatchObject({ status: 'CONFIRMED', inTransitAt: null, inBatchAt: null });
    expect((await one.goods()).data[0].stateLabel).toBe('Захиалсан');
    // Ажилтан төлөвийг гараар «Замд», «Ирсэн» болгож чадахгүй: багц, ирэлтийн бүртгэлээс гарна.
    for (const status of ['IN_BATCH', 'IN_TRANSIT', 'ARRIVED']) expect((await send(who.ADMIN, 'PATCH', `/admin/orders/${order.id}/status`, { status, force: true })).status, status).toBe(409);
  });

  it('нэг захиалгын хоёр бараа өөр төлөвтэй; хэсэгчлэн ирсэн мөр тоогоор нь', async () => {
    const one = await person(), first = await goods({ name: 'Гутал' }), second = await goods({ name: 'Цүнх' }), order = await typed(one, [first, second], { qty: 3 });
    await cash(order, 120_000);
    const batch = await batchWith(first);
    const labels = async () => Object.fromEntries((await one.goods()).data.map((row: any) => [row.name.split(' ')[0], [row.stateLabel, row.step]]));
    expect(await labels()).toEqual({ Гутал: ['Замд', 2], Цүнх: ['Захиалсан', 1] });
    await batch.arrive(2);
    expect(await labels()).toEqual({ Гутал: ['2 нь ирсэн, 1 нь замд', 2], Цүнх: ['Захиалсан', 1] });
    expect((await order.shown()).items.map((row) => row.stateLabel).sort()).toEqual(['2 нь ирсэн, 1 нь замд', 'Захиалсан']);
    const { meta } = await one.goods();
    expect(meta.counts).toEqual({ all: 2, ordered: 2, arrived: 1, taken: 0 });
  });

  it('жагсаалтын шүүлт, тоо харагдах төлөвтэй таарна', async () => {
    const one = await person(), item = await goods(), unpaid = await typed(one, [item]), waiting = await goods(), ordered = await typed(one, [waiting]), gone = await goods(), moving = await typed(one, [gone]);
    await cash(ordered, 20_000); await cash(moving, 20_000);
    const batch = await batchWith(gone);
    const listed = async (status: string) => (await send(who.ADMIN, 'GET', `/admin/orders?status=${status}&pageSize=100`)).data.map((row: any) => row.id).filter((id: string) => [unpaid.id, ordered.id, moving.id].includes(id));
    expect([await listed('NEW'), await listed('CONFIRMED'), await listed('IN_TRANSIT'), await listed('ARRIVED')]).toEqual([[unpaid.id], [ordered.id], [moving.id], []]);
    const before = (await send(who.ADMIN, 'GET', '/admin/reports/summary')).data;
    await batch.arrive(1);
    expect([await listed('IN_TRANSIT'), await listed('ARRIVED')]).toEqual([[], [moving.id]]);
    const after = (await send(who.ADMIN, 'GET', '/admin/reports/summary')).data;
    expect([after.inTransit - before.inTransit, after.arrived - before.arrived]).toEqual([-1, 1]);
  });
});

describe('төлбөрийг залруулах, зөрүү', () => {
  const undo = async (order: Tracked) => {
    const [payment] = (await order.row()).payments, path = `/admin/orders/${order.id}/payments/${payment!.id}/correction`;
    const { dueAfter, handedQty, courierQty, settled, toCart } = (await send(who.ADMIN, 'GET', path)).data;
    expect((await send(who.ADMIN, 'POST', path, { reason: 'Өөр хүнийх', seen: { dueAfter, handedQty, courierQty, settled, toCart } })).message).toBe('');
    return toCart as boolean;
  };
  it('буруу бүртгэснийг залруулахад сагс руу буцна; багцад орсон, ADMIN оруулсан бол хэвээр', async () => {
    const one = await person(), item = await goods(), order = await typed(one, [item]);
    await cash(order, 20_000);
    expect([(await one.cart()).orders.length, (await one.goods()).meta.total]).toEqual([0, 1]);
    expect(await undo(order)).toBe(true);
    expect(await order.row()).toMatchObject({ status: 'NEW', confirmedAt: null, dueAmount: 20_000 });
    expect([(await one.cart()).orders.map((row) => row.code), (await one.goods()).meta.total]).toEqual([[order.code], 0]);
    // Дахин зөв бүртгэвэл дахин захиална.
    await cash(order, 20_000);
    expect(await order.status()).toBe('CONFIRMED');

    const moving = await typed(one, [item]);
    await cash(moving, 20_000);
    await batchWith(item);
    expect(await undo(moving)).toBe(false);
    expect(await moving.row()).toMatchObject({ status: 'IN_TRANSIT', dueAmount: 20_000 });

    const other = await goods(), kept = await typed(one, [other]);
    await place(kept);
    await cash(kept, 20_000);
    expect(await undo(kept)).toBe(false);
    expect(await kept.row()).toMatchObject({ status: 'CONFIRMED', dueAmount: 20_000 });
  });

  it('үнэтэй бараагаар сольсон зөрүү сагс руу буцаахгүй: «Төлөх үлдэгдэл» болно', async () => {
    const one = await person(), cheap = await goods({ ready: true }), dear = await goods({ ready: true, price: 26_000 }), order = await typed(one, [cheap]);
    await cash(order, 20_000);
    const { edit } = (await send(who.ADMIN, 'GET', `/admin/orders/${order.id}`)).data, body = { version: edit.version, lines: [{ itemId: (await order.row()).items[0]!.id, productId: dear.id, qty: 1 }] };
    const seen = (await send(who.ADMIN, 'POST', `/admin/orders/${order.id}/edit/preview`, body)).data;
    expect((await send(who.ADMIN, 'POST', `/admin/orders/${order.id}/edit`, { ...body, expected: { total: seen.after.total, dueAmount: seen.after.dueAmount } })).message).toBe('');
    const list = await one.goods();
    expect([(await one.cart()).orders, list.data[0].state, list.balances]).toEqual([[], 'ARRIVED', [expect.objectContaining({ orderCode: order.code, kind: 'GOODS', amount: 6_000 })]]);
    expect((await order.hand((await order.row()).items[0]!.id)).status).toBe(409);
    const qr = await order.qr();
    expect([qr.message, qr.data.amount]).toEqual(['', 6_000]);
    bank.pay(qr.data.invoiceId);
    await order.verify();
    expect((await one.goods()).balances).toEqual([]);
  });
});

describe('сагс', () => {
  it('аль ч төхөөрөмж дээр: хэрэглэгчийн өөрийнх, админы шивсэн; төлөгдмөгц «Миний захиалга» руу', async () => {
    const one = await person(), item = await goods(), key = randomUUID();
    const mine = await bought(one, [item], { 'Idempotency-Key': key }), admins = await typed(one, [item]);
    const cart = (await send({ ...one.buyer, 'Idempotency-Key': key }, 'GET', '/me/cart')).data;
    expect(cart.orders.map((row: any) => [row.code, row.payAmount, row.blocked, row.removable, row.items.length])).toEqual([[admins.code, 20_000, null, true, 1], [mine.code, 20_000, null, true, 1]]);
    // Хариу нь тасарсан хүсэлт аль захиалга болсныг хөтчид хэлнэ: ижил бараа хоёр мөр болохгүй.
    expect(cart.placed).toMatchObject([{ code: mine.code, items: [{ roundId: item.id, qty: 1 }] }]);
    expect((await one.cart()).placed).toEqual([]);
    expect((await one.goods()).meta.total).toBe(0);
    const qr = await mine.qr();
    bank.pay(qr.data.invoiceId);
    await mine.verify();
    expect([(await one.cart()).orders.map((row) => row.code), (await one.goods()).data.map((row: any) => row.orderCode)]).toEqual([[admins.code], [mine.code]]);
    // Өөр хүнд харагдахгүй.
    expect((await (await person()).cart()).orders).toEqual([]);
    expect((await send({}, 'GET', '/me/cart')).status).toBe(401);
  });

  it('хасахад QR нь хаагдаж, захиалга цуцлагдана; «Миний захиалга»-д гарахгүй; давтахад алдаа биш', async () => {
    const one = await person(), item = await goods({ ready: true }), order = await bought(one, [item]), qr = await order.qr();
    expect((await prisma.productRound.findUniqueOrThrow({ where: { id: item.id } })).available).toBe(4);
    expect((await send(one.buyer, 'DELETE', `/me/cart/${order.code}`)).message).toBe('');
    expect([await order.status(), bank.status(qr.data.invoiceId), (await one.cart()).orders, (await one.goods()).meta.total]).toEqual(['CANCELLED', 'CANCELLED', [], 0]);
    expect((await prisma.productRound.findUniqueOrThrow({ where: { id: item.id } })).available).toBe(5);
    expect((await send(one.buyer, 'DELETE', `/me/cart/${order.code}`)).status).toBe(200);
  });

  it('өөр хүний, төлөгдсөн, хэсэгчлэн төлсөн захиалгыг хасахгүй; QPay хариу өгөхгүй бол хасахгүй', async () => {
    const one = await person(), item = await goods(), order = await bought(one, [item]);
    expect((await send((await person()).buyer, 'DELETE', `/me/cart/${order.code}`)).status).toBe(404);
    expect((await send({}, 'DELETE', `/me/cart/${order.code}`)).status).toBe(401);
    expect((await send(who.ADMIN, 'DELETE', `/me/cart/${order.code}`)).status).toBeGreaterThanOrEqual(401);
    await order.qr();
    bank.state.mode = 'down';
    expect(await send(one.buyer, 'DELETE', `/me/cart/${order.code}`)).toMatchObject({ status: 409, code: 'CART_RETRY' });
    bank.state.mode = 'ok';
    expect(await order.status()).toBe('NEW');
    await cash(order, 5_000);
    expect(await send(one.buyer, 'DELETE', `/me/cart/${order.code}`)).toMatchObject({ status: 409, code: 'PARTLY_PAID' });
    expect((await one.cart()).orders).toMatchObject([{ code: order.code, paidAmount: 5_000, dueAmount: 15_000, payAmount: 15_000, removable: false }]);
    await cash(order, 15_000);
    expect(await send(one.buyer, 'DELETE', `/me/cart/${order.code}`)).toMatchObject({ status: 409, code: 'ALREADY_ORDERED' });
    expect(await order.status()).toBe('CONFIRMED');
  });

  it('хугацаа нь дууссан бараа сагсанд үлдэж, төлөх боломжгүй, хасаж болно; админы шивсэн, хэсэгчлэн төлснийг төлж болно', async () => {
    const one = await person(), item = await goods(), own = await bought(one, [item]), admins = await typed(one, [item]), part = await bought(one, [item]);
    await cash(part, 5_000);
    const old = await own.qr();
    await item.close();
    const cart = Object.fromEntries((await one.cart()).orders.map((row) => [row.code, Boolean(row.blocked)]));
    expect(cart).toEqual({ [own.code]: true, [admins.code]: false, [part.code]: false });
    expect(await own.qr()).toMatchObject({ status: 409, code: 'ROUND_CLOSED' });
    expect([(await admins.qr()).status, (await part.qr()).status]).toEqual([201, 201]);
    // Өмнө гаргасан QR-аар мөнгө нь орчихсон бол алдагдахгүй, цуцлагдахгүй.
    bank.pay(old.data.invoiceId);
    expect(await send(one.buyer, 'DELETE', `/me/cart/${own.code}`)).toMatchObject({ status: 409, code: 'ALREADY_ORDERED' });
    expect(await own.row()).toMatchObject({ status: 'CONFIRMED', paidAmount: 20_000 });
  });

  it('хасах, QPay төлөлт яг зэрэг 60 удаа: мөнгө алдагдахгүй, төлсөн захиалга цуцлагдахгүй', async () => {
    // Хүн яг аль агшинд төлөх вэ: QR-ыг шалгахын өмнө, шалгаснаас хойш хаахын өмнө, хаасны дараа (банк мөнгө авахгүй).
    const moments = ['beforeCheck', 'beforeCancel', 'afterCancel'] as const, due = new Map<string, { at: (typeof moments)[number]; pay: () => void }>();
    for (const at of moments) bank.hooks[at] = (id) => { const plan = due.get(id); if (plan?.at === at) { due.delete(id); plan.pay(); } };
    const people = await Promise.all(Array.from({ length: 6 }, async () => ({ one: await person(), item: await goods() })));
    const outcomes: string[] = [];
    await Promise.all(people.map(async ({ one, item }, lane) => {
      for (let i = 0; i < 10; i += 1) {
        const order = await bought(one, [item]), id = (await order.qr()).data.invoiceId as string, at = moments[(i + lane) % 3]!;
        let paid = false, notices: Promise<unknown>[] = [];
        due.set(id, { at, pay: () => {
          if (bank.status(id) !== 'OPEN') return;
          bank.pay(id);
          paid = true;
          // Банкны мэдэгдэл, хэрэглэгчийн «Төлбөр шалгах» цуцлалттай зэрэг.
          notices = [order.verify(), fetch(`${app.url}/api/orders/qpay/callback?invoice_id=${id}`), order.verify()];
        } });
        const removed = await send(one.buyer, 'DELETE', `/me/cart/${order.code}`);
        await Promise.all(notices);
        const row = await order.row(), sum = row.payments.reduce((total, payment) => total + payment.amount, 0);
        expect(paid, at).toBe(at !== 'afterCancel');
        expect([sum, row.payments.length, row.status, removed.status], `${at}: ${removed.message}`).toEqual(paid ? [20_000, 1, 'CONFIRMED', 409] : [0, 0, 'CANCELLED', 200]);
        outcomes.push(at);
      }
    }));
    expect(moments.map((at) => outcomes.filter((row) => row === at).length)).toEqual([20, 20, 20]);
  }, 60_000);
});

describe('«Миний захиалга»', () => {
  it('200 бараатай хүнд: шинэ нь дээрээ, тоо сервер дээр, хуудас давхардахгүй, хурдан', async () => {
    const one = await person(), { round, product } = await seed.seedCatalog(), start = Date.now() - 400 * HOUR;
    await prisma.productRound.update({ where: { id: round.id }, data: { closeAt: new Date() } });
    const kinds = [{}, { arrivedQty: 1, arrivedAt: new Date() }, { arrivedQty: 1, handedOverQty: 1, handedOverAt: new Date() }, { cancelledAt: new Date() }];
    for (let i = 0; i < 100; i += 1) {
      await prisma.order.create({ data: {
        code: `GL-${randomUUID().slice(0, 8).toUpperCase()}`, customerId: one.id, status: 'CONFIRMED', confirmedAt: new Date(start + i * HOUR), createdAt: new Date(start + i * HOUR), subtotal: 2_000, paidAmount: 2_000,
        items: { create: [0, 1].map((j) => ({ roundId: round.id, productId: product.id, nameSnapshot: `Бараа ${i}-${j}`, qty: 1, unitPrice: 1_000, costPriceSnapshot: 1, ...kinds[(i + j) % 4] })) },
      } });
    }
    const seen: string[] = [], began = performance.now();
    let last: any;
    for (let page = 1; page <= 10; page += 1) { last = await one.goods(`?page=${page}&pageSize=20`); seen.push(...last.data.map((row: any) => row.id)); }
    expect(performance.now() - began, '10 хуудас').toBeLessThan(5_000);
    expect(last.meta).toMatchObject({ total: 200, pages: 10, counts: { all: 200, ordered: 50, arrived: 50, taken: 50 } });
    expect(new Set(seen).size).toBe(200);
    const [newest] = (await one.goods()).data;
    expect(newest.name).toMatch(/^Бараа 99-/);
    for (const [state, label] of [['ordered', 'Захиалсан'], ['arrived', 'Ирсэн'], ['taken', 'Авсан']]) {
      const list = await one.goods(`?state=${state}&pageSize=50`);
      expect([list.meta.total, new Set(list.data.map((row: any) => row.stateLabel))]).toEqual([50, new Set([label])]);
    }
    expect(JSON.stringify(last)).not.toMatch(/Баталгаажсан|PH-/);
  });

  it('хүргэлтийн байдал, ирсэн барааны карт', async () => {
    const one = await person(), item = await goods(), order = await typed(one, [item]);
    await cash(order, 20_000);
    const batch = await batchWith(item);
    expect((await send(who.ADMIN, 'POST', `/admin/batches/${batch.id}/cargo-fees`, { items: [{ roundId: item.id, cargoFee: 3_000 }] })).message).toBe('');
    expect((await one.goods()).arrived).toEqual({ count: 0, cargo: 0, images: [] });
    await batch.arrive(1);
    const [line] = (await order.row()).items, due = 3_000;
    const { arrived, data: [own] } = await one.goods();
    expect(arrived).toEqual({ count: 1, cargo: due, images: [own.image] });
    await prisma.orderItem.update({ where: { id: line!.id }, data: { fulfilment: 'DELIVERY' } });
    const now = await one.goods();
    expect([now.arrived.count, now.data[0].delivery, now.balances]).toEqual([0, { qty: 1, out: 0 }, [expect.objectContaining({ kind: 'CARGO', amount: due, orderCode: order.code })]]);
  });
});
