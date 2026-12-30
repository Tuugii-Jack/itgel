import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { startFakeQpay } from './helpers/fakeQpay.js';

/** «Бараа солих»: эрх, шалтгаан, үнэ, үлдэгдэл, багцын тоо, хүргэлт, түүх, зэрэгцээ. QPay нь хуурамч. */
let bank: Awaited<ReturnType<typeof startFakeQpay>>;
let app: { url: string; close: () => Promise<void> };
let prisma: typeof import('../src/prisma.js').prisma;
let seed: typeof import('./helpers/seedAdmin.js');
let jwt: typeof import('../src/lib/jwt.js');
let arrival: typeof import('../src/services/batchArrival.js');
let lists: typeof import('../src/modules/batches/list.js');
let skuKeyOf: typeof import('../src/lib/skuStock.js').skuKeyOf;
let randomIp: typeof import('./helpers/httpApp.js').randomIp;
type Headers = Record<string, string>;
const who = {} as Record<'ADMIN' | 'ADMIN2' | 'STAFF' | 'OWNER' | 'LEASING', { headers: Headers; name: string }>;
const DAY = 86_400_000;

beforeAll(async () => {
  bank = await startFakeQpay();
  bank.stubEnv();
  ({ prisma } = await import('../src/prisma.js'));
  seed = await import('./helpers/seedAdmin.js');
  jwt = await import('../src/lib/jwt.js');
  arrival = await import('../src/services/batchArrival.js');
  lists = await import('../src/modules/batches/list.js');
  ({ skuKeyOf } = await import('../src/lib/skuStock.js'));
  const http = await import('./helpers/httpApp.js');
  randomIp = http.randomIp;
  app = await http.startApp();
  for (const [key, role] of [['ADMIN', 'ADMIN'], ['ADMIN2', 'ADMIN'], ['STAFF', 'STAFF'], ['OWNER', 'OWNER'], ['LEASING', 'LEASING']] as const) {
    const { headers, admin } = await seed.seedAdmin(role);
    who[key] = { headers, name: admin.name };
  }
});
afterAll(async () => { await app?.close(); await bank?.close(); vi.unstubAllEnvs(); });
afterEach(() => { bank.reset(); vi.restoreAllMocks(); });

