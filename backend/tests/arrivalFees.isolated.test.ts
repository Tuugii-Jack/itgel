import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startFakeQpay } from './helpers/fakeQpay.js';

/** Карго, агуулахын мөнгө ирэлт бүрээр: ирсэн ширхэгт л, тэр ирэлтийнхээ үнэ, өдрөөр. Нийт нэхсэн = нийт төлөх ёстой, 1₮ ч зөрөхгүй. */
let bank: Awaited<ReturnType<typeof startFakeQpay>>;
let app: { url: string; close: () => Promise<void> };
let prisma: typeof import('../src/prisma.js').prisma;
let seed: typeof import('./helpers/seedAdmin.js');
let signCustomerToken: typeof import('../src/lib/jwt.js').signCustomerToken;
let randomIp: typeof import('./helpers/httpApp.js').randomIp;
let arrivals: typeof import('../src/services/batchArrival.js');
let storage: typeof import('../src/services/storageFee.js');
let cargo: typeof import('../src/services/cargoFee.js');
let money: typeof import('../src/services/money.js');
let handover: typeof import('../src/modules/orders/handover.js');
let lifecycle: typeof import('../src/modules/orders/lifecycle.js');
let parts: typeof import('../src/lib/arrivedParts.js');
let locked: typeof import('../src/lib/retryDeadlock.js').lockedTransaction;
let lockOrders: typeof import('../src/lib/orderLock.js').lockOrders;
let forgetSettings: () => void;
let admin: Record<string, string>, staff: Record<string, string>, leasingId = '';
let before: { storageFeePerDay: number; storageFreeDays: number };
const DAY = 86_400_000, FREE = 14, PER_DAY = 500, PRICE = 20_000;
const ago = (days: number) => new Date(Date.now() - days * DAY);

beforeAll(async () => {
  bank = await startFakeQpay();
  bank.stubEnv();
  ({ prisma } = await import('../src/prisma.js'));
  seed = await import('./helpers/seedAdmin.js');
  ({ signCustomerToken } = await import('../src/lib/jwt.js'));
  arrivals = await import('../src/services/batchArrival.js');
  storage = await import('../src/services/storageFee.js');
  cargo = await import('../src/services/cargoFee.js');
  money = await import('../src/services/money.js');
  handover = await import('../src/modules/orders/handover.js');
  lifecycle = await import('../src/modules/orders/lifecycle.js');
  parts = await import('../src/lib/arrivedParts.js');
  ({ lockedTransaction: locked } = await import('../src/lib/retryDeadlock.js'));
  ({ lockOrders } = await import('../src/lib/orderLock.js'));
  const settings = await import('../src/services/settings.js');
  forgetSettings = settings.invalidateSettingsCache;
  const http = await import('./helpers/httpApp.js');
  randomIp = http.randomIp;
  app = await http.startApp();
  admin = (await seed.seedAdmin('ADMIN')).headers;
  staff = (await seed.seedAdmin('STAFF')).headers;
  leasingId = (await seed.seedAdmin('LEASING')).admin.id;
  before = await settings.getSettings();
  await prisma.setting.updateMany({ data: { storageFeePerDay: PER_DAY, storageFreeDays: FREE } });
  forgetSettings();
}, 30_000);
afterAll(async () => {
  if (before) await prisma.setting.updateMany({ data: { storageFeePerDay: before.storageFeePerDay, storageFreeDays: before.storageFreeDays } });
  forgetSettings?.();
  await app?.close(); await bank?.close(); vi.unstubAllEnvs();
});

const made: string[] = [];
beforeEach(() => { made.length = 0; });
/** Тест бүрийн дараа: хуваарилалт ирсэн тооноос хэтрээгүй, дүн нь дэвтэр ба мөрүүдээс бодсонтой 1₮ ч зөрөхгүй. */
afterEach(async () => {
  bank.reset();
  vi.restoreAllMocks();
  for (const id of made) await balanced(id);
});

