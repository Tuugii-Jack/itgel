import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startFakeQpay, type FakeAccount } from './helpers/fakeQpay.js';

/** Хариуны ард явдаг ажлуудыг цагаар таахгүй, дуустал нь хүлээнэ. */
const background = vi.hoisted(() => [] as Promise<unknown>[]);
vi.mock('@vercel/functions', () => ({ waitUntil: (task: Promise<unknown>) => { background.push(task); } }));

/** QPay-ээр бүрэн төлсөн захиалга өөрөө баталгаажна. Төлбөр, үлдэгдэл, и-мэйл бүр нэг л удаа. */
const mail = vi.hoisted(() => ({ sent: [] as string[] }));
const confirm = vi.hoisted(() => ({ broken: false }));
vi.mock('../src/services/mail.js', async (load) => ({
  ...(await load<typeof import('../src/services/mail.js')>()),
  sendMail: async ({ to }: { to: string }) => { mail.sent.push(to); return { ok: true }; },
}));
vi.mock('../src/modules/orders/lifecycle.js', async (load) => {
  const real = await load<typeof import('../src/modules/orders/lifecycle.js')>();
  return {
    ...real,
    changeOrderStatus: (...args: Parameters<typeof real.changeOrderStatus>) =>
      confirm.broken && args[1] === 'CONFIRMED' ? Promise.reject(new Error('сан түр унасан')) : real.changeOrderStatus(...args),
  };
});

let bank: Awaited<ReturnType<typeof startFakeQpay>>;
let app: { url: string; close: () => Promise<void> };
let prisma: typeof import('../src/prisma.js').prisma;
let cron: typeof import('../src/cron/index.js');
let orders: typeof import('../src/services/orders.js');
let qpay: typeof import('../src/services/qpay.js');
let settings: typeof import('../src/services/settings.js');
let seed: typeof import('./helpers/seedAdmin.js');
let signCustomerToken: typeof import('../src/lib/jwt.js').signCustomerToken;
let admin: Awaited<ReturnType<typeof seed.seedAdmin>>;
let leasingAdmin: Awaited<ReturnType<typeof seed.seedAdmin>>;

beforeAll(async () => {
  bank = await startFakeQpay();
  bank.stubEnv();
  ({ prisma } = await import('../src/prisma.js'));
  cron = await import('../src/cron/index.js');
  orders = await import('../src/services/orders.js');
  qpay = await import('../src/services/qpay.js');
  settings = await import('../src/services/settings.js');
  seed = await import('./helpers/seedAdmin.js');
  ({ signCustomerToken } = await import('../src/lib/jwt.js'));
  app = await (await import('./helpers/httpApp.js')).startApp();
  admin = await seed.seedAdmin('ADMIN');
  leasingAdmin = await seed.seedAdmin('LEASING');
  await setSettings({ unpaidCancelHours: 12, autoCloseOnDeadline: true, leasingSettlementAdminId: leasingAdmin.admin.id });
});
afterAll(async () => {
  await setSettings({ leasingSettlementAdminId: null });
  await app?.close();
  await bank?.close();
  vi.unstubAllEnvs();
});
beforeEach(() => { mail.sent.length = 0; confirm.broken = false; });
afterEach(() => bank.reset());

async function setSettings(data: Record<string, unknown>) {
  await prisma.setting.upsert({ where: { id: 1 }, update: data, create: { id: 1, deliveryFees: {}, ...data } });
  settings.invalidateSettingsCache();
}
const settle = async () => { while (background.length) await Promise.all(background.splice(0)); };
const HOUR = 3_600_000;

