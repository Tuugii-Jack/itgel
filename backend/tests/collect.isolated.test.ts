import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startFakeQpay } from './helpers/fakeQpay.js';

/** «Бүгдийг нэг дор авах»: ирсэн бараа, дүн, сонголтоо солих, жолоочид өгөхтэй ба төлөгдөхтэй зэрэгцэх. */
let bank: Awaited<ReturnType<typeof startFakeQpay>>;
let app: { url: string; close: () => Promise<void> };
let prisma: typeof import('../src/prisma.js').prisma;
let seed: typeof import('./helpers/seedAdmin.js');
let signCustomerToken: typeof import('../src/lib/jwt.js').signCustomerToken;
let randomIp: typeof import('./helpers/httpApp.js').randomIp;
let forgetSettings: () => void;
let admin: Record<string, string>, leasingId = '', driver = '';
let before: { storageFeePerDay: number; storageFreeDays: number };
const DAY = 86_400_000;

beforeAll(async () => {
  bank = await startFakeQpay();
  bank.stubEnv();
  ({ prisma } = await import('../src/prisma.js'));
  seed = await import('./helpers/seedAdmin.js');
  ({ signCustomerToken } = await import('../src/lib/jwt.js'));
  const settings = await import('../src/services/settings.js');
  forgetSettings = settings.invalidateSettingsCache;
  const http = await import('./helpers/httpApp.js');
  randomIp = http.randomIp;
  app = await http.startApp();
  admin = (await seed.seedAdmin('ADMIN')).headers;
  leasingId = (await seed.seedAdmin('LEASING')).admin.id;
  before = await settings.getSettings();
  await prisma.setting.updateMany({ data: { storageFeePerDay: 500, storageFreeDays: 3 } });
  forgetSettings();
  driver = (await prisma.courier.create({ data: { name: 'Жолооч', phone: String(80_000_000 + Math.floor(Math.random() * 999_999)) } })).id;
}, 30_000);
afterAll(async () => {
  if (before) await prisma.setting.updateMany({ data: { storageFeePerDay: before.storageFeePerDay, storageFreeDays: before.storageFreeDays } });
  forgetSettings?.();
  await app?.close(); await bank?.close(); vi.unstubAllEnvs();
});

let statuses: number[] = [], retries = 0;
beforeEach(() => { statuses = []; retries = 0; vi.spyOn(console, 'warn').mockImplementation((...args) => { if (String(args[0]).includes('[retry]')) retries += 1; }); });
afterEach(() => {
  bank.reset();
  vi.restoreAllMocks();
  expect(statuses.filter((status) => status >= 500), '5xx').toEqual([]);
  expect(retries, 'түгжрэл (deadlock)').toBe(0);
});

