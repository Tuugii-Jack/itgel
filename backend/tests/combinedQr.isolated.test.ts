import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startFakeQpay } from './helpers/fakeQpay.js';

/** Олон захиалгад нэг QR: хуваарилалт, хаагдах дүрэм, зэрэгцээ хүсэлтүүд. QPay нь хуурамч. Мөнгөний тулгалт тест бүрийн төгсгөлд. */
let bank: Awaited<ReturnType<typeof startFakeQpay>>;
let app: { url: string; close: () => Promise<void> };
let prisma: typeof import('../src/prisma.js').prisma;
let seed: typeof import('./helpers/seedAdmin.js');
let jwt: typeof import('../src/lib/jwt.js');
let combined: typeof import('../src/integrations/qpay/combined.js');
let randomIp: typeof import('./helpers/httpApp.js').randomIp;
type Headers = Record<string, string>;
const who = {} as Record<'ADMIN' | 'STAFF' | 'LEASING', Headers>;
let leasingId = '';

beforeAll(async () => {
  bank = await startFakeQpay();
  bank.stubEnv();
  ({ prisma } = await import('../src/prisma.js'));
  seed = await import('./helpers/seedAdmin.js');
  jwt = await import('../src/lib/jwt.js');
  combined = await import('../src/integrations/qpay/combined.js');
  const http = await import('./helpers/httpApp.js');
  randomIp = http.randomIp;
  app = await http.startApp();
  for (const role of ['ADMIN', 'STAFF', 'LEASING'] as const) { const made = await seed.seedAdmin(role); who[role] = made.headers; if (role === 'LEASING') leasingId = made.admin.id; }
}, 30_000);
afterAll(async () => { await app?.close(); await bank?.close(); vi.unstubAllEnvs(); });

/** Хариу бүрийн төлөв: 5xx, түгжрэл нэг ч гарах ёсгүй. */
let statuses: number[] = [], retries = 0;
beforeEach(() => { statuses = []; retries = 0; vi.spyOn(console, 'warn').mockImplementation((...args) => { if (String(args[0]).includes('[retry]')) retries += 1; }); });
afterEach(async () => {
  bank.reset();
  vi.restoreAllMocks();
  expect(statuses.filter((status) => status >= 500), '5xx').toEqual([]);
  expect(retries, 'түгжрэл (deadlock)').toBe(0);
});