type Line = { kind: 'order' | 'ready'; qty?: number };
type Options = { lines?: Line[]; leasing?: boolean; closed?: boolean; batch?: boolean; invoice?: number };
/** Барааны ширхэг 20,000₮. Бэлэн бараа бүр 10 ширхэгтэй, захиалсан нь нөөцлөгдсөн. */
async function seedOrder({ lines = [{ kind: 'order' }], leasing = false, closed = false, batch = false, invoice }: Options = {}) {
  const items = [];
  let base: Awaited<ReturnType<typeof seed.seedCatalog>> | undefined;
  let batchId: string | null = null;
  for (const { kind, qty = 1 } of lines) {
    const catalog = await seed.seedCatalog();
    base ??= catalog;
    if (batch && kind === 'order') batchId = (await prisma.batch.create({ data: { name: `Б-${catalog.t}`, stage: 'IN_TRANSIT' } })).id;
    await prisma.productRound.update({
      where: { id: catalog.round.id },
      data: kind === 'ready'
        ? { closeAt: null, stock: 10, reserved: qty, available: 10 - qty }
        : { closeAt: new Date(Date.now() + (closed ? -HOUR : 48 * HOUR)), status: closed ? 'CLOSED' : 'ACTIVE', batchId },
    });
    items.push({ roundId: catalog.round.id, productId: catalog.product.id, nameSnapshot: catalog.product.name, qty, unitPrice: 20_000, costPriceSnapshot: 10_000, stockHold: kind === 'ready' ? 'RESERVED' : 'NONE' });
  }
  const customer = await prisma.customer.update({ where: { id: base!.customer.id }, data: { email: `${base!.t}@itgel.test`, notifyPayment: true } });
  const subtotal = items.reduce((sum, item) => sum + item.qty * item.unitPrice, 0);
  const fee = leasing ? subtotal / 10 : 0;
  const account: FakeAccount = leasing ? 'leasing' : 'shop';
  const order = await prisma.order.create({
    data: {
      code: `AC-${base!.t.toUpperCase()}`, customerId: customer.id, status: 'NEW', subtotal, leasingFee: fee, dueAmount: subtotal + fee,
      isLeasing: leasing, payeeKind: leasing ? 'LEASING' : 'SHOP', leasingOperatorAdminId: leasing ? leasingAdmin.admin.id : null, items: { create: items },
    },
  });
  const id = await addInvoice(order.id, account, invoice ?? (leasing ? fee : subtotal));
  const token = signCustomerToken({ sub: customer.id, tv: customer.tokenVersion } as never);
  return { order, customer, account, invoice: id, roundIds: items.map((item) => item.roundId), batchId, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } };
}
type Seeded = Awaited<ReturnType<typeof seedOrder>>;
async function addInvoice(orderId: string, account: FakeAccount, amount: number) {
  const id = bank.add(account, amount);
  await prisma.qpayInvoice.create({ data: { id, orderId, account, purpose: 'ORDER', amount } });
  await prisma.order.update({ where: { id: orderId }, data: { qpayInvoiceId: id } });
  return id;
}

const load = (id: string) => prisma.order.findUniqueOrThrow({ where: { id }, include: { payments: { orderBy: { createdAt: 'asc' } }, items: true } });
const statusOf = async (id: string) => (await load(id)).status;
const confirmations = (orderId: string) => prisma.auditLog.count({ where: { entityId: orderId, action: 'STATUS_CHANGE', after: { path: ['status'], equals: 'CONFIRMED' } } });
async function api(path: string, method: string, headers: Record<string, string> = {}, body?: unknown) {
  const res = await fetch(app.url + '/api' + path, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, text, json: (text.startsWith('{') ? JSON.parse(text) : {}) as { data?: any; error?: { message: string; details?: any } } };
}
const callback = (seeded: Seeded, invoice = seeded.invoice) =>
  api(`/orders/${seeded.account === 'leasing' ? 'leasing-qpay' : 'qpay'}/callback?invoice_id=${invoice}`, 'GET');
const verify = (seeded: Seeded) => api(`/orders/${seeded.order.code}/qpay/verify`, 'POST', seeded.headers);
const check = (seeded: Seeded) => api(`/admin/orders/${seeded.order.id}/qpay/check`, 'POST', admin.headers);
const setStatus = (seeded: Seeded, status: string) => api(`/admin/orders/${seeded.order.id}/status`, 'PATCH', admin.headers, { status, reason: 'тест' });
const revert = (seeded: Seeded) => orders.revertOrderStatus(seeded.order.id, { actor: `admin:${admin.admin.id}` });
const byBank = (seeded: Seeded, amount: number) => api(`/admin/orders/${seeded.order.id}/payments`, 'POST', admin.headers, { kind: 'PAYMENT', method: 'BANK_TRANSFER', amount, reference: `REF-${seeded.order.code}-${amount}` });
const expectOnce = async (seeded: Seeded) => {
  await settle();
  expect(await confirmations(seeded.order.id)).toBe(1);
  expect(mail.sent.filter((to) => to === seeded.customer.email)).toHaveLength(1);
};