const read = (id: string) => prisma.order.findUniqueOrThrow({ where: { id }, include: { items: { orderBy: { id: 'asc' }, include: parts.FEE_INCLUDE }, payments: true } });
type Read = Awaited<ReturnType<typeof read>>;
async function balanced(id: string): Promise<Read> {
  const order = await read(id);
  for (const item of order.items) {
    const allocated = item.arrivals.reduce((sum, row) => sum + row.qty, 0);
    expect(allocated, 'хуваарилсан ширхэг ирсэн тооноос хэтэрсэн').toBeLessThanOrEqual(item.arrivedQty);
    expect(parts.arrivedParts(item).reduce((sum, part) => sum + part.qty, 0)).toBe(item.arrivedQty);
  }
  const net = order.payments.reduce((sum, row) => sum + (row.kind === 'PAYMENT' ? row.amount : -row.amount), 0);
  expect(order.paidAmount - order.refundedAmount).toBe(net);
  expect(order.dueAmount).toBe(order.subtotal + order.leasingFee + order.cargoFee + order.storageFee - net - order.writtenOffAmount);
  return order;
}
/** Ирэлт бүртгэлтэй захиалгад: бүх ширхэг нь ирэлттэй. */
const allocated = (order: Read) => order.items.map((item) => item.arrivals.reduce((sum, row) => sum + row.qty, 0));

