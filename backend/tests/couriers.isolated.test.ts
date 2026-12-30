import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startOfUbDay } from '../src/lib/date.js';
import { signCustomerToken } from '../src/lib/jwt.js';
import { prisma } from '../src/prisma.js';
import { randomIp, startApp } from './helpers/httpApp.js';
import { seedAdmin, seedCatalog } from './helpers/seedAdmin.js';

/** Хүргэлтийг дүүргээр хуваарилах: хүргэгч, хариуцах газар, автоматаар ба гараар оноох. */
let app: Awaited<ReturnType<typeof startApp>>;
let admin: Awaited<ReturnType<typeof seedAdmin>>['headers'];
beforeAll(async () => { app = await startApp(); admin = (await seedAdmin('ADMIN')).headers; });
afterAll(async () => { await app.close(); });
beforeEach(async () => {
  await prisma.delivery.deleteMany();
  await prisma.courierArea.deleteMany();
  await prisma.courier.updateMany({ data: { isActive: false } });
});

type Headers = Record<string, string>;
const send = async (headers: Headers, method: string, path: string, body?: unknown) => {
  const response = await fetch(`${app.url}/api${path}`, { method, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': randomIp(), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = (await response.json()) as { data: any; meta?: { total: number }; error?: { message: string; details?: any } };
  return { status: response.status, data: json.data, meta: json.meta, message: json.error?.message ?? '', details: json.error?.details };
};
const DAY = 86_400_000;
let phones = 80_000_000;
const courier = async (name: string, places: string[] = []) => {
  const made = await send(admin, 'POST', '/admin/couriers', { name, phone: String((phones += 1)) });
  expect(made.status).toBe(201);
  if (places.length > 0) await give(made.data.id, places);
  return made.data.id as string;
};
/** Дэлгэц шиг: эхлээд хэдэн хүргэлт шилжихийг асууж, тэр тоогоор батална. */
async function give(id: string, places: string[]) {
  const plan = await send(admin, 'POST', `/admin/couriers/${id}/preview`, { places });
  expect(plan.status).toBe(200);
  expect((await send(admin, 'PATCH', `/admin/couriers/${id}/areas`, { places, expected: plan.data.total })).status).toBe(200);
  return plan.data;
}
async function order(extra: { delivery?: Record<string, unknown>; status?: 'ARRIVED' | 'CANCELLED' | 'HANDED_OVER' } = {}) {
  const { customer, round, product, t } = await seedCatalog();
  const made = await prisma.order.create({ data: {
    code: `CR-${t.toUpperCase()}`, customerId: customer.id, status: extra.status ?? 'ARRIVED', subtotal: 20_000, paidAmount: 20_000, shopPaidAmount: 20_000, dueAmount: 0,
    payments: { create: { kind: 'PAYMENT', amount: 20_000, method: 'QPAY', payeeKind: 'SHOP', actor: 'test' } },
    items: { create: { roundId: round.id, productId: product.id, nameSnapshot: 'Ширээ', qty: 2, arrivedQty: 2, arrivedAt: new Date(), unitPrice: 10_000, costPriceSnapshot: 1, fulfilment: extra.delivery ? 'DELIVERY' : null, stockHold: 'CONSUMED' } },
    ...(extra.delivery && { fulfilment: 'DELIVERY', delivery: { create: { district: 'Баянгол', scheduledDay: startOfUbDay(new Date()), ...extra.delivery } as any } }),
  }, include: { items: true, delivery: true } });
  const buyer: Headers = { Authorization: `Bearer ${signCustomerToken({ sub: customer.id, email: null, phone: customer.phone, tv: customer.tokenVersion })}` };
  const choose = (district: string, itemIds = made.items.map((item) => item.id)) => send(buyer, 'POST', `/orders/${made.code}/fulfilment`, { type: 'DELIVERY', district, khoroo: '3-р хороо', address: 'Байр 1', itemIds, payMethod: 'QPAY' });
  return { ...made, buyer, choose, row: () => prisma.delivery.findUniqueOrThrow({ where: { orderId: made.id } }) };
}
const who = ({ courierName, status, courierManual }: { courierName: string | null; status: string; courierManual: boolean }) => [courierName, status, courierManual];

describe('хүргэгч бүртгэх, эрх', () => {
  it('нэр, утас шалгана; STAFF харна, засахгүй; нэвтрэх эрх үүсэхгүй', async () => {
    const users = await prisma.adminUser.count();
    const id = await courier('Б. Болд');
    expect((await send(admin, 'POST', '/admin/couriers', { name: 'б. болд', phone: '99112233' })).status).toBe(409);
    expect((await send(admin, 'POST', '/admin/couriers', { name: 'Дорж', phone: '123' })).status).toBe(400);
    expect((await send(admin, 'POST', '/admin/couriers', { name: ' ', phone: '99112233' })).status).toBe(400);
    const staff = (await seedAdmin('STAFF')).headers, leasing = (await seedAdmin('LEASING')).headers;
    expect((await send(staff, 'GET', '/admin/couriers')).status).toBe(200);
    const one = await order({ delivery: {} });
    for (const headers of [staff, leasing]) {
      for (const [method, path, body] of [['POST', '/couriers', { name: 'X', phone: '99112233' }], ['PATCH', `/couriers/${id}`, { isActive: false, expected: 0 }], ['PATCH', `/couriers/${id}/areas`, { places: ['Баянгол'], expected: 0 }], ['PATCH', `/deliveries/${one.delivery!.id}`, { courierId: id }]] as const) {
        expect((await send(headers, method, `/admin${path}`, body)).status, `${method} ${path}`).toBe(403);
      }
    }
    expect((await send(leasing, 'GET', '/admin/couriers')).status).toBe(403);
    expect((await send({}, 'GET', '/admin/couriers')).status).toBe(401);
    expect(await prisma.adminUser.count()).toBe(users + 2);
  });

  it('нэг дүүрэг нэг хүргэгчид: өөрт нь өгөхөд өмнөхөөс шилжинэ; «Сүхбаатар» дүүрэг, аймаг хоёр тусдаа', async () => {
    const bold = await courier('Болд', ['Баянгол', 'Сүхбаатар']), dorj = await courier('Дорж', ['Сүхбаатар аймаг', 'Архангай аймаг']);
    const plan = await give(dorj, ['Сүхбаатар аймаг', 'Архангай аймаг', 'Баянгол']);
    expect(plan.changes).toEqual([{ place: 'Баянгол', from: { id: bold, name: 'Болд' }, to: { id: dorj, name: 'Дорж' }, deliveries: 0 }]);
    const { couriers, unassigned } = (await send(admin, 'GET', '/admin/couriers')).data;
    const areas = Object.fromEntries(couriers.filter((row: any) => row.isActive).map((row: any) => [row.name, row.areas]));
    expect(areas).toEqual({ Болд: ['Сүхбаатар'], Дорж: ['Баянгол', 'Архангай аймаг', 'Сүхбаатар аймаг'] });
    const free = unassigned.map((row: any) => row.place);
    expect(free).toContain('Налайх');
    expect(free).not.toContain('Сүхбаатар');
    expect((await send(admin, 'POST', `/admin/couriers/${bold}/preview`, { places: ['Марс'] })).status).toBe(400);
    for (const [district, name] of [['Сүхбаатар', 'Болд'], ['Сүхбаатар аймаг', 'Дорж'], ['Архангай', 'Дорж']] as const) {
      const one = await order();
      expect((await one.choose(district)).status).toBe(200);
      expect(who(await one.row()), district).toEqual([name, 'ASSIGNED', false]);
    }
  });

  it('бүх аймгийг нэг дор өгнө, үйлдлийн түүхэнд бичигдэнэ', async () => {
    const id = await courier('Аймгийн унаа'), { places } = (await send(admin, 'GET', '/admin/couriers')).data;
    expect(places.aimag).toHaveLength(21);
    expect((await give(id, places.aimag)).changes).toHaveLength(21);
    const log = await prisma.auditLog.findFirstOrThrow({ where: { entity: 'Courier', entityId: id, action: 'ASSIGN_AREAS' } });
    expect((log.after as any).areas).toHaveLength(21);
    expect(log.actor).toMatch(/^admin:/);
  });
});

describe('автоматаар оноох', () => {
  it('хэрэглэгч хүргэлт сонгоход дүүргийнхээ хүргэгчид, хүргэгчгүй бол «Хуваарилаагүй»', async () => {
    await courier('Болд', ['Баянгол']);
    const one = await order(), two = await order();
    await one.choose('Баянгол');
    await two.choose('Налайх');
    expect(who(await one.row())).toEqual(['Болд', 'ASSIGNED', false]);
    expect(who(await two.row())).toEqual([null, 'PENDING', false]);
    const { unassigned, couriers } = (await send(admin, 'GET', '/admin/couriers')).data;
    expect(unassigned.find((row: any) => row.place === 'Налайх')).toEqual({ place: 'Налайх', open: 1 });
    expect(couriers.find((row: any) => row.name === 'Болд' && row.isActive).open).toBe(1);
  });

  it('дүүрэг солигдвол шинээр, гараар сонгосон байсан ч; дүүрэг хэвээр бол гараар сонгосон нь үлдэнэ', async () => {
    await courier('Болд', ['Баянгол']);
    await courier('Дорж', ['Хан-Уул']);
    const third = await courier('Гантөмөр');
    const one = await order();
    // Хоёр мөртэй захиалга: нэгийг нь түрүүлж, нөгөөг нь дараа сонгоно.
    const [first] = one.items;
    const extra = await prisma.orderItem.create({ data: { orderId: one.id, roundId: first!.roundId, productId: first!.productId, nameSnapshot: 'Сандал', qty: 1, arrivedQty: 1, arrivedAt: new Date(), unitPrice: 0, costPriceSnapshot: 0, stockHold: 'CONSUMED' } });
    const more = await prisma.orderItem.create({ data: { orderId: one.id, roundId: first!.roundId, productId: first!.productId, nameSnapshot: 'Гэрэл', qty: 1, arrivedQty: 1, arrivedAt: new Date(), unitPrice: 0, costPriceSnapshot: 0, stockHold: 'CONSUMED' } });
    await one.choose('Баянгол', [first!.id]);
    const id = (await one.row()).id;
    expect((await send(admin, 'PATCH', `/admin/deliveries/${id}`, { courierId: third })).status).toBe(200);
    expect(who(await one.row())).toEqual(['Гантөмөр', 'ASSIGNED', true]);
    expect((await one.choose('Баянгол', [extra.id])).status).toBe(200);
    expect(who(await one.row())).toEqual(['Гантөмөр', 'ASSIGNED', true]);
    expect((await one.choose('Хан-Уул', [more.id])).status).toBe(200);
    expect(who(await one.row())).toEqual(['Дорж', 'ASSIGNED', false]);
    // Ажилтан хаягийг нь засахад ч мөн адил.
    await send(admin, 'PATCH', `/admin/deliveries/${id}`, { district: 'Налайх' });
    expect(who(await one.row())).toEqual([null, 'PENDING', false]);
  });

  it('хүргэсний дараа үлдсэн бараа ирж дахин нээгдвэл одоогийн хүргэгчид; өмнөх нь түүхэнд үлдэнэ', async () => {
    const bold = await courier('Болд', ['Баянгол']), dorj = await courier('Дорж');
    const one = await order({ delivery: { status: 'DELIVERED', courierId: bold, courierName: 'Болд', courierManual: true, scheduledDay: new Date(Date.now() - 3 * DAY) } });
    await give(dorj, ['Баянгол']);
    expect(who(await one.row())).toEqual(['Болд', 'DELIVERED', true]);
    const { syncDeliveriesWithArrivals } = await import('../src/lib/itemFulfilment.js');
    await prisma.$transaction((tx) => syncDeliveriesWithArrivals(tx, [one.id]));
    const row = await one.row();
    expect([...who(row), row.scheduledDay.getTime()]).toEqual(['Дорж', 'ASSIGNED', false, startOfUbDay(new Date()).getTime()]);
    const log = await prisma.auditLog.findFirstOrThrow({ where: { entity: 'Delivery', entityId: row.id, action: 'REOPEN' } });
    expect(log.before).toMatchObject({ courierName: 'Болд', status: 'DELIVERED' });
  });
});

describe('дүүргийн хүргэгчийг солих', () => {
  it('хүргэгдээгүй нь шилжинэ; гараар сонгосон, өмнө нэрийг нь бичсэн, хүргэсэн, цуцалсан нь хэвээр; тоо нь урьдчилж харагдана', async () => {
    const bold = await courier('Болд', ['Баянгол']), dorj = await courier('Дорж'), hand = await courier('Гантөмөр');
    const mine = { courierId: bold, courierName: 'Болд', status: 'ASSIGNED' };
    const auto = await order({ delivery: mine }), late = await order({ delivery: { ...mine, scheduledDay: new Date(Date.now() - 5 * DAY) } }), empty = await order({ delivery: {} });
    const manual = await order({ delivery: { ...mine, courierId: hand, courierName: 'Гантөмөр', courierManual: true } }), typed = await order({ delivery: { courierName: 'Хуучин жолооч', status: 'ASSIGNED' } });
    const done = await order({ delivery: { ...mine, status: 'DELIVERED' } }), cancelled = await order({ delivery: mine, status: 'CANCELLED' }), other = await order({ delivery: { ...mine, district: 'Хан-Уул' } });

    const plan = (await send(admin, 'POST', `/admin/couriers/${dorj}/preview`, { places: ['Баянгол'] })).data;
    expect(plan).toEqual({ changes: [{ place: 'Баянгол', from: { id: bold, name: 'Болд' }, to: { id: dorj, name: 'Дорж' }, deliveries: 3 }], chosen: 0, total: 3, staying: 2 });
    expect(who(await auto.row())).toEqual(['Болд', 'ASSIGNED', false]);
    // Энэ хооронд нэг хүргэлт нэмэгдсэн: хуучин тоогоор батлахгүй.
    const fourth = await order();
    await fourth.choose('Баянгол');
    const stale = await send(admin, 'PATCH', `/admin/couriers/${dorj}/areas`, { places: ['Баянгол'], expected: 3 });
    expect([stale.status, stale.details.code, stale.details.plan.total]).toEqual([409, 'MOVES_CHANGED', 4]);
    expect(who(await auto.row())).toEqual(['Болд', 'ASSIGNED', false]);

    expect((await send(admin, 'PATCH', `/admin/couriers/${dorj}/areas`, { places: ['Баянгол'], expected: 4 })).status).toBe(200);
    for (const row of [auto, late, empty, fourth]) expect(who(await row.row())).toEqual(['Дорж', 'ASSIGNED', false]);
    expect(who(await manual.row())).toEqual(['Гантөмөр', 'ASSIGNED', true]);
    expect((await typed.row()).courierName).toBe('Хуучин жолооч');
    expect(who(await done.row())).toEqual(['Болд', 'DELIVERED', false]);
    expect(who(await cancelled.row())).toEqual(['Болд', 'ASSIGNED', false]);
    expect(who(await other.row())).toEqual(['Болд', 'ASSIGNED', false]);
    // Дүүргээ алдвал «Хуваарилаагүй».
    await give(dorj, []);
    expect(who(await auto.row())).toEqual([null, 'PENDING', false]);
  });

  it('идэвхгүй болгоход дүүрэг, хүргэлт нь эзэнгүй болж мэдэгдэнэ; хүргэсэн хүргэлтийн нэр, түүх хэвээр', async () => {
    const bold = await courier('Болд', ['Баянгол', 'Налайх']);
    await courier('Дорж', ['Хан-Уул']);
    const mine = { courierId: bold, courierName: 'Болд', status: 'ASSIGNED' };
    const auto = await order({ delivery: mine }), done = await order({ delivery: { ...mine, status: 'DELIVERED' } });
    // Дорж хариуцдаг дүүргийн хүргэлтийг гараар Болдод өгсөн.
    const chosen = await order({ delivery: { ...mine, district: 'Хан-Уул', courierManual: true } });
    const plan = (await send(admin, 'POST', `/admin/couriers/${bold}/preview`, { leaving: true })).data;
    expect([plan.changes.map((row: any) => [row.place, row.to, row.deliveries]), plan.chosen, plan.total]).toEqual([[['Баянгол', null, 1], ['Налайх', null, 0]], 1, 2]);
    expect((await send(admin, 'PATCH', `/admin/couriers/${bold}`, { isActive: false, expected: 1 })).status).toBe(409);
    expect((await send(admin, 'PATCH', `/admin/couriers/${bold}`, { isActive: false, expected: 2 })).status).toBe(200);
    expect(who(await auto.row())).toEqual([null, 'PENDING', false]);
    expect(who(await chosen.row())).toEqual(['Дорж', 'ASSIGNED', false]);
    expect(who(await done.row())).toEqual(['Болд', 'DELIVERED', false]);
    const { unassigned, couriers } = (await send(admin, 'GET', '/admin/couriers')).data;
    expect(unassigned.filter((row: any) => ['Баянгол', 'Налайх'].includes(row.place))).toEqual([{ place: 'Баянгол', open: 1 }, { place: 'Налайх', open: 0 }]);
    expect(couriers.find((row: any) => row.id === bold)).toMatchObject({ isActive: false, areas: [], open: 0 });
    // Идэвхгүй хүнд дүүрэг, хүргэлт өгөхгүй.
    expect((await send(admin, 'PATCH', `/admin/deliveries/${(await auto.row()).id}`, { courierId: bold })).status).toBe(409);
    expect((await send(admin, 'PATCH', `/admin/couriers/${bold}/areas`, { places: ['Баянгол'], expected: 0 })).status).toBe(409);
    expect((await send(admin, 'PATCH', `/admin/couriers/${bold}`, { isActive: true })).status).toBe(200);
  });

  it('нэрийг нь засахад хүргэгдээгүйд шинэ нэр, хүргэгдсэнд тэр үеийнх нь', async () => {
    const bold = await courier('Болд', ['Баянгол']), mine = { courierId: bold, courierName: 'Болд', status: 'ASSIGNED' };
    const open = await order({ delivery: mine }), done = await order({ delivery: { ...mine, status: 'DELIVERED' } });
    expect((await send(admin, 'PATCH', `/admin/couriers/${bold}`, { name: 'Б. Болд', phone: '9911-2233' })).status).toBe(200);
    expect([(await open.row()).courierName, (await done.row()).courierName]).toEqual(['Б. Болд', 'Болд']);
    expect((await prisma.courier.findUniqueOrThrow({ where: { id: bold } })).phone).toBe('99112233');
  });
});

describe('нэг хүргэлтийг гараар', () => {
  it('бүртгэлтэй хүргэгчид л; чөлөөт бичвэр авахгүй; дүүргийнхэд нь буцааж болно; хүргэснийг солихгүй', async () => {
    const bold = await courier('Болд', ['Баянгол']), dorj = await courier('Дорж');
    const one = await order({ delivery: { courierId: bold, courierName: 'Болд', status: 'ASSIGNED' } }), path = `/admin/deliveries/${one.delivery!.id}`;
    const typed = await send(admin, 'PATCH', path, { courierName: 'Хэн нэгэн', status: 'ASSIGNED' });
    expect([typed.status, typed.message]).toEqual([400, expect.stringContaining('бүртгэлтэй')]);
    expect((await send(admin, 'PATCH', path, { courierId: 'байхгүй' })).status).toBe(400);
    expect(who(await one.row())).toEqual(['Болд', 'ASSIGNED', false]);
    expect((await send(admin, 'PATCH', path, { courierId: dorj })).data).toMatchObject({ courierId: dorj, courierName: 'Дорж', courierManual: true, status: 'ASSIGNED' });
    expect(await prisma.auditLog.count({ where: { entity: 'Delivery', entityId: one.delivery!.id, action: 'UPDATE' } })).toBe(1);
    expect((await send(admin, 'PATCH', path, { courierId: null })).data).toMatchObject({ courierId: bold, courierManual: false });
    expect((await send(admin, 'PATCH', path, { status: 'DELIVERED' })).status).toBe(200);
    expect(who(await one.row())).toEqual(['Болд', 'DELIVERED', false]);
    expect((await send(admin, 'PATCH', path, { courierId: dorj })).status).toBe(409);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: one.id } })).status).toBe('HANDED_OVER');
  });

  it('төлбөр дутуу хүргэлтэд «Хүргэсэн» бүтэхгүй бол хүргэгч нь хэвээр үлдэнэ', async () => {
    const bold = await courier('Болд', ['Баянгол']);
    const one = await order({ delivery: { courierId: bold, courierName: 'Болд', status: 'ASSIGNED' } });
    await prisma.order.update({ where: { id: one.id }, data: { cargoFee: 5_000, dueAmount: 5_000 } });
    expect((await send(admin, 'PATCH', `/admin/deliveries/${one.delivery!.id}`, { status: 'DELIVERED' })).status).toBe(409);
    expect(who(await one.row())).toEqual(['Болд', 'ASSIGNED', false]);
  });
});