describe('бүрэн төлөгдмөгц', () => {
  it('callback, хэрэглэгч, админ зэрэг шалгахад нэг төлбөр, нэг баталгаажуулалт, нэг и-мэйл', async () => {
    const seeded = await seedOrder({ batch: true });
    bank.pay(seeded.invoice);
    const replies = await Promise.all([callback(seeded), verify(seeded), check(seeded), callback(seeded), verify(seeded), check(seeded)]);
    expect(replies.map((reply) => reply.status)).toEqual([200, 200, 200, 200, 200, 200]);
    const after = await load(seeded.order.id);
    expect(after).toMatchObject({ status: 'CONFIRMED', paidAmount: 20_000, dueAmount: 0, batchId: seeded.batchId });
    expect(after.payments).toHaveLength(1);
    await expectOnce(seeded);
    // Хэрэглэгчийн дэлгэц: дараагийн ачаалалд шинэ төлөв шууд бий.
    const shown = await api(`/orders/${seeded.order.code}`, 'GET', seeded.headers);
    expect(shown.json.data).toMatchObject({ status: 'CONFIRMED', statusLabel: 'Баталгаажсан' });
  });

  it('ажилтан яг тэр үед гараар баталгаажуулсан ч хоёулаа амжилттай', async () => {
    for (let round = 0; round < 8; round += 1) {
      const seeded = await seedOrder({ lines: [{ kind: round % 2 ? 'ready' : 'order' }] });
      bank.pay(seeded.invoice);
      const bulk = () => api('/admin/orders/bulk-status', 'POST', admin.headers, { ids: [seeded.order.id], status: 'CONFIRMED', force: true });
      const [first, manual, many] = await Promise.all([callback(seeded), api(`/admin/orders/${seeded.order.id}/status`, 'PATCH', admin.headers, { status: 'CONFIRMED', force: true }), bulk()]);
      expect([first.status, manual.status, many.json.data.failed]).toEqual([200, 200, []]);
      expect(await statusOf(seeded.order.id)).toBe(round % 2 ? 'ARRIVED' : 'CONFIRMED');
      await expectOnce(seeded);
    }
  });

  it('бэлэн бараа шууд авахад бэлэн, үлдэгдэл нэг удаа зарлагадана', async () => {
    const seeded = await seedOrder({ lines: [{ kind: 'ready', qty: 2 }] });
    bank.pay(seeded.invoice);
    await Promise.all([callback(seeded), verify(seeded), callback(seeded)]);
    const after = await load(seeded.order.id);
    expect(after.status).toBe('ARRIVED');
    expect(after.items[0]).toMatchObject({ arrivedQty: 2, stockHold: 'CONSUMED' });
    expect(await prisma.productRound.findUniqueOrThrow({ where: { id: seeded.roundIds[0]! } })).toMatchObject({ stock: 8, reserved: 0, available: 8 });
    await expectOnce(seeded);
  });

  it('холимог сагсанд зөвхөн бэлэн бараа нь ирсэн болно', async () => {
    const seeded = await seedOrder({ lines: [{ kind: 'order' }, { kind: 'ready' }] });
    bank.pay(seeded.invoice);
    await callback(seeded);
    const after = await load(seeded.order.id);
    expect(after.status).toBe('ARRIVED');
    const arrived = Object.fromEntries(after.items.map((item) => [item.roundId, item.arrivedQty]));
    expect(arrived).toEqual({ [seeded.roundIds[0]!]: 0, [seeded.roundIds[1]!]: 1 });
    await expectOnce(seeded);
  });

  it('хоёр хувааж төлбөл хоёр дахь дээр нь баталгаажна', async () => {
    const seeded = await seedOrder({ invoice: 8_000 });
    bank.pay(seeded.invoice);
    await callback(seeded);
    expect(await load(seeded.order.id)).toMatchObject({ status: 'NEW', paidAmount: 8_000 });
    const rest = await addInvoice(seeded.order.id, 'shop', 12_000);
    bank.pay(rest);
    await Promise.all([callback(seeded, rest), verify(seeded), callback(seeded)]);
    expect(await load(seeded.order.id)).toMatchObject({ status: 'CONFIRMED', paidAmount: 20_000 });
    await expectOnce(seeded);
  });

  it('дансаар дутуу төлснийг QPay-ээр гүйцээвэл баталгаажна', async () => {
    const seeded = await seedOrder({ invoice: 12_000 });
    expect((await byBank(seeded, 8_000)).status).toBe(201);
    bank.pay(seeded.invoice);
    await callback(seeded);
    expect(await statusOf(seeded.order.id)).toBe('CONFIRMED');
  });

  it.each([false, true])('4 зэрэг дуудлага 15 удаа давтахад нэг нь ч унахгүй (лизинг: %s)', async (leasing) => {
    for (let round = 0; round < 15; round += 1) {
      const seeded = await seedOrder({ leasing });
      const amount = leasing ? 2_000 : 20_000;
      await expect(Promise.all(Array.from({ length: 4 }, () => qpay.applyQpayPayment(seeded.order.id, seeded.invoice, amount, 'ref')))).resolves.toHaveLength(4);
      expect(await statusOf(seeded.order.id)).toBe('CONFIRMED');
      expect(await confirmations(seeded.order.id)).toBe(1);
      expect(await prisma.payment.count({ where: { orderId: seeded.order.id } })).toBe(1);
      expect(await prisma.itgelSettlement.count({ where: { sourceOrderId: seeded.order.id } })).toBe(leasing ? 1 : 0);
    }
  });
});

