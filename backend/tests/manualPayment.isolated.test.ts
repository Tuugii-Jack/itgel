import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startFakeQpay } from './helpers/fakeQpay.js';

/** Захиалгын хуудаснаас гараар бүртгэх төлбөр, захиалгатай хамт төлөх, буруу бүртгэснийг залруулах. QPay нь хуурамч. */
let bank: Awaited<ReturnType<typeof startFakeQpay>>;
let app: { url: string; close: () => Promise<void> };
let prisma: typeof import('../src/prisma.js').prisma;
let seed: typeof import('./helpers/seedAdmin.js');
let jwt: typeof import('../src/lib/jwt.js');
let randomIp: typeof import('./helpers/httpApp.js').randomIp;
type Headers = Record<string, string>;
const who = {} as Record<'ADMIN' | 'ADMIN2' | 'STAFF' | 'OWNER' | 'LEASING', { headers: Headers; id: string; name: string }>;

beforeAll(async () => {
  bank = await startFakeQpay();
  bank.stubEnv();
  ({ prisma } = await import('../src/prisma.js'));
  seed = await import('./helpers/seedAdmin.js');
  jwt = await import('../src/lib/jwt.js');
  const http = await import('./helpers/httpApp.js');
  randomIp = http.randomIp;
  app = await http.startApp();
  for (const [key, role] of [['ADMIN', 'ADMIN'], ['ADMIN2', 'ADMIN'], ['STAFF', 'STAFF'], ['OWNER', 'OWNER'], ['LEASING', 'LEASING']] as const) {
    const { headers, admin } = await seed.seedAdmin(role);
    who[key] = { headers, id: admin.id, name: admin.name };
  }
});
afterAll(async () => { await app?.close(); await bank?.close(); vi.unstubAllEnvs(); });
afterEach(() => { bank.reset(); vi.restoreAllMocks(); });