it('хоцорсон: өнөөдрийн жагсаалтад нэг л удаа, тэмдэгтэй; цуцалсан, хүргэсэн нь орохгүй', async () => {
  const day = (ago: number) => new Date(Date.now() + 8 * 3_600_000 - ago * DAY).toISOString().slice(0, 10), at = (ago: number) => ({ scheduledDay: startOfUbDay(new Date(Date.now() - ago * DAY)) });
  const today = await order({ delivery: at(0) }), late = await order({ delivery: at(1) }), older = await order({ delivery: at(40) });
  await order({ delivery: { ...at(1), status: 'DELIVERED' } });
  await order({ delivery: at(2), status: 'CANCELLED' });
  await order({ delivery: at(-1) });
  const list = async (query: string) => { const { data, meta } = await send(admin, 'GET', `/admin/deliveries?${query}`); return { rows: data.map((row: any) => [row.order.code, row.overdue]), total: meta!.total }; };
  const sorted = (rows: unknown[]) => [...rows].sort();
  expect(await list(`days=${day(0)}`)).toEqual({ rows: [[today.code, false]], total: 1 });
  const merged = await list(`days=${day(0)}&overdue=1`);
  expect([sorted(merged.rows), merged.total]).toEqual([sorted([[today.code, false], [late.code, true], [older.code, true]]), 3]);
  // Өчигдрийг хамт сонгосон ч давхардахгүй: өчигдрийн хүргэсэн нь нэмэгдэнэ.
  const both = await list(`days=${day(0)},${day(1)}&overdue=1`);
  expect([both.total, new Set(both.rows.map((row: any) => row[0])).size]).toEqual([4, 4]);
  expect((await list(`days=${day(0)}&overdue=1&status=DELIVERED`)).total).toBe(0);
  const [year, month] = day(0).split('-').map(Number);
  const { data } = await send(admin, 'GET', `/admin/deliveries/history?year=${year}&month=${month}`);
  expect(data.overdue).toBe(2);
  expect(data.days.find((row: any) => row.date === day(0)).total).toBe(1);
});

