import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startOfUbDay } from '../src/lib/date.js';
import { signCustomerToken } from '../src/lib/jwt.js';
import { prisma } from '../src/prisma.js';
import { recordPayment } from '../src/services/payments.js';
import { invalidateSettingsCache } from '../src/services/settings.js';
import { randomIp, startApp } from './helpers/httpApp.js';
import { seedAdmin, seedCatalog } from './helpers/seedAdmin.js';

/** Хүргэлтийн шат: Бэлдэх → Жолоочид өгсөн → Хүргэсэн, буцаж ирэх, зэрэг явах. */
type Headers = Record<string, string>;
let app: Awaited<ReturnType<typeof startApp>>;
let admin: Headers;
let bold: string;
let dorj: string;
let phones = 81_000_000;

const send = async (headers: Headers, method: string, path: string, body?: unknown) => {
  const response = await fetch(`${app.url}/api${path}`, { method, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': randomIp(), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = (await response.json()) as { data: any; meta?: any; error?: { message: string; details?: any } };
  return { status: response.status, data: json.data, meta: json.meta, message: json.error?.message ?? '', details: json.error?.details };
};
const courier = async (name: string) => (await send(admin, 'POST', '/admin/couriers', { name, phone: String((phones += 1)) })).data.id as string;
const areas = async (id: string, places: string[]) => {
  const plan = await send(admin, 'POST', `/admin/couriers/${id}/preview`, { places });
  expect((await send(admin, 'PATCH', `/admin/couriers/${id}/areas`, { places, expected: plan.data.total })).message).toBe('');
  return plan.data as { total: number };
};

beforeAll(async () => { app = await startApp(); admin = (await seedAdmin('ADMIN')).headers; });
afterAll(async () => { await app.close(); });
beforeEach(async () => {
  await prisma.delivery.deleteMany();
  await prisma.courierArea.deleteMany();
  await prisma.courier.updateMany({ data: { isActive: false } });
  [bold, dorj] = [await courier('Болд'), await courier('Дорж')];
  await areas(bold, ['Баянгол']);
});

const HOUR = 3_600_000;
type Line = { qty?: number; arrivedQty?: number };
/** Төлсөн, агуулахад ирсэн захиалга. */
async function order(lines: Line[] = [{}], extra: Record<string, unknown> = {}, who?: { id: string; phone: string | null; tokenVersion: number }) {
  const { customer: fresh, round, product, t } = await seedCatalog();
  const customer = who ?? fresh, qty = lines.reduce((sum, line) => sum + (line.qty ?? 1), 0);
  const made = await prisma.order.create({ data: {
    code: `DS-${t.toUpperCase()}`, customerId: customer.id, status: 'ARRIVED', subtotal: qty * 10_000, paidAmount: qty * 10_000, shopPaidAmount: qty * 10_000, dueAmount: 0,
    payments: { create: { kind: 'PAYMENT', amount: qty * 10_000, method: 'QPAY', payeeKind: 'SHOP', actor: 'test', createdAt: new Date(Date.now() - 30 * 24 * HOUR) } },
    items: { create: lines.map((line, i) => ({ roundId: round.id, productId: product.id, nameSnapshot: `Бараа ${i + 1}`, qty: line.qty ?? 1, arrivedQty: line.arrivedQty ?? line.qty ?? 1, arrivedAt: new Date(), unitPrice: 10_000, costPriceSnapshot: 1, stockHold: 'CONSUMED' })) },
    ...extra,
  }, include: { items: { orderBy: { id: 'asc' } } } });
  const buyer: Headers = { Authorization: `Bearer ${signCustomerToken({ sub: customer.id, email: null, phone: customer.phone, tv: customer.tokenVersion })}` };
  const choose = (itemIds = made.items.map((item) => item.id), place: Record<string, unknown> = {}) =>
    send(buyer, 'POST', `/orders/${made.code}/fulfilment`, { type: 'DELIVERY', district: 'Баянгол', khoroo: '3', address: 'Байр 1, 20 тоот', itemIds, payMethod: 'QPAY', ...place });
  return {
    id: made.id, code: made.code, items: made.items, customer, buyer, choose,
    row: () => prisma.order.findUniqueOrThrow({ where: { id: made.id }, include: { items: { orderBy: { id: 'asc' } }, delivery: true, trips: { orderBy: { givenAt: 'asc' } } } }),
    handed: async () => (await prisma.orderItem.findMany({ where: { orderId: made.id }, orderBy: { id: 'asc' } })).map((item) => item.handedOverQty),
    age: (hours: number) => prisma.orderItem.updateMany({ where: { orderId: made.id, deliveryChosenAt: { not: null } }, data: { deliveryChosenAt: new Date(Date.now() - hours * HOUR) } }),
  };
}
type Placed = Awaited<ReturnType<typeof order>>;
const board = async (stage: 'prepare' | 'out' | 'done') => (await send(admin, 'GET', `/admin/deliveries/board?stage=${stage}`)).data as any[];
const rowsOf = async (stage: 'prepare' | 'out' | 'done', one: Placed) => (await board(stage)).filter((row) => row.order.id === one.id);
const goods = (rows: any[]) => rows.map((row) => row.order.items.map((item: any) => [item.name, item.qty]));
/** Дэлгэц шиг: жагсаалтад байгааг хэвлээд «Тийм» дарна. */
const give = async (rows: any[], key: string = randomUUID()) => send({ ...admin, 'Idempotency-Key': key }, 'POST', '/admin/deliveries/give', { deliveries: rows.map((row) => ({ id: row.id, courierId: row.courierId, district: row.district, khoroo: row.khoroo, addressText: row.addressText, items: row.order.items.map(({ itemId, qty }: any) => ({ itemId, qty })) })) });
const deliver = (ids: string[], headers = admin) => send(headers, 'POST', '/admin/deliveries/delivered', { ids });
async function given(lines?: Line[]) {
  const one = await order(lines);
  expect((await one.choose()).message).toBe('');
  expect((await give(await rowsOf('prepare', one))).data.failed).toEqual([]);
  return { ...one, trip: (await rowsOf('out', one))[0] };
}

describe('шатууд', () => {
  it('сонгосон → Бэлдэх → жолоочид өгсөн → хүргэсэн; хэрэглэгч гурван алхмаа харна', async () => {
    const one = await order([{ qty: 2 }, {}]);
    const steps = async () => (await send(one.buyer, 'GET', `/orders/${one.code}`)).data.deliveries.map((row: any) => row.stage);
    expect(await steps()).toEqual([]);
    await one.choose();
    const [row] = await rowsOf('prepare', one);
    expect(row).toMatchObject({ courierName: 'Болд', stage: 'prepare', givenAt: null });
    expect(Date.now() - new Date(row.chosenAt).getTime()).toBeLessThan(10_000);
    expect(goods([row])).toEqual([[['Бараа 1', 2], ['Бараа 2', 1]]]);
    expect(await steps()).toEqual(['chosen']);
    expect((await give([row])).data).toEqual({ done: [row.id], failed: [] });
    expect(await rowsOf('prepare', one)).toEqual([]);
    const [trip] = await rowsOf('out', one);
    expect(trip).toMatchObject({ courierName: 'Болд', chosenAt: row.chosenAt, addressText: 'Байр 1, 20 тоот' });
    expect(await steps()).toEqual(['given']);
    expect((await deliver([trip.id])).data).toEqual({ done: [trip.id], failed: [] });
    expect(await steps()).toEqual(['received']);
    expect(await one.handed()).toEqual([2, 1]);
    expect(await one.row()).toMatchObject({ status: 'HANDED_OVER', delivery: { status: 'DELIVERED', courierName: 'Болд' } });
    expect([await rowsOf('out', one), (await rowsOf('done', one)).length]).toEqual([[], 1]);
  });

  it('хүргэгчгүй бол өгөхгүй, хүргэгч нь хооронд нь солигдсон бол хэлнэ; бусад нь үргэлжилнэ', async () => {
    const [ok, far, moved] = [await order(), await order(), await order()];
    await ok.choose();
    await far.choose(undefined, { district: 'Хан-Уул' });
    await moved.choose();
    const rows = [...await rowsOf('prepare', ok), ...await rowsOf('prepare', far), ...await rowsOf('prepare', moved)];
    await send(admin, 'PATCH', `/admin/deliveries/${rows[2].id}`, { courierId: dorj });
    const { data } = await give(rows);
    expect(data.done).toEqual([rows[0].id]);
    expect(data.failed).toEqual([{ id: rows[1].id, code: far.code, name: expect.stringMatching(/^Cust /), message: expect.stringContaining('оноогоогүй') }, { id: rows[2].id, code: moved.code, name: expect.stringMatching(/^Cust /), message: expect.stringContaining('Дорж болж солигдсон') }]);
  });

  it('хамгийн удсан нь дээрээ, нэг хүний нэг хаяг зэрэгцэнэ; цаг нь сонгосон мөчөөс', async () => {
    const a = await order(), b = await order(), c = await order([{}], {}, a.customer), d = await order([{}], {}, a.customer);
    for (const one of [a, b]) await one.choose();
    await c.choose(undefined, { address: '  байр 1,  20 ТООТ ' });
    await d.choose(undefined, { address: 'Өөр байр 5' });
    await a.age(1); await b.age(50); await c.age(80); await d.age(10);
    const rows = (await board('prepare')).filter((row) => [a, b, c, d].some((one) => one.id === row.order.id));
    expect(rows.map((row) => row.order.code)).toEqual([c.code, a.code, b.code, d.code]);
    expect([rows[0].door === rows[1].door, rows[0].door === rows[3].door]).toEqual([true, false]);
    expect(Math.round((Date.now() - new Date(rows[0].chosenAt).getTime()) / HOUR)).toBe(80);
  });

  it('буцаж ирсэн: Бэлдэх рүү анхны цагтайгаа; дахин өгөхөд ч цаг хэвээр; давхар дарах алдаа биш', async () => {
    const one = await order([{ qty: 2 }]);
    await one.choose();
    await one.age(60);
    const [row] = await rowsOf('prepare', one);
    await give([row]);
    const [trip] = await rowsOf('out', one);
    const back = await Promise.all([1, 2].map(() => send(admin, 'POST', `/admin/deliveries/trips/${trip.id}/returned`)));
    expect(back.map((r) => r.status)).toEqual([200, 200]);
    const [again] = await rowsOf('prepare', one);
    expect([again.chosenAt, goods([again])]).toEqual([row.chosenAt, [[['Бараа 1', 2]]]]);
    expect((await deliver([trip.id])).data.failed[0].message).toContain('Буцаж ирсэн');
    await give([again]);
    expect((await rowsOf('out', one))[0]).toMatchObject({ chosenAt: row.chosenAt });
    expect(await one.handed()).toEqual([0]);
  });

  it('олноор «Хүргэсэн»: төлбөр дутуу нь аль нь, яагаад гэдгээ хэлж үлдэнэ', async () => {
    const [a, b, c] = [await given(), await given(), await given()];
    await prisma.order.update({ where: { id: b.id }, data: { storageFee: 3_000, dueAmount: 3_000 } });
    const { data } = await deliver([a.trip.id, b.trip.id, c.trip.id]);
    expect(data.done).toEqual([a.trip.id, c.trip.id]);
    expect(data.failed).toEqual([{ id: b.trip.id, code: b.code, name: expect.stringMatching(/^Cust /), message: expect.stringContaining('QPay') }]);
    expect([await a.handed(), await b.handed(), await rowsOf('out', b)]).toEqual([[1], [0], [expect.anything()]]);
  });

  it('дүүргийн хүргэгч солигдоход бэлдэж байгаа нь шилжинэ, жолоочид өгсөн нь шилжихгүй', async () => {
    const away = await given(), waiting = await order();
    await waiting.choose();
    expect(await areas(dorj, ['Баянгол'])).toMatchObject({ total: 1 });
    expect([(await rowsOf('out', away))[0].courierName, (await rowsOf('prepare', waiting))[0].courierName]).toEqual(['Болд', 'Дорж']);
    const list = (await send(admin, 'GET', '/admin/couriers')).data.couriers;
    expect(list.filter((row: any) => row.isActive).map((row: any) => [row.name, row.open, row.out])).toEqual([['Болд', 0, 1], ['Дорж', 1, 0]]);
  });

  it('үлдсэн ширхэг дараа ирэхэд тусдаа орж, цаг нь ирсэн мөчөөс эхэлнэ', async () => {
    const { registerBatchArrivals } = await import('../src/services/batchArrival.js');
    const one = await order([{ qty: 3, arrivedQty: 2 }]);
    const { roundId } = (await one.row()).items[0]!;
    const batch = await prisma.batch.create({ data: { name: `Үлдсэн ${randomUUID().slice(0, 6)}` } });
    await prisma.productRound.update({ where: { id: roundId }, data: { batchId: batch.id, status: 'CLOSED', closeAt: new Date(Date.now() - HOUR) } });
    await one.choose();
    await one.age(70);
    await give(await rowsOf('prepare', one));
    const arrive = (arrivedQty: number, reason?: string) => registerBatchArrivals(batch.id, [{ roundId, selections: {}, arrivedQty }], 'test', new Date(), { reason });
    // Жолоочид байгаа 2 ширхгийг «ирээгүй» болгохгүй.
    await expect(arrive(1, 'Буруу')).rejects.toThrow('жолоочид өгсөн');
    await arrive(3);
    const [rest] = await rowsOf('prepare', one), [trip] = await rowsOf('out', one);
    expect([goods([rest]), goods([trip])]).toEqual([[[['Бараа 1', 1]]], [[['Бараа 1', 2]]]]);
    expect(Date.now() - new Date(rest.chosenAt).getTime()).toBeLessThan(10_000);
    await deliver([trip.id]);
    expect([await one.handed(), (await one.row()).status, goods(await rowsOf('prepare', one))]).toEqual([[2], 'ARRIVED', [[['Бараа 1', 1]]]]);
  });
});

describe('хэвлэсэн хаяг', () => {
  const MOVED = 'Хаяг нь солигдсон. Дахин хэвлэнэ үү.';

  it('хэвлэсний дараа хаяг, хороо, дүүрэг солигдсон хүргэлт өгөгдөхгүй, бусад нь үргэлжилнэ; дахин хэвлэвэл шинэ хаягаар гарна', async () => {
    const [same, street, khoroo, district] = [await order([{}, {}]), await order([{}, {}]), await order([{}, {}]), await order([{}, {}])];
    await areas(bold, ['Баянгол', 'Хан-Уул']);
    const all = [same, street, khoroo, district];
    for (const one of all) await one.choose([one.items[0]!.id]);
    const printed = (await Promise.all(all.map((one) => rowsOf('prepare', one)))).flat();
    await same.choose([same.items[1]!.id]);
    await street.choose([street.items[1]!.id], { address: 'Шинэ байр 9, 5 тоот' });
    await khoroo.choose([khoroo.items[1]!.id], { khoroo: '4' });
    await district.choose([district.items[1]!.id], { district: 'Хан-Уул' });
    const { data } = await give(printed);
    expect(data.done).toEqual([printed[0].id]);
    expect(data.failed).toEqual([street, khoroo, district].map((one, i) => ({ id: printed[i + 1].id, code: one.code, name: expect.stringMatching(/^Cust /), message: MOVED })));
    const [again] = await rowsOf('prepare', street);
    expect([again.addressText, goods([again])]).toEqual(['Шинэ байр 9, 5 тоот', [[['Бараа 1', 1], ['Бараа 2', 1]]]]);
    expect((await give([again])).data.failed).toEqual([]);
    expect((await rowsOf('out', street))[0].addressText).toBe('Шинэ байр 9, 5 тоот');
  });

  it('жолоочид өгөх, хаяг солих яг зэрэг: гарсан хүргэлт үргэлж хэвлэсэн хаягтай, эсвэл огт гарахгүй', async () => {
    for (let round = 0; round < 16; round += 1) {
      const one = await order([{}, {}]);
      await one.choose([one.items[0]!.id]);
      const rows = await rowsOf('prepare', one), change = () => one.choose([one.items[1]!.id], { address: 'Шинэ байр 9, 5 тоот' });
      const slow = round % 4 === 3 ? 6 : 0;
      const [gave, chose] = await Promise.all([new Promise((resolve) => setTimeout(resolve, slow)).then(() => give(rows)), change()]);
      expect(chose.status, `${round}: ${chose.message}`).toBe(200);
      const out = await rowsOf('out', one), waiting = await rowsOf('prepare', one);
      expect(waiting.map((row) => row.addressText)).toEqual(['Шинэ байр 9, 5 тоот']);
      if (gave.data.done.length === 1) {
        expect([out[0].addressText, goods(out), goods(waiting)]).toEqual(['Байр 1, 20 тоот', [[['Бараа 1', 1]]], [[['Бараа 2', 1]]]]);
      } else {
        expect([gave.data.failed[0].message, out, goods(waiting)]).toEqual([MOVED, [], [[['Бараа 1', 1], ['Бараа 2', 1]]]]);
      }
    }
  }, 30_000);

  it('админ хаягийг засах, жолоочид өгөх зэрэг: гарсан хаяг хэвлэснээс зөрөхгүй', async () => {
    for (let round = 0; round < 10; round += 1) {
      const one = await order();
      await one.choose();
      const rows = await rowsOf('prepare', one);
      const [gave, saved] = await Promise.all([give(rows), send(admin, 'PATCH', `/admin/deliveries/${rows[0].id}`, { addressText: 'Ажилтны зассан 7' })]);
      expect(saved.status, saved.message).toBe(200);
      const out = await rowsOf('out', one);
      expect(out.map((row) => row.addressText)).toEqual(gave.data.done.length === 1 ? ['Байр 1, 20 тоот'] : []);
      if (gave.data.done.length === 0) expect(gave.data.failed[0].message).toBe(MOVED);
    }
  }, 30_000);
});

describe('хэрэглэгчийн жагсаалт', () => {
  it('жолоочид байгаа ширхгийг мөрөөр нь хэлнэ: буцаж ирсэн, хүргэгдсэн нь орохгүй, өөр хүнийх гарахгүй', async () => {
    const one = await order([{ qty: 3, arrivedQty: 2 }, {}]), id = one.items[0]!.id;
    const out = async (who = one) => (await send(who.buyer, 'GET', '/me/orders')).data.map((row: any) => row.withCourier);
    expect(await out()).toEqual([{}]);
    await one.choose([id]);
    expect(await out()).toEqual([{}]);
    await give(await rowsOf('prepare', one));
    expect(await out()).toEqual([{ [id]: 2 }]);
    expect(await out(await order())).toEqual([{}]);
    const [trip] = await rowsOf('out', one);
    await send(admin, 'POST', `/admin/deliveries/trips/${trip.id}/returned`);
    expect(await out()).toEqual([{}]);
    await give(await rowsOf('prepare', one));
    await deliver([(await rowsOf('out', one))[0].id]);
    expect([await out(), await one.handed()]).toEqual([[{}], [2, 0]]);
  });
});

describe('төлбөр дутуу', () => {
  /** Карго нь төлөгдөөгүй. */
  const owe = async (one: Placed, cargoFee = 5_000) => {
    await prisma.productRound.update({ where: { id: one.items[0]!.roundId }, data: { cargoFee } });
    await prisma.order.update({ where: { id: one.id }, data: { cargoFee, dueAmount: cargoFee } });
  };
  const pay = (one: Placed, amount = 5_000) => recordPayment({ orderId: one.id, kind: 'PAYMENT', amount, method: 'QPAY', actor: 'test', payeeKind: 'SHOP' });

  it('төлбөр дутуу нь хамгийн доор, жолоочид өгөгдөхгүй, бусад нь үргэлжилнэ; төлсний дараа хугацаа тэр мөчөөс эхэлнэ', async () => {
    const [paid, unpaid] = [await order(), await order()];
    for (const one of [paid, unpaid]) await one.choose();
    await paid.age(1); await unpaid.age(100);
    await owe(unpaid);
    const mine = async () => (await board('prepare')).filter((row) => [paid.id, unpaid.id].includes(row.order.id));
    const rows = await mine();
    expect(rows.map((row) => [row.order.code, row.order.shopDueAmount])).toEqual([[paid.code, 0], [unpaid.code, 5_000]]);
    const { data } = await give(rows);
    expect(data).toEqual({ done: [rows[0].id], failed: [{ id: rows[1].id, code: unpaid.code, name: expect.stringMatching(/^Cust /), message: 'Төлбөр 5,000₮ дутуу байна. Бүрэн төлсний дараа жолоочид өгнө.' }] });
    expect(await rowsOf('out', unpaid)).toEqual([]);
    await pay(unpaid);
    const [ready] = await mine();
    expect(ready.order.shopDueAmount).toBe(0);
    expect(Date.now() - new Date(ready.chosenAt).getTime()).toBeLessThan(10_000);
    expect((await give([ready])).data.failed).toEqual([]);
    const [trip] = await rowsOf('out', unpaid);
    expect(trip.chosenAt).toBe(ready.chosenAt);
    await send(admin, 'POST', `/admin/deliveries/trips/${trip.id}/returned`);
    expect((await rowsOf('prepare', unpaid))[0].chosenAt).toBe(ready.chosenAt);
  });

  it('хүргэлт сонгохоос өмнө төлсөн бол хугацаа сонгосон цагаас; хэсэгчлэн төлсөн нь дутуу хэвээр', async () => {
    const one = await order();
    await one.choose();
    await one.age(50);
    const hours = async () => Math.round((Date.now() - new Date((await rowsOf('prepare', one))[0].chosenAt).getTime()) / HOUR);
    expect(await hours()).toBe(50);
    await owe(one);
    await pay(one, 2_000);
    const [row] = await rowsOf('prepare', one);
    expect(row.order.shopDueAmount).toBe(3_000);
    expect((await give([row])).data.done).toEqual([]);
  });

  it('төлбөр орох, жолоочид өгөх яг зэрэг: төлөгдөөгүй байхад хэзээ ч гарахгүй, төлбөр алга болохгүй', async () => {
    for (let round = 0; round < 16; round += 1) {
      const one = await order();
      await one.choose();
      await owe(one);
      const rows = await rowsOf('prepare', one);
      const [gave] = await Promise.all([new Promise((resolve) => setTimeout(resolve, (round % 4) * 3)).then(() => give(rows)), pay(one)]);
      const row = await one.row(), payment = await prisma.payment.findFirstOrThrow({ where: { orderId: one.id, amount: 5_000 } });
      expect([row.dueAmount, row.paidAmount], `${round}`).toEqual([0, 15_000]);
      if (gave.data.done.length === 1) {
        expect(row.trips).toHaveLength(1);
        expect(row.trips[0]!.chosenAt.getTime()).toBe(payment.createdAt.getTime());
      } else {
        expect([row.trips.length, gave.data.failed[0].message]).toEqual([0, expect.stringContaining('дутуу')]);
        expect((await give(await rowsOf('prepare', one))).data.failed).toEqual([]);
      }
    }
  }, 30_000);
});

describe('цэсний тоо', () => {
  it('«Бэлдэх»-тэй ижил: жолоочид өгсөн, цуцлагдсан захиалгынх орохгүй', async () => {
    const same = async () => { const [menu, list] = await Promise.all([send(admin, 'GET', '/admin/reports/summary'), send(admin, 'GET', '/admin/deliveries/board')]); expect(menu.data.pendingDeliveries).toBe(list.meta.counts.prepare); return menu.data.pendingDeliveries as number; };
    const [a, b, c] = [await order(), await order(), await order()];
    for (const one of [a, b, c]) await one.choose();
    expect(await same()).toBe(3);
    await give(await rowsOf('prepare', a));
    expect(await same()).toBe(2);
    await prisma.order.update({ where: { id: b.id }, data: { status: 'CANCELLED' } });
    expect(await same()).toBe(1);
  });
});

describe('жолоочид байгаа бараа', () => {
  it('дэлгүүрээс олгох, засах, цуцлах, төлөв буцаах боломжгүй; буцаж ирсний дараа болно', async () => {
    const one = await given([{ qty: 2 }, {}]);
    const itemId = one.items[0]!.id;
    const hand = () => send({ ...admin, 'Idempotency-Key': randomUUID() }, 'POST', '/admin/handover/partial', { items: [{ itemId, qty: 1, expectedHandedQty: 0 }] });
    const cancelLine = () => send(admin, 'POST', `/admin/orders/${one.id}/payments/items/${itemId}/cancel`, { refund: false });
    const detail = async () => (await send(admin, 'GET', `/admin/orders/${one.id}`)).data.edit;
    const { version, lines, addBlocked } = await detail();
    expect([lines[itemId], addBlocked]).toEqual(['Жолоочид өгсөн барааг засахгүй.', expect.stringContaining('Шинэ захиалга')]);
    const refused = [
      await hand(), await cancelLine(), await send(admin, 'PATCH', `/admin/orders/${one.id}/status`, { status: 'CANCELLED' }), await send(admin, 'POST', `/admin/orders/${one.id}/status/revert`, {}),
      await send(admin, 'POST', `/admin/orders/${one.id}/edit/preview`, { version, lines: [{ itemId, qty: 1 }] }), await send(admin, 'PATCH', `/admin/deliveries/${(await one.row()).delivery!.id}`, { status: 'DELIVERED' }),
    ];
    expect(refused.map((row) => row.status)).toEqual([409, 409, 409, 409, 409, 409]);
    for (const row of refused) expect(row.message).toMatch(/жолоочид|Жолоочид/);
    expect(await one.handed()).toEqual([0, 0]);
    await send(admin, 'POST', `/admin/deliveries/trips/${one.trip.id}/returned`);
    expect((await detail()).lines[itemId]).toBeNull();
    expect((await cancelLine()).status).toBe(200);
  });

  it('хүргэсэнд зөвхөн жолоочид өгсөн ширхэг олгогдоно, дараа сонгосон нь Бэлдэх дотор үлдэнэ', async () => {
    const one = await order([{}, {}]);
    await one.choose([one.items[0]!.id]);
    await give(await rowsOf('prepare', one));
    expect((await one.choose([one.items[1]!.id], { address: 'Шинэ хаяг 9' })).message).toBe('');
    const [next] = await rowsOf('prepare', one), [trip] = await rowsOf('out', one);
    expect([goods([next]), next.addressText, goods([trip]), trip.addressText]).toEqual([[[['Бараа 2', 1]]], 'Шинэ хаяг 9', [[['Бараа 1', 1]]], 'Байр 1, 20 тоот']);
    await deliver([trip.id]);
    expect([await one.handed(), goods(await rowsOf('prepare', one)), (await one.row()).status]).toEqual([[1, 0], [[['Бараа 2', 1]]], 'ARRIVED']);
    await give(await rowsOf('prepare', one));
    await deliver([(await rowsOf('out', one))[0].id]);
    expect([await one.handed(), (await one.row()).status, (await rowsOf('done', one)).length]).toEqual([[1, 1], 'HANDED_OVER', 2]);
  });
});

describe('давхар, зэрэг', () => {
  it('«Тийм»-ийг давхар дарах, тасраад дахин илгээх: нэг л удаа өгнө, анхны цаг хэвээр; хамт өгсөн нь нэг бүлэг', async () => {
    const [a, b] = [await order(), await order()];
    await a.choose(); await b.choose();
    const rows = [...await rowsOf('prepare', a), ...await rowsOf('prepare', b)], key = randomUUID();
    const both = await Promise.all([give(rows, key), give(rows, key)]);
    for (const reply of both) expect(reply.data).toEqual({ done: rows.map((row) => row.id), failed: [] });
    const first = [...await rowsOf('out', a), ...await rowsOf('out', b)];
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect((await give(rows, key)).data.failed).toEqual([]);
    const now = [...await rowsOf('out', a), ...await rowsOf('out', b)];
    expect(now).toHaveLength(2);
    expect(now.map((row) => row.givenAt)).toEqual(first.map((row) => row.givenAt));
    expect(new Set(now.map((row) => row.batchId)).size).toBe(1);
    // Өөр ажилтан хуучин жагсаалтаасаа дахин өгөх гэвэл татгалзана.
    expect((await give(rows)).data.failed.map((row: any) => row.message)).toEqual([expect.stringContaining('аль хэдийн өгөгдсөн'), expect.stringContaining('аль хэдийн өгөгдсөн')]);
    expect(await prisma.deliveryTrip.count({ where: { orderId: { in: [a.id, b.id] } } })).toBe(2);
  });

  it('жолоочид өгөх, хэрэглэгч шинэ бараа сонгох яг зэрэг: шинэ нь гарсан хүргэлтэд орохгүй, алга ч болохгүй', async () => {
    for (let round = 0; round < 12; round += 1) {
      const one = await order([{}, {}]);
      await one.choose([one.items[0]!.id]);
      const rows = await rowsOf('prepare', one);
      const [gave, chose] = await Promise.all([give(rows), one.choose([one.items[1]!.id])]);
      expect([gave.data.failed, chose.status], `${round}: ${chose.message}`).toEqual([[], 200]);
      expect([goods(await rowsOf('out', one)), goods(await rowsOf('prepare', one))], `${round}`).toEqual([[[['Бараа 1', 1]]], [[['Бараа 2', 1]]]]);
      await deliver([(await rowsOf('out', one))[0].id]);
      expect(await one.handed()).toEqual([1, 0]);
    }
  }, 30_000);

  it('хүргэсэн, буцаж ирсэн зэрэг: нэг нь л болж, ширхэг давхардахгүй; хоёр ажилтан зэрэг «Хүргэсэн» дарахад алдаа гарахгүй', async () => {
    const other = (await seedAdmin('ADMIN')).headers;
    for (let round = 0; round < 8; round += 1) {
      const one = await given([{ qty: 2 }]);
      const [done, back] = await Promise.all([deliver([one.trip.id]), send(admin, 'POST', `/admin/deliveries/trips/${one.trip.id}/returned`)]);
      const delivered = done.data.done.length === 1;
      expect(back.status, `${round}`).toBe(delivered ? 409 : 200);
      expect([await one.handed(), (await rowsOf('prepare', one)).length]).toEqual(delivered ? [[2], 0] : [[0], 1]);
      const two = await given([{ qty: 2 }]);
      const pair = await Promise.all([deliver([two.trip.id]), deliver([two.trip.id], other)]);
      expect(pair.map((row) => row.data.failed)).toEqual([[], []]);
      expect(await two.handed()).toEqual([2]);
    }
  }, 30_000);
});

describe('эрх, ачаалалтай, хуучин өгөгдөл', () => {
  it('STAFF харна, өөрчлөхгүй; LEASING огт орохгүй', async () => {
    const one = await given();
    for (const role of ['STAFF', 'LEASING'] as const) {
      const { headers } = await seedAdmin(role);
      expect((await send(headers, 'GET', '/admin/deliveries/board')).status).toBe(role === 'STAFF' ? 200 : 403);
      for (const [method, path, body] of [['PATCH', '/busy', { busy: true }], ['POST', '/give', { deliveries: [{ id: 'x', courierId: null, district: 'Баянгол', khoroo: null, addressText: null, items: [{ itemId: 'x', qty: 1 }] }] }], ['POST', '/delivered', { ids: [one.trip.id] }], ['POST', `/trips/${one.trip.id}/returned`, {}]] as const) {
        expect((await send({ ...headers, 'Idempotency-Key': randomUUID() }, method, `/admin/deliveries${path}`, body)).status, `${role} ${path}`).toBe(403);
      }
    }
    expect(await one.handed()).toEqual([0]);
  });

  it('«Ачаалалтай» асаахад дэлгүүрт харагдана, унтраахад арилна', async () => {
    const shown = async () => (await send({}, 'GET', '/store')).data.deliveryBusy;
    expect(await shown()).toBe(false);
    expect((await send(admin, 'PATCH', '/admin/deliveries/busy', { busy: true })).data).toEqual({ busy: true });
    expect([await shown(), (await send(admin, 'GET', '/admin/deliveries/board')).meta.busy]).toEqual([true, true]);
    await send(admin, 'PATCH', '/admin/deliveries/busy', { busy: false });
    expect(await shown()).toBe(false);
    invalidateSettingsCache();
  });

  it('өмнөх хувилбарын хүргэлт: цаг нь бичигдээгүй, гараар бичсэн нэр, мөргүй сонголттой ч Бэлдэх дотор гарч, хүргэгдэнэ', async () => {
    const one = await order([{ qty: 2 }], { fulfilment: 'DELIVERY' });
    const day = startOfUbDay(new Date(Date.now() - 3 * 24 * HOUR));
    await prisma.delivery.create({ data: { orderId: one.id, district: 'Баянгол', scheduledDay: day, createdAt: day, courierName: 'Ганбаа', status: 'ASSIGNED' } });
    const [row] = await rowsOf('prepare', one);
    expect(row).toMatchObject({ courierId: null, courierName: 'Ганбаа', courierManual: true, chosenAt: day.toISOString() });
    expect((await give([row])).data.failed).toEqual([]);
    await deliver([(await rowsOf('out', one))[0].id]);
    expect(await one.row()).toMatchObject({ status: 'HANDED_OVER', delivery: { status: 'DELIVERED', courierName: 'Ганбаа' }, items: [{ handedOverQty: 2, fulfilment: 'DELIVERY' }] });
  });
});
