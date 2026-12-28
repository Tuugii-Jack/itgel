import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { startFakeQpay, type FakeAccount } from './helpers/fakeQpay.js';

/** №16 — цуцлагдсан, устгасан захиалгад орсон мөнгө анхааруулгагүй өнгөрөхгүй, үлдэгдэл хөдлөхгүй. */
let bank: Awaited<ReturnType<typeof startFakeQpay>>;
let app: { url: string; close: () => Promise<void> };
let prisma: typeof import('../src/prisma.js').prisma;
let seed: typeof import('./helpers/seedAdmin.js');
let payments: typeof import('../src/services/payments.js');
let admin: Awaited<ReturnType<typeof seed.seedAdmin>>;
let owner: typeof admin;

beforeAll(async () => {
  bank = await startFakeQpay();
  bank.stubEnv();
  ({ prisma } = await import('../src/prisma.js'));
  payments = await import('../src/services/payments.js');
  seed = await import('./helpers/seedAdmin.js');
  const { startApp } = await import('./helpers/httpApp.js');
  app = await startApp();
  [admin, owner] = await Promise.all([seed.seedAdmin('ADMIN'), seed.seedAdmin('OWNER')]);
});
afterAll(async () => {
  await app?.close();
  await bank?.close();
  vi.unstubAllEnvs();
});
afterEach(() => bank.reset());

type Kind = 'ready' | 'preorder' | 'leasing';

/** Үлдэгдэл 5; захиалга цуцлагдахаас өмнө 1 ширхэг нөөцөлсөн байсан. */
async function seedOrder(kind: Kind, state: 'active' | 'cancelled' | 'deleted', lines = 1) {
  const catalog = await seed.seedCatalog();
  const leasing = kind === 'leasing';
  const active = state === 'active';
  const operator = leasing ? await seed.seedAdmin('LEASING') : null;
  await prisma.productRound.update({
    where: { id: catalog.round.id },
    data: {
      closeAt: kind === 'preorder' ? new Date(Date.now() + 86_400_000) : null,
      stock: 5, reserved: active ? lines : 0, available: active ? 5 - lines : 5,
    },
  });
  const account: FakeAccount = leasing ? 'leasing' : 'shop';
  const amount = 20_000 * lines + (leasing ? 2_000 : 0);
  const now = new Date();
  const order = await prisma.order.create({
    data: {
      code: `LP-${catalog.t.toUpperCase()}`,
      customerId: catalog.customer.id,
      status: active ? 'NEW' : 'CANCELLED',
      cancelledAt: active ? null : now,
      deletedAt: state === 'deleted' ? now : null,
      subtotal: 20_000 * lines,
      leasingFee: leasing ? 2_000 : 0,
      dueAmount: amount,
      isLeasing: leasing,
      payeeKind: leasing ? 'LEASING' : 'SHOP',
      leasingOperatorAdminId: operator?.admin.id ?? null,
      items: {
        create: Array.from({ length: lines }, () => ({
          roundId: catalog.round.id, productId: catalog.product.id, nameSnapshot: catalog.product.name,
          qty: 1, unitPrice: 20_000, costPriceSnapshot: 10_000,
          stockHold: kind === 'preorder' ? 'NONE' : active ? 'RESERVED' : 'RELEASED',
        })),
      },
    },
    include: { items: { orderBy: { id: 'asc' } } },
  });
  if (!active) {
    await prisma.auditLog.create({
      data: {
        actor: 'system', action: 'STATUS_CHANGE', entity: 'Order', entityId: order.id,
        before: { status: 'NEW' }, after: { status: 'CANCELLED', reason: 'тест' },
      },
    });
  }
  const invoiceId = bank.add(account, amount);
  await prisma.qpayInvoice.create({ data: { id: invoiceId, orderId: order.id, account, amount } });
  await prisma.order.update({ where: { id: order.id }, data: { qpayInvoiceId: invoiceId } });
  return { ...catalog, order, invoiceId, amount, account, operator };
}
type Seeded = Awaited<ReturnType<typeof seedOrder>>;