describe('зэрэгцээ', () => {
  it('хэрэглэгч сонгож байх агшинд админ хуваарь солиход хүргэлт хуучин хүргэгч дээр үлдэхгүй', async () => {
    const ids = [await courier('Болд', ['Баянгол']), await courier('Дорж')];
    for (let round = 0; round < 6; round += 1) {
      const to = ids[(round + 1) % 2]!;
      const orders = await Promise.all(Array.from({ length: 6 }, () => order()));
      const assign = async () => {
        // Тоо нь дундуур нь өөрчлөгдвөл дэлгэц шинэ тоогоор дахин асуудаг.
        for (let attempt = 0; attempt < 20; attempt += 1) {
          const { data } = await send(admin, 'POST', `/admin/couriers/${to}/preview`, { places: ['Баянгол'] });
          const done = await send(admin, 'PATCH', `/admin/couriers/${to}/areas`, { places: ['Баянгол'], expected: data.total });
          if (done.status === 200) return;
          expect(done.details.code).toBe('MOVES_CHANGED');
        }
        throw new Error('солигдсонгүй');
      };
      const results = await Promise.all([...orders.slice(0, 3).map((one) => one.choose('Баянгол')), assign(), ...orders.slice(3).map((one) => one.choose('Баянгол'))]);
      for (const result of results) if (result) expect(result.status).toBe(200);
      for (const one of orders) expect((await one.row()).courierId).toBe(to);
    }
  }, 30_000);

  it('хэрэглэгчийн хүсэлт хуваарийг уншаад дуусаагүй байхад админы солилт түүнийг хүлээж, шинэ хүргэлтийг нь хамт шилжүүлнэ', async () => {
    const bold = await courier('Болд', ['Баянгол']);
    const dorj = await courier('Дорж'), one = await order();
    let release = () => {};
    const held = new Promise<void>((done) => { release = done; });
    // Болдын мөрийг барина: хэрэглэгчийн хүсэлт «Баянгол → Болд» гэж уншсаны дараа, хадгалахын өмнө зогсоно.
    let locked = () => {};
    const ready = new Promise<void>((done) => { locked = done; });
    const blocker = prisma.$transaction(async (tx) => { await tx.$queryRaw`SELECT "id" FROM "Courier" WHERE "id" = ${bold} FOR UPDATE`; locked(); await held; }, { timeout: 10_000 });
    await ready;
    const choosing = one.choose('Баянгол');
    const waiting = async (query: string) => { for (let i = 0; i < 100; i += 1) { const [row] = await prisma.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND query ILIKE ${query}`; if (Number(row!.n) > 0) return true; await new Promise((done) => setTimeout(done, 20)); } return false; };
    expect(await waiting('%"Delivery"%'), 'хэрэглэгчийн хүсэлт хадгалахын өмнө зогссон').toBe(true);
    let finished = false;
    const assign = send(admin, 'PATCH', `/admin/couriers/${dorj}/areas`, { places: ['Баянгол'], expected: 0 }).finally(() => { finished = true; });
    await waiting('%pg_advisory_xact_lock(%');
    expect(finished, 'админы солилт хэрэглэгчийн хүсэлтийг хүлээнэ').toBe(false);
    release();
    await blocker;
    expect((await choosing).status).toBe(200);
    const answer = await assign;
    // Дэлгэцэнд 0 гэж харсан, одоо 1 болсон: дахин асууна.
    expect([answer.status, answer.details?.plan?.total]).toEqual([409, 1]);
    await give(dorj, ['Баянгол']);
    expect(who(await one.row())).toEqual(['Дорж', 'ASSIGNED', false]);
  }, 20_000);

  it('хоёр админ нэг дүүргийг өөр хоёр хүнд зэрэг өгвөл нэг л хүнд үлдэж, хүргэлт нь түүнийг дагана', async () => {
    const [a, b] = [await courier('Болд'), await courier('Дорж')];
    const one = await order({ delivery: {} });
    const both = await Promise.all([a, b].map((id) => send(admin, 'PATCH', `/admin/couriers/${id}/areas`, { places: ['Баянгол'], expected: 1 })));
    expect(both.map((row) => row.status)).toEqual([200, 200]);
    const areas = await prisma.courierArea.findMany({ where: { place: 'Баянгол' } });
    expect(areas).toHaveLength(1);
    expect((await one.row()).courierId).toBe(areas[0]!.courierId);
  });
});