const send = async (headers: Record<string, string>, method: string, path: string, body?: unknown) => {
  const response = await fetch(`${app.url}/api${path}`, { method, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': randomIp(), 'Idempotency-Key': randomUUID(), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  statuses.push(response.status);
  const text = await response.text(), json = (text.startsWith('{') ? JSON.parse(text) : {}) as { data: any; toPay?: any; balances?: any; arrived?: any; error?: { message: string; details?: any } };
  return { status: response.status, data: json.data, page: json, message: json.error?.message ?? '', code: json.error?.details?.code as string | undefined };
};
async function person() {
  const { customer } = await seed.seedCatalog();
  await prisma.customer.update({ where: { id: customer.id }, data: { district: 'Баянгол', khoroo: '3', addressText: 'Байр 1, 20 тоот' } });
  return { id: customer.id, headers: { Authorization: `Bearer ${signCustomerToken({ sub: customer.id, email: null, phone: customer.phone, tv: customer.tokenVersion })}` } };
}
type Person = Awaited<ReturnType<typeof person>>;
/** Барааны үнэ төлсөн, `days` хоногийн өмнө ирсэн захиалга. Карго ширхэг бүрд 3,000. Хадгалалт 3 хоног үнэгүй, дараа нь өдөрт 500. */
async function order(one: Person, { lines = 1, days = 0, leasing = false, ...extra }: { lines?: number; days?: number; leasing?: boolean } & Record<string, unknown> = {}) {
  const { round, product, t } = await seed.seedCatalog(), subtotal = lines * 20_000, fee = leasing ? 2_000 : 0, paid = subtotal + fee, arrivedAt = new Date(Date.now() - days * DAY), storageFee = Math.max(0, days - 3) * 500 * lines;
  await prisma.productRound.update({ where: { id: round.id }, data: { cargoFee: 3_000 } });
  const made = await prisma.order.create({
    data: {
      code: `CL-${t.toUpperCase()}`, customerId: one.id, status: 'ARRIVED', subtotal, isLeasing: leasing, leasingFee: fee, payeeKind: leasing ? 'LEASING' : 'SHOP', leasingOperatorAdminId: leasing ? leasingId : null,
      cargoFee: lines * 3_000, storageFee, paidAmount: paid, shopPaidAmount: leasing ? 0 : paid, dueAmount: lines * 3_000 + storageFee,
      payments: { create: { kind: 'PAYMENT', amount: paid, method: 'CASH', payeeKind: leasing ? 'LEASING' : 'SHOP', actor: 'test' } },
      items: { create: Array.from({ length: lines }, (_, i) => ({ roundId: round.id, productId: product.id, nameSnapshot: `Бараа ${i + 1}`, qty: 1, unitPrice: 20_000, costPriceSnapshot: 1, arrivedQty: 1, arrivedAt, stockHold: 'CONSUMED' as const })) },
      ...extra,
    }, include: { items: { orderBy: { id: 'asc' } } },
  });
  return { id: made.id, code: made.code, ids: made.items.map((item) => item.id), row: () => prisma.order.findUniqueOrThrow({ where: { id: made.id }, include: { delivery: { include: { trips: true } }, items: { orderBy: { id: 'asc' } }, payments: true } }) };
}
type Made = Awaited<ReturnType<typeof order>>;
const noCargo = async (made: Made) => { await prisma.productRound.update({ where: { id: (await prisma.orderItem.findFirstOrThrow({ where: { orderId: made.id } })).roundId }, data: { cargoFee: 0 } }); };
const HOME = { type: 'DELIVERY', payMethod: 'QPAY', district: 'Баянгол', khoroo: '3', address: 'Байр 1, 20 тоот' }, STORE = { type: 'PICKUP', payMethod: 'STORE' }, NOW = { type: 'PICKUP', payMethod: 'QPAY' };
const choose = (one: Person, itemIds: string[], how: Record<string, unknown>, changing?: string[]) => send(one.headers, 'POST', '/me/goods/fulfilment', { itemIds, ...how, ...(changing && { changing }) });
const arrived = async (one: Person, code?: string) => (await send(one.headers, 'GET', `/me/goods/arrived${code ? `?code=${code}` : ''}`)).data;
const goods = async (one: Person) => (await send(one.headers, 'GET', '/me/goods')).page;
/** Ажилтан хэвлэсэн жагсаалтаараа жолоочид өгнө. */
async function printed(made: Made) {
  await prisma.delivery.update({ where: { orderId: made.id }, data: { courierId: driver, courierName: 'Жолооч', status: 'ASSIGNED' } });
  const { delivery } = await made.row();
  return (itemIds = made.ids) => send(admin, 'POST', '/admin/deliveries/give', { deliveries: [{ id: delivery!.id, courierId: driver, district: delivery!.district, khoroo: delivery!.khoroo, addressText: delivery!.addressText, items: itemIds.map((itemId) => ({ itemId, qty: 1 })) }] });
}
const times = async (count: number, lanes: number, run: (i: number) => Promise<void>) => {
  let next = 0;
  await Promise.all(Array.from({ length: lanes }, async () => { while (next < count) { const i = next; next += 1; await run(i); } }));
};

describe('ирсэн бараа', () => {
  it('захиалга бүрийн карго, хураамж, дүн; хэлсэн дүн нь сонгосны дараа төлөхтэй яг тэнцүү; лизингийн үлдэгдэлтэй, өөр хүнийх орохгүй', async () => {
    for (const type of ['PICKUP', 'DELIVERY'] as const) {
      const one = await person(), fresh = await order(one, { lines: 2 }), stored = await order(one, { days: 7 }), leased = await order(one, { leasing: true, days: 5 });
      await order(await person());
      await order(one, { leasing: true, paidAmount: 2_000 });
      const page = await arrived(one), of = (made: Made) => page.orders.find((row: any) => row.code === made.code);
      expect(page.orders).toHaveLength(3);
      expect(page.place).toEqual({ district: 'Баянгол', khoroo: '3', addressText: 'Байр 1, 20 тоот' });
      expect([fresh, stored, leased].map((made) => [of(made).due, of(made).account, of(made).lines.map((line: any) => [line.cargo, line.storage, line.method])])).toEqual([
        [{ PICKUP: 6_000, DELIVERY: 6_000 }, 'SHOP', [[3_000, 0, null], [3_000, 0, null]]],
        [{ PICKUP: 5_000, DELIVERY: 3_000 }, 'SHOP', [[3_000, 2_000, null]]],
        [{ PICKUP: 4_000, DELIVERY: 3_000 }, 'SHOP', [[3_000, 1_000, null]]],
      ]);
      const saved = await choose(one, [...fresh.ids, ...stored.ids, ...leased.ids], type === 'DELIVERY' ? HOME : NOW);
      expect(saved.message).toBe('');
      for (const made of [fresh, stored, leased]) expect(saved.data.orders.find((row: any) => row.code === made.code), made.code).toMatchObject({ toPay: of(made).due[type], account: 'SHOP' });
      // Нэг QR яг энэ дүнгээр гарна.
      const invoice = await send(one.headers, 'POST', '/me/qpay/invoice', { codes: [fresh.code, stored.code, leased.code] });
      expect(invoice.data.amount).toBe([fresh, stored, leased].reduce((sum, made) => sum + of(made).due[type], 0));
    }
  });

  it('нэг захиалгын хуудаснаас зөвхөн тэр захиалга; өөр хүнийх 404; нэвтрээгүй 401', async () => {
    const one = await person(), [a] = [await order(one), await order(one)];
    expect((await arrived(one, a.code.toLowerCase())).orders.map((row: any) => row.code)).toEqual([a.code]);
    expect((await send((await person()).headers, 'GET', `/me/goods/arrived?code=${a.code}`)).status).toBe(404);
    expect((await send({}, 'GET', '/me/goods/arrived')).status).toBe(401);
  });
});

describe('сонголт', () => {
  it('QR төлөлгүй гарвал дээд карт нэг дүнгээр үргэлжилнэ; дэлгүүрт төлөхийг сонговол карт гарахгүй; төлөгдвөл арилна', async () => {
    const one = await person(), a = await order(one), b = await order(one, { lines: 2 }), c = await order(one);
    expect((await goods(one)).toPay).toBeNull();
    // Картын зураг: эхний 3 барааных, зураггүй нь null.
    await prisma.product.update({ where: { id: (await c.row()).items[0]!.productId }, data: { images: ['https://img.test/c.png'] } });
    expect((await goods(one)).arrived).toMatchObject({ count: 4, images: ['https://img.test/c.png', null, null] });
    await choose(one, [...a.ids, ...b.ids], HOME);
    await choose(one, c.ids, STORE);
    const page = await goods(one);
    expect([page.toPay.amount, page.toPay.codes.sort()]).toEqual([9_000, [a.code, b.code].sort()]);
    expect(page.balances).toEqual([expect.objectContaining({ orderCode: c.code, kind: 'CARGO', amount: 3_000, atStore: true })]);
    const { data } = await send(one.headers, 'POST', '/me/qpay/invoice', { codes: page.toPay.codes });
    bank.pay(data.invoiceId);
    expect((await send(one.headers, 'POST', `/me/qpay/${data.invoiceId}/verify`)).data.paid).toBe(true);
    expect((await goods(one)).toPay).toBeNull();
    expect(await choose(one, (await order(one)).ids, { ...HOME, payMethod: 'STORE' })).toMatchObject({ status: 400 });
  });

  it('маргааш нь төлөхөд хураамж өнөөдрийнхөөр: QR, захиалга хоёр ижил дүнтэй', async () => {
    const one = await person(), a = await order(one, { days: 5 }), b = await order(one);
    await choose(one, [...a.ids, ...b.ids], NOW);
    await prisma.orderItem.updateMany({ where: { orderId: a.id }, data: { arrivedAt: new Date(Date.now() - 6 * DAY) } });
    const invoice = (await send(one.headers, 'POST', '/me/qpay/invoice', { codes: [a.code, b.code] })).data;
    expect([invoice.amount, (await a.row()).storageFee, (await a.row()).dueAmount]).toEqual([7_500, 1_500, 4_500]);
    expect(bank.status(invoice.invoiceId)).toBe('OPEN');
  });

  it('жолоочид өгөөгүй бол солино: хүргэлт үүсэж, арилж, хураамж дагаж өөрчлөгдөнө; түүхэнд үлдэнэ', async () => {
    const one = await person(), a = await order(one, { days: 7 }), b = await order(one, { lines: 2 }), all = [...a.ids, ...b.ids];
    await choose(one, all, HOME);
    expect([(await a.row()).dueAmount, (await a.row()).delivery !== null]).toEqual([3_000, true]);
    expect((await arrived(one)).orders.flatMap((row: any) => row.lines.map((line: any) => line.method))).toEqual(['DELIVERY', 'DELIVERY', 'DELIVERY']);
    expect((await goods(one)).data.map((row: any) => [row.method, row.canRechoose])).toEqual(Array(3).fill(['DELIVERY', true]));

    expect((await choose(one, all, STORE, all)).message).toBe('');
    expect(await a.row()).toMatchObject({ dueAmount: 5_000, storageFee: 2_000, fulfilment: 'PICKUP', cargoPayMethod: 'CASH', delivery: null });
    expect((await a.row()).items[0]!.deliveryChosenAt).toBeNull();

    // Зөвхөн нэгийг нь буцааж хүргүүлнэ, өөр хаягаар.
    expect((await choose(one, [b.ids[0]!], { ...HOME, address: 'Байр 9, 9 тоот' }, [b.ids[0]!])).message).toBe('');
    expect(await b.row()).toMatchObject({ fulfilment: 'DELIVERY', cargoPayMethod: 'QPAY', delivery: { addressText: 'Байр 9, 9 тоот' } });
    expect((await b.row()).items.map((item) => item.fulfilment)).toEqual(['DELIVERY', 'PICKUP']);
    expect((await arrived(one)).place.addressText).toBe('Байр 9, 9 тоот');
    // Зөвхөн төлөх аргаа солино.
    expect((await choose(one, a.ids, NOW, a.ids)).message).toBe('');
    expect((await a.row()).cargoPayMethod).toBe('QPAY');
    const log = await prisma.auditLog.findMany({ where: { entity: 'Order', entityId: a.id, action: 'FULFILMENT' }, orderBy: { createdAt: 'asc' } });
    expect(log.map((row) => [(row.before as any)?.fulfilment ?? null, (row.after as any).fulfilment])).toEqual([[null, 'DELIVERY'], ['DELIVERY', 'PICKUP'], ['PICKUP', 'PICKUP']]);
  });

  it('өөр төхөөрөмж түрүүлсэн бол дарж бичихгүй; жолоочид өгсөн бол солихгүй, буцаж ирвэл болно', async () => {
    const one = await person(), a = await order(one, { lines: 2, cargoFee: 0, dueAmount: 0 });
    await noCargo(a);
    await choose(one, a.ids, HOME);
    expect(await choose(one, a.ids, STORE)).toMatchObject({ status: 409, code: 'ORDER_CHANGED' });
    expect((await (await printed(a))([a.ids[0]!])).data.failed).toEqual([]);
    expect(await choose(one, a.ids, STORE, a.ids)).toMatchObject({ status: 409, code: 'WITH_COURIER' });
    expect((await a.row()).items.map((item) => item.fulfilment)).toEqual(['DELIVERY', 'DELIVERY']);
    expect((await arrived(one)).orders[0].lines.map((line: any) => line.id)).toEqual([a.ids[1]]);
    expect((await arrived(one)).orders[0].preparing.map((item: any) => item.id)).toEqual([a.ids[1]]);
    expect((await goods(one)).data.map((row: any) => row.canRechoose).sort()).toEqual([false, true]);
    // Үлдсэнийг нь өөрөө авна: гарсан хүргэлт хэвээр.
    expect((await choose(one, [a.ids[1]!], STORE, [a.ids[1]!])).message).toBe('');
    const { delivery } = await a.row();
    expect(delivery!.trips).toHaveLength(1);
    expect((await send(admin, 'POST', `/admin/deliveries/trips/${delivery!.trips[0]!.id}/returned`)).status).toBeLessThan(300);
    expect((await choose(one, [a.ids[0]!], STORE, [a.ids[0]!])).message).toBe('');
    expect(await a.row()).toMatchObject({ fulfilment: 'PICKUP', delivery: { trips: [{ deliveredAt: null }] } });
  });
});

describe('зэрэгцээ', () => {
  it('жолоочид өгөх, өөрөө авахаар солих яг зэрэг, 60 удаа: нэг нь л болно', async () => {
    const seen = { gave: 0, changed: 0 };
    await times(60, 5, async (i) => {
      const one = await person(), a = await order(one, { cargoFee: 0, dueAmount: 0 });
      await noCargo(a);
      await choose(one, a.ids, HOME);
      const give = await printed(a);
      const [gave, changed] = i % 2 ? await Promise.all([give(), choose(one, a.ids, STORE, a.ids)]) : (await Promise.all([choose(one, a.ids, STORE, a.ids), give()])).reverse() as [Awaited<ReturnType<typeof give>>, Awaited<ReturnType<typeof choose>>];
      const { items, delivery } = await a.row(), out = gave.data.failed.length === 0;
      expect(out, changed.message).toBe(changed.status === 409);
      if (out) { seen.gave += 1; expect([items[0]!.fulfilment, delivery!.trips.length]).toEqual(['DELIVERY', 1]); } else { seen.changed += 1; expect([items[0]!.fulfilment, delivery]).toEqual(['PICKUP', null]); }
    });
    expect(seen.gave + seen.changed).toBe(60);
    expect(Math.min(seen.gave, seen.changed)).toBeGreaterThan(0);
  }, 90_000);

  it('нийтийн QR төлөгдөх яг тэр үед сонголтоо солих, 60 удаа: банк = дэвтэр, давхар бүртгэл 0', async () => {
    const all: Made[] = [], due = new Map<string, () => void>(), seen = { paid: 0, closed: 0 };
    bank.hooks.beforeCancel = (id) => { const pay = due.get(id); due.delete(id); pay?.(); };
    await times(60, 5, async (i) => {
      const one = await person(), a = await order(one, { days: 7 }), b = await order(one), ids = [...a.ids, ...b.ids];
      all.push(a, b);
      await choose(one, ids, NOW);
      const invoice = (await send(one.headers, 'POST', '/me/qpay/invoice', { codes: [a.code, b.code] })).data.invoiceId as string;
      const callbacks: Promise<unknown>[] = [], call = () => send({}, 'GET', `/orders/qpay/callback?invoice_id=${invoice}`), pay = () => { if (bank.status(invoice) === 'OPEN') { bank.pay(invoice); callbacks.push(call(), call()); } };
      if (i % 3 === 0) due.set(invoice, pay);
      const changing = choose(one, ids, HOME, ids);
      if (i % 3 === 1) pay();
      expect((await changing).message).toBe('');
      await Promise.all(callbacks);
      if (bank.invoices.get(invoice)!.paidAmount > 0) { seen.paid += 1; await call(); } else { seen.closed += 1; expect(bank.status(invoice)).toBe('CANCELLED'); }
      const recorded = await prisma.payment.findMany({ where: { qpayInvoiceId: invoice } });
      expect(recorded.reduce((sum, row) => sum + row.amount, 0)).toBe(bank.invoices.get(invoice)!.paidAmount);
      expect(new Set(recorded.map((row) => row.orderId)).size).toBe(recorded.length);
      expect((await a.row()).items[0]!.fulfilment).toBe('DELIVERY');
    });
    expect(Math.min(seen.paid, seen.closed)).toBeGreaterThan(10);
  }, 90_000);

  it('хоёр төхөөрөмж зэрэг өөрөөр сонгох, 60 удаа: бүгд эсвэл аль нь ч үгүй', async () => {
    await times(60, 5, async () => {
      const one = await person(), a = await order(one), b = await order(one, { lines: 2 }), ids = [...a.ids, ...b.ids];
      const answers = await Promise.all([choose(one, ids, HOME), choose(one, ids.toReversed(), STORE)]);
      expect(answers.map((row) => row.status).sort()).toEqual([200, 409]);
      const methods = new Set([...(await a.row()).items, ...(await b.row()).items].map((item) => item.fulfilment));
      expect([...methods]).toEqual([answers[0]!.status === 200 ? 'DELIVERY' : 'PICKUP']);
    });
  }, 90_000);
});