const load = (id: string) => prisma.order.findUniqueOrThrow({
  where: { id }, include: { items: { orderBy: { id: 'asc' } }, payments: { orderBy: { createdAt: 'asc' } }, moneyExceptions: true },
});
const stockOf = async (row: Seeded) => {
  const { stock, reserved, available } = await prisma.productRound.findUniqueOrThrow({ where: { id: row.round.id } });
  return { stock, reserved, available };
};
async function api(path: string, method = 'GET', headers: Record<string, string> = {}, body?: unknown) {
  const res = await fetch(app.url + '/api' + path, {
    method, headers: { 'Content-Type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json: { data?: any; meta?: any; error?: { message: string } } = {};
  try { json = JSON.parse(text); } catch { /* callback энгийн текст буцаана */ }
  return { status: res.status, text, json };
}
const callback = (row: Pick<Seeded, 'invoiceId' | 'account'>) =>
  api(`/orders/${row.account === 'leasing' ? 'leasing-qpay' : 'qpay'}/callback`, 'POST', {}, { invoice_id: row.invoiceId });
async function late(kind: Kind = 'ready', state: 'cancelled' | 'deleted' = 'deleted') {
  const row = await seedOrder(kind, state);
  bank.pay(row.invoiceId);
  expect((await callback(row)).status).toBe(200);
  const alert = await prisma.moneyException.findFirst({ where: { orderId: row.order.id } });
  return { ...row, alertId: alert?.id ?? 'байхгүй' };
}
const resolve = (id: string, body: unknown, headers = admin.headers) => api(`/admin/payment-alerts/${id}/resolve`, 'POST', headers, body);

describe('цуцлагдсан, устгасан захиалгад мөнгө орох', () => {
  it.each([
    ['ready', 'cancelled'], ['ready', 'deleted'], ['preorder', 'cancelled'],
    ['preorder', 'deleted'], ['leasing', 'cancelled'], ['leasing', 'deleted'],
  ] as const)('%s / %s: бүртгэнэ, анхааруулга үүснэ, үлдэгдэл ба төлөв хэвээр', async (kind, state) => {
    const row = await seedOrder(kind, state);
    const before = await stockOf(row);
    bank.pay(row.invoiceId);
    expect(await callback(row)).toMatchObject({ status: 200, text: 'SUCCESS' });
    const after = await load(row.order.id);
    expect(after.payments).toHaveLength(1);
    expect(after.payments[0]).toMatchObject({ kind: 'PAYMENT', amount: row.amount, qpayInvoiceId: row.invoiceId });
    expect(after.moneyExceptions).toHaveLength(1);
    expect(after.moneyExceptions[0]).toMatchObject({
      kind: 'LATE_AFTER_CANCEL', status: 'OPEN', amount: row.amount, qpayInvoiceId: row.invoiceId,
    });
    expect(after.status).toBe('CANCELLED');
    expect(Boolean(after.deletedAt)).toBe(state === 'deleted');
    expect(await stockOf(row)).toEqual(before);
    expect(after.items[0]).toMatchObject({ stockHold: row.order.items[0]!.stockHold, stockShortfall: false });
  });

  it('үлдэгдэл огт байхгүй байсан ч ижил — дүн нь орсон мөнгөөр, нэг анхааруулга', async () => {
    const row = await seedOrder('ready', 'cancelled');
    await prisma.productRound.update({ where: { id: row.round.id }, data: { stock: 0, available: 0 } });
    bank.pay(row.invoiceId);
    await callback(row);
    const after = await load(row.order.id);
    expect(after.moneyExceptions.map((e) => [e.kind, e.amount])).toEqual([['LATE_AFTER_CANCEL', row.amount]]);
    expect(after.items[0]!.stockShortfall).toBe(false);
  });

  it('давтан болон зэрэг ирсэн callback нэг төлбөр, нэг анхааруулга үүсгэнэ', async () => {
    const row = await seedOrder('ready', 'cancelled');
    bank.pay(row.invoiceId);
    await Promise.all([callback(row), callback(row), callback(row)]);
    await callback(row);
    const after = await load(row.order.id);
    expect([after.payments.length, after.moneyExceptions.length]).toEqual([1, 1]);
  });

  it('QPay-гээс өөр замаар бүртгэсэн ч анхааруулга үүснэ', async () => {
    const row = await seedOrder('ready', 'cancelled');
    const before = await stockOf(row);
    await payments.recordPayment({ orderId: row.order.id, kind: 'PAYMENT', amount: 5_000, method: 'CASH', actor: 'test' });
    expect((await load(row.order.id)).moneyExceptions).toMatchObject([{ kind: 'LATE_AFTER_CANCEL', amount: 5_000 }]);
    expect(await stockOf(row)).toEqual(before);
  });

  it('нэхэмжлэлийн бүртгэлгүй хуучин, устгасан захиалгад ч callback төлбөрийг бүртгэнэ', async () => {
    const row = await seedOrder('preorder', 'deleted');
    await prisma.qpayInvoice.delete({ where: { id: row.invoiceId } });
    bank.pay(row.invoiceId);
    expect((await callback(row)).text).toBe('SUCCESS');
    const after = await load(row.order.id);
    expect([after.payments.length, after.moneyExceptions.length]).toEqual([1, 1]);
  });

  it('callback огт ирээгүй бол cron нэхэмжлэлийг хаах үедээ олж бүртгэнэ', async () => {
    const row = await seedOrder('ready', 'deleted');
    bank.pay(row.invoiceId);
    expect((await api('/cron/unpaid-cancel', 'POST', { Authorization: 'Bearer isolated-test-cron' })).status).toBe(200);
    const after = await load(row.order.id);
    expect(after.payments).toHaveLength(1);
    expect(after.moneyExceptions).toMatchObject([{ kind: 'LATE_AFTER_CANCEL', amount: row.amount }]);
  });

  it('идэвхтэй захиалгад анхааруулга үүсэхгүй, үлдэгдэл урьдын адил хасагдана', async () => {
    const row = await seedOrder('ready', 'active');
    bank.pay(row.invoiceId);
    await callback(row);
    const after = await load(row.order.id);
    expect(after.moneyExceptions).toHaveLength(0);
    expect(after.items[0]!.stockHold).toBe('CONSUMED');
    expect(await stockOf(row)).toEqual({ stock: 4, reserved: 0, available: 4 });
  });
});

describe('идэвхтэй захиалгын цуцлагдсан мөр', () => {
  it('төлбөр ороход зөвхөн идэвхтэй мөр үлдэгдлээс хасагдана', async () => {
    const row = await seedOrder('ready', 'active', 2);
    const cancelled = row.order.items[0]!.id;
    const res = await api(`/admin/orders/${row.order.id}/payments/items/${cancelled}/cancel`, 'POST', admin.headers, { refund: false });
    expect(res.status).toBe(200);
    expect(await stockOf(row)).toEqual({ stock: 5, reserved: 1, available: 4 });
    await payments.recordPayment({ orderId: row.order.id, kind: 'PAYMENT', amount: 20_000, actor: 'test' });
    expect(await stockOf(row)).toEqual({ stock: 4, reserved: 0, available: 4 });
    const after = await load(row.order.id);
    expect(after.items.map((item) => item.stockHold).sort()).toEqual(['CONSUMED', 'RELEASED']);
    expect(after.moneyExceptions).toHaveLength(0);
  });
});

describe('Шалгах төлбөр', () => {
  it('ADMIN, OWNER монгол нэр, код, дүн, огноотой жагсаалт харна', async () => {
    const row = await late('ready', 'deleted');
    for (const who of [admin, owner]) {
      const res = await api('/admin/payment-alerts?pageSize=100', 'GET', who.headers);
      expect(res.status).toBe(200);
      const found = res.json.data.find((item: any) => item.id === row.alertId);
      expect(found).toMatchObject({
        label: 'Цуцлагдсан захиалгад орсон төлбөр',
        amount: row.amount,
        order: { id: row.order.id, code: row.order.code, deleted: true },
        actions: ['RESTORE', 'REFUND', 'CLOSE'],
      });
      expect(Number.isNaN(Date.parse(found.createdAt))).toBe(false);
      expect(JSON.stringify(found)).not.toContain('LATE_AFTER_CANCEL');
    }
  });

  it('нүүрний карт ADMIN, OWNER-т гарч, STAFF-д гарахгүй; мөр нь захиалга руу холбоостой', async () => {
    const row = await late('ready', 'cancelled');
    for (const who of [admin, owner]) {
      const cards = (await api('/admin/work/today', 'GET', who.headers)).json.data.cards;
      expect(cards.find((card: any) => card.key === 'money_exception')).toMatchObject({
        label: 'Шалгах төлбөр', href: '/workspace/shop/payment-alerts',
      });
    }
    const rows = (await api('/admin/work/today?card=money_exception', 'GET', admin.headers)).json.data;
    expect(rows.find((item: any) => item.id === row.alertId)).toMatchObject({
      title: expect.any(String), label: expect.stringMatching(/^Цуцлагдсан захиалгад орсон төлбөр, .+, \d+-р сарын \d+$/), href: `/workspace/shop?order=${row.order.id}`,
    });
    const staff = await seed.seedAdmin('STAFF');
    const staffCards = (await api('/admin/work/today', 'GET', staff.headers)).json.data.cards;
    expect(staffCards.some((card: any) => card.key === 'money_exception')).toBe(false);
  });

  it('STAFF, LEASING харахгүй, шийдэхгүй', async () => {
    const row = await late();
    for (const role of ['STAFF', 'LEASING'] as const) {
      const who = await seed.seedAdmin(role);
      expect((await api('/admin/payment-alerts', 'GET', who.headers)).status).toBe(403);
      expect((await resolve(row.alertId, { action: 'CLOSE', note: 'болно оо' }, who.headers)).status).toBe(403);
    }
    expect((await prisma.moneyException.findUniqueOrThrow({ where: { id: row.alertId } })).status).toBe('OPEN');
  });

  it('устгасан захиалгын дэлгэрэнгүй, дэвтэр админд нээгдэнэ', async () => {
    const row = await late('ready', 'deleted');
    expect((await api(`/admin/orders/${row.order.id}`, 'GET', admin.headers)).status).toBe(200);
    const ledger = await api(`/admin/orders/${row.order.id}/payments`, 'GET', admin.headers);
    expect(ledger.status).toBe(200);
    expect(ledger.json.data.payments).toHaveLength(1);
    expect(ledger.json.data.manualPayment.allowed).toBe(false);
  });
});

describe('Захиалгыг сэргээх', () => {
  it('устгасан захиалгыг өмнөх төлөвт нь буцааж, үлдэгдлийг нэг удаа хасна', async () => {
    const row = await late('ready', 'deleted');
    const res = await resolve(row.alertId, { action: 'RESTORE' });
    expect(res.status, res.text).toBe(200);
    const after = await load(row.order.id);
    // QPay-ээр бүрэн төлөгдсөн бэлэн бараа: сэргээмэгц баталгаажиж, авахад бэлэн болно.
    expect(after).toMatchObject({ status: 'ARRIVED', deletedAt: null, cancelledAt: null, dueAmount: 0 });
    expect(after.items[0]!.stockHold).toBe('CONSUMED');
    expect(await stockOf(row)).toEqual({ stock: 4, reserved: 0, available: 4 });
    expect(after.moneyExceptions[0]).toMatchObject({ status: 'RESOLVED', resolvedBy: `admin:${admin.admin.id}` });
    expect(after.moneyExceptions[0]!.resolvedAt).toBeInstanceOf(Date);
    const log = await prisma.auditLog.findFirstOrThrow({ where: { action: 'PAYMENT_ALERT_RESOLVED', entityId: row.alertId } });
    expect(log).toMatchObject({ actor: `admin:${admin.admin.id}`, after: { action: 'RESTORE', orderId: row.order.id } });
  });

  it('үлдэгдэл хүрэлцэхгүй бол 409, юу ч өөрчлөгдөхгүй', async () => {
    const row = await late('ready', 'deleted');
    await prisma.productRound.update({ where: { id: row.round.id }, data: { stock: 0, available: 0 } });
    expect((await resolve(row.alertId, { action: 'RESTORE' })).status).toBe(409);
    const after = await load(row.order.id);
    expect(after.status).toBe('CANCELLED');
    expect(after.deletedAt).toBeInstanceOf(Date);
    expect(after.moneyExceptions[0]!.status).toBe('OPEN');
  });

  it('шимтгэл нь бүрэн орсон лизингийн захиалга сэргээд баталгаажна', async () => {
    const row = await late('leasing', 'cancelled');
    expect((await resolve(row.alertId, { action: 'RESTORE' }, owner.headers)).status).toBe(200);
    // Бэлэн бараатай тул баталгаажмагц "ирсэн" болно.
    expect((await load(row.order.id)).status).toBe('ARRIVED');
  });

  it('бүх мөр нь цуцлагдсан захиалгыг сэргээх боломжгүй — 409', async () => {
    const row = await late('ready', 'cancelled');
    await prisma.orderItem.updateMany({ where: { orderId: row.order.id }, data: { cancelledAt: new Date() } });
    expect((await resolve(row.alertId, { action: 'RESTORE' })).status).toBe(409);
    expect((await load(row.order.id)).status).toBe('CANCELLED');
  });
});

describe('Мөнгө буцаасан', () => {
  it('дэвтэрт буцаалт бичнэ, QPay руу хүсэлт явуулахгүй, захиалга цуцлагдсан хэвээр', async () => {
    const row = await late('ready', 'deleted');
    const calls = bank.calls.length;
    const res = await resolve(row.alertId, { action: 'REFUND', note: 'Хаан банкаар буцаасан' });
    expect(res.status, res.text).toBe(200);
    const after = await load(row.order.id);
    expect(after.payments.map((p) => [p.kind, p.amount, p.payeeKind])).toEqual([
      ['PAYMENT', row.amount, 'SHOP'], ['REFUND', row.amount, 'SHOP'],
    ]);
    expect(after).toMatchObject({ status: 'CANCELLED', refundedAmount: row.amount });
    expect(after.moneyExceptions[0]!.status).toBe('RESOLVED');
    expect(bank.calls.length).toBe(calls);
    expect((await resolve(row.alertId, { action: 'REFUND' })).status).toBe(409);
    expect((await load(row.order.id)).payments).toHaveLength(2);
  });

  it('буцаалт нь өмнө бүртгэгдсэн бол давхар бүртгэхгүй', async () => {
    const row = await late('ready', 'cancelled');
    // Захиалгын хуудас одоо үүнийг зогсоодог; энэ дүрмээс өмнөх бичлэг ингэж үлдсэн байж болно.
    await payments.recordPayment({ orderId: row.order.id, kind: 'REFUND', amount: row.amount, payeeKind: 'SHOP', actor: 'admin:old' });
    const res = await resolve(row.alertId, { action: 'REFUND' });
    expect(res.status).toBe(409);
    expect(res.json.error?.message).toContain('Хаах');
    expect((await load(row.order.id)).payments).toHaveLength(2);
  });

  /** 50,000 дансаар төлсөн захиалга цуцлагдсан, дараа нь 20,000 QPay-ээр хоцорч орсон. */
  async function bankPlusLateQpay() {
    const row = await seedOrder('preorder', 'cancelled');
    await prisma.payment.create({
      data: { orderId: row.order.id, kind: 'PAYMENT', amount: 50_000, method: 'BANK_TRANSFER', payeeKind: 'SHOP', actor: 'test' },
    });
    bank.pay(row.invoiceId);
    expect((await callback(row)).status).toBe(200);
    const after = await load(row.order.id);
    expect(after.paidAmount).toBe(70_000);
    return { ...row, alertId: after.moneyExceptions[0]!.id, paymentId: `pay-${row.invoiceId}` };
  }
  const refundsOf = async (row: Seeded) => {
    const after = await load(row.order.id);
    return { total: after.refundedAmount, rows: after.payments.filter((p) => p.kind === 'REFUND') };
  };
  const qpayRefund = (row: Seeded & { paymentId: string }) =>
    api(`/admin/orders/${row.order.id}/qpay/payments/${row.paymentId}/refund`, 'POST', admin.headers);

  it('QPay-ээр буцаасны дараа анхааруулгаас дахин буцаалт бүртгэхгүй — өөр төлбөр байсан ч', async () => {
    const row = await bankPlusLateQpay();
    const done = await qpayRefund(row);
    expect(done.json.data, done.text).toMatchObject({ recorded: true, ledgerError: null });
    const again = await resolve(row.alertId, { action: 'REFUND' });
    expect(again.status).toBe(409);
    expect(again.json.error?.message).toContain('Хаах');
    expect((await refundsOf(row)).total).toBe(20_000);
    expect((await load(row.order.id)).moneyExceptions[0]!.status).toBe('OPEN');
    expect((await resolve(row.alertId, { action: 'CLOSE', note: 'QPay-ээр буцаасан' })).status).toBe(200);
  });

  it('урвуу: анхааруулгаас бүртгэсний дараа QPay-ээр дахин мөнгө буцаахгүй', async () => {
    const row = await bankPlusLateQpay();
    expect((await resolve(row.alertId, { action: 'REFUND' })).status).toBe(200);
    const refunds = await refundsOf(row);
    expect(refunds.rows).toMatchObject([{ amount: 20_000, qpayInvoiceId: row.invoiceId }]);
    const again = await qpayRefund(row);
    expect(again.status).toBe(409);
    // Жинхэнэ мөнгө хөдөлгөх хүсэлт QPay руу огт явахгүй.
    expect(bank.calls.some((call) => call.op === 'refund' && call.invoiceId === row.invoiceId)).toBe(false);
    expect((await refundsOf(row)).total).toBe(20_000);
  });

  it('хоёр аргыг зэрэг дарахад дэвтэрт нэг л буцаалт бичигдэнэ', async () => {
    const { recordQpayRefund } = await import('../src/services/qpay.js');
    const row = await bankPlusLateQpay();
    await Promise.all([
      resolve(row.alertId, { action: 'REFUND' }),
      recordQpayRefund({ invoiceId: row.invoiceId, paymentId: row.paymentId, amount: 20_000, actor: 'test', note: 'QPay буцаалт' }),
    ]);
    expect((await refundsOf(row)).total).toBe(20_000);
  });

  it('хэсэгчлэн буцаасан нэхэмжлэлийг бүтнээр нь дахин буцаахгүй', async () => {
    const row = await bankPlusLateQpay();
    await payments.recordPayment({
      orderId: row.order.id, kind: 'REFUND', amount: 5_000, qpayInvoiceId: row.invoiceId, payeeKind: 'SHOP', actor: 'test',
    });
    expect((await resolve(row.alertId, { action: 'REFUND' })).status).toBe(409);
    expect((await qpayRefund(row)).status).toBe(409);
    expect((await refundsOf(row)).total).toBe(5_000);
  });

  it('лизингийн захиалгын буцаалтыг ADMIN бүртгэхгүй, OWNER бүртгэнэ (одоогийн дүрэм)', async () => {
    const row = await late('leasing', 'cancelled');
    const list = await api('/admin/payment-alerts?pageSize=100', 'GET', admin.headers);
    expect(list.json.data.find((item: any) => item.id === row.alertId).actions).toEqual(['RESTORE', 'CLOSE']);
    expect((await resolve(row.alertId, { action: 'REFUND' })).status).toBe(403);
    expect((await resolve(row.alertId, { action: 'REFUND' }, owner.headers)).status).toBe(200);
    expect((await load(row.order.id)).payments.at(-1)).toMatchObject({ kind: 'REFUND', payeeKind: 'LEASING', amount: row.amount });
  });
});

describe('захиалгын хуудаснаас буцаалт бүртгэх', () => {
  const MESSAGE = /Эхлээд «Шалгах төлбөр» хуудсаар шийднэ үү/;
  /** 50,000 дансаар төлсөн, цуцлагдсан захиалгад 20,000 (лизинг 22,000) QPay-ээр хоцорч орсон. */
  async function withOtherPayment(kind: Kind = 'preorder') {
    const row = await seedOrder(kind, 'cancelled');
    await prisma.payment.create({
      data: {
        orderId: row.order.id, kind: 'PAYMENT', amount: 50_000, method: 'BANK_TRANSFER',
        payeeKind: kind === 'leasing' ? 'LEASING' : 'SHOP', actor: 'test',
      },
    });
    bank.pay(row.invoiceId);
    expect((await callback(row)).status).toBe(200);
    const after = await load(row.order.id);
    return { ...row, alertId: after.moneyExceptions[0]!.id };
  }
  const refund = (row: Seeded, amount: number, headers = admin.headers, portal: 'admin' | 'leasing' = 'admin') =>
    api(`/${portal}/orders/${row.order.id}/payments/refunds`, 'POST', headers, { amount });
  const refunded = async (row: Seeded) => (await load(row.order.id)).refundedAmount;

  it('нээлттэй анхааруулгатай бол 409 — өөр төлбөр байсан ч, хэдэн төгрөг байсан ч', async () => {
    const row = await withOtherPayment();
    for (const amount of [20_000, 50_000, 1]) {
      const res = await refund(row, amount);
      expect(res.status).toBe(409);
      expect(res.json.error?.message).toMatch(MESSAGE);
    }
    expect(await refunded(row)).toBe(0);
    // Анхааруулгаас нэг удаа бүртгэгдэнэ.
    expect((await resolve(row.alertId, { action: 'REFUND' })).status).toBe(200);
    expect(await refunded(row)).toBe(20_000);
  });

  it.each([
    ['REFUND', { action: 'REFUND' }, 20_000],
    ['CLOSE', { action: 'CLOSE', note: 'Шинэ захиалгад тооцсон' }, 0],
  ])('анхааруулга %s-аар шийдэгдсэний дараа хэвийн ажиллана', async (_name, body, already) => {
    const row = await withOtherPayment();
    expect((await resolve(row.alertId, body)).status).toBe(200);
    expect((await refund(row, 50_000)).status).toBe(201);
    expect(await refunded(row)).toBe(already + 50_000);
    // Цэвэр орлогын хязгаар урьдын адил.
    expect((await refund(row, 70_000)).status).toBe(409);
  });

  /** Захиалгыг түгжиж, хоёр хүсэлтийг түгжээн дээр зэрэгцүүлнэ — дараалал нь санамсаргүй хамаарахгүй. */
  async function whileLocked(row: Seeded, inside: (tx: any) => Promise<unknown>, requests: () => Promise<{ status: number }>[]) {
    let release!: () => void;
    const released = new Promise<void>((done) => { release = done; });
    const holding = prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${row.order.id} FOR UPDATE`;
      await released;
      await inside(tx);
    });
    await new Promise((done) => setTimeout(done, 50));
    const pending = requests();
    setTimeout(release, 250);
    const statuses = (await Promise.all(pending)).map((res) => res.status);
    await holding;
    return statuses;
  }

  it('анхааруулгыг шийдэхтэй зэрэг ирсэн буцаалт зогсоно — аль нь түрүүлсэн ч', async () => {
    for (const manualFirst of [true, false]) {
      const row = await withOtherPayment();
      const statuses = await whileLocked(row, async () => {}, () => {
        const calls = [() => refund(row, 20_000), () => resolve(row.alertId, { action: 'REFUND' })];
        const sent = (manualFirst ? calls : calls.reverse()).map((call) => call());
        return manualFirst ? sent : sent.reverse();
      });
      expect(statuses).toEqual([409, 200]);
      expect(await refunded(row)).toBe(20_000);
    }
  });

  it('буцаалт түгжээ хүлээж байх хооронд хоцорсон мөнгө орвол мөн зогсоно', async () => {
    const row = await seedOrder('preorder', 'cancelled');
    await payments.recordPayment({ orderId: row.order.id, kind: 'PAYMENT', amount: 50_000, payeeKind: 'SHOP', actor: 'test' });
    await prisma.moneyException.deleteMany({ where: { orderId: row.order.id } });
    const statuses = await whileLocked(
      row,
      (tx) => tx.moneyException.create({ data: { kind: 'LATE_AFTER_CANCEL', orderId: row.order.id, amount: 20_000, actor: 'test' } }),
      () => [refund(row, 20_000)],
    );
    expect(statuses).toEqual([409]);
    expect(await refunded(row)).toBe(0);
  });

  it('мөр цуцлахтай хамт буцаахыг мөн зогсооно; буцаалтгүй цуцлахыг зөвшөөрнө', async () => {
    const row = await withOtherPayment();
    const cancel = (body: object) =>
      api(`/admin/orders/${row.order.id}/payments/items/${row.order.items[0]!.id}/cancel`, 'POST', admin.headers, body);
    const blocked = await cancel({ refund: true });
    expect(blocked.status).toBe(409);
    expect(blocked.json.error?.message).toMatch(MESSAGE);
    expect((await load(row.order.id)).items[0]!.cancelledAt).toBeNull();
    expect((await cancel({ refund: false })).status).toBe(200);
    expect(await refunded(row)).toBe(0);
  });

  it('лизинг: LEASING, OWNER хоёулаа зогсоно; шийдэгдсэний дараа бүртгэнэ', async () => {
    const row = await withOtherPayment('leasing');
    const operator = row.operator!.headers;
    const blocked = await refund(row, 22_000, operator, 'leasing');
    expect(blocked.status).toBe(409);
    expect(blocked.json.error?.message).toMatch(MESSAGE);
    // Лизингийн админ тэр хуудсыг нээж чадахгүй тул хэн шийдэхийг хэлнэ.
    expect(blocked.json.error?.message).toMatch(/үндсэн админ/);
    expect((await refund(row, 22_000, owner.headers)).status).toBe(409);
    expect((await resolve(row.alertId, { action: 'REFUND' }, owner.headers)).status).toBe(200);
    expect((await refund(row, 50_000, operator, 'leasing')).status).toBe(201);
    expect(await refunded(row)).toBe(72_000);
  });

  it('анхааруулгагүй захиалга, өөр төрлийн анхааруулга саад болохгүй', async () => {
    const row = await seedOrder('preorder', 'cancelled');
    await prisma.payment.create({ data: { orderId: row.order.id, kind: 'PAYMENT', amount: 50_000, payeeKind: 'SHOP', actor: 'test' } });
    await prisma.moneyException.create({ data: { kind: 'STOCK_SHORTFALL', orderId: row.order.id, amount: 1, actor: 'test' } });
    const { recalcOrderTotals } = await import('../src/services/money.js');
    await prisma.$transaction((tx) => recalcOrderTotals(tx, row.order.id));
    expect((await refund(row, 50_000)).status).toBe(201);
  });
});

describe('Хаах', () => {
  it('тайлбар заавал; тайлбар, хэн хаасан нь audit-д үлдэнэ', async () => {
    const row = await late();
    for (const body of [{ action: 'CLOSE' }, { action: 'CLOSE', note: '  ' }]) {
      expect((await resolve(row.alertId, body)).status).toBe(400);
    }
    expect((await resolve(row.alertId, { action: 'CLOSE', note: 'Шинэ захиалгад тооцсон' })).status).toBe(200);
    const log = await prisma.auditLog.findFirstOrThrow({ where: { action: 'PAYMENT_ALERT_RESOLVED', entityId: row.alertId } });
    expect(log.after).toMatchObject({ action: 'CLOSE', note: 'Шинэ захиалгад тооцсон', orderCode: row.order.code });
    const after = await load(row.order.id);
    expect(after.payments).toHaveLength(1);
    expect(after.moneyExceptions[0]!.status).toBe('RESOLVED');
    // Шийдсэний дараа callback давтагдсан ч дахин нээгдэхгүй.
    await callback(row);
    expect((await load(row.order.id)).moneyExceptions).toHaveLength(1);
  });

  it('зэрэг дарсан хоёр админы нэг нь л шийднэ', async () => {
    const row = await late();
    const results = await Promise.all([
      resolve(row.alertId, { action: 'REFUND' }), resolve(row.alertId, { action: 'REFUND' }, owner.headers),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await load(row.order.id)).payments).toHaveLength(2);
  });

  it('хариуцагчгүй тооцооны анхааруулгыг эндээс хаахгүй (хариуцагч сонгоход өөрөө хаагдана)', async () => {
    const row = await seedOrder('leasing', 'active');
    const alert = await prisma.moneyException.create({
      data: { kind: 'SETTLEMENT_OWNER_MISSING', orderId: row.order.id, amount: 1, actor: 'test' },
    });
    expect((await resolve(alert.id, { action: 'CLOSE', note: 'хаая даа' })).status).toBe(409);
    await prisma.moneyException.delete({ where: { id: alert.id } });
  });
});
