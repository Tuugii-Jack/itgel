import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomIp, startApp } from './helpers/httpApp.js';
import { shipGoods } from './helpers/shipGoods.js';
import { seedAdmin, seedCatalog } from './helpers/seedAdmin.js';
import { prisma } from '../src/prisma.js';

/** Админы «Захиалга»: нэг хүн нэг мөр, 3 цэс, хүний хуудас. Дотоод код бичвэрт гарахгүй. */
let app: { url: string; close: () => Promise<void> };
type Role = 'ADMIN' | 'STAFF' | 'OWNER' | 'LEASING';
const who = {} as Record<Role, Record<string, string>>;
beforeAll(async () => {
  app = await startApp();
  for (const role of ['ADMIN', 'STAFF', 'OWNER', 'LEASING'] as const) who[role] = (await seedAdmin(role)).headers;
});
afterAll(async () => { await app?.close(); });

const send = async (role: Role, method: string, path: string, body?: unknown) => {
  const res = await fetch(`${app.url}/api/admin${path}`, { method, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': randomIp(), 'Idempotency-Key': randomUUID(), ...who[role] }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = (await res.json()) as { data: any; meta?: any; error?: { message: string } };
  return { status: res.status, ...json, message: json.error?.message ?? '' };
};
const HOUR = 3_600_000, DAY = 24 * HOUR;

async function goods(name: string, price = 20_000) {
  const { round, product, t } = await seedCatalog(), label = `${name} ${t}`;
  await prisma.product.update({ where: { id: product.id }, data: { name: label, images: [`https://example.com/${t}.jpg`] } });
  await prisma.productRound.update({ where: { id: round.id }, data: { sellPrice: price, closeAt: new Date(Date.now() + 2 * DAY) } });
  return { id: round.id, name: label };
}
type Goods = Awaited<ReturnType<typeof goods>>;
/** Хайлтаар ялгах нэртэй хүн. */
async function person(name = 'Хүн') {
  const { customer } = await seedCatalog(), label = `${name} ${customer.id.slice(-8)}`;
  await prisma.customer.update({ where: { id: customer.id }, data: { name: label } });
  const list = async (query = '', role: Role = 'ADMIN') => send(role, 'GET', `/orders/people?q=${encodeURIComponent(label)}${query}`);
  return { id: customer.id, name: label, phone: customer.phone!, list, row: async (query: string) => (await list(query)).data[0], page: (role: Role = 'ADMIN') => send(role, 'GET', `/orders/people/${customer.id}`) };
}
type Person = Awaited<ReturnType<typeof person>>;
async function order(one: Person, list: Goods[], { paid = true, qty = 1 } = {}) {
  const made = await send('ADMIN', 'POST', '/orders', { customerId: one.id, status: 'NEW', items: list.map((item) => ({ productId: item.id, qty })) });
  expect(made.message).toBe('');
  const row = async () => prisma.order.findUniqueOrThrow({ where: { id: made.data.id }, include: { items: { orderBy: { id: 'asc' } } } });
  if (paid) expect((await send('ADMIN', 'POST', `/orders/${made.data.id}/payments`, { method: 'CASH', amount: (await row()).dueAmount, due: (await row()).dueAmount })).message).toBe('');
  return { id: made.data.id as string, code: made.data.code as string, row };
}
/** Хаагдаж, ачаанд орсон. */
async function ship(item: Goods) {
  await prisma.productRound.update({ where: { id: item.id }, data: { status: 'CLOSED', closeAt: new Date(Date.now() - HOUR) } });
  expect((await shipGoods((method, path, body) => send('ADMIN', method, path, body), [item.id])).message).toBe('');
  const batch = (await prisma.productRound.findUniqueOrThrow({ where: { id: item.id } })).batchId!;
  return { arrive: async (arrivedQty: number) => expect((await send('ADMIN', 'POST', `/batches/${batch}/arrivals`, { lines: [{ roundId: item.id, selections: {}, arrivedQty }] })).message).toBe('') };
}
const hand = (itemId: string, qty = 1) => send('STAFF', 'POST', '/handover/partial', { items: [{ itemId, qty, expectedHandedQty: 0 }] });

describe('жагсаалт', () => {
  it('нэг хүн нэг мөр; бараа төлөвөөрөө задарч, цэс бүрд зөвхөн өөрийнх нь дүн', async () => {
    const one = await person(), [bed, table, chair] = [await goods('Ор', 50_000), await goods('Ширээ'), await goods('Сандал', 5_000)];
    await order(one, [bed, table]);
    const second = await order(one, [chair], { qty: 3 });
    await (await ship(chair)).arrive(2);
    const [line] = (await second.row()).items;
    expect((await hand(line!.id)).message).toBe('');

    const ordered = await one.list('&tab=ordered');
    expect(ordered.data).toHaveLength(1);
    expect(ordered.meta).toMatchObject({ total: 1, counts: { ordered: 1, arrived: 1, taken: 1 }, subs: { waiting: 1, transit: 1 } });
    // Гурван бараа: ор, ширээ гараагүй, сандлын нэг нь замд.
    expect(ordered.data[0]).toMatchObject({ customer: { id: one.id, name: one.name }, pieces: 3, amount: 75_000, due: 0, parts: [{ key: 'waiting', qty: 2 }, { key: 'transit', qty: 1 }] });
    expect(ordered.data[0].images).toHaveLength(3);
    expect(ordered.data[0].goods).toMatch(/ ба 2 бараа$/);
    // Нэгийг нь олгомогц үлдсэн нь ч дэлгүүрээс авах бараа болно.
    expect(await one.row('&tab=arrived')).toMatchObject({ goods: chair.name, pieces: 1, amount: 5_000, parts: [{ key: 'pickup', qty: 1 }] });
    expect(await one.row('&tab=taken')).toMatchObject({ goods: chair.name, pieces: 1, amount: 5_000, parts: [] });

    expect(await one.row('&tab=ordered&sub=transit')).toMatchObject({ goods: chair.name, pieces: 1, amount: 5_000 });
    expect(await one.row('&tab=ordered&sub=waiting')).toMatchObject({ pieces: 2, amount: 70_000 });
    for (const [method, sub, others] of [[null, 'none', ['pickup', 'delivery']], ['PICKUP', 'pickup', ['none', 'delivery']], ['DELIVERY', 'delivery', ['none', 'pickup']]] as const) {
      await prisma.orderItem.update({ where: { id: line!.id }, data: { fulfilment: method } });
      expect(await one.row(`&tab=arrived&sub=${sub}`)).toMatchObject({ pieces: 1 });
      for (const other of others) expect((await one.list(`&tab=arrived&sub=${other}`)).data).toEqual([]);
    }
  });

  it('төлөөгүй, цуцлагдсан, устсан бараа гурван цэсэнд орохгүй; дутуу төлбөртэй «Захиалсан» үлдэгдэлтэй гарна', async () => {
    const one = await person(), item = await goods('Гэрэл');
    const unpaid = await order(one, [item], { paid: false });
    const all = async () => (await one.list()).meta.counts;
    expect(await all()).toEqual({ ordered: 0, arrived: 0, taken: 0 });
    expect((await send('ADMIN', 'PATCH', `/orders/${unpaid.id}/status`, { status: 'CONFIRMED', force: true, reason: 'Дараа төлнө' })).message).toBe('');
    expect(await one.row('&tab=ordered')).toMatchObject({ amount: 20_000, due: 20_000 });
    const page = (await one.page()).data;
    expect([page.due, page.orders[0].due]).toEqual([20_000, 20_000]);
    await prisma.orderItem.updateMany({ where: { orderId: unpaid.id }, data: { cancelledAt: new Date() } });
    expect(await all()).toEqual({ ordered: 0, arrived: 0, taken: 0 });
    await prisma.orderItem.updateMany({ where: { orderId: unpaid.id }, data: { cancelledAt: null } });
    await prisma.order.update({ where: { id: unpaid.id }, data: { deletedAt: new Date() } });
    expect(await all()).toEqual({ ordered: 0, arrived: 0, taken: 0 });
  });

  it('үлдэгдэл: аль ч цэсэнд хүний хуудастай яг ижил; сагс, цуцлагдсан, өр хаасан нь орохгүй', async () => {
    const one = await person(), [bed, table, chair] = [await goods('Ор', 50_000), await goods('Ширээ'), await goods('Сандал', 5_000)];
    // Ирсэн, каргоны 18,000 дутуу; дутуу ч ADMIN оруулсан 20,000; төлөөгүй сагс 5,000; цуцлагдсан 5,000.
    const arrived = await order(one, [bed]);
    await (await ship(bed)).arrive(1);
    await prisma.order.update({ where: { id: arrived.id }, data: { cargoFee: 18_000, dueAmount: 18_000 } });
    const partial = await order(one, [table], { paid: false });
    expect((await send('ADMIN', 'PATCH', `/orders/${partial.id}/status`, { status: 'CONFIRMED', force: true, reason: 'Дараа төлнө' })).message).toBe('');
    await order(one, [chair], { paid: false });
    const cancelled = await order(one, [chair], { paid: false });
    await prisma.order.update({ where: { id: cancelled.id }, data: { status: 'CANCELLED' } });
    const seen = async () => { const { data } = await one.page(); return [(await one.row('&tab=ordered')).due, (await one.row('&tab=arrived')).due, (await one.row('&tab=arrived')).shopDue, data.due, data.cartDue]; };
    expect(await seen()).toEqual([38_000, 38_000, 38_000, 38_000, 5_000]);
    await prisma.order.update({ where: { id: partial.id }, data: { debtClosedAt: new Date() } });
    expect(await seen()).toEqual([18_000, 18_000, 18_000, 18_000, 5_000]);
  });

  it('эрэмбэ: Захиалсан шинэ нь дээрээ, Ирсэн удаан хүлээсэн нь дээрээ; хуудаслахад давхардахгүй', async () => {
    const tag = randomUUID().slice(0, 8), item = await goods('Хөшиг');
    const people = await Promise.all([1, 2, 3].map(() => person(tag))), made: string[] = [];
    for (const one of people) made.push((await order(one, [item])).id);
    const names = async (query: string) => (await send('ADMIN', 'GET', `/orders/people?q=${tag}${query}`)).data.map((row: any) => row.customer.id);
    for (const [i, id] of made.entries()) await prisma.order.update({ where: { id }, data: { createdAt: new Date(Date.now() - i * DAY) } });
    expect(await names('&tab=ordered')).toEqual(people.map((one) => one.id));
    expect([...(await names('&tab=ordered&pageSize=2')), ...(await names('&tab=ordered&pageSize=2&page=2'))]).toEqual(people.map((one) => one.id));
    await (await ship(item)).arrive(3);
    for (const [i, id] of made.entries()) await prisma.orderItem.updateMany({ where: { orderId: id }, data: { arrivedAt: new Date(Date.now() - i * DAY) } });
    expect(await names('&tab=arrived')).toEqual(people.map((one) => one.id).reverse());
  });

  it('хайлт: нэр, утас (зай, зураастай ч), бараа, дотоод код; хариунд код байхгүй', async () => {
    const one = await person(), [lamp, mat] = [await goods('Дэнлүү'), await goods('Хивс')], made = await order(one, [lamp, mat]);
    const phone = '99887766'.replace(/\d{4}$/, one.id.replace(/\D/g, '').slice(-4).padStart(4, '3'));
    await prisma.customer.update({ where: { id: one.id }, data: { phone } }).catch(() => undefined);
    const saved = (await prisma.customer.findUniqueOrThrow({ where: { id: one.id } })).phone!;
    for (const text of [one.name.toUpperCase(), saved, saved.replace(/(\d{4})(?=\d)/, '$1-'), mat.name, made.code, made.code.toLowerCase()]) {
      const found = await send('ADMIN', 'GET', `/orders/people?q=${encodeURIComponent(text)}`);
      const mine = found.data.find((row: any) => row.customer.id === one.id);
      expect(mine, text).toMatchObject({ pieces: 2, amount: 40_000 });
      expect(JSON.stringify(found)).not.toContain(made.code);
      // Хайсан бараа нь эхэнд: мөр нь яагаад гарсан нь харагдана.
      if (text === mat.name) expect(mine.goods).toBe(`${mat.name} ба 1 бараа`);
    }
    for (const wild of ['%', '_', '\\']) expect((await send('ADMIN', 'GET', `/orders/people?q=${encodeURIComponent(`${wild}${one.name}`)}`)).data, wild).toEqual([]);
  });

  it('харах хүрээ өргөсөхгүй: STAFF, OWNER ижил жагсаалт, LEASING 403; шимтгэл нь ороогүй лизинг, лизингийн эзний бараа гарахгүй', async () => {
    const one = await person(), item = await goods('Буйдан'), made = await order(one, [item]);
    const seen = (await one.list()).data;
    for (const role of ['STAFF', 'OWNER'] as const) expect((await one.list('', role)).data).toEqual(seen);
    expect((await one.list('', 'LEASING')).status).toBe(403);
    expect((await one.page('LEASING')).status).toBe(403);
    // Хуучин жагсаалтын хүрээтэй ижил.
    const old = async () => (await send('STAFF', 'GET', `/orders?q=${encodeURIComponent(one.name)}`)).data.length;
    expect(await old()).toBe(1);
    await prisma.order.update({ where: { id: made.id }, data: { isLeasing: true, status: 'NEW', paidAmount: 0, dueAmount: 20_000 } });
    expect((await one.list()).data).toEqual([]);
    expect((await one.page()).data).toMatchObject({ goods: [], orders: [], due: 0 });
    await prisma.order.update({ where: { id: made.id }, data: { isLeasing: false, status: 'CONFIRMED', payeeKind: 'LEASING' } });
    expect([(await one.list()).data.length, (await one.page()).data.orders.length]).toEqual([await old(), await old()]);
  });
});

describe('хүний хуудас', () => {
  it('бараа бүр төлөв, өдөртэй; худалдан авалт бүрийн үлдэгдэл; код байхгүй', async () => {
    const one = await person(), [bed, table] = [await goods('Ор', 50_000), await goods('Ширээ')];
    const first = await order(one, [bed]), second = await order(one, [table], { paid: false });
    await (await ship(bed)).arrive(1);
    const { data } = await one.page();
    expect(data.goods).toEqual([expect.objectContaining({ orderId: first.id, name: bed.name, tab: 'arrived', stateLabel: 'Ирсэн', qty: 1, amount: 50_000, method: null, orderedAt: expect.any(String), at: expect.any(String) })]);
    expect(data.orders.map((row: any) => [row.id, row.ordered, row.due])).toEqual([[second.id, false, 20_000], [first.id, true, 0]]);
    // Төлөөгүй сагс үлдэгдэлд орохгүй, тусдаа дүн.
    expect([data.due, data.cartDue, data.ready]).toEqual([0, 20_000, 1]);
    for (const text of [first.code, second.code]) expect(JSON.stringify(data)).not.toContain(text);
  });

  it('түүх бүх захиалгынх нэг дор, хэн хэзээ; зөвхөн ADMIN, OWNER', async () => {
    const one = await person(), item = await goods('Толь'), made = await order(one, [item]);
    await order(one, [item]);
    const { data } = await one.page();
    const titles = data.history.map((row: any) => row.title);
    expect(titles.filter((text: string) => text === 'Захиалга шивсэн')).toHaveLength(2);
    expect(titles.filter((text: string) => text.startsWith('Төлбөр 20,000₮'))).toHaveLength(2);
    for (const row of data.history) expect(row).toMatchObject({ by: expect.any(String), at: expect.any(String), order: expect.stringContaining(item.name) });
    expect(JSON.stringify(data)).not.toContain(made.code);
    expect((await one.page('OWNER')).data.history).toHaveLength(data.history.length);
    expect((await one.page('STAFF')).data.history).toBeNull();
    expect((await send('ADMIN', 'GET', '/orders/people/байхгүй')).status).toBe(404);
  });
});

describe('дотоод код админы бусад хариунд бичвэр болж гарахгүй', () => {
  it('жагсаалт, хүний бараа, касс, багц, олноор цуцлах: гарчиг, нэртэй', async () => {
    const one = await person(), item = await goods('Шүүгээ'), made = await order(one, [item]);
    const title = expect.stringMatching(new RegExp(`^${item.name}, \\d+-р сарын \\d+$`));
    expect((await send('ADMIN', 'GET', `/orders?q=${encodeURIComponent(one.name)}`)).data[0]).toMatchObject({ title });
    const [mine] = (await send('STAFF', 'GET', `/handover/customer?id=${one.id}`)).data;
    expect([mine.orders[0].title, mine.items[0].orderTitle]).toEqual([title, title]);
    expect((await send('ADMIN', 'GET', '/handover/cashbox')).data.rows.find((row: any) => row.orderId === made.id)).toMatchObject({ title, name: one.name });
    const { data } = await send('ADMIN', 'POST', '/orders/bulk-status', { ids: [made.id], status: 'HANDED_OVER' }).then((res) => (res.data ? res : { data: { failed: [] } }));
    for (const row of data.failed) expect(row).toMatchObject({ name: one.name, title });
  });
});
