import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { startFakeQpay, type FakeAccount } from './helpers/fakeQpay.js';

/** Төлсөн ч QPay-ийн мэдэгдэл хараахан ирээгүй байхад QR, төлбөрийн хэлбэр солих үеийн мөнгө. */
let bank: Awaited<ReturnType<typeof startFakeQpay>>;
let app: { url: string; close: () => Promise<void> };
let prisma: typeof import('../src/prisma.js').prisma;
let seed: typeof import('./helpers/seedAdmin.js');
let orders: typeof import('../src/modules/orders/cancel.js');
let runs: typeof import('../src/modules/orders/cancelRun.js');
let signCustomerToken: typeof import('../src/lib/jwt.js').signCustomerToken;

beforeAll(async () => {
  bank = await startFakeQpay();
  bank.stubEnv();
  ({ prisma } = await import('../src/prisma.js'));
  seed = await import('./helpers/seedAdmin.js');
  orders = await import('../src/modules/orders/cancel.js');
  runs = await import('../src/modules/orders/cancelRun.js');
  ({ signCustomerToken } = await import('../src/lib/jwt.js'));
  app = await (await import('./helpers/httpApp.js')).startApp();
});
afterAll(async () => { await app?.close(); await bank?.close(); vi.unstubAllEnvs(); });
afterEach(() => { bank.reset(); vi.restoreAllMocks(); });