describe('баталгаажуулахгүй', () => {
  it('дансаар, бэлнээр бүрэн төлсөн захиалгыг ажилтан баталгаажуулна', async () => {
    const seeded = await seedOrder();
    await byBank(seeded, 20_000);
    const { recordPayment } = await import('../src/services/payments.js');
    const cash = await seedOrder();
    await recordPayment({ orderId: cash.order.id, kind: 'PAYMENT', amount: 20_000, method: 'CASH', actor: 'admin:x' });
    await callback(seeded);
    await cron.confirmPaidOrders();
    expect([await statusOf(seeded.order.id), await statusOf(cash.order.id)]).toEqual(['NEW', 'NEW']);
    expect((await setStatus(seeded, 'CONFIRMED')).status).toBe(200);
  });

  it('QPay-ийн дутууг дансаар гүйцээсэн бол ажилтан баталгаажуулна', async () => {
    const seeded = await seedOrder({ invoice: 8_000 });
    bank.pay(seeded.invoice);
    await callback(seeded);
    await byBank(seeded, 12_000);
    await callback(seeded);
    await cron.confirmPaidOrders();
    expect(await statusOf(seeded.order.id)).toBe('NEW');
  });

  it('буцаалтаас болж дутуу болсон захиалга NEW үлдэнэ', async () => {
    const seeded = await seedOrder({ invoice: 8_000 });
    bank.pay(seeded.invoice);
    await callback(seeded);
    const { recordManualRefund } = await import('../src/services/payments.js');
    await recordManualRefund({ orderId: seeded.order.id, amount: 3_000, actor: 'admin:x' });
    const rest = await addInvoice(seeded.order.id, 'shop', 12_000);
    bank.pay(rest);
    await callback(seeded, rest);
    await cron.confirmPaidOrders();
    expect(await load(seeded.order.id)).toMatchObject({ status: 'NEW', paidAmount: 20_000, refundedAmount: 3_000 });
  });

  it('«Шалгах төлбөр» нээлттэй бол хүлээнэ', async () => {
    const seeded = await seedOrder();
    const alert = await prisma.moneyException.create({ data: { kind: 'STOCK_SHORTFALL', orderId: seeded.order.id, amount: 1, actor: 'test' } });
    bank.pay(seeded.invoice);
    await callback(seeded);
    await cron.confirmPaidOrders();
    expect(await statusOf(seeded.order.id)).toBe('NEW');
    await prisma.moneyException.update({ where: { id: alert.id }, data: { status: 'RESOLVED' } });
    await callback(seeded);
    expect(await statusOf(seeded.order.id)).toBe('CONFIRMED');
  });

  it('төлсөн ч үлдэгдэл нь хүрээгүй бэлэн барааг «бэлэн» гэж хэлэхгүй', async () => {
    const seeded = await seedOrder({ lines: [{ kind: 'ready' }] });
    await prisma.orderItem.updateMany({ where: { orderId: seeded.order.id }, data: { stockHold: 'RELEASED' } });
    await prisma.productRound.update({ where: { id: seeded.roundIds[0]! }, data: { stock: 0, reserved: 0, available: 0 } });
    bank.pay(seeded.invoice);
    await callback(seeded);
    expect(await statusOf(seeded.order.id)).toBe('NEW');
    // Анхааруулгыг хаасан ч бараа нь алга хэвээр: хүн шийднэ.
    await prisma.moneyException.updateMany({ where: { orderId: seeded.order.id }, data: { status: 'RESOLVED' } });
    await cron.confirmPaidOrders();
    expect(await statusOf(seeded.order.id)).toBe('NEW');
  });

  it('цуцалсан, устгасан захиалгад хожуу орсон мөнгө «Шалгах төлбөр» болно; сэргээвэл баталгаажна', async () => {
    const seeded = await seedOrder();
    await prisma.order.update({ where: { id: seeded.order.id }, data: { status: 'CANCELLED', deletedAt: new Date() } });
    await prisma.auditLog.create({ data: { actor: 'system', action: 'STATUS_CHANGE', entity: 'Order', entityId: seeded.order.id, before: { status: 'NEW' }, after: { status: 'CANCELLED' } } });
    bank.pay(seeded.invoice);
    await callback(seeded);
    await cron.confirmPaidOrders();
    expect(await statusOf(seeded.order.id)).toBe('CANCELLED');
    const alert = await prisma.moneyException.findFirstOrThrow({ where: { orderId: seeded.order.id, status: 'OPEN' } });
    const { resolvePaymentAlert } = await import('../src/services/paymentAlerts.js');
    await resolvePaymentAlert({ id: alert.id, action: 'RESTORE', actor: 'admin:x', role: 'ADMIN' });
    expect(await load(seeded.order.id)).toMatchObject({ status: 'CONFIRMED', deletedAt: null });
    await expectOnce(seeded);
  });

  it.each([false, true])('ажилтан буцаасан бол хуучин төлбөрийн дахин шалгалт баталгаажуулахгүй, гараар болно (лизинг: %s)', async (leasing) => {
    const seeded = await seedOrder({ leasing });
    bank.pay(seeded.invoice);
    await callback(seeded);
    expect(await statusOf(seeded.order.id)).toBe('CONFIRMED');
    await revert(seeded);
    await Promise.all([callback(seeded), verify(seeded), ...(leasing ? [] : [check(seeded)])]);
    await cron.confirmPaidOrders();
    expect(await statusOf(seeded.order.id)).toBe('NEW');
    await orders.changeOrderStatus(seeded.order.id, 'CONFIRMED', { actor: 'admin:x', requirePayment: true });
    expect(await statusOf(seeded.order.id)).toBe('CONFIRMED');
  });

  it('буцаасны дараа мөнгийг нь буцааж, шинээр төлбөл дахин баталгаажна', async () => {
    const seeded = await seedOrder();
    bank.pay(seeded.invoice);
    await callback(seeded);
    await revert(seeded);
    const { recordManualRefund } = await import('../src/services/payments.js');
    await recordManualRefund({ orderId: seeded.order.id, amount: 20_000, actor: 'admin:x' });
    const again = await addInvoice(seeded.order.id, 'shop', 20_000);
    bank.pay(again);
    await callback(seeded, again);
    expect(await statusOf(seeded.order.id)).toBe('CONFIRMED');
  });
});