const send = async (headers: Headers, method: string, path: string, body?: unknown) => {
  const response = await fetch(`${app.url}/api${path}`, { method, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': randomIp(), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = (await response.json()) as { data: any; error?: { message: string; details?: any } };
  return { status: response.status, data: json.data, message: json.error?.message ?? '', code: json.error?.details?.code as string | undefined, details: json.error?.details };
};
const ref = () => `ХБ ${randomUUID().slice(0, 8)}`;

/** Огт төлөөгүй захиалга: бараа 10,000. */
async function order({ status = 'NEW', leasing = false, fulfilment = null as null | 'DELIVERY', arrived = 0 } = {}) {
  const { customer, round, product, t } = await seed.seedCatalog();
  await prisma.productRound.update({ where: { id: round.id }, data: { closeAt: new Date(Date.now() + 86_400_000), cargoFee: leasing ? 3_000 : 0, status: 'ACTIVE' } });
  const made = await prisma.order.create({ data: {
    code: `MP-${t.toUpperCase()}`, customerId: customer.id, status: status as 'NEW', subtotal: 10_000, isLeasing: leasing, payeeKind: leasing ? 'LEASING' : 'SHOP', leasingFee: leasing ? 1_000 : 0, cargoFee: leasing ? 3_000 : 0,
    leasingOperatorAdminId: leasing ? who.LEASING.id : null, dueAmount: leasing ? 14_000 : 10_000, fulfilment,
    items: { create: { roundId: round.id, productId: product.id, nameSnapshot: 'Ширээ', qty: 1, arrivedQty: arrived, arrivedAt: arrived ? new Date() : null, unitPrice: 10_000, costPriceSnapshot: 1, fulfilment } },
    ...(fulfilment && { delivery: { create: { district: 'Баянгол', khoroo: '3', addressText: 'Байр 1', scheduledDay: new Date() } } }),
  }, include: { items: true } });
  const buyer: Headers = { Authorization: `Bearer ${jwt.signCustomerToken({ sub: customer.id, email: null, phone: customer.phone, tv: customer.tokenVersion })}` };
  const now = () => prisma.order.findUniqueOrThrow({ where: { id: made.id }, include: { items: true, payments: { orderBy: { createdAt: 'asc' } } } });
  return {
    id: made.id, code: made.code, itemId: made.items[0]!.id, customer, buyer, now,
    /** Дэвтрийн мөрүүд, төлсөн, буцаасан, үлдэгдэл. */
    money: async () => { const row = await now(); return { rows: row.payments.map((payment) => [payment.kind, payment.method, payment.amount]), paid: row.paidAmount, refunded: row.refundedAmount, due: row.dueAmount }; },
    qr: async () => { const invoice = await send(buyer, 'POST', `/orders/${made.code}/qpay/invoice`); expect(invoice.message).toBe(''); return invoice.data.invoiceId as string; },
  };
}
type Placed = Awaited<ReturnType<typeof order>>;
type By = { headers: Headers };
const pay = (one: Placed, method: string, { by = who.ADMIN, key = randomUUID(), amount = 10_000, due = 10_000, ...extra }: { by?: By; key?: string; amount?: number; due?: number } & Record<string, unknown> = {}) =>
  send({ ...by.headers, 'Idempotency-Key': key }, 'POST', `/admin/orders/${one.id}/payments`, { method, amount, due, ...(method === 'BANK_TRANSFER' && { reference: ref() }), ...extra });
const ledger = async (one: Placed, by: By = who.ADMIN) => (await send(by.headers, 'GET', `/admin/orders/${one.id}/payments`)).data;
const preview = (one: Placed, paymentId: string, by: By = who.ADMIN) => send(by.headers, 'GET', `/admin/orders/${one.id}/payments/${paymentId}/correction`);
const seenOf = (data: any) => ({ dueAfter: data.dueAfter, handedQty: data.handedQty, courierQty: data.courierQty, settled: data.settled, toCart: data.toCart });
const correct = (one: Placed, paymentId: string, seen: unknown, { by = who.ADMIN, key = randomUUID(), reason = 'Өөр захиалгынх' }: { by?: By; key?: string; reason?: string } = {}) =>
  send({ ...by.headers, 'Idempotency-Key': key }, 'POST', `/admin/orders/${one.id}/payments/${paymentId}/correction`, { reason, seen });
/** Залруулаад үр дүнг буцаана. */
const undo = async (one: Placed, paymentId: string, options = {}) => correct(one, paymentId, seenOf((await preview(one, paymentId)).data), options);
/** «Жолоочид өгөх»: болоогүй бол шалтгаан, болсон бол хоосон. */
async function give(one: Placed): Promise<string> {
  const courier = await prisma.courier.create({ data: { name: `Х ${randomUUID()}`, phone: '70000000', isActive: true } });
  const delivery = await prisma.delivery.update({ where: { orderId: one.id }, data: { courierId: courier.id, courierName: courier.name, courierManual: true } });
  const { data, message } = await send({ ...who.ADMIN.headers, 'Idempotency-Key': randomUUID() }, 'POST', '/admin/deliveries/give', { deliveries: [{ id: delivery.id, courierId: courier.id, district: 'Баянгол', khoroo: '3', addressText: 'Байр 1', items: [{ itemId: one.itemId, qty: 1 }] }] });
  return message || (data.failed[0]?.message ?? '');
}
const CLEAN = { rows: [], paid: 0, refunded: 0, due: 10_000 };

describe('гараар бүртгэх', () => {
  it('карт, бэлэн, данс: бүтэн ба хэсэгчлэн; хэн, арга, дугаар нь дэвтэрт; бүтэн төлмөгц шууд «Захиалсан»', async () => {
    const id = randomUUID().slice(0, 8);
    for (const [method, extra, reference] of [['CARD', { reference: ' 0042 ' }, '0042'], ['CARD', {}, null], ['CASH', { reference: 'x' }, null], ['BANK_TRANSFER', { reference: `хб  ${id}` }, `ХБ ${id.toUpperCase()}`]] as const) {
      const one = await order();
      const done = await pay(one, method, extra);
      expect([done.status, done.message, done.data?.replayed]).toEqual([201, '', false]);
      const [payment] = (await one.now()).payments;
      expect(payment).toMatchObject({ kind: 'PAYMENT', method, amount: 10_000, reference, payeeKind: 'SHOP', actor: `admin:${who.ADMIN.id}` });
      expect([(await one.now()).status, (await one.now()).dueAmount]).toEqual(['CONFIRMED', 0]);
      expect((await ledger(one)).payments[0]).toMatchObject({ by: who.ADMIN.name, corrected: false, correctable: true });
      expect(await prisma.auditLog.count({ where: { action: 'PAYMENT_RECORDED', entityId: one.id, actor: `admin:${who.ADMIN.id}` } })).toBe(1);
    }
    const part = await order();
    expect((await pay(part, 'CASH', { amount: 4_000 })).status).toBe(201);
    expect(await part.money()).toEqual({ rows: [['PAYMENT', 'CASH', 4_000]], paid: 4_000, refunded: 0, due: 6_000 });
    expect((await part.now()).status).toBe('NEW');
    expect((await pay(part, 'CARD', { amount: 6_000, due: 6_000 })).status).toBe(201);
    expect((await part.now()).status).toBe('CONFIRMED');
  });

  it('эрх: зөвхөн ADMIN; OWNER зөвхөн харна; STAFF, LEASING, хэрэглэгч, зочин чадахгүй', async () => {
    const one = await order();
    for (const method of ['CARD', 'CASH', 'BANK_TRANSFER']) {
      for (const by of [who.OWNER, who.STAFF, who.LEASING]) expect((await pay(one, method, { by })).status).toBe(403);
      for (const headers of [one.buyer, {}]) expect((await pay(one, method, { by: { headers } })).status).toBe(401);
    }
    expect(await one.money()).toEqual(CLEAN);
    expect((await pay(one, 'CASH')).status).toBe(201);
    const id = (await one.now()).payments[0]!.id, seen = seenOf((await preview(one, id)).data);
    for (const by of [who.OWNER, who.STAFF, who.LEASING]) expect([(await preview(one, id, by)).status, (await correct(one, id, seen, { by })).status]).toEqual([403, 403]);
    const view = await ledger(one, who.OWNER);
    expect([view.manualPayment.allowed, view.payments[0].correctable, view.payments[0].by]).toEqual([false, false, who.ADMIN.name]);
    expect((await one.money()).rows.length).toBe(1);
  });

  it('үлдэгдлээс их дүн, дэлгэц дээрх хуучирсан үлдэгдэл, цуцалсан, устгасан, өр хаасан захиалгад бүртгэхгүй', async () => {
    const one = await order();
    expect(await pay(one, 'CASH', { amount: 10_001 })).toMatchObject({ status: 409, details: { maxAmount: 10_000 } });
    expect(await pay(one, 'CASH', { due: 12_000 })).toMatchObject({ status: 409, code: 'DUE_CHANGED', details: { due: 10_000 } });
    expect((await pay(one, 'BANK_TRANSFER', { reference: '  ' })).status).toBe(400);
    for (const data of [{ status: 'CANCELLED' as const }, { deletedAt: new Date() }, { debtClosedAt: new Date() }]) {
      const shut = await order();
      await prisma.order.update({ where: { id: shut.id }, data });
      expect([(await pay(shut, 'CARD')).status, (await pay(shut, 'BANK_TRANSFER')).status, (await shut.money()).rows]).toEqual([409, 409, []]);
    }
    expect(await one.money()).toEqual(CLEAN);
  });

  it('хүргэлтийн захиалга: төлөгдмөгц жолоочид өгч болдог', async () => {
    const one = await order({ status: 'ARRIVED', fulfilment: 'DELIVERY', arrived: 1 });
    const { shopDueAmount } = await import('../src/services/money.js');
    expect(shopDueAmount(await one.now())).toBe(10_000);
    expect(await give(one)).toContain('дутуу');
    expect((await pay(one, 'CASH')).status).toBe(201);
    expect(await give(one)).toBe('');
  });

  it('лизинг: картаар, бэлнээр зөвхөн дэлгүүрийн хэсэг; лизингийн хэсэг зөвхөн дансаар', async () => {
    const one = await order({ leasing: true, arrived: 1 });
    for (const method of ['CARD', 'CASH']) expect(await pay(one, method, { amount: 1_000, due: 11_000, payeeKind: 'LEASING' })).toMatchObject({ status: 409, code: 'LEASING_BANK_ONLY' });
    expect((await pay(one, 'CASH', { amount: 3_000, due: 3_000 })).status).toBe(400);
    expect(await pay(one, 'CASH', { amount: 3_001, due: 3_000, payeeKind: 'SHOP' })).toMatchObject({ status: 409, details: { maxAmount: 3_000 } });
    expect((await pay(one, 'CASH', { amount: 3_000, due: 3_000, payeeKind: 'SHOP' })).message).toBe('');
    expect(await one.now()).toMatchObject({ status: 'NEW', shopPaidAmount: 3_000 });
    expect((await pay(one, 'BANK_TRANSFER', { amount: 1_000, due: 11_000, payeeKind: 'LEASING' })).message).toBe('');
    expect(await one.now()).toMatchObject({ status: 'CONFIRMED', paidAmount: 4_000, shopPaidAmount: 3_000, dueAmount: 10_000 });
  });

  it('хэрэглэгчид төлсөн дүн нь л харагдана: арга, ажилтан, залруулга, шалтгаан очихгүй', async () => {
    const one = await order();
    expect((await pay(one, 'CARD', { reference: 'SLIP-SECRET' })).status).toBe(201);
    await pay(one, 'CASH', { amount: 1, due: 0 });
    const read = async () => JSON.stringify((await send(one.buyer, 'GET', `/orders/${one.code}`)).data);
    expect(JSON.parse(await read())).toMatchObject({ paidAmount: 10_000, dueAmount: 0 });
    expect((await undo(one, (await one.now()).payments[0]!.id, { reason: 'НУУЦ шалтгаан' })).message).toBe('');
    const after = await read();
    expect(JSON.parse(after)).toMatchObject({ paidAmount: 0, refundedAmount: 0, dueAmount: 10_000 });
    for (const secret of ['SLIP-SECRET', 'НУУЦ', who.ADMIN.name, who.ADMIN.id, 'correct']) expect(after).not.toContain(secret);
    const mine = JSON.stringify((await send(one.buyer, 'GET', '/me/orders')).data ?? '');
    for (const secret of ['SLIP-SECRET', 'НУУЦ', who.ADMIN.id]) expect(mine).not.toContain(secret);
  });
});

describe('QPay-тэй давхцах', () => {
  it('нээлттэй QR-ыг эхэлж хаана: карт, бэлэн, данс бүгд', async () => {
    for (const method of ['CARD', 'CASH', 'BANK_TRANSFER']) {
      const one = await order(), invoice = await one.qr();
      bank.hooks.beforeCancel = async () => { expect((await one.money()).rows).toEqual([]); };
      expect((await pay(one, method, { amount: 4_000 })).message).toBe('');
      expect([bank.status(invoice), (await one.money()).due]).toEqual(['CANCELLED', 6_000]);
    }
  });

  it('яг тэр мөчид төлөгдсөн бол түүнийг бүртгээд дахин мөнгө авахгүй; хариу өгөхгүй бол юу ч бүртгэхгүй', async () => {
    for (const method of ['CASH', 'BANK_TRANSFER']) {
      const one = await order();
      bank.pay(await one.qr());
      expect(await pay(one, method)).toMatchObject({ status: 409, code: 'QPAY_PAID', message: expect.stringContaining('Дахин мөнгө бүү ав') });
      expect(await one.money()).toMatchObject({ rows: [['PAYMENT', 'QPAY', 10_000]], due: 0 });
      const two = await order(), invoice = await two.qr();
      bank.state.mode = 'down';
      expect(await pay(two, method)).toMatchObject({ status: 409, code: 'QPAY_UNAVAILABLE' });
      bank.state.mode = 'ok';
      expect([await two.money(), bank.status(invoice)]).toEqual([CLEAN, 'OPEN']);
    }
  });

  it('болохгүй бүртгэл хэрэглэгчийн QR-ыг хаахгүй', async () => {
    const one = await order(), invoice = await one.qr();
    for (const extra of [{ amount: 10_001 }, { due: 9_000 }]) expect((await pay(one, 'CASH', extra)).status).toBe(409);
    expect((await pay(one, 'CASH', { by: who.STAFF })).status).toBe(403);
    expect(bank.status(invoice)).toBe('OPEN');
  });

  it('зэрэг: гараар бүртгэх ба QPay төлөх. Төлбөр яг нэг', async () => {
    for (let i = 0; i < 12; i += 1) {
      const one = await order(), invoice = await one.qr();
      const customer = async () => { await new Promise((resolve) => setTimeout(resolve, i * 3)); if (bank.status(invoice) === 'OPEN') bank.pay(invoice); await fetch(`${app.url}/api/orders/qpay/callback?invoice_id=${invoice}`); };
      const [cash] = await Promise.all([pay(one, 'CASH'), customer(), customer()]);
      const { rows, due } = await one.money();
      expect([rows.length, due], `${i}: ${cash.message}`).toEqual([1, 0]);
      expect(rows[0]![1]).toBe(cash.status === 201 ? 'CASH' : 'QPAY');
    }
  });
});

describe('давхар, зэрэг', () => {
  it('ижил түлхүүртэй давхар дарсан, хариу нь тасарсны дараа дахин: нэг төлбөр, нэг хариу', async () => {
    for (const method of ['CASH', 'CARD', 'BANK_TRANSFER']) for (const qr of [false, true]) {
      const one = await order(), key = randomUUID(), extra = method === 'BANK_TRANSFER' ? { reference: ref() } : {};
      if (qr) await one.qr();
      const answers = await Promise.all(Array.from({ length: 4 }, () => pay(one, method, { key, amount: 6_000, ...extra })));
      const good = answers.filter((row) => row.status < 300);
      expect(good.length).toBeGreaterThan(0);
      const again = await pay(one, method, { key, amount: 6_000, ...extra });
      expect([again.status, again.data.replayed, again.data.payment.id]).toEqual([200, true, good[0]!.data.payment.id]);
      expect((await one.money()).rows).toEqual([['PAYMENT', method, 6_000]]);
      expect((await pay(one, method, { key, amount: 1_000, due: 4_000, ...extra })).code).toBe('IDEMPOTENCY_KEY_REUSED');
    }
  });

  it('хоёр ADMIN зэрэг бүртгэхэд нэг нь л', async () => {
    for (let i = 0; i < 10; i += 1) {
      const one = await order();
      if (i % 2) await one.qr();
      const answers = await Promise.all([pay(one, 'CASH'), pay(one, 'CARD', { by: who.ADMIN2 }), pay(one, 'BANK_TRANSFER', { by: who.ADMIN2 })]);
      expect(answers.map((row) => row.status).sort(), answers.map((row) => row.message).join(' | ')).toEqual([201, 409, 409]);
      expect(await one.money()).toMatchObject({ paid: 10_000, due: 0 });
    }
  });

  it('бүртгэх ба цуцлах: цуцалсан захиалгад төлбөр үлдэхгүй, төлсөн захиалга цуцлагдахгүй', async () => {
    const won = new Set<string>();
    for (let i = 0; i < 12; i += 1) {
      const one = await order();
      if (i % 3 === 0) await one.qr();
      const late = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
      const [paid, cancelled] = await Promise.all([late(i % 2 ? i * 2 : 0).then(() => pay(one, 'CASH')), late(i % 2 ? 0 : i * 2).then(() => send(who.ADMIN2.headers, 'PATCH', `/admin/orders/${one.id}/status`, { status: 'CANCELLED' }))]);
      const { status } = await one.now(), { rows } = await one.money();
      won.add(status);
      // Төлөгдсөний ДАРАА эхэлсэн цуцлалт зөвшөөрөгдөнө (мөнгийг нь ажилтан буцаана). Хориотой нь: цуцлагдсаны дараа бүртгэх.
      if (paid.status !== 201) expect([status, rows], paid.message).toEqual(['CANCELLED', []]);
      else expect(rows).toEqual([['PAYMENT', 'CASH', 10_000]]);
      expect(paid.status === 201 || cancelled.status < 300).toBe(true);
    }
    expect(won.size).toBeGreaterThan(0);
  });

  it('бүртгэх ба бараа олгох (картаар авч олгох): мөнгө нэг л удаа', async () => {
    for (let i = 0; i < 10; i += 1) {
      const one = await order({ status: 'ARRIVED', arrived: 1 });
      const [manual, counter] = await Promise.all([
        pay(one, 'CASH'),
        send({ ...who.STAFF.headers, 'Idempotency-Key': randomUUID() }, 'POST', '/admin/handover/pay', { items: [{ itemId: one.itemId, qty: 1, expectedHandedQty: 0 }], method: 'CARD', dues: [{ orderId: one.id, amount: 10_000 }] }),
      ]);
      expect([manual.status < 300, counter.status < 300].filter(Boolean).length, `${manual.message} | ${counter.message}`).toBe(1);
      expect(await one.money()).toMatchObject({ paid: 10_000, due: 0 });
      expect((await one.now()).items[0]!.handedOverQty).toBe(counter.status < 300 ? 1 : 0);
    }
  });
});

describe('захиалгатай хамт төлөх', () => {
  /** Бэлэн бараа 5 ширхэг, 20,000-аар. */
  async function shelf() {
    const { round, customer } = await seed.seedCatalog();
    await prisma.productRound.update({ where: { id: round.id }, data: { closeAt: null, stock: 5, available: 5 } });
    const create = ({ by = who.ADMIN, key = randomUUID() as string | null, qty = 2, ...payment }: Record<string, any> = {}) =>
      send({ ...by.headers, ...(key && { 'Idempotency-Key': key }) }, 'POST', '/admin/orders', { customerId: customer.id, status: 'NEW', items: [{ productId: round.id, qty }], payment: { method: 'CASH', amount: qty * 20_000, due: qty * 20_000, ...payment } });
    const state = async () => ({ orders: await prisma.order.count({ where: { customerId: customer.id } }), payments: await prisma.payment.count({ where: { order: { customerId: customer.id } } }), stock: (await prisma.productRound.findUniqueOrThrow({ where: { id: round.id } })).stock });
    return { round, customer, create, state };
  }
  const NOTHING = { orders: 0, payments: 0, stock: 5 };

  it('захиалга, төлбөр хамт: карт, бэлэн, данс, хэсэгчлэн; бүтэн төлсөн бол шууд «Захиалсан»', async () => {
    for (const [method, amount, extra] of [['CASH', 40_000, {}], ['CARD', 15_000, { reference: '77' }], ['BANK_TRANSFER', 40_000, { reference: ref() }]] as const) {
      const { create, state } = await shelf();
      const made = await create({ method, amount, ...extra });
      expect([made.status, made.message]).toEqual([201, '']);
      expect(made.data).toMatchObject({ status: amount === 40_000 ? 'ARRIVED' : 'NEW', statusLabel: amount === 40_000 ? 'Ирсэн' : 'Төлөөгүй', paidAmount: amount, dueAmount: 40_000 - amount });
      expect(await prisma.payment.findFirstOrThrow({ where: { orderId: made.data.id } })).toMatchObject({ method, amount, payeeKind: 'SHOP', actor: `admin:${who.ADMIN.id}` });
      expect((await prisma.orderItem.findFirstOrThrow({ where: { orderId: made.data.id } })).stockHold).toBe('CONSUMED');
      expect(await state()).toMatchObject({ orders: 1, payments: 1 });
    }
  });

  it('аль нэг нь болохгүй бол аль нь ч үлдэхгүй: дүн, үнэ, дугаар, үлдэгдэл, эрх', async () => {
    const { create, state, round } = await shelf(), used = ref(), other = await order();
    expect((await pay(other, 'BANK_TRANSFER', { reference: used })).status).toBe(201);
    expect((await create({ amount: 40_001 })).status).toBe(409);
    expect((await create({ due: 39_000, amount: 39_000 })).code).toBe('DUE_CHANGED');
    expect((await create({ method: 'BANK_TRANSFER', reference: used })).code).toBe('BANK_REFERENCE_USED');
    expect((await create({ method: 'BANK_TRANSFER' })).status).toBe(400);
    expect((await create({ method: 'QPAY' })).status).toBe(400);
    expect((await create({ key: null })).status).toBe(400);
    expect((await create({ qty: 6 })).status).toBe(409);
    for (const by of [who.OWNER, who.STAFF, who.LEASING]) expect((await create({ by })).status).toBe(403);
    expect(await state()).toEqual(NOTHING);
    expect((await prisma.productRound.findUniqueOrThrow({ where: { id: round.id } })).stock).toBe(5);
  });

  it('давхар дарсан, тасарсны дараа дахин: нэг захиалга, нэг төлбөр', async () => {
    for (const method of ['CASH', 'BANK_TRANSFER']) for (let i = 0; i < 4; i += 1) {
      const { create, state } = await shelf(), key = randomUUID(), body = { key, method, ...(method === 'BANK_TRANSFER' && { reference: ref() }) };
      const answers = await Promise.all(Array.from({ length: 4 }, () => create(body)));
      expect(answers.map((row) => row.status), answers.map((row) => row.message).join('|')).toEqual([201, 201, 201, 201]);
      expect(new Set([...answers, await create(body)].map((row) => row.data.id)).size).toBe(1);
      expect(await state()).toMatchObject({ orders: 1, payments: 1 });
      expect((await create({ ...body, amount: 1_000 })).code).toBe('IDEMPOTENCY_KEY_REUSED');
    }
  });
});

describe('буруу бүртгэснийг залруулах', () => {
  it('устгахгүй, аргаараа эсрэг мөр; буцаалт биш; шалтгаан заавал; дахин залруулахгүй; түүхэнд үлдэнэ', async () => {
    for (const method of ['CARD', 'CASH', 'BANK_TRANSFER']) {
      const one = await order();
      expect((await pay(one, method, { amount: 7_000 })).status).toBe(201);
      const id = (await one.now()).payments[0]!.id, before = (await preview(one, id)).data;
      expect(before).toEqual({ amount: 7_000, method, paidAmount: 7_000, dueAmount: 3_000, dueAfter: 10_000, handedQty: 0, courierQty: 0, settled: false, toCart: false });
      expect((await correct(one, id, seenOf(before), { reason: '  ' })).status).toBe(400);
      expect((await correct(one, id, { ...seenOf(before), dueAfter: 1 })).code).toBe('CORRECTION_CHANGED');
      expect((await correct(one, id, seenOf(before))).message).toBe('');
      expect(await one.money()).toEqual({ rows: [['PAYMENT', method, 7_000], ['REFUND', method, 7_000]], paid: 0, refunded: 0, due: 10_000 });
      expect((await correct(one, id, seenOf(before), { by: who.ADMIN2 })).code).toBe('ALREADY_CORRECTED');
      const view = await ledger(one);
      expect(view.payments).toMatchObject([{ corrected: true, correctable: false }, { correctsId: id, note: 'Өөр захиалгынх', by: who.ADMIN.name, correctable: false }]);
      expect([view.maxRefundable, view.totals.refundedAmount]).toEqual([0, 0]);
      expect(await prisma.auditLog.findFirst({ where: { action: 'PAYMENT_CORRECTED', entityId: one.id } })).toMatchObject({ actor: `admin:${who.ADMIN.id}`, after: { paymentId: id, reason: 'Өөр захиалгынх', amount: 7_000 } });
      expect(await prisma.auditLog.count({ where: { action: 'REFUND_RECORDED', entityId: one.id } })).toBe(0);
      // Эсрэг мөрийг өөрийг нь залруулахгүй.
      expect((await preview(one, (await one.now()).payments[1]!.id)).code).toBe('NOT_MANUAL');
    }
  });

  it('өөр захиалгад андуурсан гүйлгээ: залруулаад зөв захиалгад нь ижил дугаараар бүртгэнэ', async () => {
    const [wrong, right] = [await order(), await order()], reference = ref();
    expect((await pay(wrong, 'BANK_TRANSFER', { reference })).status).toBe(201);
    expect((await pay(right, 'BANK_TRANSFER', { reference })).status).toBe(409);
    expect((await undo(wrong, (await wrong.now()).payments[0]!.id)).message).toBe('');
    expect((await pay(right, 'BANK_TRANSFER', { reference })).message).toBe('');
    expect([(await wrong.money()).due, (await right.money()).due]).toEqual([10_000, 0]);
    expect((await pay(wrong, 'BANK_TRANSFER', { reference })).status).toBe(409);
  });

  it('QPay төлбөр, буцаасан мөнгө, өр хаасан захиалгыг залруулахгүй', async () => {
    const qpay = await order();
    bank.pay(await qpay.qr());
    expect((await send(qpay.buyer, 'POST', `/orders/${qpay.code}/qpay/verify`)).data.paid).toBe(true);
    expect((await preview(qpay, (await qpay.now()).payments[0]!.id)).code).toBe('NOT_MANUAL');
    const refunded = await order();
    await pay(refunded, 'CASH');
    expect((await send(who.ADMIN.headers, 'POST', `/admin/orders/${refunded.id}/payments/refunds`, { amount: 1_000, method: 'CASH' })).status).toBe(201);
    expect((await preview(refunded, (await refunded.now()).payments[0]!.id)).code).toBe('ALREADY_REFUNDED');
    const closed = await order();
    await pay(closed, 'CASH', { amount: 5_000 });
    await prisma.order.update({ where: { id: closed.id }, data: { debtClosedAt: new Date(), writtenOffAmount: 5_000, dueAmount: 0 } });
    expect((await preview(closed, (await closed.now()).payments[0]!.id)).code).toBe('DEBT_CLOSED');
    // Өөр захиалгын төлбөрийн дугаараар болохгүй.
    expect((await preview(closed, (await refunded.now()).payments[0]!.id)).status).toBe(404);
  });

  it('олгосон, жолоочид өгсөн, лизингийн тооцоонд орсон бол анхааруулна; анхааруулгагүй хадгалахгүй', async () => {
    const handed = await order({ status: 'ARRIVED', arrived: 1 });
    await pay(handed, 'CASH');
    const id = (await handed.now()).payments[0]!.id, early = seenOf((await preview(handed, id)).data);
    expect((await send({ ...who.STAFF.headers, 'Idempotency-Key': randomUUID() }, 'POST', '/admin/handover/partial', { items: [{ itemId: handed.itemId, qty: 1, expectedHandedQty: 0 }] })).message).toBe('');
    expect((await correct(handed, id, early)).code).toBe('CORRECTION_CHANGED');
    expect((await preview(handed, id)).data).toMatchObject({ handedQty: 1, dueAfter: 10_000 });
    expect((await undo(handed, id)).message).toBe('');
    expect((await handed.now()).dueAmount).toBe(10_000);

    const out = await order({ status: 'ARRIVED', fulfilment: 'DELIVERY', arrived: 1 });
    await pay(out, 'CARD');
    expect(await give(out)).toBe('');
    expect((await preview(out, (await out.now()).payments[0]!.id)).data).toMatchObject({ courierQty: 1, handedQty: 0, dueAfter: 10_000 });

    const leasing = await order({ leasing: true, arrived: 1 });
    await prisma.setting.upsert({ where: { id: 1 }, create: { id: 1, leasingSettlementAdminId: who.LEASING.id }, update: { leasingSettlementAdminId: who.LEASING.id } });
    expect((await pay(leasing, 'BANK_TRANSFER', { amount: 1_000, due: 11_000, payeeKind: 'LEASING' })).message).toBe('');
    expect(await prisma.itgelSettlement.count({ where: { sourceOrderId: leasing.id } })).toBe(1);
    const fee = (await leasing.now()).payments[0]!.id;
    expect((await preview(leasing, fee)).data).toMatchObject({ settled: true, dueAfter: 14_000 });
    expect((await undo(leasing, fee)).message).toBe('');
    expect((await leasing.now()).payments[1]).toMatchObject({ payeeKind: 'LEASING', method: 'BANK_TRANSFER' });
  });

  it('зэрэг: залруулгыг давхар дарсан, хоёр ADMIN дарсан ч нэг л мөр', async () => {
    for (let i = 0; i < 10; i += 1) {
      const one = await order(), key = randomUUID();
      await pay(one, 'CASH');
      const id = (await one.now()).payments[0]!.id, seen = seenOf((await preview(one, id)).data);
      const answers = await Promise.all([correct(one, id, seen, { key }), correct(one, id, seen, { key }), correct(one, id, seen, { by: who.ADMIN2 })]);
      expect(answers.filter((row) => row.status === 201).length).toBe(answers[2]!.status === 201 ? 1 : 2);
      expect(await one.money()).toEqual({ rows: [['PAYMENT', 'CASH', 10_000], ['REFUND', 'CASH', 10_000]], paid: 0, refunded: 0, due: 10_000 });
    }
  });
});

describe('касс, тайлан', () => {
  const DAY = 86_400_000;
  const box = async (by: By = who.ADMIN) => (await send(by.headers, 'GET', '/admin/handover/cashbox')).data;
  const sums = (methods: any[]) => Object.fromEntries(methods.filter((row) => row.count || row.refundCount).map((row) => [row.method, [row.count, row.amount, row.refundAmount]]));
  beforeEach(async () => { await prisma.payment.updateMany({ data: { createdAt: new Date(Date.now() - 60 * DAY) } }); });

  it('бүртгэл арга, хүнээрээ нэг удаа; залруулсан нь дүнгээс хасагдаж, жагсаалтад тэмдэгтэй, буцаалт гэж харагдахгүй', async () => {
    const [a, b, c] = [await order(), await order(), await order()];
    await pay(a, 'CASH'); await pay(b, 'CARD', { by: who.ADMIN2 }); await pay(c, 'BANK_TRANSFER', { amount: 4_000 });
    expect(sums((await box()).methods)).toEqual({ CASH: [1, 10_000, 0], CARD: [1, 10_000, 0], BANK_TRANSFER: [1, 4_000, 0] });
    expect((await undo(a, (await a.now()).payments[0]!.id, { by: who.ADMIN2 })).message).toBe('');
    const after = await box();
    expect(sums(after.methods)).toEqual({ CARD: [1, 10_000, 0], BANK_TRANSFER: [1, 4_000, 0] });
    expect(Object.fromEntries(after.people.map((row: any) => [row.name, sums(row.methods)]))).toEqual({ [who.ADMIN.name]: { BANK_TRANSFER: [1, 4_000, 0] }, [who.ADMIN2.name]: { CARD: [1, 10_000, 0] } });
    expect(after.rows.map((row: any) => [row.orderCode, row.corrected, row.by])).toEqual(expect.arrayContaining([[a.code, true, who.ADMIN.name], [b.code, false, who.ADMIN2.name], [c.code, false, who.ADMIN.name]]));
    expect(after.rows.length).toBe(3);
    expect(await box(who.OWNER)).toEqual(after);
    const today = (await send(who.ADMIN.headers, 'GET', '/admin/work/today')).data.cards.find((card: any) => card.key === 'collected_today');
    expect([today.count, today.amount]).toEqual([2, 14_000]);
  });

  it('өчигдрийн буруу бүртгэлийг өнөөдөр залруулбал өчигдрийнх багасна, өнөөдрийн касс хөдлөхгүй', async () => {
    const [old, fresh] = [await order(), await order()];
    await pay(old, 'CASH'); await pay(fresh, 'CASH', { amount: 3_000 });
    const id = (await old.now()).payments[0]!.id;
    await prisma.payment.update({ where: { id }, data: { createdAt: new Date(Date.now() - DAY) } });
    const { todayCashbox } = await import('../src/services/cashbox.js');
    const yesterday = async () => sums((await todayCashbox('ADMIN', '', new Date(Date.now() - DAY))).methods);
    expect(await yesterday()).toEqual({ CASH: [1, 10_000, 0] });
    expect((await undo(old, id)).message).toBe('');
    expect([await yesterday(), sums((await box()).methods)]).toEqual([{}, { CASH: [1, 3_000, 0] }]);
  });

  it('олгосны дараа залруулсан нь борлуулалтын буцаалт, хэрэглэгчид шилжүүлэх буцаалтад орохгүй', async () => {
    const one = await order({ status: 'ARRIVED', arrived: 1 });
    await pay(one, 'CASH');
    await send({ ...who.STAFF.headers, 'Idempotency-Key': randomUUID() }, 'POST', '/admin/handover/partial', { items: [{ itemId: one.itemId, qty: 1, expectedHandedQty: 0 }] });
    expect((await undo(one, (await one.now()).payments[0]!.id)).message).toBe('');
    const { loadReturnsAfterHandover } = await import('../src/services/salesReturns.js');
    expect((await loadReturnsAfterHandover({ from: new Date(Date.now() - DAY), to: new Date(Date.now() + DAY) })).filter((row) => row.orderId === one.id)).toEqual([]);
    const { CUSTOMER_REFUNDS } = await import('../src/services/serialize.js');
    expect(await prisma.payment.count({ where: { ...CUSTOMER_REFUNDS.where, orderId: one.id } })).toBe(0);
    // Жинхэнэ буцаалт хэвээр орно.
    const real = await order({ status: 'ARRIVED', arrived: 1 });
    await pay(real, 'CASH');
    await send({ ...who.STAFF.headers, 'Idempotency-Key': randomUUID() }, 'POST', '/admin/handover/partial', { items: [{ itemId: real.itemId, qty: 1, expectedHandedQty: 0 }] });
    await send(who.ADMIN.headers, 'POST', `/admin/orders/${real.id}/payments/refunds`, { amount: 10_000, method: 'CASH' });
    expect((await loadReturnsAfterHandover({ from: new Date(Date.now() - DAY), to: new Date(Date.now() + DAY) })).filter((row) => row.orderId === real.id)).toMatchObject([{ amount: 10_000 }]);
  });
});