const PRICE = 60_000;
async function seedOrder(over: Record<string, unknown> = {}) {
  const { customer, round, product, t } = await seed.seedCatalog();
  const order = await prisma.order.create({ data: {
    code: `QR-${t.toUpperCase()}`, customerId: customer.id, subtotal: PRICE, dueAmount: PRICE,
    items: { create: { roundId: round.id, productId: product.id, nameSnapshot: 'x', qty: 1, unitPrice: PRICE, costPriceSnapshot: 1, stockHold: 'HELD' } },
    ...over,
  } });
  await prisma.productRound.update({ where: { id: round.id }, data: { stock: 5, reserved: 1, available: 4 } });
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${signCustomerToken({ sub: customer.id, email: customer.email, phone: customer.phone, tv: customer.tokenVersion })}`,
  };
  const call = async (path: string, method: string, body: unknown = {}) => {
    const response = await fetch(`${app.url}/api/orders/${order.code}${path}`, { method, headers, body: JSON.stringify(body) });
    return { status: response.status, json: (await response.json()) as { data?: any; error?: { message: string; details?: { code?: string } } } };
  };
  return { order, qr: () => call('/qpay/invoice', 'POST'), verify: () => call('/qpay/verify', 'POST'), leasing: (on = true) => call('/pay-method', 'PATCH', { leasing: on }), cargo: () => call('/qpay/invoice', 'POST', { purpose: 'CARGO' }) };
}
async function addInvoice(orderId: string, account: FakeAccount = 'shop', amount = PRICE) {
  const id = bank.add(account, amount);
  await prisma.qpayInvoice.create({ data: { id, orderId, account, amount } });
  return id;
}
const current = (orderId: string, id: string) => prisma.order.update({ where: { id: orderId }, data: { qpayInvoiceId: id } });
const pay = (id: string) => Object.assign(bank.invoices.get(id)!, { paidAmount: bank.invoices.get(id)!.amount, paymentId: `pay-${id}` });
const load = (id: string) => prisma.order.findUniqueOrThrow({ where: { id }, include: { payments: true, qpayInvoices: true } });
const openAtBank = async (orderId: string) => (await load(orderId)).qpayInvoices.filter(({ id }) => bank.status(id) === 'OPEN' && !bank.invoices.get(id)!.paidAmount).length;

it('төлсний дараа шинэ QR гуйвал мөнгийг бүртгэж, хоёр дахь QR гаргахгүй', async () => {
  const { order, qr } = await seedOrder();
  const paid = await addInvoice(order.id);
  await current(order.id, paid);
  pay(paid);
  const again = await qr();
  expect(again.status).toBe(409);
  expect(again.json.error?.details?.code).toBe('QPAY_PAYMENT_RECORDED');
  expect(await load(order.id)).toMatchObject({ paidAmount: PRICE, dueAmount: 0, status: expect.not.stringMatching('NEW') });
  expect(await openAtBank(order.id)).toBe(0);
});

it('төлөөгүй бол өмнөх шигээ хуучныг хааж шинийг гаргана, хаагдаагүй хуучин QR-уудыг ч хаана', async () => {
  const { order, qr } = await seedOrder();
  const stray = await addInvoice(order.id);
  await current(order.id, await addInvoice(order.id));
  expect((await qr()).status).toBe(201);
  expect(bank.status(stray)).toBe('CANCELLED');
  expect(await openAtBank(order.id)).toBe(1);
  expect(await load(order.id)).toMatchObject({ paidAmount: 0, dueAmount: PRICE });
});

it('хоёр цонх зэрэг QR гаргавал нэг л нь төлөгдөх боломжтой үлдэнэ', async () => {
  const { order, qr } = await seedOrder();
  const results = await Promise.all([qr(), qr(), qr()]);
  expect(results.map((r) => r.status)).toEqual([201, 201, 201]);
  expect(await openAtBank(order.id)).toBe(1);
  expect(bank.status((await load(order.id)).qpayInvoiceId!)).toBe('OPEN');
});

it('«Төлбөр шалгах» солигдсон хуучин QR-аар орсон мөнгийг ч олно', async () => {
  const { order, verify } = await seedOrder();
  const old = await addInvoice(order.id);
  await current(order.id, await addInvoice(order.id));
  pay(old);
  expect((await verify()).json.data).toMatchObject({ paid: true, paidAmount: PRICE });
});

it('төлсний дараа лизинг рүү шилжихгүй: мөнгө дэлгүүрийн захиалгад бүртгэгдэнэ', async () => {
  const { order, leasing } = await seedOrder();
  const paid = await addInvoice(order.id);
  await current(order.id, paid);
  pay(paid);
  const switched = await leasing();
  expect(switched.status).toBe(409);
  expect(switched.json.error?.details?.code).toBe('QPAY_PAYMENT_RECORDED');
  const after = await load(order.id);
  expect(after).toMatchObject({ isLeasing: false, payeeKind: 'SHOP', paidAmount: PRICE, dueAmount: 0 });
  expect(after.payments).toMatchObject([{ amount: PRICE, payeeKind: 'SHOP' }]);
});

it('хуучин QR хаагдсан нь батлагдаагүй бол төлбөрийн хэлбэр солихгүй, хаагдвал солино', async () => {
  const { order, leasing } = await seedOrder();
  await current(order.id, await addInvoice(order.id));
  bank.state.mode = 'down';
  expect((await leasing()).json.error?.details?.code).toBe('QPAY_OLD_INVOICE_OPEN');
  expect(await load(order.id)).toMatchObject({ isLeasing: false });
  bank.state.mode = 'ok';
  expect((await leasing()).status).toBe(200);
  expect(await load(order.id)).toMatchObject({ isLeasing: true, qpayInvoiceId: null });
  expect(await openAtBank(order.id)).toBe(0);
});

it('бүртгэж чадаагүй нэг захиалга бусдын шалгалтыг зогсоохгүй', async () => {
  const stuck = await seedOrder({ isLeasing: true, payeeKind: 'LEASING' });
  pay(await addInvoice(stuck.order.id, 'shop'));
  const other = await seedOrder();
  await current(other.order.id, await addInvoice(other.order.id));
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const run = runs.startCancelRun();
  expect((await orders.closeOrderInvoices(stuck.order.id, { mode: 'auto', run })).unresolved).toHaveLength(1);
  expect((await orders.closeOrderInvoices(other.order.id, { mode: 'auto', run })).closed).toHaveLength(1);
});

const callback = async (id: string, account: FakeAccount = 'shop') =>
  (await fetch(`${app.url}/api/orders/${account === 'shop' ? 'qpay' : 'leasing-qpay'}/callback?invoice_id=${id}`)).status;
const alertsOf = (orderId: string) => prisma.moneyException.findMany({ where: { orderId, kind: { startsWith: 'QPAY_' } }, orderBy: { createdAt: 'asc' } });
/** QPay нэхэмжлэл үүсгэчихсэн, сервер хараахан хадгалаагүй агшин. Нэг л удаа. */
const whileCreating = (work: () => Promise<unknown>) => {
  let created = '';
  bank.hooks.afterCreate = async (id) => {
    bank.hooks.afterCreate = undefined;
    created = id;
    await work();
  };
  return () => created;
};
function shortTimeouts(ms = 150) {
  const original = AbortSignal.timeout.bind(AbortSignal);
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((value: number) => original(Math.min(value, ms)));
}

it.each([
  ['дэлгүүр → лизинг', {}, true],
  ['лизинг → дэлгүүр', { isLeasing: true, payeeKind: 'LEASING', leasingFee: 6_000, dueAmount: PRICE + 6_000 }, false],
] as const)('%s: QR үүсгэж байх хооронд хэлбэр солигдвол шинэ QR хаагдаж 409', async (_name, over, toLeasing) => {
  const { order, qr, leasing } = await seedOrder(over);
  const created = whileCreating(async () => expect((await leasing(toLeasing)).status).toBe(200));
  const raced = await qr();
  expect(raced.status).toBe(409);
  expect(raced.json.error?.details?.code).toBe('PAY_METHOD_CHANGED');
  expect(bank.status(created())).toBe('CANCELLED');
  expect(await load(order.id)).toMatchObject({ isLeasing: toLeasing, qpayInvoiceId: null, qpayInvoices: [{ id: created(), cancelledAt: expect.any(Date) }] });
  // Дахин оролдоход шинэ данснаас нь зөв QR гарна.
  expect((await qr()).status).toBe(201);
  expect(bank.invoices.get((await load(order.id)).qpayInvoiceId!)!.account).toBe(toLeasing ? 'leasing' : 'shop');
  expect(await openAtBank(order.id)).toBe(1);
});

it('QR үүсгэж байх хооронд өөр төлбөр бүртгэгдвэл бүтэн дүнтэй QR нээлттэй үлдэхгүй', async () => {
  const { order, qr } = await seedOrder();
  const paid = await addInvoice(order.id);
  const created = whileCreating(async () => { pay(paid); expect(await callback(paid)).toBe(200); });
  const raced = await qr();
  // Хуучин QR хаагдсан тул төлөгдөхгүй байсан ч мэдэгдэл нь хоцорч ирсэн.
  expect(raced.status).toBe(409);
  expect(raced.json.error?.details?.code).toBe('QPAY_PAYMENT_RECORDED');
  expect(bank.status(created())).toBe('CANCELLED');
  expect(await load(order.id)).toMatchObject({ paidAmount: PRICE, dueAmount: 0 });
});

it('бүртгэж чадаагүй QPay мөнгө «Шалгах төлбөр»-т яг нэг удаа гарч, бүртгэгдмэгц өөрөө хаагдана', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const { order } = await seedOrder({ isLeasing: true, payeeKind: 'LEASING', leasingFee: 6_000 });
  const { headers } = await seed.seedAdmin('ADMIN');
  const listed = async () => ((await (await fetch(`${app.url}/api/admin/payment-alerts?pageSize=100`, { headers })).json()) as { data: any[] }).data.filter((row) => row.order?.id === order.id);
  const lost = await addInvoice(order.id, 'shop');
  pay(lost);
  expect(await Promise.all([callback(lost), callback(lost), callback(lost)])).toEqual([503, 503, 503]);
  await callback(lost);
  await orders.closeOrderInvoices(order.id, { mode: 'auto' });
  expect(await alertsOf(order.id)).toMatchObject([{ kind: 'QPAY_UNRECORDED', amount: PRICE, qpayInvoiceId: lost, status: 'OPEN' }]);
  expect(await listed()).toMatchObject([{ amount: PRICE, actions: ['CLOSE'] }]);
  // Ажилтан шийдээд хаасны дараа QPay дахин мэдэгдэхэд шинээр гарахгүй.
  const [alert] = await alertsOf(order.id);
  const closed = await fetch(`${app.url}/api/admin/payment-alerts/${alert!.id}/resolve`, { method: 'POST', headers, body: JSON.stringify({ action: 'CLOSE', note: 'QPay-ээс буцаасан' }) });
  expect(closed.status).toBe(200);
  await callback(lost);
  expect(await alertsOf(order.id)).toHaveLength(1);
  expect((await load(order.id)).payments).toHaveLength(0);
});

it('дараа нь бүртгэгдсэн мөнгөний анхааруулга өөрөө хаагдаж, захиалга баталгаажна', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const { order } = await seedOrder({ isLeasing: true, payeeKind: 'LEASING', leasingFee: 6_000 });
  const invoice = await addInvoice(order.id, 'shop');
  pay(invoice);
  expect(await callback(invoice)).toBe(503);
  await prisma.order.update({ where: { id: order.id }, data: { isLeasing: false, payeeKind: 'SHOP', leasingFee: 0, dueAmount: PRICE } });
  expect(await callback(invoice)).toBe(200);
  expect(await alertsOf(order.id)).toMatchObject([{ kind: 'QPAY_UNRECORDED', status: 'RESOLVED', resolvedBy: 'system:qpay' }]);
  expect(await load(order.id)).toMatchObject({ paidAmount: PRICE, status: expect.not.stringMatching('NEW') });
});

it('манайд бүртгэлгүй нэхэмжлэл төлөгдсөн бол эзэнгүй анхааруулга нэг удаа гарна, төлөөгүй бол гарахгүй', async () => {
  const unknown = bank.add('shop', 7_000);
  expect(await callback(unknown)).toBe(503);
  expect(await prisma.moneyException.count({ where: { qpayInvoiceId: unknown } })).toBe(0);
  pay(unknown);
  expect(await Promise.all([callback(unknown), callback(unknown)])).toEqual([503, 503]);
  expect(await prisma.moneyException.findMany({ where: { qpayInvoiceId: unknown } })).toMatchObject([{ kind: 'QPAY_UNRECORDED', orderId: null, amount: 7_000 }]);
});

it('QPay хаах хүсэлтэд хариу өгөөгүйгээс хоёр QR төлөгдвөл илүү төлөлт нэг удаа гарч, буцаалт нэг л удаа бүртгэгдэнэ', async () => {
  const { order, qr } = await seedOrder();
  const first = await addInvoice(order.id);
  await current(order.id, first);
  shortTimeouts();
  Object.assign(bank.state, { mode: 'hang', hangOp: 'cancel' });
  expect((await qr()).status).toBe(201);
  Object.assign(bank.state, { mode: 'ok', hangOp: null });
  const second = (await load(order.id)).qpayInvoiceId!;
  expect(second).not.toBe(first);
  pay(first); pay(second);
  expect(await Promise.all([callback(first), callback(second), callback(first), callback(second)])).toEqual([200, 200, 200, 200]);
  await Promise.all([callback(first), callback(second)]);
  const after = await load(order.id);
  // Мөнгө бүгд бүртгэгдэж, захиалга баталгаажна: илүү төлөлт бараа явахад саад болохгүй.
  expect(after).toMatchObject({ paidAmount: 2 * PRICE, dueAmount: -PRICE, status: expect.not.stringMatching('NEW') });
  const alerts = await alertsOf(order.id);
  expect(alerts).toMatchObject([{ kind: 'QPAY_OVERPAID', amount: PRICE, status: 'OPEN' }]);
  const { headers } = await seed.seedAdmin('ADMIN');
  const resolve = () => fetch(`${app.url}/api/admin/payment-alerts/${alerts[0]!.id}/resolve`, { method: 'POST', headers, body: JSON.stringify({ action: 'REFUND' }) }).then((r) => r.status);
  expect((await Promise.all([resolve(), resolve()])).sort()).toEqual([200, 409]);
  expect(await load(order.id)).toMatchObject({ refundedAmount: PRICE, dueAmount: 0 });
});

it('илүү төлөлтийг захиалгын хуудаснаас буцаасан бол анхааруулгаас дахин буцаахгүй', async () => {
  const { order } = await seedOrder();
  for (const id of [await addInvoice(order.id), await addInvoice(order.id)]) { pay(id); expect(await callback(id)).toBe(200); }
  const { headers } = await seed.seedAdmin('ADMIN');
  const post = (path: string, body: unknown) => fetch(`${app.url}/api/admin${path}`, { method: 'POST', headers, body: JSON.stringify(body) }).then((r) => r.status);
  expect(await post(`/orders/${order.id}/payments/refunds`, { amount: PRICE })).toBe(201);
  const [alert] = await alertsOf(order.id);
  expect(await post(`/payment-alerts/${alert!.id}/resolve`, { action: 'REFUND' })).toBe(409);
  expect(await load(order.id)).toMatchObject({ refundedAmount: PRICE });
  expect(await post(`/payment-alerts/${alert!.id}/resolve`, { action: 'CLOSE', note: 'Захиалгаас буцаасан' })).toBe(200);
});

it('лизингийн карго хоёр төлөгдвөл үндсэн төлбөр үлдсэн ч илүү төлөлт гарна', async () => {
  const { order } = await seedOrder({ isLeasing: true, payeeKind: 'LEASING', leasingFee: 6_000, cargoFee: 5_000, paidAmount: 6_000, dueAmount: PRICE + 5_000, status: 'CONFIRMED',
    payments: { create: { kind: 'PAYMENT', amount: 6_000, method: 'QPAY', payeeKind: 'LEASING', actor: 'test' } } });
  await prisma.productRound.updateMany({ where: { orderItems: { some: { orderId: order.id } } }, data: { cargoFee: 5_000 } });
  for (let i = 0; i < 2; i += 1) {
    const id = bank.add('shop', 5_000);
    await prisma.qpayInvoice.create({ data: { id, orderId: order.id, account: 'shop', purpose: 'CARGO', amount: 5_000 } });
    pay(id);
    expect(await callback(id)).toBe(200);
  }
  expect(await alertsOf(order.id)).toMatchObject([{ kind: 'QPAY_OVERPAID', amount: 5_000 }]);
});

it('ердийн нэг төлбөр, хуваарьт төлөлт анхааруулга үүсгэхгүй', async () => {
  const plain = await seedOrder();
  const id = await addInvoice(plain.order.id);
  pay(id);
  await callback(id);
  const lease = await seedOrder({ isLeasing: true, payeeKind: 'LEASING', leasingFee: 6_000, dueAmount: PRICE + 6_000 });
  for (const amount of [6_000, 30_000, 30_000]) { const part = await addInvoice(lease.order.id, 'leasing', amount); pay(part); expect(await callback(part, 'leasing')).toBe(200); }
  expect(await load(lease.order.id)).toMatchObject({ dueAmount: 0 });
  expect([...await alertsOf(plain.order.id), ...await alertsOf(lease.order.id)]).toEqual([]);
});

it('мэдэгдэл нөгөө дансны хаягаар ирсэн ч нэхэмжлэлийн өөрийнх нь данснаас шалгаж бүртгэнэ', async () => {
  const { order } = await seedOrder();
  const id = await addInvoice(order.id);
  expect(await callback(id, 'leasing')).toBe(200);
  expect(await load(order.id)).toMatchObject({ paidAmount: 0 });
  pay(id);
  expect(await callback(id, 'leasing')).toBe(200);
  expect(await load(order.id)).toMatchObject({ paidAmount: PRICE, payments: [{ amount: PRICE, payeeKind: 'SHOP' }] });
});