describe('баталгаажуулалт унавал', () => {
  it.each([false, true])('мөнгө хэвээр, хэрэглэгчид алдаа гарахгүй, cron нэг удаа гүйцээнэ (лизинг: %s)', async (leasing) => {
    const seeded = await seedOrder({ leasing });
    bank.pay(seeded.invoice);
    confirm.broken = true;
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect((await callback(seeded)).text).toBe('SUCCESS');
    const shown = await verify(seeded);
    expect(shown.status).toBe(200);
    expect(shown.json.data.paidAmount).toBe(leasing ? 2_000 : 20_000);
    expect(await load(seeded.order.id)).toMatchObject({ status: 'NEW', paidAmount: leasing ? 2_000 : 20_000 });
    vi.restoreAllMocks();

    confirm.broken = false;
    const run = await api('/cron/unpaid-cancel', 'POST', { Authorization: 'Bearer isolated-test-cron' });
    expect(run.status).toBe(200);
    expect(await statusOf(seeded.order.id)).toBe('CONFIRMED');
    expect(await prisma.itgelSettlement.count({ where: { sourceOrderId: seeded.order.id } })).toBe(leasing ? 1 : 0);
    await cron.confirmPaidOrders();
    await expectOnce(seeded);
    expect((await load(seeded.order.id)).payments).toHaveLength(1);
  });

  it('48 цагаас өмнө төлсөн NEW захиалгыг cron, дахин шалгалт хөндөхгүй, и-мэйл явуулахгүй', async () => {
    const seeded = await seedOrder();
    bank.pay(seeded.invoice);
    await prisma.payment.create({ data: { orderId: seeded.order.id, kind: 'PAYMENT', amount: 20_000, method: 'QPAY', qpayInvoiceId: seeded.invoice, payeeKind: 'SHOP', actor: 'system:qpay', createdAt: new Date(Date.now() - 49 * HOUR) } });
    await prisma.order.update({ where: { id: seeded.order.id }, data: { paidAmount: 20_000, dueAmount: 0 } });
    await cron.confirmPaidOrders();
    await verify(seeded);
    await settle();
    expect(await statusOf(seeded.order.id)).toBe('NEW');
    expect(mail.sent).not.toContain(seeded.customer.email);
    expect((await setStatus(seeded, 'CONFIRMED')).status).toBe(200);
  });
});