const send = async (headers: Record<string, string>, method: string, path: string, body?: unknown) => {
  const response = await fetch(`${app.url}/api${path}`, { method, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': randomIp(), 'Idempotency-Key': randomUUID(), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = (await response.json()) as { data: any; error?: { message: string; details?: any } };
  return { status: response.status, data: json.data, message: json.error?.message ?? '', code: json.error?.details?.code as string | undefined };
};

const RED = { Өнгө: 'Улаан' }, BLUE = { Өнгө: 'Хөх' };
type Goods = Awaited<ReturnType<typeof goods>>;
/** Замд яваа урьдчилсан бараа: нэг ширхгийн карго нь `fee`. */
async function goods(fee = 3_000) {
  const { category, t } = await seed.seedCatalog();
  const product = await prisma.product.create({ data: { name: `Цамц ${t}`, categoryId: category.id, variants: { create: ['Улаан', 'Хөх'].map((value, sortOrder) => ({ kind: 'Өнгө', value, sortOrder })) } } });
  const batch = await prisma.batch.create({ data: { name: `Ачаа ${t}`, stage: 'IN_TRANSIT' } });
  const round = await prisma.productRound.create({ data: { productId: product.id, roundNo: 1, costPrice: 10_000, sellPrice: PRICE, cargoFee: fee, status: 'CLOSED', closeAt: ago(5), batchId: batch.id } });
  return {
    productId: product.id, roundId: round.id, batchId: batch.id, name: product.name,
    /** Нийт ирсэн тоог `total` болгоно. */
    arrive: (total: number, now = new Date(), selections: Record<string, string> = RED) =>
      arrivals.registerBatchArrivals(batch.id, [{ roundId: round.id, selections, arrivedQty: total }], 'admin:test', now, { reason: 'Тест' }),
    price: (cargoFee: number, seen?: number) => send(admin, 'POST', `/admin/batches/${batch.id}/cargo-fees`, { items: [{ roundId: round.id, cargoFee, seen }] }),
  };
}
async function person() {
  const { customer } = await seed.seedCatalog();
  await prisma.customer.update({ where: { id: customer.id }, data: { district: 'Баянгол', khoroo: '3', addressText: 'Байр 1, 20 тоот' } });
  return { id: customer.id, headers: { Authorization: `Bearer ${signCustomerToken({ sub: customer.id, email: null, phone: customer.phone, tv: customer.tokenVersion })}` } };
}
type Person = Awaited<ReturnType<typeof person>>;
/** Барааны үнээ төлсөн захиалга. `paid` — нийт төлсөн нь өөр бол. */
async function order(item: Goods, qty: number, { who, leasing = false, paid, selections = RED, at = new Date() }: { who?: Person; leasing?: boolean; paid?: number; selections?: Record<string, string>; at?: Date } = {}) {
  const one = who ?? (await person()), subtotal = qty * PRICE, leasingFee = leasing ? 2_000 : 0, amount = paid ?? subtotal + leasingFee;
  const row = await prisma.order.create({
    data: {
      code: `AF-${randomUUID().slice(0, 8).toUpperCase()}`, customerId: one.id, status: 'IN_TRANSIT', batchId: item.batchId, createdAt: at, subtotal, leasingFee, isLeasing: leasing,
      payeeKind: leasing ? 'LEASING' : 'SHOP', leasingOperatorAdminId: leasing ? leasingId : null, paidAmount: amount, shopPaidAmount: leasing ? 0 : amount, dueAmount: subtotal + leasingFee - amount,
      payments: { create: { kind: 'PAYMENT', amount, method: 'CASH', payeeKind: leasing ? 'LEASING' : 'SHOP', actor: 'test' } },
      items: { create: { roundId: item.roundId, productId: item.productId, nameSnapshot: item.name, qty, unitPrice: PRICE, costPriceSnapshot: 10_000, selections } },
    }, include: { items: true },
  });
  made.push(row.id);
  return { id: row.id, code: row.code, itemId: row.items[0]!.id, customerId: one.id, headers: one.headers };
}
type Made = Awaited<ReturnType<typeof order>>;
const pay = async (orderId: string, amount: number, payeeKind: 'SHOP' | 'LEASING' = 'SHOP') =>
  (await import('../src/services/payments.js')).recordPayment({ orderId, kind: 'PAYMENT', amount, method: 'CASH', payeeKind, actor: 'test' });
const give = (one: Made, qty: number, handed: number, now = new Date()) =>
  handover.handOverItems({ lines: [{ itemId: one.itemId, qty, expectedHandedQty: handed }], actor: 'admin:test', now, idempotencyKey: randomUUID() });
const overpaid = async (one: Made) => Math.max(0, -(await read(one.id)).dueAmount);

describe('карго ирэлт бүрээр', () => {
  it('ирээгүй бараанд карго нэхэхгүй; ирсэн ширхэгт л нэмэгдэнэ', async () => {
    const item = await goods(3_000), one = await order(item, 3);
    await cargo.syncOrderCargoFee(prisma, one.id);
    expect(await read(one.id)).toMatchObject({ cargoFee: 0, dueAmount: 0 });
    await item.arrive(2);
    const now = await balanced(one.id);
    expect(now).toMatchObject({ cargoFee: 6_000, dueAmount: 6_000, status: 'ARRIVED' });
    expect(allocated(now)).toEqual([2]);
    const page = await send(one.headers, 'GET', `/orders/${one.code}`);
    expect(page.data).toMatchObject({ cargoFee: 6_000, dueAmount: 6_000 });
    expect(page.data.items[0].cargoFee).toBe(6_000);
  });

  it('хоёр ирэлт, хоёр үнэ: эхнийхийг төлж авсны дараа дараагийнхыг өөр үнээр. Эхнийх нь хөдлөхгүй', async () => {
    const item = await goods(3_000), one = await order(item, 5);
    await item.arrive(2);
    await pay(one.id, 6_000);
    await give(one, 2, 0);
    expect(await balanced(one.id)).toMatchObject({ cargoFee: 6_000, dueAmount: 0, status: 'ARRIVED' });
    const edited = await item.price(4_500, 3_000);
    expect(edited.data).toMatchObject({ changed: 0, kept: 1 });
    expect(await read(one.id)).toMatchObject({ cargoFee: 6_000, dueAmount: 0 });
    await item.arrive(5);
    const later = await balanced(one.id);
    expect(later).toMatchObject({ cargoFee: 6_000 + 3 * 4_500, dueAmount: 13_500 });
    expect(allocated(later)).toEqual([5]);
    await pay(one.id, 13_500);
    await give(one, 3, 2);
    expect(await balanced(one.id)).toMatchObject({ status: 'HANDED_OVER', cargoFee: 19_500, dueAmount: 0, paidAmount: 5 * PRICE + 19_500 });
  });

  it('ирээгүй барааныхаа каргог урьдчилж төлсөн: илүү төлөлт биш, ирэхэд нь тооцогдоно', async () => {
    const item = await goods(3_000), one = await order(item, 4, { paid: 4 * PRICE + 12_000 });
    await cargo.syncOrderCargoFee(prisma, one.id);
    expect(await read(one.id)).toMatchObject({ cargoFee: 12_000, dueAmount: 0 });
    // Үнэ буурсан ч төлчихсөн мөнгө нь буцаалт болж харагдахгүй.
    await item.price(2_000, 3_000);
    expect(await overpaid(one)).toBe(0);
    await item.arrive(1);
    expect(await overpaid(one)).toBe(0);
    await give(one, 1, 0);
    await item.price(5_000, 2_000);
    await item.arrive(4);
    // 1 × 2,000 + 3 × 5,000 = 17,000. Төлсөн 12,000.
    expect(await balanced(one.id)).toMatchObject({ cargoFee: 17_000, dueAmount: 5_000 });
  });

  it('ирэлт бүгд дуусахад урьдчилсан мөнгө илүүдвэл тэр үед л илүү төлөлт', async () => {
    const item = await goods(5_000), one = await order(item, 2, { paid: 2 * PRICE + 10_000 });
    await item.price(3_000, 5_000);
    await item.arrive(1);
    expect(await overpaid(one)).toBe(0);
    await item.arrive(2);
    expect(await balanced(one.id)).toMatchObject({ cargoFee: 6_000, dueAmount: -4_000 });
  });

  it('бүртгэлгүй хуучин ирсэн ширхэг одоогийн үнэ, өөрийн өдрөөр; түүх зохиохгүй', async () => {
    const item = await goods(3_000), one = await order(item, 3);
    await prisma.orderItem.update({ where: { id: one.itemId }, data: { arrivedQty: 2 } });
    await prisma.order.update({ where: { id: one.id }, data: { status: 'ARRIVED', arrivedAt: ago(20) } });
    await cargo.syncOrderCargoFee(prisma, one.id);
    expect(await balanced(one.id)).toMatchObject({ cargoFee: 6_000 });
    expect(await prisma.arrival.count({ where: { roundId: item.roundId } })).toBe(0);
    // Мөр бүтэн ирээгүй, өдөр нь байхгүй: хураамжгүй.
    await storage.syncOrderStorageFee(one.id);
    expect((await read(one.id)).storageFee).toBe(0);
    // Төлөөгүй тул үнэ засахад дагана, төлсөн бол тогтоно.
    expect((await item.price(3_500, 3_000)).data).toMatchObject({ changed: 1, kept: 0 });
    expect(await read(one.id)).toMatchObject({ cargoFee: 7_000 });
    await pay(one.id, 7_000);
    expect((await item.price(9_000, 3_500)).data).toMatchObject({ changed: 0, kept: 1 });
    expect(await balanced(one.id)).toMatchObject({ cargoFee: 7_000, dueAmount: 0 });
    await item.arrive(3);
    expect(await balanced(one.id)).toMatchObject({ cargoFee: 16_000, dueAmount: 9_000 });
  });

  it('бэлэн барааны тооцоо хэвээр: бүх ширхэг, одоогийн үнэ', async () => {
    const { product, round, customer, t } = await seed.seedCatalog();
    await prisma.productRound.update({ where: { id: round.id }, data: { cargoFee: 1_500 } });
    const row = await prisma.order.create({ data: {
      code: `AF-${t.toUpperCase()}`, customerId: customer.id, status: 'ARRIVED', subtotal: 40_000, paidAmount: 40_000, dueAmount: 0, payments: { create: { kind: 'PAYMENT', amount: 40_000, method: 'CASH', actor: 'test' } },
      items: { create: { roundId: round.id, productId: product.id, nameSnapshot: product.name, qty: 2, arrivedQty: 2, arrivedAt: ago(20), unitPrice: PRICE, costPriceSnapshot: 10_000 } },
    } });
    made.push(row.id);
    await cargo.syncOrderCargoFee(prisma, row.id);
    await storage.syncOrderStorageFee(row.id);
    expect(await balanced(row.id)).toMatchObject({ cargoFee: 3_000, storageFee: 2 * (20 - FREE) * PER_DAY });
  });

  it('хуучин захиалгын кэшийг cron засна: ирээгүй бараанд нэхсэн карго арилна', async () => {
    const item = await goods(3_000), one = await order(item, 2);
    await prisma.order.update({ where: { id: one.id }, data: { cargoFee: 6_000, dueAmount: 6_000 } });
    expect(await cargo.syncOrdersCargoFees([one.id])).toBe(1);
    expect(await cargo.syncOrdersCargoFees([one.id])).toBe(0);
    expect(await read(one.id)).toMatchObject({ cargoFee: 0, dueAmount: 0 });
  });
});

describe('агуулахын мөнгө ирэлтийн хэсэг бүрд', () => {
  it('хэсэг бүр өөрийн өдрөөс тоологдоно; эхэлж ирсэн нь эхэлж гарна, олгосныг дахин нэхэхгүй', async () => {
    const item = await goods(0), one = await order(item, 3);
    await item.arrive(1, ago(20));
    await item.arrive(3, ago(16));
    await storage.syncOrderStorageFee(one.id);
    // 1 ш × 6 хоног, 2 ш × 2 хоног.
    const first = (6 + 2 * 2) * PER_DAY;
    expect(await balanced(one.id)).toMatchObject({ storageFee: first, dueAmount: first });
    await pay(one.id, first);
    await give(one, 1, 0);
    expect((await read(one.id)).items[0]).toMatchObject({ storageSettled: 6 * PER_DAY });
    await storage.syncOrderStorageFee(one.id);
    expect(await balanced(one.id)).toMatchObject({ storageFee: first, dueAmount: 0 });
    // Хоёр хоногийн дараа: үлдсэн 2 ширхэгт 4 хоног. Олгосон нь зогссон.
    await storage.syncOrderStorageFee(one.id, new Date(Date.now() + 2 * DAY));
    expect(await balanced(one.id)).toMatchObject({ storageFee: (6 + 2 * 4) * PER_DAY, dueAmount: 2 * 2 * PER_DAY });
  });

  it('хүргэлт сонгосонд тооцохгүй; хоног, үнэ тохиргооноос', async () => {
    const item = await goods(2_000), one = await order(item, 2);
    await item.arrive(2, ago(20));
    await storage.syncOrderStorageFee(one.id);
    expect(await read(one.id)).toMatchObject({ storageFee: 2 * 6 * PER_DAY, cargoFee: 4_000 });
    const chosen = await send(one.headers, 'POST', `/orders/${one.code}/fulfilment`, { type: 'DELIVERY', payMethod: 'QPAY', district: 'Баянгол', khoroo: '3', address: 'Байр 1, 20 тоот', itemIds: [one.itemId] });
    expect(chosen.status, chosen.message).toBe(200);
    expect(await balanced(one.id)).toMatchObject({ storageFee: 0, cargoFee: 4_000, dueAmount: 4_000 });
  });
});

describe('ирэлтийг буцаах, захиалгын төлөв', () => {
  it('авах боломжтой нэг ч ширхэгтэй бол «Ирсэн» хэвээр; өмнөх ирэлт хөдлөхгүй', async () => {
    const item = await goods(3_000), one = await order(item, 4);
    await item.arrive(1, ago(3));
    await item.price(4_000, 3_000);
    await item.arrive(3, ago(1));
    expect(await read(one.id)).toMatchObject({ cargoFee: 1 * 4_000 + 2 * 4_000 });
    await item.arrive(1);
    const back = await balanced(one.id);
    expect(back).toMatchObject({ status: 'ARRIVED', cargoFee: 4_000 });
    expect(back.items[0]).toMatchObject({ arrivedQty: 1 });
    expect(back.items[0]!.arrivals).toHaveLength(1);
    expect(back.items[0]!.arrivals[0]!.arrivedAt.getTime()).toBeLessThan(Date.now() - 2 * DAY);
    expect(await prisma.arrival.count({ where: { roundId: item.roundId, undoneAt: { not: null } } })).toBe(1);
    await item.arrive(0);
    expect(await balanced(one.id)).toMatchObject({ status: 'IN_TRANSIT', cargoFee: 0, dueAmount: 0 });
  });

  it('буцаахад хураамж нь хамт арилна, төлсөн карго нь дараагийн ирэлтэд тооцогдоно', async () => {
    const item = await goods(3_000), one = await order(item, 2);
    await item.arrive(2, ago(20));
    await storage.syncOrderStorageFee(one.id);
    expect(await read(one.id)).toMatchObject({ storageFee: 2 * 6 * PER_DAY });
    await item.arrive(0);
    expect(await balanced(one.id)).toMatchObject({ storageFee: 0, cargoFee: 0, dueAmount: 0 });
    await item.arrive(2);
    await pay(one.id, 6_000);
    await item.arrive(0);
    expect(await overpaid(one)).toBe(0);
    await item.price(1_000, 3_000);
    expect(await overpaid(one)).toBe(0);
    await item.arrive(1);
    expect(await overpaid(one)).toBe(0);
  });

  it('захиалгын төлвийг «Замд» болгоход хуваарилалт нь цэвэрлэгдэнэ', async () => {
    const item = await goods(3_000), one = await order(item, 2);
    await item.arrive(2);
    await lifecycle.revertOrderStatus(one.id, { actor: 'admin:test' });
    const back = await balanced(one.id);
    expect(back).toMatchObject({ status: 'IN_TRANSIT', cargoFee: 0, dueAmount: 0 });
    expect(allocated(back)).toEqual([0]);
  });
});

describe('карго үнэ засах', () => {
  it('төлөөгүй хүнд л үйлчилнэ; хэдэн хүн өөрчлөгдсөн, хэвээр үлдсэнийг хэлнэ', async () => {
    const item = await goods(3_000), [paid, half, free, taken] = [await order(item, 2, { at: ago(4) }), await order(item, 2, { at: ago(3) }), await order(item, 1, { at: ago(2) }), await order(item, 1, { at: ago(1) })];
    await item.arrive(6);
    await pay(paid!.id, 6_000);
    await pay(half!.id, 1_000);
    await pay(taken!.id, 3_000);
    await give(taken!, 1, 0);
    const reply = await item.price(4_000, 3_000);
    expect(reply.data).toMatchObject({ saved: 1, changed: 1, kept: 2 });
    expect(await balanced(paid!.id)).toMatchObject({ cargoFee: 6_000, dueAmount: 0 });
    // Нэг ирэлтийнхээ каргоноос хагасыг төлсөн: тохирсон үнэ нь хэвээр.
    expect(await balanced(half!.id)).toMatchObject({ cargoFee: 6_000, dueAmount: 5_000 });
    expect(await balanced(free!.id)).toMatchObject({ cargoFee: 4_000, dueAmount: 4_000 });
    expect(await balanced(taken!.id)).toMatchObject({ status: 'HANDED_OVER', cargoFee: 3_000, dueAmount: 0 });
  });

  it('эхний ирэлтийнхээ каргог төлсөн, дараагийнхыг төлөөгүй: зөвхөн дараагийнх нь шинэ үнэтэй', async () => {
    const item = await goods(3_000), one = await order(item, 3);
    await item.arrive(1, ago(2));
    await pay(one.id, 3_000);
    await item.arrive(3);
    expect(await read(one.id)).toMatchObject({ cargoFee: 9_000, dueAmount: 6_000 });
    expect((await item.price(5_000, 3_000)).data).toMatchObject({ changed: 1, kept: 0 });
    expect(await balanced(one.id)).toMatchObject({ cargoFee: 3_000 + 2 * 5_000, dueAmount: 10_000 });
  });

  it('хуучин дүнтэй QR нээлттэй үлдэхгүй; төлөгдсөн бол бүртгэгдэнэ', async () => {
    const item = await goods(3_000), [open, paid] = [await order(item, 1), await order(item, 1)];
    await item.arrive(2);
    const [stale, settled] = [bank.add('shop', 3_000), bank.add('shop', 3_000)];
    for (const [one, id] of [[open, stale], [paid, settled]] as const) {
      await prisma.qpayInvoice.create({ data: { id, orderId: one.id, account: 'shop', purpose: 'ORDER', amount: 3_000 } });
      await prisma.order.update({ where: { id: one.id }, data: { qpayInvoiceId: id } });
    }
    bank.pay(settled);
    const reply = await item.price(4_000, 3_000);
    expect(reply.data).toMatchObject({ changed: 2, qrLeft: 0 });
    expect(bank.status(stale)).toBe('CANCELLED');
    expect(await prisma.order.findUniqueOrThrow({ where: { id: open.id } })).toMatchObject({ qpayInvoiceId: null, dueAmount: 4_000 });
    expect(await balanced(paid.id)).toMatchObject({ dueAmount: 1_000 });
  });

  it('STAFF үнэ засахгүй', async () => {
    const item = await goods(3_000);
    expect((await send(staff, 'POST', `/admin/batches/${item.batchId}/cargo-fees`, { items: [{ roundId: item.roundId, cargoFee: 1 }] })).status).toBe(403);
    expect((await prisma.productRound.findUniqueOrThrow({ where: { id: item.roundId } })).cargoFee).toBe(3_000);
  });
});

describe('лизинг', () => {
  it('карго дэлгүүрийн дансанд; үндсэн төлбөр үлдсэн ч ирэлт бүрийн карго тусдаа тооцогдоно', async () => {
    const item = await goods(3_000), one = await order(item, 3, { leasing: true, paid: 2_000 + 20_000 });
    await item.arrive(1, ago(2));
    expect(money.shopDueAmount(await read(one.id))).toBe(3_000);
    await pay(one.id, 3_000, 'SHOP');
    expect(money.shopDueAmount(await balanced(one.id))).toBe(0);
    expect((await item.price(4_000, 3_000)).data).toMatchObject({ changed: 0, kept: 1 });
    await item.arrive(3);
    const now = await balanced(one.id);
    expect(now).toMatchObject({ cargoFee: 11_000, dueAmount: 40_000 + 8_000 });
    expect(money.shopDueAmount(now)).toBe(8_000);
    await pay(one.id, 8_000, 'SHOP');
    await pay(one.id, 40_000, 'LEASING');
    await give(one, 3, 0);
    expect(await balanced(one.id)).toMatchObject({ status: 'HANDED_OVER', dueAmount: 0, cargoFee: 11_000 });
  });

  it('лизингийн дэлгүүрт урьдчилж төлсөн карго үндсэн төлбөрт шингэхгүй', async () => {
    const item = await goods(3_000), one = await order(item, 2, { leasing: true, paid: 2_000 });
    await pay(one.id, 6_000, 'SHOP');
    expect(await read(one.id)).toMatchObject({ cargoFee: 6_000, dueAmount: 40_000 });
    await item.arrive(1);
    expect(await balanced(one.id)).toMatchObject({ cargoFee: 6_000, dueAmount: 40_000 });
    expect(money.shopDueAmount(await read(one.id))).toBe(0);
  });
});

describe('солих, засах, цуцлах', () => {
  const swap = async (one: Made, body: Record<string, unknown>) => {
    const { data } = await send(admin, 'GET', `/admin/orders/${one.id}/swap/${one.itemId}`), input = { version: data.version, swap: { itemId: one.itemId, ...body } };
    const preview = await send(admin, 'POST', `/admin/orders/${one.id}/swap/preview`, input);
    expect(preview.status, preview.message).toBe(200);
    const saved = await send(admin, 'POST', `/admin/orders/${one.id}/swap`, { ...input, expected: { total: preview.data.after.total, dueAmount: preview.data.after.dueAmount, waiting: preview.data.swap?.waiting?.length ?? 0 } });
    expect(saved.status, saved.message).toBe(200);
  };

  it('солиход хуваарилалт дагана: ирсэн бараагаар бол шинэ ирэлт, хуучнаас хасагдана', async () => {
    const item = await goods(3_000), one = await order(item, 3);
    await item.arrive(2, ago(2));
    await swap(one, { selections: BLUE, qty: 2, reason: 'WRONG', arrival: 'HERE' });
    const after = await balanced(one.id), [red, blue] = [after.items.find((row) => row.id === one.itemId)!, after.items.find((row) => row.id !== one.itemId)!];
    // Ирээгүй 1, ирсэн 1 ширхэг солигдсон: улаанаас 1 үлдсэн.
    expect(red).toMatchObject({ qty: 1, arrivedQty: 1 });
    expect(red.arrivals).toMatchObject([{ qty: 1 }]);
    expect(blue).toMatchObject({ qty: 2, arrivedQty: 2 });
    expect(blue.arrivals).toMatchObject([{ qty: 2, cargoFee: 3_000 }]);
    expect(after.cargoFee).toBe(9_000);
    expect((await prisma.arrival.findUniqueOrThrow({ where: { id: blue.arrivals[0]!.arrivalId } })).source).toBe('SWAP');
  });

  it('дараа ирэх бараагаар солиход төлсөн карго нь илүү төлөлт болохгүй', async () => {
    const item = await goods(3_000), one = await order(item, 1);
    await item.arrive(1);
    await pay(one.id, 3_000);
    await swap(one, { selections: BLUE, qty: 1, reason: 'REQUEST', arrival: 'LATER', old: 'NOTE' });
    expect(await balanced(one.id)).toMatchObject({ dueAmount: 0, status: 'IN_TRANSIT' });
    await item.arrive(1, new Date(), BLUE);
    expect(await balanced(one.id)).toMatchObject({ dueAmount: 0, cargoFee: 3_000, status: 'ARRIVED' });
  });

  it('мөр цуцлахад карго нь хасагдаж, төлсөн нь буцаах мөнгө болно', async () => {
    const item = await goods(3_000), one = await order(item, 1), other = await goods(1_000);
    await prisma.orderItem.create({ data: { orderId: one.id, roundId: other.roundId, productId: other.productId, nameSnapshot: other.name, qty: 1, unitPrice: PRICE, costPriceSnapshot: 1, selections: RED } });
    await pay(one.id, PRICE);
    await item.arrive(1);
    await pay(one.id, 3_000);
    const { cancelOrderItem } = await import('../src/services/payments.js');
    await cancelOrderItem({ orderId: one.id, itemId: one.itemId, actor: 'admin:test', refund: false });
    // Үлдсэн бараа нь ирээгүй: 1,000 нь түүний каргонд, бусад нь илүү төлөлт.
    expect(await balanced(one.id)).toMatchObject({ cargoFee: 1_000, dueAmount: -(PRICE + 2_000) });
  });
});

describe('зэрэгцээ үйлдэл', () => {
  it('ирэлт ба төлбөр зэрэг орсон ч дүн зөрөхгүй', async () => {
    const item = await goods(3_000), one = await order(item, 5);
    await item.arrive(1);
    await Promise.all([item.arrive(5), pay(one.id, 3_000), item.price(3_000), pay(one.id, 1_000)]);
    const now = await balanced(one.id);
    expect(now).toMatchObject({ cargoFee: 15_000, dueAmount: 11_000 });
    expect(allocated(now)).toEqual([5]);
  });

  it('хоёр админ зэрэг бүртгэхэд давхар ирэлт үүсэхгүй', async () => {
    const item = await goods(3_000), one = await order(item, 4);
    const wave = () => arrivals.registerBatchArrivals(item.batchId, [{ roundId: item.roundId, selections: RED, arrivedQty: 2 }], 'admin:test', new Date(), { expected: [{ roundId: item.roundId, selections: RED, arrivedQty: 0 }] });
    const done = await Promise.allSettled([wave(), wave()]);
    expect(done.map((row) => row.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(await balanced(one.id)).toMatchObject({ cargoFee: 6_000 });
    expect(await prisma.arrival.count({ where: { roundId: item.roundId } })).toBe(1);
  });

  it('үнэ засах ба ирэлт зэрэг: нэг ирэлт дотор хоёр үнэ гарахгүй', async () => {
    const item = await goods(3_000), many = await Promise.all(Array.from({ length: 4 }, () => order(item, 1)));
    await Promise.all([item.arrive(4), item.price(5_000)]);
    const fees = new Set((await Promise.all(many.map((one) => balanced(one.id)))).map((row) => row.cargoFee));
    expect(fees.size).toBe(1);
    await locked(async (tx) => { await lockOrders(tx, many.map((one) => one.id)); });
  });
});