const send = async (headers: Headers, method: string, path: string, body?: unknown) => {
  const response = await fetch(`${app.url}/api${path}`, { method, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': randomIp(), 'Idempotency-Key': randomUUID(), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  statuses.push(response.status);
  const text = await response.text(), json = (text.startsWith('{') ? JSON.parse(text) : {}) as { data: any; error?: { message: string; details?: any } };
  return { status: response.status, data: json.data, message: json.error?.message ?? '', code: json.error?.details?.code as string | undefined };
};
const callback = async (id: string) => { const response = await fetch(`${app.url}/api/orders/qpay/callback?invoice_id=${id}`); statuses.push(response.status); return response.status; };

async function person() {
  const { customer } = await seed.seedCatalog();
  return { id: customer.id, buyer: { Authorization: `Bearer ${jwt.signCustomerToken({ sub: customer.id, email: null, phone: customer.phone, tv: customer.tokenVersion })}` } as Headers };
}
type Person = Awaited<ReturnType<typeof person>>;
type Kind = 'cart' | 'cargo' | 'leasingCargo' | 'resale';
/** cart — төлөөгүй 20,000. cargo — ирсэн, хүргүүлэхээр сонгосон, карго 3,000. leasingCargo — ижил, лизингийн үндсэн төлбөр нь дууссан. resale — лизингийн эзний бэлэн бараа. */
async function order(one: Person, kind: Kind = 'cart', extra: Record<string, unknown> = {}) {
  const { round, product, t } = await seed.seedCatalog(), arrived = kind === 'cargo' || kind === 'leasingCargo', leasing = kind === 'leasingCargo';
  await prisma.productRound.update({ where: { id: round.id }, data: { closeAt: new Date(Date.now() + 86_400_000), cargoFee: arrived ? 3_000 : 0 } });
  const fee = leasing ? 2_000 : 0, paid = arrived ? 20_000 + fee : 0;
  const made = await prisma.order.create({
    data: {
      code: `CQ-${t.toUpperCase()}`, customerId: one.id, status: arrived ? 'ARRIVED' : 'NEW', subtotal: 20_000, isLeasing: leasing, leasingFee: fee, payeeKind: leasing || kind === 'resale' ? 'LEASING' : 'SHOP',
      leasingOperatorAdminId: leasing ? leasingId : null, cargoFee: arrived ? 3_000 : 0, paidAmount: paid, shopPaidAmount: leasing ? 0 : paid, dueAmount: arrived ? 3_000 : 20_000, fulfilment: arrived ? 'DELIVERY' : null,
      ...(paid && { payments: { create: { kind: 'PAYMENT', amount: paid, method: 'CASH', payeeKind: leasing ? 'LEASING' : 'SHOP', actor: 'test' } } }),
      ...(arrived && { delivery: { create: { district: 'Баянгол', khoroo: '3', addressText: 'Байр 1', scheduledDay: new Date() } } }),
      items: { create: { roundId: round.id, productId: product.id, nameSnapshot: `Бараа ${t}`, qty: 1, unitPrice: 20_000, costPriceSnapshot: 1, arrivedQty: arrived ? 1 : 0, arrivedAt: arrived ? new Date() : null, fulfilment: arrived ? 'DELIVERY' : null } },
      ...extra,
    }, include: { items: true },
  });
  if (kind === 'cart') await prisma.auditLog.create({ data: { actor: `customer:${one.id}`, action: 'CREATE', entity: 'Order', entityId: made.id } });
  return { id: made.id, code: made.code, itemId: made.items[0]!.id, roundId: round.id, productId: product.id, buyer: one.buyer, row: () => prisma.order.findUniqueOrThrow({ where: { id: made.id }, include: { payments: true, moneyExceptions: true, items: true } }) };
}
type Made = Awaited<ReturnType<typeof order>>;
const issue = (one: Person, orders: Made[]) => send(one.buyer, 'POST', '/me/qpay/invoice', { codes: orders.map((row) => row.code) });
const verify = (one: Person, id: string) => send(one.buyer, 'POST', `/me/qpay/${id}/verify`);
const single = (made: Made) => send(made.buyer, 'POST', `/orders/${made.code}/qpay/invoice`);
const qr = async (one: Person, orders: Made[]) => { const made = await issue(one, orders); expect(`${made.status} ${made.message}`).toBe('201 '); return made.data.invoiceId as string; };
const openFor = (orders: Made[]) => prisma.qpayInvoice.findMany({ where: { cancelledAt: null, payments: { none: {} }, OR: orders.flatMap((row) => [{ orderId: row.id }, { shares: { some: { orderId: row.id } } }]) } });
/** Банкны апп нээлттэй QR-ыг л төлдөг. */
const tap = (id: string, amount?: number) => { if (bank.status(id) !== 'OPEN' || bank.invoices.get(id)!.paidAmount > 0) return false; bank.pay(id, amount); return true; };

/** Банкинд төлөгдсөн нэхэмжлэл бүр: бүртгэсэн нийлбэр = банкны дүн, захиалга бүрд нэг мөр. Захиалгын кэш дэвтэртэйгээ тэнцүү. */
async function reconcile(orders: Made[]) {
  const ids = orders.map((row) => row.id);
  const invoices = await prisma.qpayInvoice.findMany({ where: { OR: [{ orderId: { in: ids } }, { shares: { some: { orderId: { in: ids } } } }] }, include: { payments: true } });
  for (const invoice of invoices) {
    const recorded = invoice.payments.filter((row) => row.kind === 'PAYMENT');
    expect(recorded.reduce((sum, row) => sum + row.amount, 0), `банк = дэвтэр ${invoice.purpose}`).toBe(bank.invoices.get(invoice.id)!.paidAmount);
    expect(new Set(recorded.map((row) => row.orderId)).size, 'захиалга бүрд нэг мөр').toBe(recorded.length);
  }
  for (const row of await prisma.order.findMany({ where: { id: { in: ids } }, include: { payments: true } })) {
    const sum = (kind: string, corrected: boolean) => row.payments.filter((payment) => payment.kind === kind && Boolean(payment.correctsId) === corrected).reduce((total, payment) => total + payment.amount, 0);
    expect(row.paidAmount, 'кэш = дэвтэр').toBe(sum('PAYMENT', false) - sum('REFUND', true));
  }
  return invoices;
}
/** `count` удаа, `lanes` зэрэг. */
const times = async (count: number, lanes: number, run: (i: number) => Promise<void>) => {
  let next = 0;
  await Promise.all(Array.from({ length: lanes }, async () => { while (next < count) { const i = next; next += 1; await run(i); } }));
};

describe('нэг QR', () => {
  it('дүнг сервер бодно; төлөгдөхөд захиалга бүрт нэг мөр, нийлбэр нь банкныхтай тэнцүү; сагсных «Захиалсан» болно', async () => {
    const one = await person(), orders = [await order(one), await order(one, 'cargo'), await order(one, 'leasingCargo')];
    const made = await send(one.buyer, 'POST', '/me/qpay/invoice', { codes: orders.map((row) => row.code.toLowerCase()) });
    expect(made).toMatchObject({ status: 201, data: { amount: 26_000 } });
    expect(made.data.shares.map((row: any) => row.amount).sort()).toEqual([20_000, 3_000, 3_000]);
    const id = made.data.invoiceId;
    expect(bank.invoices.get(id)).toMatchObject({ account: 'shop', amount: 26_000 });
    expect(bank.invoices.get(id)!.description).not.toMatch(/PH-|CQ-/);
    // Хөтчөөс ирсэн дүнг хүлээж авахгүй.
    expect((await send(one.buyer, 'POST', '/me/qpay/invoice', { codes: [orders[0]!.code], amount: 1 })).status).toBe(400);
    expect((await verify(one, id)).data).toEqual({ paid: false, paidAmount: 0, open: true });
    bank.pay(id);
    expect((await verify(one, id)).data).toEqual({ paid: true, paidAmount: 26_000, open: false });
    const rows = await Promise.all(orders.map((row) => row.row()));
    expect(rows.map((row) => [row.status, row.dueAmount, row.payments.filter((payment) => payment.qpayInvoiceId === id).map((payment) => [payment.amount, payment.method, payment.payeeKind])])).toEqual([
      ['CONFIRMED', 0, [[20_000, 'QPAY', 'SHOP']]], ['ARRIVED', 0, [[3_000, 'QPAY', 'SHOP']]], ['ARRIVED', 0, [[3_000, 'QPAY', 'SHOP']]],
    ]);
    await reconcile(orders);
  });

  it('өөр хүний захиалга, лизингийн данс, төлөгдсөн, цуцалсан захиалга холилдвол бүхэлдээ татгалзана: QR гарахгүй', async () => {
    const one = await person(), other = await person(), mine = await order(one), foreign = await order(other);
    const paid = await order(one, 'cart', { paidAmount: 20_000, dueAmount: 0 }), cancelled = await order(one, 'cart', { status: 'CANCELLED' }), resale = await order(one, 'resale');
    const before = bank.invoices.size;
    expect((await issue(one, [mine, foreign])).status).toBe(404);
    expect((await issue(other, [mine])).status).toBe(404);
    expect(await issue(one, [mine, resale])).toMatchObject({ status: 409, code: 'OTHER_ACCOUNT' });
    expect(await issue(one, [mine, paid])).toMatchObject({ status: 409, code: 'ORDER_CHANGED' });
    expect((await issue(one, [mine, cancelled])).status).toBe(409);
    expect((await send({}, 'POST', '/me/qpay/invoice', { codes: [mine.code] })).status).toBe(401);
    expect(bank.invoices.size).toBe(before);
    const id = await qr(one, [mine]);
    expect((await verify(other, id)).status).toBe(404);
  });

  it('дутуу, илүү, хоцорсон, цуцлагдсан захиалгад орсон мөнгө: аль захиалгын хэд болохоор «Шалгах төлбөр»-т', async () => {
    const one = await person(), made = async () => [await order(one), await order(one)] as const, alerts = async (row: Made) => (await row.row()).moneyExceptions.map((alert) => [alert.kind, alert.amount]);
    const [a, b] = await made(), short = await qr(one, [a, b]);
    bank.pay(short, 25_000);
    await callback(short);
    expect([await alerts(a), await alerts(b), (await a.row()).status, (await b.row()).dueAmount]).toEqual([[], [['QPAY_SHORT', 5_000]], 'CONFIRMED', 15_000]);
    // Үлдсэн нь орвол гүйцэж, зөвхөн зөрүү нь бүртгэгдэнэ. Анхааруулга нь захиалахад саад болохгүй.
    bank.pay(short, 40_000);
    await callback(short);
    expect([(await b.row()).status, (await b.row()).paidAmount]).toEqual(['CONFIRMED', 20_000]);

    const [c, d] = await made(), over = await qr(one, [c, d]);
    bank.pay(over, 41_000);
    await callback(over);
    expect([await alerts(c), await alerts(d)]).toEqual([[['QPAY_OVERPAID', 1_000]], []]);

    const [e, f] = await made(), late = await qr(one, [e, f]);
    // QPay унасан үед ажилтан цуцалсан: QR хаагдаагүй үлдэж, дараа нь төлөгдсөн.
    bank.state.mode = 'down';
    expect((await send(who.ADMIN, 'PATCH', `/admin/orders/${e.id}/status`, { status: 'CANCELLED' })).status).toBe(200);
    bank.state.mode = 'ok';
    bank.pay(late);
    await callback(late);
    expect([await alerts(e), await alerts(f), (await e.row()).status, (await f.row()).status]).toEqual([[['LATE_AFTER_CANCEL', 20_000]], [], 'CANCELLED', 'CONFIRMED']);
    await reconcile([c, d, e, f]);
    const listed = (await send(who.ADMIN, 'GET', '/admin/payment-alerts?pageSize=50')).data;
    expect(JSON.stringify(listed)).toContain('Нийтийн QR дутуу төлөгдсөн');
    // Дутууг ADMIN тайлбартай хаана, STAFF хаахгүй.
    const [shortAlert] = (await b.row()).moneyExceptions, resolve = (headers: Headers) => send(headers, 'POST', `/admin/payment-alerts/${shortAlert!.id}/resolve`, { action: 'CLOSE', note: 'Үлдсэнийг нь төлсөн' });
    expect((await resolve(who.STAFF)).status).toBe(403);
    expect((await resolve(who.ADMIN)).message).toBe('');
    expect((await b.row()).moneyExceptions[0]!.status).toBe('RESOLVED');
  });

  it('бүртгэж чадаагүй бол захиалга бүрийн хэсгээр анхааруулга; дараа нь бүртгэгдвэл өөрөө хаагдана', async () => {
    const one = await person(), orders = [await order(one), await order(one)], id = await qr(one, orders);
    const { flagUnrecordedQpay } = await import('../src/services/paymentAlertKinds.js');
    const shares = orders.map((row) => ({ orderId: row.id, amount: 20_000 })), flag = () => flagUnrecordedQpay({ orderId: null, shares, invoiceId: id, amount: 40_000, reason: 'Сан түр унасан.', actor: 'system:qpay' });
    await Promise.all([flag(), flag(), flag()]);
    expect((await Promise.all(orders.map((row) => row.row()))).map((row) => row.moneyExceptions.map((alert) => [alert.kind, alert.amount, alert.status]))).toEqual([[['QPAY_UNRECORDED', 20_000, 'OPEN']], [['QPAY_UNRECORDED', 20_000, 'OPEN']]]);
    bank.pay(id);
    await callback(id);
    expect((await Promise.all(orders.map((row) => row.row()))).map((row) => [row.status, row.moneyExceptions[0]!.status])).toEqual([['CONFIRMED', 'RESOLVED'], ['CONFIRMED', 'RESOLVED']]);
    await reconcile(orders);
  });
});

describe('хуучин QR үлдэхгүй', () => {
  it('шинэ нийтийн QR ганц ба нийтийн хуучныг, ганц QR түүнийг агуулсан нийтийнхийг хаана', async () => {
    const one = await person(), [a, b, c] = [await order(one), await order(one), await order(one)];
    const own = (await single(a)).data.invoiceId, first = await qr(one, [b, c]), second = await qr(one, [a, b]);
    expect([own, first, second].map((id) => bank.status(id))).toEqual(['CANCELLED', 'CANCELLED', 'OPEN']);
    const third = (await single(b)).data.invoiceId;
    expect([second, third].map((id) => bank.status(id))).toEqual(['CANCELLED', 'OPEN']);
    expect((await openFor([a, b, c])).map((row) => row.id)).toEqual([third]);
    expect((await verify(one, second)).data).toMatchObject({ paid: false, open: false });
  });

  /** Төлөх дүнг өөрчилдөг үйлдэл бүр. */
  const actions: [string, Kind, (made: Made) => Promise<{ status: number; message: string }>][] = [
    ['ажилтан засах', 'cart', async (made) => {
      const { edit } = (await send(who.ADMIN, 'GET', `/admin/orders/${made.id}`)).data, body = { version: edit.version, lines: [{ itemId: made.itemId, productId: made.roundId, qty: 2 }] };
      const seen = (await send(who.ADMIN, 'POST', `/admin/orders/${made.id}/edit/preview`, body)).data;
      return send(who.ADMIN, 'POST', `/admin/orders/${made.id}/edit`, { ...body, expected: { total: seen.after.total, dueAmount: seen.after.dueAmount } });
    }],
    ['цуцлах', 'cart', (made) => send(who.ADMIN, 'PATCH', `/admin/orders/${made.id}/status`, { status: 'CANCELLED' })],
    ['сагснаас хасах', 'cart', (made) => send(made.buyer, 'DELETE', `/me/cart/${made.code}`)],
    ['гараар бүртгэх', 'cart', (made) => send(who.ADMIN, 'POST', `/admin/orders/${made.id}/payments`, { method: 'CASH', amount: 5_000, due: 20_000 })],
    ['карго өөрчлөгдөх', 'cargo', async (made) => { await prisma.productRound.update({ where: { id: made.roundId }, data: { cargoFee: 4_000 } }); const { syncOrderCargoFee } = await import('../src/services/cargoFee.js'); await syncOrderCargoFee(prisma, made.id); return { status: 200, message: '' }; }],
    ['агуулахын хураамж', 'cargo', async (made) => { await prisma.order.update({ where: { id: made.id }, data: { storageFee: 1_000 } }); const { recalcOrderTotals } = await import('../src/services/money.js'); await recalcOrderTotals(prisma, made.id); return { status: 200, message: '' }; }],
    ['буцаалт бүртгэх', 'cargo', (made) => send(who.ADMIN, 'POST', `/admin/orders/${made.id}/payments/refunds`, { amount: 1_000, method: 'CASH' })],
    ['төлбөрийн хэлбэр солих', 'cart', (made) => send(made.buyer, 'PATCH', `/orders/${made.code}/pay-method`, { leasing: true })],
  ];
  it.each(actions)('%s: түүнийг агуулсан нийтийн QR хаагдана, нөгөө захиалга хэвээр', async (_, kind, act) => {
    const one = await person(), changed = await order(one, kind), other = await order(one), id = await qr(one, [changed, other]);
    const done = await act(changed);
    expect(done.status, done.message).toBeLessThan(300);
    expect(bank.status(id)).toBe('CANCELLED');
    expect(await openFor([changed, other])).toEqual([]);
    expect(await other.row()).toMatchObject({ status: 'NEW', dueAmount: 20_000 });
    // Нөгөөгөө дахин төлж болно.
    expect((await issue(one, [other])).status).toBe(201);
  });

  it('төлбөрийг залруулахад, касс дээр төлөхөд ч хаагдана', async () => {
    const one = await person(), other = await order(one), corrected = await order(one, 'cart', { status: 'NEW' });
    expect((await send(who.ADMIN, 'POST', `/admin/orders/${corrected.id}/payments`, { method: 'CASH', amount: 5_000, due: 20_000 })).status).toBe(201);
    const id = await qr(one, [corrected, other]), [payment] = (await corrected.row()).payments, path = `/admin/orders/${corrected.id}/payments/${payment!.id}/correction`;
    const { dueAfter, handedQty, courierQty, settled } = (await send(who.ADMIN, 'GET', path)).data;
    expect((await send(who.ADMIN, 'POST', path, { reason: 'Андуурсан', seen: { dueAfter, handedQty, courierQty, settled } })).status).toBe(201);
    expect(bank.status(id)).toBe('CANCELLED');

    const counter = await order(one, 'cargo', { fulfilment: 'PICKUP' });
    await prisma.orderItem.update({ where: { id: counter.itemId }, data: { fulfilment: 'PICKUP' } });
    const again = await qr(one, [counter, other]);
    const paid = await send(who.STAFF, 'POST', '/admin/handover/pay', { items: [{ itemId: counter.itemId, qty: 1, expectedHandedQty: 0 }], method: 'CARD', dues: [{ orderId: counter.id, amount: 3_000 }] });
    expect([paid.status, paid.message, bank.status(again)]).toEqual([paid.status, '', 'CANCELLED']);
    expect((await counter.row()).dueAmount).toBe(0);
  });

  it('QPay хариу өгөхгүй үед үлдсэн хуучин QR-ыг cron хаана; мэдэгдэлгүй төлөгдсөнийг олж бүртгэнэ', async () => {
    const one = await person(), a = await order(one, 'cargo'), b = await order(one), id = await qr(one, [a, b]), silent = [await order(one), await order(one)], missed = await qr(one, silent);
    const { recalcOrderTotals } = await import('../src/services/money.js');
    await prisma.order.update({ where: { id: a.id }, data: { storageFee: 500 } });
    bank.state.mode = 'down';
    await recalcOrderTotals(prisma, a.id);
    expect(bank.status(id)).toBe('OPEN');
    bank.state.mode = 'ok';
    bank.pay(missed);
    await prisma.qpayInvoice.updateMany({ where: { id: { in: [id, missed] } }, data: { createdAt: new Date(Date.now() - 5 * 60_000) } });
    const done = await combined.reconcileCombined();
    expect([done.recorded, bank.status(id)]).toEqual([1, 'CANCELLED']);
    expect((await Promise.all(silent.map((row) => row.row()))).map((row) => row.status)).toEqual(['CONFIRMED', 'CONFIRMED']);
    await reconcile([a, b, ...silent]);
  });
});

describe('буцаалт, цэвэрлэгээ, тайлан', () => {
  it('нийтийн төлбөрийг QPay-ээр бүтнээр нь буцаахгүй; захиалга бүрээр гараар буцаана; касст бүтнээрээ; устгагдахгүй', async () => {
    const qpayToday = async () => (await send(who.ADMIN, 'GET', '/admin/handover/cashbox')).data.methods.find((row: any) => row.method === 'QPAY'), before = await qpayToday();
    const one = await person(), orders = [await order(one), await order(one)], id = await qr(one, orders);
    bank.pay(id);
    await Promise.all([callback(id), verify(one, id)]);
    const today = await qpayToday();
    expect([today.count - before.count, today.amount - before.amount], 'өдрийн касс: банкны дүнгээр').toEqual([2, 40_000]);
    const calls = bank.calls.filter((row) => row.op === 'refund').length;
    for (const path of ['refund', 'cancel']) expect(await send(who.ADMIN, 'POST', `/admin/orders/${orders[0]!.id}/qpay/payments/pay-${id}/${path}`)).toMatchObject({ status: 409, code: 'COMBINED_PAYMENT' });
    expect(bank.calls.filter((row) => row.op === 'refund').length).toBe(calls);
    expect((await send(who.ADMIN, 'POST', `/admin/orders/${orders[0]!.id}/payments/refunds`, { amount: 20_000, method: 'BANK_TRANSFER' })).status).toBe(201);
    expect((await send(who.ADMIN, 'POST', `/admin/orders/${orders[0]!.id}/payments/refunds`, { amount: 1, method: 'CASH' })).status).toBe(409);
    expect([(await orders[0]!.row()).refundedAmount, (await orders[1]!.row()).refundedAmount]).toEqual([20_000, 0]);
    // QPay төлбөрийг «буруу бүртгэсэн» гэж залруулахгүй.
    const [payment] = (await orders[1]!.row()).payments;
    expect(await send(who.ADMIN, 'GET', `/admin/orders/${orders[1]!.id}/payments/${payment!.id}/correction`)).toMatchObject({ code: 'NOT_MANUAL' });

    const kept = [await order(one), await order(one)];
    await qr(one, kept);
    await prisma.order.updateMany({ where: { id: { in: kept.map((row) => row.id) } }, data: { deletedAt: new Date(Date.now() - 30 * 86_400_000), status: 'CANCELLED' } });
    const { purgeDeletedOrders } = await import('../src/cron/index.js');
    await purgeDeletedOrders();
    expect(await prisma.order.count({ where: { id: { in: kept.map((row) => row.id) } } })).toBe(2);
  });

  it('админы QPay карт: нийтийн QR-ыг харуулж, шалгахад бүгд бүртгэгдэнэ', async () => {
    const one = await person(), orders = [await order(one), await order(one)], id = await qr(one, orders);
    const card = (await send(who.ADMIN, 'GET', `/admin/orders/${orders[0]!.id}/qpay`)).data;
    expect(card).toMatchObject({ invoiceId: null, combined: { invoiceId: id, amount: 40_000, share: 20_000 } });
    expect(card.combined.orderCodes.sort()).toEqual(orders.map((row) => row.code).sort());
    bank.pay(id);
    expect((await send(who.ADMIN, 'POST', `/admin/orders/${orders[1]!.id}/qpay/check`)).data).toMatchObject({ recorded: true, invoiceId: id });
    expect((await Promise.all(orders.map((row) => row.row()))).map((row) => row.dueAmount)).toEqual([0, 0]);
  });
});

describe('зэрэгцээ', () => {
  it('ижил callback олон удаа: 60 QR, тус бүр 6 зэрэг', async () => {
    const all: Made[] = [];
    await times(60, 6, async () => {
      const one = await person(), orders = [await order(one), await order(one, 'cargo')], id = await qr(one, orders);
      all.push(...orders);
      bank.pay(id);
      expect(await Promise.all(Array.from({ length: 6 }, () => callback(id)))).toEqual(Array(6).fill(200));
    });
    expect((await reconcile(all)).filter((row) => row.payments.length === 2)).toHaveLength(60);
  }, 90_000);

  it('callback, «Төлбөр шалгах», cron, админы шалгалт зэрэг: 60 удаа', async () => {
    const all: Made[] = [];
    await times(60, 5, async () => {
      const one = await person(), orders = [await order(one), await order(one)], id = await qr(one, orders);
      all.push(...orders);
      bank.pay(id);
      await Promise.all([callback(id), verify(one, id), combined.applyCombinedPayment(id, 40_000, `pay-${id}`, 'system:qpay-cron'), send(who.ADMIN, 'POST', `/admin/orders/${orders[0]!.id}/qpay/check`), callback(id), verify(one, id)]);
    });
    await reconcile(all);
    expect(await prisma.order.count({ where: { id: { in: all.map((row) => row.id) }, status: 'CONFIRMED', dueAmount: 0 } })).toBe(120);
  }, 90_000);

  it('хоёр төхөөрөмжөөс зэрэг QR гаргах: 60 удаа, нээлттэй нь нэг л үлдэнэ', async () => {
    await times(60, 5, async () => {
      const one = await person(), orders = [await order(one), await order(one), await order(one)];
      const made = await Promise.all([issue(one, orders), issue(one, orders.toReversed()), issue(one, orders.slice(0, 2))]);
      expect(made.some((row) => row.status === 201)).toBe(true);
      const live = await openFor(orders), ids = live.flatMap((row) => row.id);
      // Нэг захиалга хоёр нээлттэй QR-т байхгүй.
      const shares = await prisma.qpayInvoiceShare.findMany({ where: { invoiceId: { in: ids } } });
      expect(new Set(shares.map((row) => row.orderId)).size).toBe(shares.length);
      expect(ids.length).toBe(1);
      expect([...bank.invoices].filter(([id, row]) => row.status === 'OPEN' && made.some((reply) => reply.data?.invoiceId === id)).map(([id]) => id)).toEqual(ids);
    });
  }, 90_000);

  it('ганц QR ба нийтийн QR зэрэг: 60 удаа, захиалга бүр нэг л нээлттэй QR-т', async () => {
    await times(60, 5, async () => {
      const one = await person(), [a, b] = [await order(one), await order(one)];
      await Promise.all([issue(one, [a, b]), single(a), single(b)]);
      const live = await openFor([a, b]), shares = await prisma.qpayInvoiceShare.findMany({ where: { invoiceId: { in: live.map((row) => row.id) } } });
      for (const made of [a, b]) expect(live.filter((row) => row.orderId === made.id || shares.some((share) => share.invoiceId === row.id && share.orderId === made.id)).length).toBeLessThanOrEqual(1);
      expect(live.length).toBeGreaterThan(0);
      // Аль нэг нь нь төлөгдөхөд мөнгө давхардахгүй.
      for (const row of live) { tap(row.id); await callback(row.id); }
      await reconcile([a, b]);
    });
  }, 90_000);

  it.each(actions4())('нийтийн QR төлөгдөх яг тэр үед %s: 60 удаа, мөнгө алдагдахгүй, давхардахгүй', async (_, kind, act) => {
    const moments = ['beforeCheck', 'beforeCancel', 'afterCancel'] as const, due = new Map<string, { at: string; pay: () => void }>();
    for (const at of moments) bank.hooks[at] = (id) => { const plan = due.get(id); if (plan?.at === at) { due.delete(id); plan.pay(); } };
    const all: Made[] = [], seen = { paid: 0, closed: 0 };
    await times(60, 5, async (i) => {
      const one = await person(), changed = await order(one, kind), other = await order(one), id = await qr(one, [changed, other]);
      all.push(changed, other);
      if (kind === 'cargo') { await prisma.orderItem.update({ where: { id: changed.itemId }, data: { fulfilment: 'PICKUP' } }); await prisma.order.update({ where: { id: changed.id }, data: { fulfilment: 'PICKUP' } }); }
      const notices: Promise<unknown>[] = [], pay = () => { if (tap(id)) notices.push(callback(id), verify(one, id)); };
      // Гурван тогтмол агшин, дөрөв дэх нь үйлдэлтэй яг зэрэг.
      if (i % 4 < 3) due.set(id, { at: moments[i % 4]!, pay });
      const acting = act(changed);
      if (i % 4 === 3) pay();
      const done = await acting;
      await Promise.all(notices);
      if (bank.invoices.get(id)!.paidAmount > 0) {
        seen.paid += 1;
        await callback(id);
        expect((await other.row()).status, 'нөгөө захиалгын мөнгө нь орсон').toBe('CONFIRMED');
      } else {
        seen.closed += 1;
        expect(done.status, done.message).toBeLessThan(300);
        expect(bank.status(id)).toBe('CANCELLED');
      }
    });
    // Сагсандаа өөрчилсөн: төлөгдөөгүй захиалга бүрийн бараа шинэ тоогоор сагсанд, төлөгдсөнийх нь захиалгадаа.
    if (_ === 'сагсандаа тоог нь солих') {
      const kept = await prisma.cartLine.findMany({ where: { fromOrderId: { in: all.map((row) => row.id) } } });
      expect(kept.map((line) => line.qty)).toEqual(Array(seen.closed).fill(2));
    }
    expect(seen.paid).toBeGreaterThan(20);
    expect(seen.closed).toBeGreaterThan(5);
    await reconcile(all);
  }, 90_000);
});

function actions4(): [string, Kind, (made: Made) => Promise<{ status: number; message: string }>][] {
  return [
    ['солих, засах', 'cart', async (made) => {
      const { edit } = (await send(who.ADMIN, 'GET', `/admin/orders/${made.id}`)).data, body = { version: edit.version, lines: [{ itemId: made.itemId, productId: made.roundId, qty: 2 }] };
      const seen = await send(who.ADMIN, 'POST', `/admin/orders/${made.id}/edit/preview`, body);
      return seen.status === 200 ? send(who.ADMIN, 'POST', `/admin/orders/${made.id}/edit`, { ...body, expected: { total: seen.data.after.total, dueAmount: seen.data.after.dueAmount } }) : seen;
    }],
    ['цуцлах', 'cart', (made) => send(made.buyer, 'DELETE', `/me/cart/${made.code}`)],
    ['сагсандаа тоог нь солих', 'cart', (made) => send(made.buyer, 'PATCH', `/me/cart/${made.code}`, { itemId: made.itemId, qty: 2 })],
    ['касс дээр төлөх', 'cargo', (made) => send(who.STAFF, 'POST', '/admin/handover/pay', { items: [{ itemId: made.itemId, qty: 1, expectedHandedQty: 0 }], method: 'CARD', dues: [{ orderId: made.id, amount: 3_000 }] })],
    ['гараар бүртгэх', 'cart', (made) => send(who.ADMIN, 'POST', `/admin/orders/${made.id}/payments`, { method: 'CASH', amount: 20_000, due: 20_000 })],
  ];
}