const send = async (headers: Headers, method: string, path: string, body?: unknown) => {
  const response = await fetch(`${app.url}/api${path}`, { method, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': randomIp(), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await response.text(), json = JSON.parse(text) as { data: any; error?: { message: string; details?: any } };
  return { status: response.status, data: json.data, message: json.error?.message ?? '', code: json.error?.details?.code as string | undefined, details: json.error?.details, text };
};

const color = (value: string) => ({ Өнгө: value });
const COLORS = ['Улаан', 'Цэнхэр', 'Хар'];
type Goods = Awaited<ReturnType<typeof goods>>;
/** Гурван өнгөтэй бараа, урьдчилсан гаргалт замд яваа багцтай. `ready` — бэлэн гаргалтын өнгө бүрийн үлдэгдэл. */
async function goods({ ready, price = 20_000, cargo = 0, stage = 'IN_TRANSIT' as const, linked = true }: { ready?: number; price?: number; cargo?: number; stage?: 'IN_TRANSIT' | 'AT_WAREHOUSE' | 'DONE'; linked?: boolean } = {}) {
  const { category, t } = await seed.seedCatalog(), name = `Сандал ${t}`;
  const product = await prisma.product.create({ data: { name, categoryId: category.id, variants: { create: COLORS.map((value, sortOrder) => ({ kind: 'Өнгө', value, sortOrder })) } } });
  const batch = linked ? await prisma.batch.create({ data: { name: `Багц ${t}`, stage } }) : null;
  const base = { productId: product.id, costPrice: 10_000, sellPrice: price, cargoFee: cargo };
  const round = await prisma.productRound.create({ data: { ...base, roundNo: 1, status: 'CLOSED', closeAt: new Date(Date.now() - DAY), batchId: batch?.id ?? null } });
  const shelf = ready === undefined ? null : await prisma.productRound.create({ data: { ...base, roundNo: 2, status: 'ACTIVE', closeAt: null, stock: ready * 3, available: ready * 3, skuStocks: { create: COLORS.map((value) => ({ skuKey: skuKeyOf(color(value)), selections: color(value), stock: ready, available: ready })) } } });
  return {
    name, productId: product.id, roundId: round.id, shelfId: shelf?.id ?? '', batchId: batch?.id ?? '',
    /** Өнгө бүрийн үнэ, карго. */
    priced: async (value: string, sellPrice: number, cargoFee = cargo) => {
      for (const roundId of [round.id, shelf?.id].filter(Boolean) as string[]) {
        await prisma.roundOptionPrice.create({ data: { roundId, skuKey: skuKeyOf(color(value)), selections: color(value), sellPrice, costPrice: 10_000 } });
        await prisma.roundCargoFee.create({ data: { roundId, skuKey: skuKeyOf(color(value)), selections: color(value), cargoFee } });
      }
    },
    /** Бэлэн үлдэгдэл: [агуулахад, авч болох]. Гаргалтын нийлбэр өнгөнүүдийнхтэй тэнцэнэ. */
    shelf: async (value: string) => {
      const row = await prisma.productRound.findUniqueOrThrow({ where: { id: shelf!.id }, include: { skuStocks: true } });
      for (const key of ['stock', 'reserved', 'available'] as const) expect(row[key]).toBe(row.skuStocks.reduce((sum, sku) => sum + sku[key], 0));
      const sku = row.skuStocks.find((one) => one.skuKey === skuKeyOf(color(value)))!;
      return [sku.stock, sku.available];
    },
    /** Багцын хуудас: өнгө бүрийн «захиалсан/ирсэн», бас жагсаалтын нийт тоо. */
    counts: async () => {
      const rows = (await arrival.summarizeRoundArrivals(prisma, [round.id])).get(round.id)!;
      return Object.fromEntries(rows.map((row) => [row.selections.Өнгө, `${row.orderedQty}/${row.arrivedQty}`]));
    },
    total: async () => { const row = (await lists.qtyByBatchIds([batch!.id])).get(batch!.id); return [row?.linkedQty ?? 0, row?.arrivedQty ?? 0, row?.unlinkedQty ?? 0]; },
  };
}

type Line = { value?: string; qty?: number; arrived?: number; fulfilment?: 'PICKUP' | 'DELIVERY' | null; shelf?: boolean };
let clock = Date.now() - 20 * DAY;
/** Төлсөн захиалга. */
async function order(item: Goods, line: Line = {}, extra: Record<string, unknown> = {}) {
  const { customer, t } = await seed.seedCatalog(), { value = 'Улаан', qty = 1, arrived = 0, fulfilment = null, shelf = false } = line;
  const round = await prisma.productRound.findUniqueOrThrow({ where: { id: shelf ? item.shelfId : item.roundId } }), here = shelf ? qty : arrived;
  const total = qty * 20_000;
  if (shelf) {
    await prisma.productRound.update({ where: { id: round.id }, data: { stock: { decrement: qty }, available: { decrement: qty } } });
    await prisma.roundSkuStock.updateMany({ where: { roundId: round.id, skuKey: skuKeyOf(color(value)) }, data: { stock: { decrement: qty }, available: { decrement: qty } } });
  }
  const made = await prisma.order.create({ data: {
    code: `SW-${t.toUpperCase()}`, customerId: customer.id, status: here > 0 ? 'ARRIVED' : 'IN_TRANSIT', batchId: shelf ? null : item.batchId || null, createdAt: new Date((clock += 60_000)), arrivedAt: here > 0 ? new Date() : null,
    subtotal: total, paidAmount: total, shopPaidAmount: total, fulfilment,
    payments: { create: { kind: 'PAYMENT', amount: total, method: 'QPAY', payeeKind: 'SHOP', actor: 'test', createdAt: new Date(Date.now() - 5 * DAY) } },
    items: { create: { roundId: round.id, productId: item.productId, nameSnapshot: item.name, selections: color(value), color: value, qty, unitPrice: 20_000, costPriceSnapshot: 10_000, arrivedQty: here, arrivedAt: here >= qty ? new Date() : null, fulfilment, stockHold: shelf ? 'CONSUMED' : 'NONE' } },
    ...extra,
  }, include: { items: true } });
  const buyer: Headers = { Authorization: `Bearer ${jwt.signCustomerToken({ sub: customer.id, email: null, phone: customer.phone, tv: customer.tokenVersion })}` };
  const row = () => prisma.order.findUniqueOrThrow({ where: { id: made.id }, include: { items: { where: { cancelledAt: null }, orderBy: { id: 'asc' } }, delivery: true, payments: true } });
  return {
    id: made.id, code: made.code, itemId: made.items[0]!.id, buyer, customer, row,
    open: async (headers = who.ADMIN.headers) => (await send(headers, 'GET', `/admin/orders/${made.id}`)).data,
    /** [өнгө, тоо, ирсэн, нэгж үнэ] */
    lines: async () => (await row()).items.map((one) => [(one.selections as any).Өнгө, one.qty, one.arrivedQty, one.unitPrice]),
    choose: () => send(buyer, 'POST', `/orders/${made.code}/fulfilment`, { type: 'DELIVERY', payMethod: 'QPAY', district: 'Баянгол', khoroo: '3', address: 'Байр 1, 20 тоот', itemIds: [made.items[0]!.id] }),
    qr: async () => { const reply = await send(buyer, 'POST', `/orders/${made.code}/qpay/invoice`); expect(reply.message).toBe(''); return reply.data.invoiceId as string; },
  };
}
type Placed = Awaited<ReturnType<typeof order>>;
type Swap = { itemId?: string; roundId?: string; to?: string; qty?: number; reason?: string; arrival?: string; price?: string; old?: string };
const bodyOf = (one: Placed, { to = 'Цэнхэр', itemId = one.itemId, qty = 1, reason = 'WRONG', arrival: when = 'HERE', ...rest }: Swap) => ({ itemId, qty, reason, arrival: when, selections: color(to), ...rest });
const preview = async (one: Placed, swap: Swap, by = who.ADMIN, version?: string) => send(by.headers, 'POST', `/admin/orders/${one.id}/swap/preview`, { version: version ?? (await one.open()).edit.version, swap: bodyOf(one, swap) });
const save = (one: Placed, body: unknown, key: string = randomUUID(), by = who.ADMIN) => send({ ...by.headers, 'Idempotency-Key': key }, 'POST', `/admin/orders/${one.id}/swap`, body);
/** Дэлгэцтэй адил: нээнэ → харна → хадгална. */
async function ready(one: Placed, swap: Swap, note?: string) {
  const version = (await one.open()).edit.version as string, seen = await preview(one, swap, who.ADMIN, version);
  expect(seen.message).toBe('');
  return { seen: seen.data, body: { version, swap: bodyOf(one, swap), note, expected: { total: seen.data.after.total, dueAmount: seen.data.after.dueAmount, waiting: seen.data.swap.waiting.length } } };
}
const ok = async (one: Placed, swap: Swap, note?: string) => {
  const { seen, body } = await ready(one, swap, note), done = await save(one, body);
  expect([done.status, done.message]).toEqual([200, '']);
  return { seen, data: done.data };
};

describe('эрх, хориг', () => {
  it('зөвхөн ADMIN солино; OWNER, STAFF түүхийг харна, товчгүй; хэрэглэгч, зочин, LEASING орохгүй', async () => {
    const one = await order(await goods(), { arrived: 1 }), { body } = await ready(one, {});
    for (const role of ['STAFF', 'OWNER', 'LEASING'] as const) {
      expect((await preview(one, {}, who[role], body.version)).status, role).toBe(403);
      expect((await save(one, body, randomUUID(), who[role])).status, role).toBe(403);
      expect((await send(who[role].headers, 'GET', `/admin/orders/${one.id}/swap/${one.itemId}`)).status, role).toBe(403);
      for (const path of ['/candidates', '/preview', '']) expect((await send({ ...who[role].headers, 'Idempotency-Key': randomUUID() }, 'POST', `/admin/batches/x/wrong-colour${path}`, { roundId: 'x', selections: color('Улаан'), to: color('Хар'), picks: [{ orderId: 'x', itemId: 'x', version: 'x', qty: 1, expected: { total: 0, dueAmount: 0, waiting: 0 } }] })).status, `${role} ${path}`).toBe(403);
    }
    for (const headers of [one.buyer, {}]) expect((await save(one, body, randomUUID(), { headers, name: '' })).status).toBe(401);
    expect(await one.lines()).toEqual([['Улаан', 1, 1, 20_000]]);
    await ok(one, {}, 'Ачаанд цэнхэр ирсэн');
    for (const role of ['STAFF', 'OWNER'] as const) {
      const seen = await one.open(who[role].headers);
      expect(seen.edit).toBeNull();
      expect(seen.edits[0]).toMatchObject({ by: who.ADMIN.name, reason: 'Ачаанд цэнхэр ирсэн', swap: { reason: 'WRONG', arrival: 'HERE', oldArrived: 1, old: null, price: null } });
    }
  });

  it('олгосон, жолоочид өгсөн, цуцалсан, лизингийн, баталгаажаагүй захиалгын барааг солихгүй, шалтгааныг хэлнэ', async () => {
    const item = await goods(), blocked = async (one: Placed, words: string) => {
      const { edit } = await one.open();
      expect(edit.swaps[one.itemId]).toContain(words);
      const answer = await preview(one, {}, who.ADMIN, edit.version);
      expect([answer.status, answer.message]).toEqual([409, expect.stringContaining(words)]);
    };
    const given = await order(item, { qty: 2, arrived: 2 });
    await prisma.orderItem.update({ where: { id: given.itemId }, data: { handedOverQty: 1 } });
    await blocked(given, 'Олгосон');
    const out = await order(item, { arrived: 1, fulfilment: 'DELIVERY' });
    await prisma.delivery.create({ data: { orderId: out.id, district: 'Баянгол', scheduledDay: new Date(), trips: { create: { orderId: out.id, batchId: randomUUID(), courierName: 'Болд', district: 'Баянгол', chosenAt: new Date(), items: { create: { orderItemId: out.itemId, qty: 1, chosenAt: new Date() } } } } } });
    await blocked(out, 'Жолоочид өгсөн');
    const cancelled = await order(item);
    await prisma.orderItem.update({ where: { id: cancelled.itemId }, data: { cancelledAt: new Date() } });
    expect((await cancelled.open()).edit.swaps[cancelled.itemId]).toContain('Цуцлагдсан');
    await blocked(await order(item, {}, { isLeasing: true }), 'Лизингийн');
    await blocked(await order(item, {}, { status: 'NEW' }), 'Баталгаажаагүй');
  });

  it('ижил сонголт, байхгүй сонголт, хэтэрсэн тоо, ачаанд гараагүй бараа, буруу хослол орохгүй; урьдчилж харахад юу ч өөрчлөгдөхгүй', async () => {
    const item = await goods({ ready: 2 }), one = await order(item, { qty: 2, arrived: 1 }), far = await goods({ linked: false });
    for (const [swap, words] of [
      [{ to: 'Улаан' }, 'Ижил сонголт'], [{ to: 'Ногоон' }, 'Өнгө-г сонгоно'], [{ qty: 3 }, '2 ширхэг байна'], [{ arrival: 'LATER' }, 'ирсэн байна'],
      [{ roundId: far.roundId }, 'ачаанд гараагүй'], [{ reason: 'REQUEST', arrival: 'LATER', roundId: item.shelfId }, 'дараагийн ачаагаар ирдэггүй'],
      [{ reason: 'REQUEST', qty: 2 }, 'хуучин барааг яахаа'], [{ roundId: item.shelfId, qty: 2, reason: 'REQUEST', old: 'NOTE' }, ''],
    ] as [Swap, string][]) expect((await preview(one, swap)).message).toContain(words);
    expect([await one.lines(), await item.shelf('Цэнхэр'), await item.counts()]).toEqual([[['Улаан', 2, 1, 20_000]], [2, 2], { Улаан: '2/1' }]);
    expect(await prisma.auditLog.count({ where: { action: 'ORDER_SWAP', entityId: one.id } })).toBe(0);
  });
});

describe('шалтгаан, үлдэгдэл, багцын тоо', () => {
  it('өөр өнгө ирсэн: хуучин нь хаашаа ч нэмэгдэхгүй, шинэ нь шууд авахад бэлэн; нэг ширхэг нэг л удаа тоологдоно', async () => {
    const item = await goods({ ready: 3 }), one = await order(item), other = await order(item, { value: 'Улаан' });
    expect([await item.counts(), await item.total()]).toEqual([{ Улаан: '2/0' }, [2, 0, 0]]);
    await ok(one, {});
    expect(await one.lines()).toEqual([['Цэнхэр', 1, 1, 20_000]]);
    expect([(await one.row()).status, (await send(one.buyer, 'GET', `/orders/${one.code}`)).data.canChooseFulfilment]).toEqual(['ARRIVED', true]);
    expect([await item.counts(), await item.total(), await item.shelf('Улаан'), await item.shelf('Цэнхэр')]).toEqual([{ Улаан: '1/0', Цэнхэр: '1/1' }, [2, 1, 0], [3, 3], [3, 3]]);
    // Дараа нь үлдсэнийг бүртгэхэд солигдсон ширхэг дахин нэмэгдэхгүй.
    await arrival.registerBatchArrivals(item.batchId, [{ roundId: item.roundId, selections: color('Улаан'), arrivedQty: 1 }], 'test');
    expect([await item.counts(), await item.total(), await other.lines()]).toEqual([{ Улаан: '1/1', Цэнхэр: '1/1' }, [2, 2, 0], [['Улаан', 1, 1, 20_000]]]);
    await expect(arrival.registerBatchArrivals(item.batchId, [{ roundId: item.roundId, selections: color('Цэнхэр'), arrivedQty: 2 }], 'test')).rejects.toThrow('илүү');
  });

  it('буруу ирсэн гэж бүртгэсэн байсан бол хуучны ирсэн тоо шинэ рүүгээ шилжинэ', async () => {
    const item = await goods(), one = await order(item, { arrived: 1 });
    await ok(one, {});
    expect([await item.counts(), await item.total()]).toEqual([{ Цэнхэр: '1/1' }, [1, 1, 0]]);
  });

  it('хэдэн ширхгийг нь солиход үлдсэн нь хуучнаараа тусдаа мөр; эхлээд ирээгүй нь солигдоно', async () => {
    const item = await goods(), one = await order(item, { qty: 5, arrived: 3 });
    const { seen } = await ok(one, { qty: 3 });
    expect(seen.swap.oldArrived).toBe(1);
    expect(await one.lines()).toEqual([['Улаан', 2, 2, 20_000], ['Цэнхэр', 3, 3, 20_000]]);
    expect((await one.row()).items[0]!.arrivedAt).not.toBeNull();
    expect([await item.counts(), (await one.row()).subtotal]).toEqual([{ Улаан: '2/2', Цэнхэр: '3/3' }, 100_000]);
  });

  it('хэрэглэгч хүссэн, агуулахад байгаа: бэлэн үлдэгдлээс хасна; хуучин нь бэлэн бараа болно эсвэл зөвхөн тэмдэглэгдэнэ', async () => {
    for (const [old, stock] of [['READY', [4, 4]], ['NOTE', [3, 3]]] as const) {
      const item = await goods({ ready: 3 }), one = await order(item, { arrived: 1 });
      const { data } = await ok(one, { reason: 'REQUEST', old, roundId: item.shelfId });
      expect([await item.shelf('Улаан'), await item.shelf('Цэнхэр'), await one.lines()]).toEqual([[...stock], [2, 2], [['Цэнхэр', 1, 1, 20_000]]]);
      expect(data.edits[0].swap).toMatchObject({ reason: 'REQUEST', arrival: 'HERE', old, oldArrived: 1 });
      expect([(await one.row()).batchId, await item.total()]).toEqual([null, [0, 0, 0]]);
    }
  });

  it('хэрэглэгч хүссэн, дараа ирнэ: дараагийн ачааг хүлээж, захиалсан дарааллаараа ирнэ', async () => {
    const item = await goods({ ready: 1 }), one = await order(item, { arrived: 1 }), later = await order(item, { value: 'Цэнхэр' });
    await ok(one, { reason: 'REQUEST', arrival: 'LATER', old: 'READY' });
    expect([await one.lines(), (await one.row()).status, await item.shelf('Улаан'), await item.counts()]).toEqual([[['Цэнхэр', 1, 0, 20_000]], 'IN_TRANSIT', [2, 2], { Цэнхэр: '2/0' }]);
    await arrival.registerBatchArrivals(item.batchId, [{ roundId: item.roundId, selections: color('Цэнхэр'), arrivedQty: 1 }], 'test');
    expect([await one.lines(), await later.lines(), (await one.row()).status]).toEqual([[['Цэнхэр', 1, 1, 20_000]], [['Цэнхэр', 1, 0, 20_000]], 'ARRIVED']);
  });

  it('бэлэн гаргалт, эсвэл сонголт нь байхгүй бол «Бэлэн бараа болгож зарах» болохгүй, шалтгаантай', async () => {
    const none = await order(await goods(), { arrived: 1 }), info = (one: Placed) => send(who.ADMIN.headers, 'GET', `/admin/orders/${one.id}/swap/${one.itemId}`);
    expect((await info(none)).data).toMatchObject({ qty: 1, arrivedQty: 1, blocked: null, readyBlocked: expect.stringContaining('бэлэн гаргалт байхгүй') });
    expect(await preview(none, { reason: 'REQUEST', old: 'READY' })).toMatchObject({ status: 409, code: 'NO_READY_ROUND' });
    const item = await goods({ ready: 1 }), part = await order(item, { arrived: 1 });
    expect((await info(part)).data.readyBlocked).toBeNull();
    await prisma.roundSkuStock.deleteMany({ where: { roundId: item.shelfId, skuKey: skuKeyOf(color('Улаан')) } });
    expect((await info(part)).data.readyBlocked).toContain('сонголт бүртгэгдээгүй');
    expect((await preview(part, { reason: 'REQUEST', old: 'READY' })).code).toBe('NO_READY_ROUND');
  });

  it('бэлэн барааг өөр өнгөөр: үлдэгдэл хүрэхгүй бол татгалзана; буцаахад «ирээгүй» нь тавиур дээр нэмэгдэхгүй', async () => {
    const item = await goods({ ready: 2 }), one = await order(item, { shelf: true, qty: 2 });
    expect(await item.shelf('Улаан')).toEqual([0, 0]);
    await prisma.roundSkuStock.updateMany({ where: { roundId: item.shelfId, skuKey: skuKeyOf(color('Хар')) }, data: { stock: 1, available: 1 } });
    await prisma.productRound.update({ where: { id: item.shelfId }, data: { stock: 3, available: 3 } });
    expect((await preview(one, { to: 'Хар', qty: 2 })).message).toContain('хүрэлцэхгүй');
    await ok(one, { qty: 1 });
    expect([await item.shelf('Улаан'), await item.shelf('Цэнхэр')]).toEqual([[0, 0], [1, 1]]);
    await ok(one, { qty: 1, to: 'Хар', reason: 'REQUEST', old: 'READY' });
    expect([await item.shelf('Улаан'), await item.shelf('Хар'), (await one.lines()).map((row) => row[0]).sort()]).toEqual([[1, 1], [0, 0], ['Хар', 'Цэнхэр']]);
  });

  it('буруу сольсныг мөн «Солих»-оор буцаана: тоо, үлдэгдэл, дүн анхныхаараа', async () => {
    const item = await goods({ ready: 2 }), one = await order(item, { arrived: 1 });
    await ok(one, { reason: 'REQUEST', old: 'NOTE', roundId: item.shelfId });
    await ok(one, { to: 'Улаан', roundId: item.roundId, reason: 'REQUEST', old: 'READY' });
    expect([await one.lines(), await item.shelf('Цэнхэр'), await item.counts(), (await one.row()).dueAmount, (await one.row()).batchId]).toEqual([[['Улаан', 1, 1, 20_000]], [2, 2], { Улаан: '1/1' }, 0, item.batchId]);
    expect((await one.open()).edits).toHaveLength(2);
  });

  it('агуулахад буусан багцын өөр бараагаар: захиалга тэр багцад тоологдоно', async () => {
    const from = await goods(), to = await goods({ stage: 'AT_WAREHOUSE' }), one = await order(from);
    await ok(one, { roundId: to.roundId });
    expect([(await one.row()).batchId, await from.total(), await to.total(), await to.counts(), (await one.row()).items[0]!.nameSnapshot]).toEqual([to.batchId, [0, 0, 0], [1, 1, 0], { Цэнхэр: '1/1' }, to.name]);
  });

  it('энэ өнгийг хүлээж байгаа хүмүүсийг нэр, өдөртэй нь дарааллаар нь; жагсаалт өөрчлөгдсөн бол хадгалахгүй', async () => {
    const item = await goods(), one = await order(item), first = await order(item, { value: 'Цэнхэр' }), second = await order(item, { value: 'Цэнхэр', qty: 3, arrived: 1 });
    await order(item, { value: 'Цэнхэр' }, { status: 'NEW', paidAmount: 0 });
    await order(item, { value: 'Цэнхэр', arrived: 1 });
    const { seen, body } = await ready(one, {});
    expect(seen.swap.waiting).toEqual([
      { name: first.customer.name, code: first.code, orderedAt: (await first.row()).createdAt.toISOString(), qty: 1 }, { name: second.customer.name, code: second.code, orderedAt: (await second.row()).createdAt.toISOString(), qty: 2 },
    ]);
    expect((await save(one, { ...body, expected: { ...body.expected, waiting: 0 } })).code).toBe('ORDER_CHANGED');
    await order(item, { value: 'Цэнхэр' });
    expect((await save(one, body)).message).toContain('хүлээж байгаа хүмүүс');
    expect(await one.lines()).toEqual([['Улаан', 1, 0, 20_000]]);
    await ok(one, {});
    expect(await first.lines()).toEqual([['Цэнхэр', 1, 0, 20_000]]);
  });
});

describe('үнэ, дүн', () => {
  it('үнэ зөрвөл сонголт заавал: анхны үнээр, эсвэл шинээр; карго шинэ сонголтоор; хоёр дүнг хэлнэ', async () => {
    const item = await goods({ cargo: 1_000 });
    await item.priced('Цэнхэр', 26_000, 3_000);
    const one = await order(item, { qty: 2, arrived: 2 });
    expect((await preview(one, { qty: 2 }))).toMatchObject({ status: 409, code: 'PRICE_CHOICE', details: { original: 20_000, current: 26_000, qty: 2 } });
    const original = await preview(one, { qty: 2, price: 'ORIGINAL' }), current = await preview(one, { qty: 2, price: 'NEW' });
    expect([original.data.before.total, original.data.after, current.data.after]).toMatchObject([42_000, { subtotal: 40_000, cargoFee: 6_000, total: 46_000, dueAmount: 6_000 }, { subtotal: 52_000, cargoFee: 6_000, total: 58_000, dueAmount: 18_000 }]);
    await ok(one, { qty: 1, price: 'ORIGINAL' });
    expect([await one.lines(), (await one.open()).edits[0].swap.price]).toEqual([[['Улаан', 1, 1, 20_000], ['Цэнхэр', 1, 1, 20_000]], 'ORIGINAL']);
  });

  it('шинэ үнээр үлдэгдэл үүссэн ч ирсэн бараа багцад тоологдсоор, ирээгүй нь ч захиалсан хэвээр: багцад тоологдоно', async () => {
    const item = await goods();
    await item.priced('Цэнхэр', 26_000);
    const one = await order(item, { arrived: 1 }), later = await order(item);
    await ok(one, { price: 'NEW' });
    expect([(await one.row()).dueAmount, await item.counts(), await item.total()]).toEqual([6_000, { Улаан: '1/0', Цэнхэр: '1/1' }, [2, 1, 0]]);
    await ok(later, { reason: 'REQUEST', arrival: 'LATER', price: 'NEW' });
    expect(await item.counts()).toEqual({ Цэнхэр: '2/1' });
    // Хямд өнгө рүү: илүү төлөлт харагдана, мөнгө автоматаар хөдлөхгүй.
    await ok(one, { to: 'Хар', price: 'NEW' });
    expect([(await one.row()).dueAmount, (await one.row()).payments.length]).toEqual([0, 1]);
  });

  it('дүн энэ хооронд өөрчлөгдсөн, хувилбар хуучирсан бол хадгалахгүй', async () => {
    const item = await goods(), one = await order(item);
    const { body } = await ready(one, {});
    expect((await save(one, { ...body, expected: { ...body.expected, total: 1 } })).code).toBe('ORDER_CHANGED');
    await prisma.orderItem.update({ where: { id: one.itemId }, data: { arrivedQty: 1 } });
    expect((await save(one, body)).code).toBe('ORDER_CHANGED');
    expect(await item.counts()).toEqual({ Улаан: '1/1' });
  });
});

describe('хүргэлт', () => {
  const waiting = async (one: Placed) => (await send(who.ADMIN.headers, 'GET', '/admin/deliveries/board')).data.filter((row: any) => row.order.id === one.id).map((row: any) => [row.chosenAt, row.order.items.map((entry: any) => [entry.selections.Өнгө, entry.qty])]);

  it('Бэлдэх дотор байгаа бараа солигдоод ирсэн хэвээр бол хүргэлтдээ, анхны цагтайгаа үлдэнэ', async () => {
    const one = await order(await goods(), { qty: 2, arrived: 2 });
    expect((await one.choose()).message).toBe('');
    const [[at]] = await waiting(one);
    await ok(one, { qty: 1 });
    const [[after, goodsNow]] = await waiting(one);
    expect([after, goodsNow.sort()]).toEqual([at, [['Улаан', 1], ['Цэнхэр', 1]]]);
  });

  it('«Дараа ирнэ» бол хүргэлтээс гарч, ирэхэд нь хэрэглэгч дахин сонгоно; хуучин загварын хүргэлтэд ч', async () => {
    for (const legacy of [false, true]) {
      const item = await goods(), one = await order(item, { qty: 2, arrived: 2 });
      expect((await one.choose()).message).toBe('');
      if (legacy) await prisma.orderItem.updateMany({ where: { orderId: one.id }, data: { fulfilment: null } });
      await ok(one, { qty: 1, reason: 'REQUEST', arrival: 'LATER', old: 'NOTE' });
      expect((await waiting(one)).map((row: any) => row[1])).toEqual([[['Улаан', 1]]]);
      await arrival.registerBatchArrivals(item.batchId, [{ roundId: item.roundId, selections: color('Цэнхэр'), arrivedQty: 1 }], 'test');
      expect((await waiting(one)).map((row: any) => row[1])).toEqual([[['Улаан', 1]]]);
      expect((await send(one.buyer, 'GET', `/orders/${one.code}`)).data.canChooseFulfilment).toBe(true);
    }
    const last = await order(await goods(), { arrived: 1 });
    await last.choose();
    await ok(last, { reason: 'REQUEST', arrival: 'LATER', old: 'NOTE' });
    expect([await waiting(last), (await last.row()).fulfilment, (await last.row()).status]).toEqual([[], null, 'IN_TRANSIT']);
  });
});

describe('түүх', () => {
  it('захиалга, багцын түүхэнд бүтэн; хэрэглэгчийн API-д түүх, хуучин өнгө огт очихгүй; мессеж явахгүй', async () => {
    const item = await goods({ ready: 1 }), one = await order(item, { arrived: 1 }), sms = await prisma.smsDispatch.count();
    await ok(one, { reason: 'REQUEST', old: 'READY' }, 'Утсаар хүссэн');
    const [edit] = (await one.open()).edits;
    expect(edit).toMatchObject({ by: who.ADMIN.name, reason: 'Утсаар хүссэн', changes: [{ from: { selections: color('Улаан'), qty: 1 }, to: [{ selections: color('Цэнхэр'), qty: 1 }] }], swap: { reason: 'REQUEST', arrival: 'HERE', old: 'READY', oldArrived: 1, price: null } });
    const logs = (await send(who.STAFF.headers, 'GET', `/admin/batches/${item.batchId}/audit`)).data;
    expect(logs[0]).toMatchObject({ action: 'ORDER_SWAP', after: { orderCode: one.code, note: 'Утсаар хүссэн', swap: { old: 'READY' }, changes: edit.changes } });
    // «Ачаа» цэсний барааны «…» дотор мөн харагдана: хүн, бараагаар нь нэрлэж, дотоод кодгүй.
    const [change] = (await send(who.ADMIN.headers, 'GET', `/admin/cargo/goods/${item.roundId}`)).data.changes;
    expect(change).toMatchObject({ title: 'Бараа сольсон', by: who.ADMIN.name });
    expect(change.lines.join(' | ')).toContain('Утсаар хүссэн');
    expect(JSON.stringify(change)).not.toContain(one.code);
    for (const path of [`/orders/${one.code}`, '/me/orders', '/me/orders?pageSize=50']) {
      const { text, status } = await send(one.buyer, 'GET', path);
      expect(status).toBe(200);
      expect(text).toContain('Цэнхэр');
      for (const secret of ['Улаан', 'SWAP', 'swap', 'Утсаар хүссэн', 'edits', who.ADMIN.name]) expect(text.includes(secret), `${path}: ${secret}`).toBe(false);
    }
    expect([await prisma.smsDispatch.count(), (await one.row()).arrivalNotifiedAt]).toEqual([sms, null]);
  });
});

describe('ачаа хүлээн авах: «Өөр өнгө ирсэн»', () => {
  const at = (item: Goods, path: string) => `/admin/batches/${item.batchId}/wrong-colour${path}`;
  const line = (item: Goods) => ({ roundId: item.roundId, selections: color('Улаан') });

  it('хүлээж байгаа захиалгуудаас сонгож солино: нэг нь болохгүй бол аль нь, яагаад гэдгийг хэлж, бусад нь үргэлжилнэ; давтан илгээхэд давхардахгүй', async () => {
    const item = await goods(), orders = [await order(item), await order(item, { qty: 3, arrived: 1 }), await order(item), await order(item, { arrived: 1 })];
    const { data: rows } = await send(who.ADMIN.headers, 'POST', at(item, '/candidates'), line(item));
    expect(rows.map((row: any) => [row.code, row.name, row.qty, row.blocked])).toEqual(orders.slice(0, 3).map((one, i) => [one.code, one.customer.name, [1, 2, 1][i], null]));
    const picks = rows.map((row: any) => ({ orderId: row.orderId, itemId: row.itemId, version: row.version, qty: row.qty }));
    const { data: seen } = await send(who.ADMIN.headers, 'POST', at(item, '/preview'), { ...line(item), to: color('Цэнхэр'), picks });
    expect([seen.rows.length, seen.failed]).toEqual([3, []]);
    // Гурав дахь захиалгыг нь энэ хооронд өөр хүн өөрчилсөн.
    await prisma.orderItem.update({ where: { id: orders[2]!.itemId }, data: { unitPrice: 19_000 } });
    const body = { ...line(item), to: color('Цэнхэр'), note: 'Ачаа', picks: picks.map((pick: any, i: number) => ({ ...pick, expected: { total: seen.rows[i].outcome.after.total, dueAmount: seen.rows[i].outcome.after.dueAmount, waiting: 0 } })) }, key = randomUUID();
    for (let i = 0; i < 2; i += 1) {
      const { data } = await send({ ...who.ADMIN.headers, 'Idempotency-Key': key }, 'POST', at(item, ''), body);
      expect(data).toMatchObject({ done: [orders[0]!.itemId, orders[1]!.itemId], failed: [{ code: orders[2]!.code, message: expect.stringContaining('өөрчлөгдсөн') }] });
    }
    expect([await orders[0]!.lines(), await orders[1]!.lines(), await orders[2]!.lines()]).toEqual([[['Цэнхэр', 1, 1, 20_000]], [['Улаан', 1, 1, 20_000], ['Цэнхэр', 2, 2, 20_000]], [['Улаан', 1, 0, 19_000]]]);
    expect(await prisma.auditLog.count({ where: { action: 'ORDER_SWAP', entity: 'Batch', entityId: item.batchId } })).toBe(2);
    expect((await item.total())).toEqual([6, 5, 0]);
  });

  it('үнэ зөрвөл аль захиалгад хэдээс хэд болохыг хэлж сонгуулна; өөр багцын бараа орохгүй', async () => {
    const item = await goods(), one = await order(item), far = await goods();
    await item.priced('Цэнхэр', 26_000);
    const [row] = (await send(who.ADMIN.headers, 'POST', at(item, '/candidates'), line(item))).data, pick = { orderId: one.id, itemId: one.itemId, version: row.version, qty: 1 };
    const ask = (price?: string) => send(who.ADMIN.headers, 'POST', at(item, '/preview'), { ...line(item), to: color('Цэнхэр'), picks: [{ ...pick, ...(price && { price }) }] });
    expect((await ask()).data.failed).toMatchObject([{ code: one.code, reason: 'PRICE_CHOICE', prices: { original: 20_000, current: 26_000 } }]);
    expect((await ask('NEW')).data.rows[0].outcome.after.dueAmount).toBe(6_000);
    expect((await send(who.ADMIN.headers, 'POST', at(item, '/candidates'), line(far))).status).toBe(404);
  });
});

describe('давхар, зэрэг', () => {
  it('«Хадгалах»-ыг давхар дарсан, хариу нь тасраад дахин илгээсэн: нэг л удаа', async () => {
    const item = await goods({ ready: 5 }), one = await order(item, { arrived: 1, qty: 1 }), { body } = await ready(one, { reason: 'REQUEST', old: 'READY', roundId: item.shelfId }), key = randomUUID();
    const answers = await Promise.all(Array.from({ length: 4 }, () => save(one, body, key)));
    expect(answers.map((row) => row.status)).toEqual([200, 200, 200, 200]);
    expect((await save(one, body, key)).status).toBe(200);
    expect([await item.shelf('Цэнхэр'), await item.shelf('Улаан'), (await one.open()).edits.length]).toEqual([[4, 4], [6, 6], 1]);
    expect((await save(one, { ...body, note: 'өөр' }, key)).code).toBeDefined();
  });

  it('солих ба олгох: олгосон ширхэг солигдохгүй, солигдсон нь хуучнаараа олгогдохгүй', async () => {
    for (let i = 0; i < 10; i += 1) {
      const item = await goods(), one = await order(item, { arrived: 1, fulfilment: 'PICKUP' }), { body } = await ready(one, { reason: 'REQUEST', arrival: 'LATER', old: 'NOTE' });
      const hand = () => send({ ...who.STAFF.headers, 'Idempotency-Key': randomUUID() }, 'POST', '/admin/handover/partial', { items: [{ itemId: one.itemId, qty: 1, expectedHandedQty: 0 }] });
      const [swapped, given] = await Promise.all([save(one, body), hand()]);
      expect([swapped.status, given.status].sort(), `${i}: ${swapped.message} ${given.message}`).toEqual([200, 409]);
      const [row] = (await one.row()).items;
      expect([(row!.selections as any).Өнгө, row!.handedOverQty]).toEqual(swapped.status === 200 ? ['Цэнхэр', 0] : ['Улаан', 1]);
    }
  });

  it('солих ба жолоочид өгөх: гарсан бараа солигдохгүй, солигдсон нь жолоочид очихгүй', async () => {
    const { data: courier } = await send(who.ADMIN.headers, 'POST', '/admin/couriers', { name: 'Болд', phone: String(80_000_000 + Math.floor(Math.random() * 9_999_999)) });
    for (let i = 0; i < 10; i += 1) {
      const one = await order(await goods(), { arrived: 1 });
      expect((await one.choose()).message).toBe('');
      const delivery = (await one.row()).delivery!;
      await send(who.ADMIN.headers, 'PATCH', `/admin/deliveries/${delivery.id}`, { courierId: courier.id });
      const { body } = await ready(one, { reason: 'REQUEST', arrival: 'LATER', old: 'NOTE' });
      const give = () => send({ ...who.ADMIN.headers, 'Idempotency-Key': randomUUID() }, 'POST', '/admin/deliveries/give', { deliveries: [{ id: delivery.id, courierId: courier.id, district: 'Баянгол', khoroo: '3', addressText: 'Байр 1, 20 тоот', items: [{ itemId: one.itemId, qty: 1 }] }] });
      const [swapped, gave] = await Promise.all([save(one, body), give()]), out = await prisma.deliveryTripItem.count({ where: { orderItemId: one.itemId } });
      expect([swapped.status === 200, gave.data.done.length === 1, out], `${i}: ${swapped.message}`).toEqual(swapped.status === 200 ? [true, false, 0] : [false, true, 1]);
    }
  });

  it('солих ба QPay төлөх: төлбөр алга болохгүй, хуучин дүнгээр хадгалагдахгүй', async () => {
    for (let i = 0; i < 10; i += 1) {
      const item = await goods({ cargo: 5_000 });
      await item.priced('Цэнхэр', 26_000, 9_000);
      const one = await order(item, { arrived: 1 }, { cargoFee: 5_000, dueAmount: 5_000 }), invoice = await one.qr(), { body } = await ready(one, { price: 'NEW' });
      const pay = async () => { await new Promise((resolve) => setTimeout(resolve, i * 2)); if (bank.status(invoice) === 'OPEN') bank.pay(invoice); await fetch(`${app.url}/api/orders/qpay/callback?invoice_id=${invoice}`); };
      const [swapped] = await Promise.all([save(one, body), pay()]), row = await one.row(), qpay = row.payments.filter((payment) => payment.amount === 5_000).length;
      expect([200, 409]).toContain(swapped.status);
      expect(row.dueAmount, `${i}: ${swapped.message}`).toBe((swapped.status === 200 ? 35_000 : 25_000) - 20_000 - qpay * 5_000);
      if (swapped.status === 200) expect(qpay).toBe(0);
    }
  });

  it('солих ба ачаа бүртгэх: нэг ширхэг нэг л удаа тоологдоно, захиалсан тоо алдагдахгүй', async () => {
    for (let i = 0; i < 10; i += 1) {
      const item = await goods(), one = await order(item), other = await order(item), { body } = await ready(one, {});
      const register = () => send(who.ADMIN.headers, 'POST', `/admin/batches/${item.batchId}/arrivals`, { lines: [{ roundId: item.roundId, selections: color('Улаан'), addQty: 1 }], expected: [{ roundId: item.roundId, selections: color('Улаан'), arrivedQty: 0 }] });
      const [swapped, came] = await Promise.all([save(one, body), register()]);
      expect(came.status, came.message).toBeLessThan(300);
      const counts = await item.counts(), [linked, arrived] = await item.total();
      if (swapped.status === 200) expect([counts, linked, arrived, (await other.lines())[0]![2]], `${i}`).toEqual([{ Улаан: '1/1', Цэнхэр: '1/1' }, 2, 2, 1]);
      else expect([swapped.code, counts, linked, arrived], `${i}`).toEqual(['ORDER_CHANGED', { Улаан: '2/1' }, 2, 1]);
    }
  });

  // 10 удаа давтдаг тул анхны 5 секунд ачаалалтай машинд хүрэхгүй: шалгалт хэвээр, зөвхөн хугацаа.
  it('хоёр ADMIN зэрэг солих: нэг нь л, нөгөө нь шинэ байдлыг харна', async () => {
    for (let i = 0; i < 10; i += 1) {
      const item = await goods({ ready: 3 }), one = await order(item, { arrived: 1 });
      const a = await ready(one, { reason: 'REQUEST', old: 'READY', roundId: item.shelfId }), b = await ready(one, { reason: 'REQUEST', old: 'READY', to: 'Хар', roundId: item.shelfId });
      const answers = await Promise.all([save(one, a.body), save(one, b.body, randomUUID(), who.ADMIN2)]);
      expect(answers.map((row) => row.status).sort()).toEqual([200, 409]);
      expect(answers.find((row) => row.status === 409)!.code).toBe('ORDER_CHANGED');
      expect([(await item.shelf('Цэнхэр'))[0]! + (await item.shelf('Хар'))[0]!, await item.shelf('Улаан')]).toEqual([5, [4, 4]]);
    }
  }, 15_000);

  it('сүүлийн нэг бэлэн барааг хоёр хүнд зэрэг: нэгд нь л, нөгөөд нь үлдэгдэл хүрэлцэхгүй', async () => {
    for (let i = 0; i < 10; i += 1) {
      const item = await goods({ ready: 1 }), orders = [await order(item, { arrived: 1 }), await order(item, { arrived: 1 })];
      const plans = await Promise.all(orders.map((one) => ready(one, { roundId: item.shelfId })));
      const answers = await Promise.all(orders.map((one, k) => save(one, plans[k]!.body)));
      expect(answers.map((row) => row.status).sort(), answers.map((row) => row.message).join('|')).toEqual([200, 409]);
      expect(answers.find((row) => row.status === 409)!.message).toMatch(/хүрэлцэхгүй|боломжгүй/);
      expect([await item.shelf('Цэнхэр'), (await Promise.all(orders.map((one) => one.lines()))).map((rows) => rows[0]![0]).sort()]).toEqual([[0, 0], ['Улаан', 'Цэнхэр']]);
    }
  }, 15_000);
});
