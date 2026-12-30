import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { signCustomerToken } from '../src/lib/jwt.js';
import { prisma } from '../src/prisma.js';
import { randomIp, startApp } from './helpers/httpApp.js';
import { seedCatalog } from './helpers/seedAdmin.js';

/** Миний захиалга: өөр өөр захиалгын ирсэн барааг хамт сонгох. Бүгд хадгалагдана, эсвэл аль нь ч үгүй. */
let app: Awaited<ReturnType<typeof startApp>>;
beforeAll(async () => { app = await startApp(); });
afterAll(async () => { await app.close(); });

type Customer = Awaited<ReturnType<typeof seedCatalog>>['customer'];
const send = async (who: Customer, method: string, path: string, body?: unknown) => {
  const token = signCustomerToken({ sub: who.id, email: null, phone: who.phone, tv: who.tokenVersion });
  const response = await fetch(`${app.url}/api${path}`, { method, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': randomIp(), Authorization: `Bearer ${token}` }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = (await response.json()) as { data: any; error?: { message: string; details?: any } };
  return { status: response.status, data: json.data, message: json.error?.message ?? '', details: json.error?.details };
};
const HOME = { district: 'Баянгол', khoroo: '3', address: 'Байр 1, 20 тоот' };
const choose = (who: Customer, itemIds: string[], extra: Record<string, unknown> = { type: 'DELIVERY', payMethod: 'QPAY', ...HOME }) => send(who, 'POST', '/me/goods/fulfilment', { itemIds, ...extra });
const PICKUP = { type: 'PICKUP' };

type Line = { qty?: number; arrivedQty?: number };
/** Барааны үнэ нь төлсөн, ирсэн захиалга. `cargo` — нэг ширхгийн карго, төлөгдөөгүй. */
async function order(who: Customer | null, lines: Line[] = [{}], { cargo = 0, ...extra }: Record<string, unknown> & { cargo?: number } = {}) {
  const { customer, round, product, t } = await seedCatalog(), owner = who ?? customer, qty = lines.reduce((sum, line) => sum + (line.qty ?? 1), 0);
  if (cargo) await prisma.productRound.update({ where: { id: round.id }, data: { cargoFee: cargo } });
  const made = await prisma.order.create({ data: {
    code: `MG-${t.toUpperCase()}`, customerId: owner.id, status: 'ARRIVED', subtotal: qty * 10_000, paidAmount: qty * 10_000, shopPaidAmount: qty * 10_000, dueAmount: 0,
    payments: { create: { kind: 'PAYMENT', amount: qty * 10_000, method: 'QPAY', payeeKind: 'SHOP', actor: 'test' } },
    items: { create: lines.map((line, i) => ({ roundId: round.id, productId: product.id, nameSnapshot: `Бараа ${i + 1}`, qty: line.qty ?? 1, arrivedQty: line.arrivedQty ?? line.qty ?? 1, arrivedAt: new Date(), unitPrice: 10_000, costPriceSnapshot: 1, stockHold: 'CONSUMED' })) },
    ...extra,
  }, include: { items: { orderBy: { id: 'asc' } } } });
  return { customer: owner, id: made.id, code: made.code, roundId: round.id, ids: made.items.map((item) => item.id), now: () => prisma.order.findUniqueOrThrow({ where: { id: made.id }, include: { delivery: true, items: { orderBy: { id: 'asc' } } } }) };
}
const modes = async (...orders: { now: () => Promise<{ items: { fulfilment: string | null }[] }> }[]) => (await Promise.all(orders.map((one) => one.now()))).map((row) => row.items.map((item) => item.fulfilment));
const audits = (id: string) => prisma.auditLog.count({ where: { entity: 'Order', entityId: id, action: 'FULFILMENT' } });

describe('өөр өөр захиалгын барааг хамт', () => {
  it('нэг хаягаар хүргүүлнэ: захиалга бүр өөрийн хүргэлттэй, сонгоогүй мөр хэвээр', async () => {
    const a = await order(null, [{}, {}]), b = await order(a.customer);
    const result = await choose(a.customer, [a.ids[0]!, ...b.ids]);
    expect([result.message, result.status]).toEqual(['', 200]);
    expect(result.data.orders.map((row: any) => [row.code, row.fulfilment, row.canChooseFulfilment]).sort()).toEqual([[a.code, 'DELIVERY', true], [b.code, 'DELIVERY', false]].sort());
    expect(await modes(a, b)).toEqual([['DELIVERY', null], ['DELIVERY']]);
    for (const one of [a, b]) {
      expect((await one.now()).delivery).toMatchObject({ district: 'Баянгол', khoroo: '3', addressText: 'Байр 1, 20 тоот' });
      expect(await audits(one.id)).toBe(1);
    }
    // Үлдсэнийг нь өөрөө авна: хүргэлт хэвээр.
    expect((await choose(a.customer, [a.ids[1]!], PICKUP)).status).toBe(200);
    expect(await modes(a, b)).toEqual([['DELIVERY', 'PICKUP'], ['DELIVERY']]);
  });

  it('каргыг аль захиалгад хэдийг төлөхийг хэлнэ; QPay гэж зөвшөөрөөгүй бол аль нь ч хадгалагдахгүй', async () => {
    const a = await order(null, [{ qty: 2 }], { cargo: 5_000 }), b = await order(a.customer, [{}], { cargo: 3_000 }), c = await order(a.customer), ids = [...a.ids, ...b.ids, ...c.ids];
    const refused = await choose(a.customer, ids, { type: 'DELIVERY', ...HOME });
    expect([refused.status, refused.message]).toEqual([400, 'Хүргэлтээр авахад каргог зөвхөн QPay-ээр төлнө.']);
    expect(await modes(a, b, c)).toEqual([[null], [null], [null]]);
    const result = await choose(a.customer, ids);
    expect(Object.fromEntries(result.data.orders.map((row: any) => [row.code, [row.cargoFee, row.dueAmount, row.cargoPayMethod]]))).toEqual({ [a.code]: [10_000, 10_000, 'QPAY'], [b.code]: [3_000, 3_000, 'QPAY'], [c.code]: [0, 0, null] });
    // Очиж авахад ч карго захиалга бүрд тусдаа гарна.
    const d = await order(a.customer, [{}], { cargo: 7_000 }), e = await order(a.customer);
    expect((await choose(a.customer, [...d.ids, ...e.ids], PICKUP)).data.orders.map((row: any) => row.dueAmount).sort()).toEqual([0, 7_000]);
  });

  it('нэг нь болохгүй бол аль нь ч хадгалагдахгүй, аль захиалга, яагаад гэдгийг хэлнэ', async () => {
    const good = await order(null);
    const leasing = await order(good.customer, [{}], { isLeasing: true, leasingFee: 1_000, paidAmount: 1_000, shopPaidAmount: 0, dueAmount: 10_000 });
    const partly = await order(good.customer, [{}, { arrivedQty: 0 }]), taken = await order(good.customer), moving = await order(good.customer, [{ arrivedQty: 0 }], { status: 'IN_TRANSIT' });
    expect((await choose(good.customer, taken.ids, PICKUP)).status).toBe(200);
    for (const [bad, id, code, words] of [
      [leasing, leasing.ids[0]!, 'LEASING_BALANCE_DUE', 'Лизингийн үлдэгдэл'], [partly, partly.ids[1]!, 'ORDER_CHANGED', 'ирээгүй байна'],
      [taken, taken.ids[0]!, 'ORDER_CHANGED', 'аль хэдийн авах аргатай'], [moving, moving.ids[0]!, 'NOT_ARRIVED', 'ирсний дараа'],
    ] as const) {
      const result = await choose(good.customer, [...good.ids, id]);
      expect([result.status, result.details]).toEqual([409, { code, orderCode: bad.code }]);
      expect(result.message).toMatch(bad === partly ? /^«Бараа 1 ба 1 бараа»: / : /^«Бараа 1»: /);
      expect(result.message).not.toContain(bad.code);
      expect(result.message).toContain(words);
      expect(await modes(good)).toEqual([[null]]);
      expect((await good.now()).delivery).toBeNull();
    }
    expect(await audits(good.id)).toBe(0);
    expect((await choose(good.customer, good.ids, { type: 'DELIVERY', district: 'Байхгүй газар', khoroo: '1', address: 'Байр 1, 2 тоот' })).status).toBe(400);
  });

  it('зөвхөн өөрийнх нь захиалга: өөр хүний, устгасан захиалгын бараа орвол аль нь ч хадгалагдахгүй, байгааг нь ч хэлэхгүй', async () => {
    const mine = await order(null), other = await order(null), removed = await order(mine.customer, [{}], { deletedAt: new Date() });
    const answers = await Promise.all([other.ids[0]!, removed.ids[0]!, 'байхгүй'].map((id) => choose(mine.customer, [...mine.ids, id], PICKUP)));
    expect(answers.map((row) => [row.status, row.message])).toEqual(Array(3).fill([404, 'Сонгосон бараа олдсонгүй. Хуудсаа шинэчлээд дахин сонгоно уу.']));
    expect(await modes(mine, other, removed)).toEqual([[null], [null], [null]]);
    // Нэг захиалгын замаар өөр захиалгын бараа орохгүй.
    const second = await order(mine.customer);
    expect((await send(mine.customer, 'POST', `/orders/${mine.code}/fulfilment`, { type: 'PICKUP', itemIds: second.ids })).status).toBe(400);
    expect((await send(mine.customer, 'POST', `/orders/${other.code}/fulfilment`, { type: 'PICKUP', itemIds: other.ids })).status).toBe(404);
    expect(await modes(mine, other, second)).toEqual([[null], [null], [null]]);
  });
});

describe('ирсэн барааны улаан тоо', () => {
  it('`/me`-ийн тоо «Ирсэн» нүдний тоо, жагсаалтын мөртэй үргэлж тэнцүү', async () => {
    const same = async (who: Customer) => {
      const token = signCustomerToken({ sub: who.id, email: null, phone: who.phone, tv: who.tokenVersion });
      const [me, list] = await Promise.all(['/me', '/me/goods?state=arrived&pageSize=50'].map(async (path) => (await (await fetch(`${app.url}/api${path}`, { headers: { 'X-Forwarded-For': randomIp(), Authorization: `Bearer ${token}` } })).json()) as any));
      expect([list.meta.counts.arrived, list.data.length], 'жагсаалт').toEqual([me.data.arrivedCount, me.data.arrivedCount]);
      return me.data.arrivedCount as number;
    };
    const first = await order(null, [{}, { qty: 3, arrivedQty: 1 }, { arrivedQty: 0 }]), who = first.customer;
    expect(await same(who)).toBe(2);
    // Замд, төлөөгүй, цуцалсан, устгасан, өөр хүнийх тооцогдохгүй; лизингийнх, хүргүүлэхээр сонгосон нь ирсэн хэвээр.
    await order(who, [{ arrivedQty: 0 }], { status: 'IN_TRANSIT' });
    await order(who, [{ arrivedQty: 0 }], { status: 'NEW', paidAmount: 0, shopPaidAmount: 0, dueAmount: 10_000, payments: undefined });
    await order(who, [{}], { status: 'CANCELLED', cancelledAt: new Date(), confirmedAt: new Date() });
    await order(who, [{}], { deletedAt: new Date() });
    const other = await order(null);
    expect([await same(who), await same(other.customer)]).toEqual([2, 1]);
    const leasing = await order(who, [{}], { isLeasing: true, leasingFee: 1_000, paidAmount: 1_000, shopPaidAmount: 0, dueAmount: 10_000 });
    expect((await choose(who, [first.ids[0]!])).status).toBe(200);
    expect(await same(who)).toBe(3);
    // Зарим ширхгийг нь авсан мөр ирсэн хэвээр, бүгдийг нь авмагц хасагдана.
    const some = await order(who, [{ qty: 2 }]);
    expect(await same(who)).toBe(4);
    await prisma.orderItem.update({ where: { id: some.ids[0]! }, data: { handedOverQty: 1, handedOverAt: new Date() } });
    expect(await same(who)).toBe(4);
    await prisma.orderItem.update({ where: { id: some.ids[0]! }, data: { handedOverQty: 2 } });
    await prisma.orderItem.update({ where: { id: leasing.ids[0]! }, data: { cancelledAt: new Date() } });
    expect(await same(who)).toBe(2);
  });

  it('нэвтрээгүй хүнд тоо өгөхгүй', async () => {
    expect((await fetch(`${app.url}/api/me`, { headers: { 'X-Forwarded-For': randomIp() } })).status).toBe(401);
  });
});

describe('зэрэг', () => {
  it('хоёр төхөөрөмжөөс өөрөөр зэрэг сонгоход нэг нь л бүтнээрээ болно, нөгөө нь юу ч хадгалахгүй', async () => {
    for (let i = 0; i < 12; i += 1) {
      const a = await order(null), b = await order(a.customer), c = await order(a.customer);
      const [phone, laptop] = await Promise.all([choose(a.customer, [...a.ids, ...b.ids]), choose(a.customer, [...c.ids, ...b.ids], PICKUP)]);
      expect([phone.status, laptop.status].sort(), `${i}: ${phone.message} ${laptop.message}`).toEqual([200, 409]);
      expect(await modes(a, b, c)).toEqual(phone.status === 200 ? [['DELIVERY'], ['DELIVERY'], [null]] : [[null], ['PICKUP'], ['PICKUP']]);
      expect([(await a.now()).delivery !== null, (await b.now()).delivery !== null]).toEqual(phone.status === 200 ? [true, true] : [false, false]);
      expect((phone.status === 200 ? laptop : phone).details).toEqual({ code: 'ORDER_CHANGED', orderCode: b.code });
    }
  });

  it('давхар дарсан, хариу нь тасраад дахин илгээсэн ижил хүсэлт алдаа биш, нэг л удаа бичигдэнэ', async () => {
    const a = await order(null), b = await order(a.customer), ids = [...a.ids, ...b.ids];
    const answers = await Promise.all(Array.from({ length: 5 }, () => choose(a.customer, ids)));
    expect(answers.map((row) => row.status)).toEqual(Array(5).fill(200));
    expect(answers.every((row) => JSON.stringify(row.data) === JSON.stringify(answers[0]!.data))).toBe(true);
    expect([await audits(a.id), await audits(b.id)]).toEqual([1, 1]);
    // Хаяг нь өөр бол ижил хүсэлт биш.
    expect((await choose(a.customer, ids, { type: 'DELIVERY', payMethod: 'QPAY', ...HOME, address: 'Байр 9, 9 тоот' })).status).toBe(409);
    expect((await a.now()).delivery?.addressText).toBe('Байр 1, 20 тоот');
  });

  it('захиалгуудаа урвуу дарааллаар зэрэг сонгоход түгжрэхгүй', async () => {
    const orders = [await order(null, [{}, {}])];
    for (let i = 0; i < 3; i += 1) orders.push(await order(orders[0]!.customer, [{}, {}]));
    const forward = orders.map((one) => one.ids[0]!), backward = orders.map((one) => one.ids[1]!).reverse();
    const answers = await Promise.all([choose(orders[0]!.customer, forward), choose(orders[0]!.customer, backward, PICKUP), ...orders.map((one) => send(one.customer, 'GET', `/orders/${one.code}`))]);
    expect(answers.map((row) => row.status)).toEqual(Array(6).fill(200));
    expect(await modes(...orders)).toEqual(Array(4).fill(['DELIVERY', 'PICKUP']));
  });
});

it('жагсаалт мөр бүрийн замд яваа эсэхийг хэлнэ: багцад орсон гаргалт л, хуучин захиалгад захиалгынх нь багц', async () => {
  const batch = await prisma.batch.create({ data: { name: 'Б-1' } });
  const mixed = await order(null, [{ arrivedQty: 0 }], { status: 'IN_BATCH', batchId: batch.id }), extra = await seedCatalog();
  await prisma.orderItem.create({ data: { orderId: mixed.id, roundId: extra.round.id, productId: extra.product.id, nameSnapshot: 'Багцгүй', qty: 1, unitPrice: 10_000, costPriceSnapshot: 1 } });
  await prisma.productRound.update({ where: { id: mixed.roundId }, data: { batchId: batch.id, closeAt: new Date() } });
  const old = await order(mixed.customer, [{ arrivedQty: 0 }], { status: 'IN_TRANSIT', batchId: batch.id }), waiting = await order(mixed.customer, [{ arrivedQty: 0 }], { status: 'CONFIRMED' });
  await prisma.productRound.updateMany({ where: { id: { in: [old.roundId, waiting.roundId] } }, data: { closeAt: new Date() } });
  const rows = (await send(mixed.customer, 'GET', '/me/orders?pageSize=50')).data as any[];
  const seen = (code: string) => Object.fromEntries(rows.find((row) => row.code === code).items.map((item: any) => [item.name, item.onTheWay]));
  expect([seen(mixed.code), seen(old.code), seen(waiting.code)]).toEqual([{ 'Бараа 1': true, 'Багцгүй': false }, { 'Бараа 1': true }, { 'Бараа 1': false }]);
});
