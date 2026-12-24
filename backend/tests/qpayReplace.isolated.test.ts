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
  return { order, qr: () => call('/qpay/invoice', 'POST'), verify: () => call('/qpay/verify', 'POST'), leasing: () => call('/pay-method', 'PATCH', { leasing: true }) };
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