describe('тойрог хаагдсаны дараа илэрсэн төлбөр', () => {
  const withPeer = async (seeded: Seeded, status: 'IN_TRANSIT' | 'CONFIRMED' | 'ARRIVED') => {
    const peer = await seedOrder();
    await prisma.orderItem.updateMany({ where: { orderId: peer.order.id }, data: { roundId: seeded.roundIds[0]! } });
    await prisma.order.update({ where: { id: peer.order.id }, data: { status, paidAmount: 20_000, dueAmount: 0 } });
  };

  it.each([['IN_TRANSIT', 'IN_TRANSIT'], ['ARRIVED', 'IN_TRANSIT'], ['CONFIRMED', 'CONFIRMED']] as const)(
    'бусад төлсөн нь %s бол энэ нь %s болно',
    async (peer, expected) => {
      const seeded = await seedOrder({ closed: true });
      await withPeer(seeded, peer);
      bank.pay(seeded.invoice);
      await Promise.all([callback(seeded), callback(seeded)]);
      const after = await load(seeded.order.id);
      expect(after.status).toBe(expected);
      expect(after.items[0]!.arrivedQty).toBe(0);
      expect(Boolean(after.confirmedAt && (expected === 'CONFIRMED' || (after.inBatchAt && after.inTransitAt)))).toBe(true);
      await expectOnce(seeded);
    },
  );

  it('хугацаанаас нь өмнө гараар хаасан тойрогт ч замд гарна', async () => {
    const seeded = await seedOrder();
    await prisma.productRound.update({ where: { id: seeded.roundIds[0]! }, data: { status: 'CLOSED' } });
    bank.pay(seeded.invoice);
    await callback(seeded);
    expect(await statusOf(seeded.order.id)).toBe('IN_TRANSIT');
  });

  it('QPay унасан үед хойшилсон захиалгын төлбөрийг cron олоход замд гарна', async () => {
    const seeded = await seedOrder({ closed: true });
    bank.state.mode = 'down';
    await orders.finalizeRoundClose(seeded.roundIds[0]!, 'system');
    expect(await statusOf(seeded.order.id)).toBe('NEW');
    bank.state.mode = 'ok';
    bank.pay(seeded.invoice);
    await cron.cancelUnpaidOrders();
    expect(await statusOf(seeded.order.id)).toBe('IN_TRANSIT');
    await expectOnce(seeded);
  });
});

describe('цуцлах явцад', () => {
  it('төлбөр илэрвэл 409, захиалга баталгаажна; дараа нь ажилтан цуцалж чадна', async () => {
    const seeded = await seedOrder({ lines: [{ kind: 'ready' }] });
    bank.pay(seeded.invoice);
    const first = await setStatus(seeded, 'CANCELLED');
    expect(first.status).toBe(409);
    expect(first.json.error?.message).toMatch(/төлбөр орсон/i);
    expect(await statusOf(seeded.order.id)).toBe('ARRIVED');
    expect((await setStatus(seeded, 'CANCELLED')).status).toBe(200);
    expect(await statusOf(seeded.order.id)).toBe('CANCELLED');
    expect(await prisma.productRound.findUniqueOrThrow({ where: { id: seeded.roundIds[0]! } })).toMatchObject({ stock: 10, reserved: 0, available: 10 });
  });

  it('төлбөр нь өмнө бүртгэгдсэн NEW захиалгыг цуцлахад «баталгаажлаа» гэсэн и-мэйл явахгүй', async () => {
    const seeded = await seedOrder();
    bank.pay(seeded.invoice);
    confirm.broken = true;
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await callback(seeded);
    vi.restoreAllMocks();
    confirm.broken = false;
    expect((await setStatus(seeded, 'CANCELLED')).status).toBe(200);
    await settle();
    expect(await statusOf(seeded.order.id)).toBe('CANCELLED');
    expect(await confirmations(seeded.order.id)).toBe(0);
    expect(mail.sent).not.toContain(seeded.customer.email);
  });
});
