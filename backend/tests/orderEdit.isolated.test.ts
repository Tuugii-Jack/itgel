import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { startFakeQpay } from './helpers/fakeQpay.js';

/** Захиалга засах: эрх, үнэ, нөөц, багц, төлбөр, зэрэг явах засвар. QPay нь хуурамч. */
let bank: Awaited<ReturnType<typeof startFakeQpay>>;
let app: { url: string; close: () => Promise<void> };
let prisma: typeof import('../src/prisma.js').prisma;
let seed: typeof import('./helpers/seedAdmin.js');
let jwt: typeof import('../src/lib/jwt.js');
let lifecycle: typeof import('../src/modules/orders/lifecycle.js');
let cron: typeof import('../src/cron/index.js');
let skuKeyOf: typeof import('../src/lib/skuStock.js').skuKeyOf;
let randomIp: typeof import('./helpers/httpApp.js').randomIp;
let adminHeaders: Headers;
let adminName: string;

type Headers = Record<string, string>;
type Reply = { status: number; data: any; message: string; code?: string };
const DAY = 86_400_000;

beforeAll(async () => {
  bank = await startFakeQpay();
  bank.stubEnv();
  ({ prisma } = await import('../src/prisma.js'));
  seed = await import('./helpers/seedAdmin.js');
  jwt = await import('../src/lib/jwt.js');
  lifecycle = await import('../src/modules/orders/lifecycle.js');
  cron = await import('../src/cron/index.js');
  ({ skuKeyOf } = await import('../src/lib/skuStock.js'));
  const http = await import('./helpers/httpApp.js');
  randomIp = http.randomIp;
  app = await http.startApp();
  const { headers, admin } = await seed.seedAdmin('ADMIN');
  adminHeaders = headers;
  adminName = admin.name;
});
afterAll(async () => { await app?.close(); await bank?.close(); vi.unstubAllEnvs(); });
afterEach(() => { bank.reset(); vi.restoreAllMocks(); });

async function send(headers: Headers, method: string, path: string, body?: unknown): Promise<Reply> {
  const response = await fetch(`${app.url}/api${path}`, { method, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': randomIp(), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = (await response.json()) as { data: any; error?: { message: string; details?: { code?: string } } };
  return { status: response.status, data: json.data, message: json.error?.message ?? '', code: json.error?.details?.code };
}

const color = (value: string) => ({ Өнгө: value });
const COLORS = ['Хар', 'Цагаан', 'Улаан'];

/** Гурван өнгөтэй бараа. `stock` өгвөл бэлэн, үгүй бол урьдчилсан захиалгынх. */
async function goods(opts: { stock?: number; price?: number; cargoFee?: number; batchId?: string; closed?: boolean } = {}) {
  const { category, t } = await seed.seedCatalog();
  const ready = opts.stock !== undefined;
  const name = `Бараа ${t}`;
  const product = await prisma.product.create({ data: { name, categoryId: category.id, variants: { create: COLORS.map((value, sortOrder) => ({ kind: 'Өнгө', value, sortOrder })) } } });
  const round = await prisma.productRound.create({ data: {
    productId: product.id, roundNo: 1, costPrice: 10_000, sellPrice: opts.price ?? 20_000, cargoFee: opts.cargoFee ?? 0,
    status: opts.closed ? 'CLOSED' : 'ACTIVE', batchId: opts.batchId ?? null,
    closeAt: ready ? null : new Date(Date.now() + (opts.closed ? -DAY : DAY)),
    ...(ready && { stock: opts.stock! * 3, available: opts.stock! * 3, skuStocks: { create: COLORS.map((value) => ({ skuKey: skuKeyOf(color(value)), selections: color(value), stock: opts.stock!, available: opts.stock! })) } }),
  } });
  return {
    id: round.id, name, productId: product.id,
    price: (sellPrice: number, costPrice = 10_000) => prisma.productRound.update({ where: { id: round.id }, data: { sellPrice, costPrice } }),
    /** Өнгө бүрийн [агуулахад, нөөцөлсөн, авч болох]. Нийлбэр нь тойргийнхтой тэнцэнэ. */
    stock: async (value = 'Хар') => {
      const row = await prisma.productRound.findUniqueOrThrow({ where: { id: round.id }, include: { skuStocks: true } });
      const sum = (key: 'stock' | 'reserved' | 'available') => row.skuStocks.reduce((total, sku) => total + sku[key], 0);
      expect([row.stock, row.reserved, row.available]).toEqual([sum('stock'), sum('reserved'), sum('available')]);
      const sku = row.skuStocks.find((one) => one.skuKey === skuKeyOf(color(value)))!;
      return [sku.stock, sku.reserved, sku.available];
    },
  };
}
type Goods = Awaited<ReturnType<typeof goods>>;
const line = (item: Goods, qty = 1, value = 'Хар') => ({ productId: item.id, qty, selections: color(value) });

async function place(items: ReturnType<typeof line>[], status: 'NEW' | 'CONFIRMED' = 'NEW') {
  const { customer } = await seed.seedCatalog();
  const made = await send(adminHeaders, 'POST', '/admin/orders', { customerId: customer.id, items, status });
  expect(`${made.status} ${made.message}`).toBe('201 ');
  const id = made.data.id as string, code = made.data.code as string;
  const buyer: Headers = { Authorization: `Bearer ${jwt.signCustomerToken({ sub: customer.id, email: null, phone: customer.phone, tv: customer.tokenVersion })}` };
  const open = async (headers = adminHeaders) => (await send(headers, 'GET', `/admin/orders/${id}`)).data;
  const row = () => prisma.order.findUniqueOrThrow({ where: { id }, include: { items: { orderBy: { id: 'asc' }, where: { cancelledAt: null } }, payments: { orderBy: { createdAt: 'asc' } }, delivery: true } });
  const qr = () => send(buyer, 'POST', `/orders/${code}/qpay/invoice`);
  const verify = () => send(buyer, 'POST', `/orders/${code}/qpay/verify`);
  return {
    id, code, open, row, qr, verify, buyer,
    items: async () => (await row()).items,
    /** Хэрэглэгч үлдэгдлээ QPay-ээр төлнө. */
    pay: async () => {
      const { data, message } = await qr();
      expect(message).toBe('');
      bank.pay(data.invoiceId);
      expect((await verify()).message).toBe('');
    },
    logs: () => prisma.auditLog.findMany({ where: { entityId: id, action: 'ORDER_EDIT' } }),
  };
}
type Placed = Awaited<ReturnType<typeof place>>;
type Lines = { itemId?: string; productId?: string; selections?: object; qty: number }[];

const preview = async (order: Placed, lines: Lines, version?: string) => send(adminHeaders, 'POST', `/admin/orders/${order.id}/edit/preview`, { version: version ?? (await order.open()).edit.version, lines });
const save = (order: Placed, body: { version: string; lines: Lines; expected: object; reason?: string }, key: string = randomUUID(), headers = adminHeaders) =>
  send({ ...headers, 'Idempotency-Key': key }, 'POST', `/admin/orders/${order.id}/edit`, body);
/** Дэлгэцтэй адил: нээнэ → урьдчилж харна → хадгална. */
async function edit(order: Placed, lines: Lines, extra: { reason?: string } = {}) {
  const version = (await order.open()).edit.version as string;
  const seen = await preview(order, lines, version);
  if (seen.status !== 200) return seen;
  const body = { version, lines, expected: { total: seen.data.after.total, dueAmount: seen.data.after.dueAmount }, ...extra };
  return { ...(await save(order, body)), seen: seen.data, body };
}
const ok = async (order: Placed, lines: Lines, extra?: { reason?: string }) => {
  const done = await edit(order, lines, extra);
  expect([done.status, done.message]).toEqual([200, '']);
  return done;
};
const short = (items: { selections: unknown; qty: number; unitPrice: number; roundId: string }[]) => items.map((item) => [(item.selections as Record<string, string>).Өнгө, item.qty, item.unitPrice]);

describe('эрх ба хориг', () => {
  it('ADMIN-аас бусад нь харж ч, хадгалж ч чадахгүй; дэлгэцэд нь засах боломж ирэхгүй', async () => {
    const order = await place([line(await goods({ stock: 5 }))]);
    const { edit: rule } = await order.open();
    const [item] = await order.items();
    const lines = [{ itemId: item!.id, qty: 2 }];
    for (const role of ['STAFF', 'OWNER', 'LEASING'] as const) {
      const { headers } = await seed.seedAdmin(role);
      expect((await send(headers, 'POST', `/admin/orders/${order.id}/edit/preview`, { version: rule.version, lines })).status, role).toBe(403);
      expect((await save(order, { version: rule.version, lines, expected: { total: 40_000, dueAmount: 40_000 } }, randomUUID(), headers)).status, role).toBe(403);
      if (role !== 'LEASING') expect((await order.open(headers)).edit).toBeNull();
    }
    expect((await send({}, 'POST', `/admin/orders/${order.id}/edit/preview`, { version: rule.version, lines })).status).toBe(401);
    expect((await order.items())[0]!.qty).toBe(1);
  });

  it('лизинг, цуцлагдсан, өр хаасан, олгосон захиалгыг засахгүй', async () => {
    const item = await goods({ stock: 9 });
    for (const [data, words] of [
      [{ isLeasing: true }, 'Лизингийн'], [{ payeeKind: 'LEASING' }, 'Лизингийн'], [{ status: 'CANCELLED' }, 'Цуцлагдсан'],
      [{ debtClosedAt: new Date() }, 'Өр хаасан'], [{ status: 'HANDED_OVER' }, 'олгосон'],
    ] as const) {
      const order = await place([line(item)]);
      const [row] = await order.items();
      await prisma.order.update({ where: { id: order.id }, data });
      const { edit: rule } = await order.open();
      expect(rule.blocked).toContain(words);
      const answer = await preview(order, [{ itemId: row!.id, qty: 2 }], rule.version);
      expect([answer.status, answer.message]).toEqual([409, expect.stringContaining(words)]);
    }
  });

  it('ирсэн урьдчилсан бараа, олгосон бэлэн барааг засахгүй, шинэ бараа нэмэхгүй; ирээгүйг нь засна', async () => {
    const order = await place([line(await goods(), 2), line(await goods(), 2)], 'CONFIRMED');
    const [came, waiting] = await order.items();
    await prisma.orderItem.update({ where: { id: came!.id }, data: { arrivedQty: 1 } });
    expect((await preview(order, [{ itemId: came!.id, qty: 1 }])).message).toContain('Бараа ирсэн');
    expect((await preview(order, [{ ...line(await goods({ stock: 5 })) }])).message).toContain('Бараа нь ирсэн захиалгад');
    await ok(order, [{ itemId: waiting!.id, qty: 1 }]);

    const ready = await place([line(await goods({ stock: 5 }), 2)], 'CONFIRMED');
    const [given] = await ready.items();
    await prisma.orderItem.update({ where: { id: given!.id }, data: { handedOverQty: 1 } });
    expect((await preview(ready, [{ itemId: given!.id, qty: 1 }])).message).toContain('Олгосон барааг');
    expect((await preview(ready, [{ ...line(await goods({ stock: 5 })) }])).message).toContain('олгож эхэлсэн');
  });

  it('лизингийн эзэмшлийн, байхгүй хослолын, дуусгаагүй сонголттой, үлдэгдэлгүй бараа орохгүй, юу ч өөрчлөгдөхгүй', async () => {
    const mine = await goods({ stock: 2 }), leasing = await goods({ stock: 5 }), off = await goods({ stock: 5 }), hidden = await goods();
    await prisma.productRound.update({ where: { id: leasing.id }, data: { ownerKind: 'LEASING' } });
    await prisma.productRound.update({ where: { id: hidden.id }, data: { status: 'HIDDEN' } });
    await prisma.product.update({ where: { id: off.productId }, data: { combos: [{ selections: color('Улаан'), unavailable: true }] } });
    const order = await place([line(mine)]);
    const [item] = await order.items();
    for (const [lines, words] of [
      [[line(leasing)], 'лизингийн эзэмшлийн'], [[line(off, 1, 'Улаан')], 'байхгүй'], [[line(hidden)], 'боломжгүй'],
      [[{ productId: off.id, qty: 1 }], 'Өнгө-г сонгоно'], [[{ itemId: item!.id, qty: 3 }], 'хүрэлцэхгүй'],
      [[{ itemId: item!.id, qty: 1 }], 'Өөрчилсөн зүйл алга'], [[{ itemId: 'x', qty: 1 }], 'өөрчлөгдсөн'],
    ] as [Lines, string][]) expect((await preview(order, lines)).message).toContain(words);
    expect(short(await order.items())).toEqual([['Хар', 1, 20_000]]);
    expect([await mine.stock(), await off.stock('Улаан')]).toEqual([[2, 1, 1], [5, 0, 5]]);
  });
});

describe('үнэ, нөөц', () => {
  it('хөндөөгүй мөр хуучин үнээрээ, сольсон ба нэмсэн нь одоогийнхоор; урьдчилж харахад юу ч бичигдэхгүй', async () => {
    const a = await goods({ stock: 5 }), b = await goods({ stock: 5 }), c = await goods({ stock: 5, price: 7_000 });
    const order = await place([line(a), line(b)]);
    await a.price(26_000);
    await b.price(30_000);
    const [, second] = await order.items();
    const lines = [{ itemId: second!.id, productId: b.id, selections: color('Цагаан'), qty: 1 }, line(c, 2)];
    const seen = await preview(order, lines);
    expect(seen.data).toMatchObject({
      before: { total: 40_000, dueAmount: 40_000 }, after: { total: 64_000, dueAmount: 64_000 },
      changes: [
        { from: { name: b.name, selections: color('Хар'), qty: 1, unitPrice: 20_000 }, to: [{ selections: color('Цагаан'), qty: 1, unitPrice: 30_000 }] },
        { from: null, to: [{ name: c.name, qty: 2, unitPrice: 7_000 }] },
      ],
    });
    expect(short(await order.items())).toEqual([['Хар', 1, 20_000], ['Хар', 1, 20_000]]);
    expect([await b.stock(), await c.stock()]).toEqual([[5, 1, 4], [5, 0, 5]]);
    expect(await order.logs()).toHaveLength(0);

    await ok(order, lines);
    expect(short(await order.items())).toEqual([['Хар', 1, 20_000], ['Цагаан', 1, 30_000], ['Хар', 2, 7_000]]);
    expect(await order.row()).toMatchObject({ subtotal: 64_000, dueAmount: 64_000, status: 'NEW' });
    expect([await a.stock(), await b.stock(), await b.stock('Цагаан'), await c.stock()]).toEqual([[5, 1, 4], [5, 0, 5], [5, 1, 4], [5, 2, 3]]);
  });

  it('тоо багасахад хуучин үнэ үлдэнэ; нэмэхэд нэмсэн нь л одоогийн үнээр, үнэ ижил бол нэг мөрөнд', async () => {
    const a = await goods({ stock: 9 });
    const order = await place([line(a, 3)]);
    const [item] = await order.items();
    await ok(order, [{ itemId: item!.id, qty: 4 }]);
    expect(short(await order.items())).toEqual([['Хар', 4, 20_000]]);
    await a.price(25_000);
    await ok(order, [{ itemId: item!.id, qty: 2 }]);
    expect(short(await order.items())).toEqual([['Хар', 2, 20_000]]);
    await ok(order, [{ itemId: item!.id, qty: 5 }]);
    expect(short(await order.items())).toEqual([['Хар', 2, 20_000], ['Хар', 3, 25_000]]);
    expect([await a.stock(), (await order.row()).subtotal]).toEqual([[9, 5, 4], 115_000]);
  });

  it('хоёр мөрийн сонголтыг хооронд нь сольж болно: сүүлийн ширхэг байсан ч', async () => {
    const a = await goods({ stock: 1 });
    const order = await place([line(a, 1, 'Хар'), line(a, 1, 'Цагаан')]);
    const [one, two] = await order.items();
    await ok(order, [{ itemId: one!.id, selections: color('Цагаан'), qty: 1 }, { itemId: two!.id, selections: color('Хар'), qty: 1 }]);
    expect(short(await order.items())).toEqual([['Цагаан', 1, 20_000], ['Хар', 1, 20_000]]);
    expect([await a.stock('Хар'), await a.stock('Цагаан')]).toEqual([[1, 1, 0], [1, 1, 0]]);
  });

  it('төлсөн бэлэн бараа: агуулахын тоо солигдож, ирсэн төлөв, авах арга хэвээр; карго шинэ барааныхаар', async () => {
    const a = await goods({ stock: 5, cargoFee: 1_000 }), b = await goods({ stock: 5, cargoFee: 4_000 });
    const order = await place([line(a, 2)]);
    const { syncOrderCargoFee } = await import('../src/services/cargoFee.js');
    await syncOrderCargoFee(prisma, order.id);
    await order.pay();
    expect(await order.row()).toMatchObject({ status: 'ARRIVED', paidAmount: 42_000, dueAmount: 0, cargoFee: 2_000 });
    expect(await a.stock()).toEqual([3, 0, 3]);
    const [item] = await order.items();
    await prisma.orderItem.update({ where: { id: item!.id }, data: { fulfilment: 'PICKUP' } });
    await ok(order, [{ itemId: item!.id, productId: b.id, selections: color('Улаан'), qty: 1 }]);
    expect((await order.items())[0]).toMatchObject({ roundId: b.id, productId: b.productId, nameSnapshot: b.name, color: 'Улаан', stockHold: 'CONSUMED', arrivedQty: 1, fulfilment: 'PICKUP' });
    expect([await a.stock(), await b.stock('Улаан')]).toEqual([[5, 0, 5], [4, 0, 4]]);
    // Багассан: илүү мөнгө нь харагдана, төлбөрийн бичлэг хэвээр.
    expect(await order.row()).toMatchObject({ status: 'ARRIVED', subtotal: 20_000, cargoFee: 4_000, paidAmount: 42_000, refundedAmount: 0, dueAmount: -18_000 });
    expect((await order.row()).payments.map((row) => [row.kind, row.amount])).toEqual([['PAYMENT', 42_000]]);
    const back = await send({ ...adminHeaders, 'Idempotency-Key': randomUUID() }, 'POST', `/admin/orders/${order.id}/payments/refunds`, { amount: 18_000, method: 'BANK_TRANSFER' });
    expect([back.status, (await order.row()).dueAmount]).toEqual([201, 0]);
  });

  it('хугацаа нь дуусаж сулларсан нөөцийг хоёр дахин суллахгүй', async () => {
    const a = await goods({ stock: 5 });
    const order = await place([line(a, 3)]);
    const [item] = await order.items();
    const { releaseItemReadyStock } = await import('../src/services/stockHold.js');
    await prisma.$transaction(async (tx) => releaseItemReadyStock(tx, await tx.orderItem.findUniqueOrThrow({ where: { id: item!.id }, include: { round: { include: { skuStocks: true } } } })));
    await ok(order, [{ itemId: item!.id, qty: 2 }]);
    expect(await a.stock()).toEqual([5, 0, 5]);
    await ok(order, [{ itemId: item!.id, selections: color('Цагаан'), qty: 2 }]);
    expect([await a.stock(), await a.stock('Цагаан')]).toEqual([[5, 0, 5], [5, 2, 3]]);
  });
});

describe('төлөв, багц, хүргэлт', () => {
  const batch = (name: string) => prisma.batch.create({ data: { name: `${name} ${randomUUID().slice(0, 6)}`, etaFrom: new Date(Date.now() + 5 * DAY), etaTo: new Date(Date.now() + 9 * DAY) } });
  const counts = async (id: string) => {
    const { data } = await send(adminHeaders, 'GET', `/admin/batches/${id}`);
    return [data.orders.length, data.products.map((row: { orderedQty: number }) => row.orderedQty), data.progress];
  };

  it('өөр багцын бараагаар солиход хоёр багцын тоо, захиалгын багц, ирэх өдөр дагана', async () => {
    const [one, two] = await Promise.all([batch('А'), batch('Б')]);
    const a = await goods({ batchId: one!.id, closed: true }), b = await goods({ batchId: two!.id, closed: true });
    const order = await place([line(a, 3)]);
    await order.pay();
    expect(await order.row()).toMatchObject({ batchId: one!.id, status: 'IN_TRANSIT' });
    expect([await counts(one!.id), await counts(two!.id)]).toEqual([[1, [3], 'in_transit'], [0, [0], 'in_transit']]);
    const [item] = await order.items();
    await ok(order, [{ itemId: item!.id, productId: b.id, selections: color('Хар'), qty: 2 }]);
    expect(await order.row()).toMatchObject({ batchId: two!.id, status: 'IN_TRANSIT' });
    expect((await order.items())[0]).toMatchObject({ arriveFrom: two!.etaFrom, arriveTo: two!.etaTo, arrivedQty: 0, stockHold: 'NONE' });
    expect([await counts(one!.id), await counts(two!.id)]).toEqual([[0, [0], 'in_transit'], [1, [2], 'in_transit']]);
  });

  it('багцтай захиалгад бэлэн бараа нэмэхэд багц нь «холбоос дутуу» болохгүй, бэлэн нь ирсэн болно', async () => {
    const one = await batch('В');
    const a = await goods({ batchId: one.id, closed: true }), ready = await goods({ stock: 4 });
    const order = await place([line(a, 2)]);
    await order.pay();
    await ok(order, [line(ready)]);
    expect(await order.row()).toMatchObject({ batchId: one.id, status: 'ARRIVED', dueAmount: 20_000 });
    expect((await order.items()).map((item) => [item.arrivedQty, item.stockHold])).toEqual([[0, 'NONE'], [1, 'CONSUMED']]);
    // Зөрүү төлөгдөх хүртэл багцын идэвхтэй жагсаалтад орохгүй нь өмнөх дүрэм; тоо, явц нь зөв.
    expect((await counts(one.id)).slice(1)).toEqual([[2], 'in_transit']);
    await order.pay();
    expect(await counts(one.id)).toEqual([1, [2], 'in_transit']);
    expect(await order.row()).toMatchObject({ dueAmount: 0, paidAmount: 60_000 });
  });

  it('бэлэн барааг ирээгүй бараагаар солиход «Ирсэн» хэвээр үлдэхгүй, эргээд бэлнээр солиход дахин ирнэ', async () => {
    const ready = await goods({ stock: 4 }), later = await goods();
    const order = await place([line(ready)]);
    await order.pay();
    const [item] = await order.items();
    await ok(order, [{ itemId: item!.id, productId: later.id, selections: color('Хар'), qty: 1 }]);
    expect(await order.row()).toMatchObject({ status: 'CONFIRMED', arrivedAt: null, inTransitAt: null, batchId: null });
    expect((await order.items())[0]).toMatchObject({ arrivedAt: null, arrivedQty: 0, fulfilment: null, stockHold: 'NONE' });
    expect(await ready.stock()).toEqual([4, 0, 4]);
    await ok(order, [{ itemId: item!.id, productId: ready.id, selections: color('Цагаан'), qty: 1 }]);
    expect(await order.row()).toMatchObject({ status: 'ARRIVED' });
    expect((await order.items())[0]).toMatchObject({ arrivedQty: 1, stockHold: 'CONSUMED' });
  });

  it('хүргэлттэй захиалга: хүргэлтийн хуудсанд шинэ бараа гарна, ирээгүй бараагаар солихгүй', async () => {
    const ready = await goods({ stock: 4 }), other = await goods({ stock: 4 });
    const order = await place([line(ready)]);
    await order.pay();
    const [item] = await order.items();
    const chosen = await send(order.buyer, 'POST', `/orders/${order.code}/fulfilment`, { type: 'DELIVERY', district: 'Сүхбаатар', khoroo: '1', address: 'Туршилтын хаяг', itemIds: [item!.id] });
    expect(chosen.message).toBe('');
    await ok(order, [{ itemId: item!.id, productId: other.id, selections: color('Улаан'), qty: 1 }]);
    const day = (await order.row()).delivery!.scheduledDay;
    const list = await send(adminHeaders, 'GET', `/admin/deliveries?day=${new Date(day.getTime() + 8 * 3_600_000).toISOString().slice(0, 10)}&pageSize=500`);
    expect(list.data.find((row: { order: { id: string } }) => row.order.id === order.id).order.items).toMatchObject([{ name: other.name, qty: 1, color: 'Улаан' }]);
    expect((await preview(order, [{ itemId: item!.id, productId: (await goods()).id, selections: color('Хар'), qty: 1 }])).message).toContain('хүргэлтээр явах');
  });

  it('агуулахын хураамж: сольсон бараанд үнэгүй хоног шинээр эхэлнэ, өмнөх хураамж алга болохгүй', async () => {
    const ready = await goods({ stock: 9 });
    const order = await place([line(ready)]);
    await order.pay();
    const [item] = await order.items();
    await prisma.orderItem.update({ where: { id: item!.id }, data: { arrivedAt: new Date(Date.now() - 9 * DAY) } });
    const before = await order.open();
    expect(before.storageFee).toBeGreaterThan(0);
    await ok(order, [{ itemId: item!.id, qty: 3 }]);
    // Нэмсэн ширхэгт өнгөрсөн хоногийн хураамж бодохгүй.
    expect((await order.open()).storageFee).toBe(before.storageFee);
    expect(short(await order.items())).toEqual([['Хар', 1, 20_000], ['Хар', 2, 20_000]]);
  });
});

describe('төлбөр', () => {
  it('нэмэгдсэн зөрүү үлдэгдэл болж QPay-ээр төлөгдөнө, бараа дахин хасагдахгүй', async () => {
    const a = await goods({ stock: 9 });
    const order = await place([line(a)]);
    await order.pay();
    const [item] = await order.items();
    await ok(order, [{ itemId: item!.id, qty: 3 }]);
    expect(await order.row()).toMatchObject({ dueAmount: 40_000, paidAmount: 20_000, status: 'ARRIVED' });
    const { data } = await order.qr();
    expect(data.amount).toBe(40_000);
    bank.pay(data.invoiceId);
    await order.verify();
    expect(await order.row()).toMatchObject({ dueAmount: 0, paidAmount: 60_000 });
    expect(await a.stock()).toEqual([6, 0, 6]);
  });

  it('хуучин дүнтэй нээлттэй QR хаагдана, дүн өөрчлөгдөөгүй бол хэвээр', async () => {
    const a = await goods({ stock: 9 });
    const order = await place([line(a)]);
    const first = (await order.qr()).data.invoiceId;
    const [item] = await order.items();
    await ok(order, [{ itemId: item!.id, selections: color('Цагаан'), qty: 1 }]);
    expect(bank.status(first)).toBe('OPEN');
    await ok(order, [{ itemId: item!.id, qty: 2 }]);
    expect(bank.status(first)).toBe('CANCELLED');
    expect(await order.row()).toMatchObject({ qpayInvoiceId: null, dueAmount: 40_000 });
    expect((await order.qr()).data.amount).toBe(40_000);
  });

  it('QPay ажиллахгүй бол дүн өөрчлөх засвар хадгалагдахгүй', async () => {
    const order = await place([line(await goods({ stock: 9 }))]);
    await order.qr();
    const [item] = await order.items();
    bank.state.mode = 'down';
    const done = await edit(order, [{ itemId: item!.id, qty: 2 }]);
    expect([done.status, done.code]).toEqual([409, 'QPAY_OLD_INVOICE_OPEN']);
    expect((await order.items())[0]!.qty).toBe(1);
  });

  it('болохгүй засвараас болж хэрэглэгчийн QR хаагдахгүй', async () => {
    const order = await place([line(await goods({ stock: 2 }))]);
    const { invoiceId } = (await order.qr()).data;
    const [item] = await order.items();
    const { edit: rule } = await order.open();
    expect((await save(order, { version: rule.version, lines: [{ itemId: item!.id, qty: 9 }], expected: { total: 1, dueAmount: 1 } })).status).toBe(409);
    expect((await save(order, { version: rule.version, lines: [{ itemId: item!.id, qty: 2 }], expected: { total: 1, dueAmount: 1 } })).code).toBe('ORDER_CHANGED');
    expect(bank.status(invoiceId)).toBe('OPEN');
  });

  it('QR хааж байх яг тэр мөчид төлбөр орвол мөнгө бүртгэгдэж, засвар хадгалагдахгүй', async () => {
    const a = await goods({ stock: 9 });
    const order = await place([line(a)]);
    const { invoiceId } = (await order.qr()).data;
    const [item] = await order.items();
    bank.hooks.beforeCancel = (id) => { if (id === invoiceId) bank.pay(id); };
    const done = await edit(order, [{ itemId: item!.id, qty: 3 }]);
    expect([done.status, done.code, done.message]).toEqual([409, 'ORDER_CHANGED', expect.stringContaining('төлбөр орж, бүртгэгдлээ')]);
    expect(await order.row()).toMatchObject({ paidAmount: 20_000, dueAmount: 0, items: [{ qty: 1 }] });
    expect(await a.stock()).toEqual([8, 0, 8]);
  });

  it('төлбөр, засвар зэрэг ирэхэд мөнгө хэзээ ч алга болохгүй, дүн нь таарна', async () => {
    for (let i = 0; i < 8; i += 1) {
      const a = await goods({ stock: 9 });
      const order = await place([line(a, 2)]);
      const { invoiceId } = (await order.qr()).data;
      const [item] = await order.items();
      const { edit: rule } = await order.open();
      const lines = [{ itemId: item!.id, selections: color('Цагаан'), qty: i % 2 ? 1 : 3 }];
      const total = lines[0]!.qty * 20_000;
      bank.pay(invoiceId);
      const [saved] = await Promise.all([save(order, { version: rule.version, lines, expected: { total, dueAmount: total } }), order.verify(), order.verify()]);
      const after = await order.row();
      expect(after.payments.map((row) => row.amount), `${i}`).toEqual([40_000]);
      expect([200, 409]).toContain(saved.status);
      const qty = saved.status === 200 ? lines[0]!.qty : 2;
      expect(after).toMatchObject({ paidAmount: 40_000, subtotal: qty * 20_000, dueAmount: qty * 20_000 - 40_000 });
      const [black, white] = [await a.stock('Хар'), await a.stock('Цагаан')];
      expect([black, white]).toEqual(saved.status === 200 ? [[9, 0, 9], [9 - qty, 0, 9 - qty]] : [[7, 0, 7], [9, 0, 9]]);
    }
  });

  it('QR үүсэж байх хооронд захиалга засагдвал хуучин дүнтэй QR хэрэглэгчид очихгүй', async () => {
    const order = await place([line(await goods({ stock: 9 }))]);
    const [item] = await order.items();
    let made = '';
    bank.hooks.afterCreate = async (id) => { made = id; delete bank.hooks.afterCreate; await ok(order, [{ itemId: item!.id, qty: 2 }]); };
    const answer = await order.qr();
    expect([answer.status, answer.code]).toEqual([409, 'ORDER_CHANGED']);
    expect(bank.status(made)).toBe('CANCELLED');
    expect((await order.qr()).data.amount).toBe(40_000);
  });

  it('хуучин QR хаагдсаны дараа хэрэглэгч шинэ QR гаргаж амжвал засвар хадгалагдахгүй', async () => {
    const order = await place([line(await goods({ stock: 9 }))]);
    await order.qr();
    const [item] = await order.items();
    let fresh = '';
    bank.hooks.afterCancel = async () => { delete bank.hooks.afterCancel; fresh = (await order.qr()).data.invoiceId; };
    const done = await edit(order, [{ itemId: item!.id, qty: 3 }]);
    expect([done.status, done.code]).toEqual([409, 'CANCEL_NEW_INVOICE']);
    expect([bank.status(fresh), (await order.items())[0]!.qty]).toEqual(['OPEN', 1]);
    await ok(order, [{ itemId: item!.id, qty: 3 }]);
    expect(bank.status(fresh)).toBe('CANCELLED');
  });

  it('карго өөрөө нэмэгдэхэд QR татгалзахгүй; дүн ижил ч карго нь өөр бараагаар засагдсан бол татгалзана', async () => {
    const { syncOrderCargoFee } = await import('../src/services/cargoFee.js');
    const a = await goods({ stock: 9, cargoFee: 3_000 }), b = await goods({ stock: 9, cargoFee: 8_000 });
    const order = await place([line(a)]);
    bank.hooks.afterCreate = async () => { delete bank.hooks.afterCreate; await syncOrderCargoFee(prisma, order.id); };
    expect((await order.qr()).status).toBe(201);
    const [item] = await order.items();
    bank.hooks.afterCreate = async () => { delete bank.hooks.afterCreate; await ok(order, [{ itemId: item!.id, productId: b.id, selections: color('Хар'), qty: 1 }]); };
    expect((await order.qr()).code).toBe('ORDER_CHANGED');
    expect((await order.qr()).data.amount).toBe(28_000);
  });

  it('захиалга нээгээгүй байхад карго нь бодогдоогүй байсан ч зөрүүд орохгүй', async () => {
    const a = await goods({ stock: 9, cargoFee: 3_000 });
    const order = await place([line(a)]);
    const [item] = await order.items();
    expect((await order.row()).cargoFee).toBe(0);
    expect((await preview(order, [{ itemId: item!.id, qty: 2 }])).data).toMatchObject({ before: { total: 23_000 }, after: { total: 46_000, cargoFee: 6_000 } });
  });

  it('хэсэгчлэн төлсөн захиалга хугацаа дуусахад ч, гаргалт хаагдахад ч цуцлагдахгүй', async () => {
    const a = await goods();
    const order = await place([line(a, 3)]);
    const { data } = await order.qr();
    Object.assign(bank.invoices.get(data.invoiceId)!, { amount: 30_000 });
    bank.pay(data.invoiceId);
    await order.verify();
    expect(await order.row()).toMatchObject({ status: 'NEW', paidAmount: 30_000, dueAmount: 30_000 });
    const [item] = await order.items();
    await ok(order, [{ itemId: item!.id, qty: 2 }]);
    await prisma.order.update({ where: { id: order.id }, data: { createdAt: new Date(Date.now() - 60 * DAY) } });
    await cron.cancelUnpaidOrders();
    await lifecycle.cancelUnpaidOrdersForRound(a.id, 'test');
    expect(await order.row()).toMatchObject({ status: 'NEW', deletedAt: null, dueAmount: 10_000 });
    // Багасгахад орсон мөнгө хүрвэл ердийн дүрмээр баталгаажна.
    await ok(order, [{ itemId: item!.id, qty: 1 }]);
    expect(await order.row()).toMatchObject({ status: 'CONFIRMED', dueAmount: -10_000 });
  });
});

describe('зэрэг явах засвар, түүх', () => {
  it('хоёр админ зэрэг засахад нэг нь л хадгалагдаж, нөгөөд нь «өөрчлөгдсөн» гэнэ', async () => {
    const other = (await seed.seedAdmin('ADMIN')).headers;
    for (let i = 0; i < 6; i += 1) {
      const a = await goods({ stock: 9 });
      const order = await place([line(a)]);
      const [item] = await order.items();
      const { edit: rule } = await order.open();
      const body = (qty: number) => ({ version: rule.version, lines: [{ itemId: item!.id, qty }], expected: { total: qty * 20_000, dueAmount: qty * 20_000 } });
      const both = await Promise.all([save(order, body(2)), save(order, body(4), randomUUID(), other)]);
      expect(both.map((row) => row.status).sort()).toEqual([200, 409]);
      expect(both.find((row) => row.status === 409)).toMatchObject({ code: 'ORDER_CHANGED', message: expect.stringContaining('өөрчлөгдсөн байна') });
      const qty = both[0]!.status === 200 ? 2 : 4;
      expect(short(await order.items())).toEqual([['Хар', qty, 20_000]]);
      expect([await a.stock(), (await order.logs()).length]).toEqual([[9, qty, 9 - qty], 1]);
      // Хожуу хуучин дэлгэцээсээ урьдчилж харах ч боломжгүй.
      expect((await preview(order, [{ itemId: item!.id, qty: 5 }], rule.version)).code).toBe('ORDER_CHANGED');
    }
  });

  it('давхар, дахин дарахад нэг л удаа хадгална, бүгд амжилттай; өөр агуулга ижил түлхүүрээр орохгүй', async () => {
    const a = await goods({ stock: 9 }), extra = await goods({ stock: 9 });
    const order = await place([line(a)]);
    const { edit: rule } = await order.open();
    const body = { version: rule.version, lines: [line(extra, 2)], expected: { total: 60_000, dueAmount: 60_000 } };
    const key = randomUUID();
    const all = await Promise.all([1, 2, 3].map(() => save(order, body, key)));
    all.push(await save(order, body, key));
    expect(all.map((row) => [row.status, row.data?.items.length])).toEqual([[200, 2], [200, 2], [200, 2], [200, 2]]);
    expect([await extra.stock(), (await order.logs()).length]).toEqual([[9, 2, 7], 1]);
    expect((await save(order, { ...body, lines: [line(extra, 3)] }, key)).status).toBe(409);
    expect((await send(adminHeaders, 'POST', `/admin/orders/${order.id}/edit`, body)).status).toBe(409);
  });

  it('сүүлийн ширхгийг засвар, шинэ захиалга хоёр зэрэг авахгүй', async () => {
    for (let i = 0; i < 6; i += 1) {
      const a = await goods({ stock: 1 });
      const order = await place([line(await goods({ stock: 3 }))]);
      const { edit: rule } = await order.open();
      const { customer } = await seed.seedCatalog();
      const answers = await Promise.all([
        save(order, { version: rule.version, lines: [line(a)], expected: { total: 40_000, dueAmount: 40_000 } }),
        send(adminHeaders, 'POST', '/admin/orders', { customerId: customer.id, items: [line(a)] }),
      ]);
      expect(answers.filter((row) => row.status < 300)).toHaveLength(1);
      expect(answers.find((row) => row.status >= 300)?.status).toBe(409);
      expect(await a.stock()).toEqual([1, 1, 0]);
    }
  });

  it('багцын ирэлт, засвар зэрэг явахад ирсэн тоо захиалсан тооноос хэтрэхгүй', async () => {
    const { registerBatchArrivals } = await import('../src/services/batchArrival.js');
    for (let i = 0; i < 6; i += 1) {
      const load = await prisma.batch.create({ data: { name: `Ирэлт ${randomUUID().slice(0, 6)}` } });
      const a = await goods({ batchId: load.id, closed: true });
      const order = await place([line(a, 3)]);
      await order.pay();
      const [item] = await order.items();
      const { edit: rule } = await order.open();
      const [saved] = await Promise.all([
        save(order, { version: rule.version, lines: [{ itemId: item!.id, qty: 1 }], expected: { total: 20_000, dueAmount: -40_000 } }),
        registerBatchArrivals(load.id, [{ roundId: a.id, selections: color('Хар'), arrivedQty: 3 }], 'test'),
      ]);
      const after = await order.row();
      expect(after.items[0], `${i}: ${saved.status}`).toMatchObject(saved.status === 200 ? { qty: 1, arrivedQty: 1 } : { qty: 3, arrivedQty: 3 });
      expect(after.status).toBe('ARRIVED');
    }
  });

  it('хэрэглэгч хүргэлт сонгох, админ ирээгүй бараагаар солих зэрэг явахад ирээгүй бараа хүргэлтэд орохгүй', async () => {
    for (let i = 0; i < 8; i += 1) {
      const order = await place([line(await goods({ stock: 4 }))]);
      await order.pay();
      const [item] = await order.items();
      const later = await goods();
      const { edit: rule } = await order.open();
      const wait = () => new Promise((resolve) => setTimeout(resolve, i * 4));
      const [saved, chosen] = await Promise.all([
        save(order, { version: rule.version, lines: [{ itemId: item!.id, productId: later.id, selections: color('Хар'), qty: 1 }], expected: { total: 20_000, dueAmount: 0 } }),
        wait().then(() => send(order.buyer, 'POST', `/orders/${order.code}/fulfilment`, { type: 'DELIVERY', district: 'Сүхбаатар', khoroo: '1', address: 'Туршилтын хаяг', itemIds: [item!.id] })),
      ]);
      expect([saved.status, chosen.status].filter((status) => status < 300), `${i}: ${saved.status} ${saved.message} / ${chosen.status} ${chosen.message}`).toHaveLength(1);
      expect([saved.status, chosen.status].filter((status) => status === 409)).toHaveLength(1);
      const after = await order.row();
      if (saved.status === 200) expect(after).toMatchObject({ status: 'CONFIRMED', fulfilment: null, delivery: null, items: [{ fulfilment: null, arrivedQty: 0 }] });
      else expect(after).toMatchObject({ status: 'ARRIVED', fulfilment: 'DELIVERY', items: [{ fulfilment: 'DELIVERY', arrivedQty: 1 }] });
    }
  });

  it('үнэ урьдчилж харсны дараа солигдвол шинэ дүнг нь дахин харуулна', async () => {
    const a = await goods({ stock: 9 });
    const order = await place([line(a)]);
    const version = (await order.open()).edit.version;
    const lines = [line(a, 1, 'Улаан')];
    const seen = (await preview(order, lines, version)).data.after;
    await a.price(99_000);
    const late = await save(order, { version, lines, expected: { total: seen.total, dueAmount: seen.dueAmount } });
    expect([late.status, late.code, late.message]).toEqual([409, 'ORDER_CHANGED', expect.stringContaining('үнэ')]);
    expect(await order.items()).toHaveLength(1);
  });

  it('түүхэнд хэн, юуг юу болгосон, дүн, шалтгаан үлдэнэ; SMS явахгүй', async () => {
    const a = await goods({ stock: 9 }), b = await goods({ stock: 9, price: 35_000 });
    const order = await place([line(a, 2)]);
    const [item] = await order.items();
    const sms = await prisma.smsDispatch.count();
    const done = await ok(order, [{ itemId: item!.id, productId: b.id, selections: color('Цагаан'), qty: 1 }], { reason: 'Хэрэглэгч утсаар хүссэн' });
    expect(done.data.edits).toEqual([{
      id: expect.any(String), at: expect.any(String), by: adminName, reason: 'Хэрэглэгч утсаар хүссэн', totalFrom: 40_000, totalTo: 35_000, dueTo: 35_000,
      changes: [{ from: { name: a.name, selections: color('Хар'), qty: 2, unitPrice: 20_000 }, to: [{ name: b.name, selections: color('Цагаан'), qty: 1, unitPrice: 35_000 }] }],
    }]);
    // Засах эрхгүй ажилтан ч түүхийг нь харна.
    expect((await order.open((await seed.seedAdmin('STAFF')).headers)).edits).toHaveLength(1);
    expect(await prisma.smsDispatch.count()).toBe(sms);
  });

  it('тайлан: ашиг, тойргийн захиалсан тоо шинэ бараагаар', async () => {
    const a = await goods({ stock: 9 }), b = await goods({ stock: 9, price: 35_000 });
    await b.price(35_000, 15_000);
    const order = await place([line(a, 2)]);
    const { roundStats } = await import('../src/services/roundStats.js');
    expect(await roundStats([a.id])).toEqual(new Map([[a.id, { qty: 0, customerCount: 0, unpaidQty: 2 }]]));
    await order.pay();
    const [item] = await order.items();
    await ok(order, [{ itemId: item!.id, productId: b.id, selections: color('Хар'), qty: 1 }]);
    expect((await order.open()).profit).toBe(20_000);
    const stats = await roundStats([a.id, b.id]);
    expect([stats.get(a.id)?.qty ?? 0, stats.get(b.id)?.qty]).toEqual([0, 1]);
  });
});
