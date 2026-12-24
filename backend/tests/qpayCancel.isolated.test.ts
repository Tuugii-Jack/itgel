import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { startFakeQpay, type FakeAccount } from './helpers/fakeQpay.js';

/** №14, №15 — захиалга цуцлагдахад QPay-ийн нээлттэй QR үлдэхгүй, төлөгдсөн захиалга цуцлагдахгүй. */
let bank: Awaited<ReturnType<typeof startFakeQpay>>;
let app: { url: string; close: () => Promise<void> };
let prisma: typeof import('../src/prisma.js').prisma;
let cron: typeof import('../src/cron/index.js');
let lifecycle: typeof import('../src/modules/orders/lifecycle.js');
let settings: typeof import('../src/services/settings.js');
let seed: typeof import('./helpers/seedAdmin.js');
let signCustomerToken: typeof import('../src/lib/jwt.js').signCustomerToken;
let admin: Awaited<ReturnType<typeof seed.seedAdmin>>;
let priorHours: number;

const OLD = new Date('2020-01-01T00:00:00.000Z');

beforeAll(async () => {
  bank = await startFakeQpay();
  bank.stubEnv();
  ({ prisma } = await import('../src/prisma.js'));
  cron = await import('../src/cron/index.js');
  lifecycle = await import('../src/modules/orders/lifecycle.js');
  settings = await import('../src/services/settings.js');
  seed = await import('./helpers/seedAdmin.js');
  ({ signCustomerToken } = await import('../src/lib/jwt.js'));
  const { startApp } = await import('./helpers/httpApp.js');
  app = await startApp();
  admin = await seed.seedAdmin('ADMIN');
  priorHours = (await settings.getSettings()).unpaidCancelHours;
  await prisma.setting.update({ where: { id: 1 }, data: { unpaidCancelHours: 12 } });
  settings.invalidateSettingsCache();
});

afterAll(async () => {
  await prisma.setting.update({ where: { id: 1 }, data: { unpaidCancelHours: priorHours } });
  settings.invalidateSettingsCache();
  await app?.close();
  await bank?.close();
  vi.unstubAllEnvs();
});

afterEach(() => {
  bank.reset();
  vi.restoreAllMocks();
});

type SeedOptions = {
  leasing?: boolean;
  operatorId?: string;
  old?: boolean;
  lines?: number;
  closeAt?: Date | null;
  /** Захиалгад холбогдох нэхэмжлэлүүд. current — Order.qpayInvoiceId, cargo — Order.qpayCargoInvoiceId. */
  invoices?: ('current' | 'cargo' | 'previous')[];
};

async function seedOrder(opts: SeedOptions = {}) {
  const catalog = await seed.seedCatalog();
  const lines = opts.lines ?? 1;
  await prisma.productRound.update({
    where: { id: catalog.round.id },
    data: { closeAt: opts.closeAt ?? null, stock: 10, reserved: lines, available: 10 - lines },
  });
  const subtotal = 20_000 * lines;
  const account: FakeAccount = opts.leasing ? 'leasing' : 'shop';
  // Лизингийн админд шимтгэл нь төлөгдсөн захиалга л харагдана.
  const fee = opts.leasing ? 2_000 : 0;
  const order = await prisma.order.create({
    data: {
      code: `QC-${catalog.t.toUpperCase()}`,
      customerId: catalog.customer.id,
      status: opts.leasing ? 'CONFIRMED' : 'NEW',
      subtotal,
      leasingFee: fee,
      paidAmount: fee,
      dueAmount: subtotal,
      payments: opts.leasing
        ? { create: { kind: 'PAYMENT', amount: fee, method: 'QPAY', payeeKind: 'LEASING', actor: 'test' } }
        : undefined,
      isLeasing: Boolean(opts.leasing),
      payeeKind: opts.leasing ? 'LEASING' : 'SHOP',
      leasingOperatorAdminId: opts.operatorId ?? null,
      createdAt: opts.old ? OLD : new Date(),
      items: {
        create: Array.from({ length: lines }, () => ({
          roundId: catalog.round.id,
          productId: catalog.product.id,
          nameSnapshot: catalog.product.name,
          qty: 1,
          unitPrice: 20_000,
          costPriceSnapshot: 10_000,
          stockHold: 'HELD' as const,
        })),
      },
    },
    include: { items: true },
  });
  const ids: Record<'current' | 'cargo' | 'previous', string> = { current: '', cargo: '', previous: '' };
  for (const kind of opts.invoices ?? ['current']) {
    const owner: FakeAccount = kind === 'cargo' ? 'shop' : account;
    const amount = kind === 'cargo' ? 5_000 : order.dueAmount;
    const id = bank.add(owner, amount);
    ids[kind] = id;
    await prisma.qpayInvoice.create({
      data: { id, orderId: order.id, account: owner, purpose: kind === 'cargo' ? 'CARGO' : 'ORDER', amount },
    });
  }
  await prisma.order.update({
    where: { id: order.id },
    data: { qpayInvoiceId: ids.current || null, qpayCargoInvoiceId: ids.cargo || null },
  });
  return { ...catalog, order, ids };
}

const load = (id: string) => prisma.order.findUniqueOrThrow({
  where: { id }, include: { payments: { orderBy: { createdAt: 'asc' } }, qpayInvoices: true, items: true },
});
const invoiceRow = (id: string) => prisma.qpayInvoice.findUniqueOrThrow({ where: { id } });

async function api(path: string, method: string, headers: Record<string, string>, body?: unknown) {
  const res = await fetch(app.url + '/api' + path, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json()) as { data?: any; error?: { message: string; details?: any } } };
}
const cancelByAdmin = (orderId: string) =>
  api(`/admin/orders/${orderId}/status`, 'PATCH', admin.headers, { status: 'CANCELLED', reason: 'тест' });

/** 10 секундийн хязгаарыг тестэд богиносгоно, ямар хязгаар өгснийг тэмдэглэнэ. */
function shortTimeouts(ms = 150) {
  const original = AbortSignal.timeout.bind(AbortSignal);
  const asked: number[] = [];
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((value: number) => {
    asked.push(value);
    return original(Math.min(value, ms));
  });
  return asked;
}

describe('админ гараар цуцлах', () => {
  it('нээлттэй ердийн, карго, өмнөх нэхэмжлэлийг QPay дээр цуцална', async () => {
    const { order, ids } = await seedOrder({ invoices: ['previous', 'current', 'cargo'] });
    const res = await cancelByAdmin(order.id);
    expect(res.status).toBe(200);
    expect(Object.values(ids).map((id) => bank.status(id))).toEqual(['CANCELLED', 'CANCELLED', 'CANCELLED']);
    const after = await load(order.id);
    expect(after.status).toBe('CANCELLED');
    expect(after.qpayInvoices.every((row) => row.cancelledAt instanceof Date)).toBe(true);
    expect([after.qpayInvoiceId, after.qpayCargoInvoiceId]).toEqual([null, null]);
  });

  it('дараалал: шалгах → цуцлах → дахин шалгах', async () => {
    const { order, ids } = await seedOrder();
    await cancelByAdmin(order.id);
    expect(bank.calls.filter((c) => c.invoiceId === ids.current).map((c) => c.op)).toEqual(['check', 'cancel', 'check']);
  });

  it.each(['current', 'cargo', 'previous'] as const)(
    'төлөгдсөн (%s) нэхэмжлэл олдвол төлбөрийг бүртгээд 409 өгнө, цуцлахгүй',
    async (kind) => {
      const { order, ids } = await seedOrder({ invoices: ['previous', 'current', 'cargo'] });
      bank.pay(ids[kind]);
      const res = await cancelByAdmin(order.id);
      expect(res.status).toBe(409);
      expect(res.json.error?.message).toMatch(/төлбөр орсон/i);
      const after = await load(order.id);
      expect(after.status).toBe(kind === 'cargo' ? 'NEW' : 'ARRIVED');
      expect(after.payments).toHaveLength(1);
      expect(after.payments[0]).toMatchObject({ qpayInvoiceId: ids[kind], amount: bank.invoices.get(ids[kind])!.amount });
      expect(after.items.every((item) => item.stockHold !== 'RELEASED')).toBe(true);
    },
  );

  it('шалгасны дараа, цуцлахаас өмнө төлсөн бол бүртгээд цуцлахгүй', async () => {
    const { order, ids } = await seedOrder();
    bank.hooks.beforeCancel = (id) => bank.pay(id);
    expect((await cancelByAdmin(order.id)).status).toBe(409);
    const after = await load(order.id);
    expect(after.status).toBe('ARRIVED');
    expect(after.payments.map((p) => p.qpayInvoiceId)).toEqual([ids.current]);
  });

  it('QPay цуцалсан ч дахин шалгахад төлөгдсөн бол бүртгээд цуцлахгүй', async () => {
    const { order } = await seedOrder();
    bank.hooks.afterCancel = (id) => bank.pay(id);
    expect((await cancelByAdmin(order.id)).status).toBe(409);
    const after = await load(order.id);
    expect(after.status).toBe('ARRIVED');
    expect(after.payments).toHaveLength(1);
  });

  it('төлбөр нь өмнө бүртгэгдсэн захиалгыг админ өмнөх шигээ цуцалж болно', async () => {
    const { order, ids } = await seedOrder();
    bank.pay(ids.current);
    const { applyQpayPayment } = await import('../src/services/qpay.js');
    await applyQpayPayment(order.id, ids.current, order.dueAmount, `pay-${ids.current}`);
    expect((await cancelByAdmin(order.id)).status).toBe(200);
    const after = await load(order.id);
    expect(after.status).toBe('CANCELLED');
    expect(after.payments).toHaveLength(1);
  });

  it('QPay "төлөгдсөн" гээд төлбөрийг нь харуулахгүй бол цуцлахгүй', async () => {
    const { order, ids } = await seedOrder();
    bank.hooks.beforeCancel = (id) => bank.pay(id);
    bank.hooks.beforeCheck = (id) => {
      bank.invoices.get(id)!.paidAmount = 0;
    };
    expect((await cancelByAdmin(order.id)).status).toBe(409);
    expect((await load(order.id)).status).toBe('NEW');
    // Дараа нь төлбөр харагдмагц бүртгэгдэнэ.
    bank.reset();
    bank.pay(ids.current);
    expect((await cancelByAdmin(order.id)).status).toBe(409);
    expect((await load(order.id)).payments).toHaveLength(1);
  });

  it('QPay дээр аль хэдийн цуцлагдсан нэхэмжлэл алдаа өгөхгүй', async () => {
    const { order, ids } = await seedOrder();
    bank.invoices.get(ids.current)!.status = 'CANCELLED';
    expect((await cancelByAdmin(order.id)).status).toBe(200);
    expect((await invoiceRow(ids.current)).cancelledAt).toBeInstanceOf(Date);
  });

  it('QPay ажиллахгүй ч админ цуцална, нэхэмжлэлийг cron дараа нь цуцална', async () => {
    const { order, ids } = await seedOrder();
    bank.state.mode = 'down';
    expect((await cancelByAdmin(order.id)).status).toBe(200);
    expect((await load(order.id)).status).toBe('CANCELLED');
    expect((await invoiceRow(ids.current)).cancelledAt).toBeNull();
    expect(bank.status(ids.current)).toBe('OPEN');

    bank.state.mode = 'ok';
    const res = await api('/cron/unpaid-cancel', 'POST', { Authorization: 'Bearer isolated-test-cron' });
    expect(res.status).toBe(200);
    expect(res.json.data.invoicesClosed).toBeGreaterThanOrEqual(1);
    expect(bank.status(ids.current)).toBe('CANCELLED');
    expect((await invoiceRow(ids.current)).cancelledAt).toBeInstanceOf(Date);
  });

  it('QPay гацвал 10 секундийн хязгаараар зогсоно, тэр хооронд захиалга түгжигдэхгүй', async () => {
    const { order } = await seedOrder();
    bank.state.mode = 'hang';
    const asked = shortTimeouts(700);
    const started = Date.now();
    const pending = cancelByAdmin(order.id);
    await new Promise((resolve) => setTimeout(resolve, 300));
    // NOWAIT: QPay-г хүлээж байхад мөр түгжээтэй байвал энд алдаа гарна.
    await prisma.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${order.id} FOR UPDATE NOWAIT`;
    expect((await load(order.id)).status).toBe('NEW');
    expect((await pending).status).toBe(200);
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(asked.length).toBeGreaterThan(0);
    expect(new Set(asked)).toEqual(new Set([10_000]));
    expect((await load(order.id)).status).toBe('CANCELLED');
  });

  it('олгосон бараатай тул цуцлах боломжгүй захиалгын QR-ыг хөндөхгүй', async () => {
    const { order, ids } = await seedOrder();
    await prisma.orderItem.updateMany({ where: { orderId: order.id }, data: { handedOverQty: 1, handedOverAt: new Date() } });
    expect((await cancelByAdmin(order.id)).status).toBe(409);
    expect(bank.status(ids.current)).toBe('OPEN');
  });

  it('олноор цуцлахад төлөгдсөнийг алгасаж, бусдыг цуцална', async () => {
    const paid = await seedOrder();
    const free = await seedOrder();
    bank.pay(paid.ids.current);
    const res = await api('/admin/orders/bulk-status', 'POST', admin.headers, {
      ids: [paid.order.id, free.order.id], status: 'CANCELLED',
    });
    expect(res.json.data).toMatchObject({ succeeded: 1, failed: [{ id: paid.order.id, code: paid.order.code }] });
    expect(res.json.data.failed[0].message).toMatch(/төлбөр орсон/i);
    expect((await load(paid.order.id)).payments).toHaveLength(1);
    expect(bank.status(free.ids.current)).toBe('CANCELLED');
  });

  it('олноор цуцлахад QPay гацвал захиалга бүрд 10 секунд хүлээхгүй', async () => {
    const rows = await Promise.all(Array.from({ length: 7 }, () => seedOrder()));
    bank.state.mode = 'hang';
    const asked = shortTimeouts();
    const res = await api('/admin/orders/bulk-status', 'POST', admin.headers, {
      ids: rows.map((row) => row.order.id), status: 'CANCELLED',
    });
    expect(res.json.data.succeeded).toBe(7);
    // Зэрэг явсан эхний дөрөв нэг удаа хүлээнэ, үлдсэн нь огт хүлээхгүй.
    expect(asked.length).toBeLessThanOrEqual(4);
  });

  it('хуучин нэхэмжлэлийг тусад нь цуцлахад идэвхтэй QR хэвээр, давтан цуцлахад алдаагүй', async () => {
    const { order, ids } = await seedOrder({ invoices: ['previous', 'current'] });
    for (let i = 0; i < 2; i++) {
      expect((await api(`/admin/qpay/invoices/${ids.previous}`, 'DELETE', admin.headers)).status).toBe(200);
    }
    expect((await invoiceRow(ids.previous)).cancelledAt).toBeInstanceOf(Date);
    expect((await load(order.id)).qpayInvoiceId).toBe(ids.current);
    expect(bank.status(ids.current)).toBe('OPEN');
  });

  it('сэргээсэн захиалгад шинэ QR үүсгэж болно', async () => {
    const { order, ids, customer } = await seedOrder();
    await cancelByAdmin(order.id);
    expect((await api(`/admin/orders/${order.id}/status/revert`, 'POST', admin.headers, {})).status).toBe(200);
    const headers = {
      Authorization: `Bearer ${signCustomerToken({ sub: customer.id, email: customer.email, phone: customer.phone, tv: customer.tokenVersion })}`,
      'Content-Type': 'application/json',
    };
    const res = await api(`/orders/${order.code}/qpay/invoice`, 'POST', headers, {});
    expect(res.status).toBe(201);
    expect(res.json.data.invoiceId).not.toBe(ids.current);
    expect(bank.status(res.json.data.invoiceId)).toBe('OPEN');
    expect((await load(order.id)).qpayInvoiceId).toBe(res.json.data.invoiceId);
  });

  it('QR үүсгэж байх хооронд захиалга цуцлагдвал шинэ QR нээлттэй үлдэхгүй', async () => {
    const { order, customer } = await seedOrder({ invoices: [] });
    let created = '';
    bank.hooks.afterCreate = async (id) => {
      created = id;
      expect((await cancelByAdmin(order.id)).status).toBe(200);
    };
    const headers = {
      Authorization: `Bearer ${signCustomerToken({ sub: customer.id, email: customer.email, phone: customer.phone, tv: customer.tokenVersion })}`,
      'Content-Type': 'application/json',
    };
    const res = await api(`/orders/${order.code}/qpay/invoice`, 'POST', headers, {});
    expect(res.status).toBe(409);
    expect(bank.status(created)).toBe('CANCELLED');
    // Мөнгө орвол эзнийг нь олох ёстой тул нэхэмжлэлийн бичлэг үлдэнэ.
    expect(await invoiceRow(created)).toMatchObject({ orderId: order.id });
  });
});

describe('сүүлийн мөрийг цуцлах', () => {
  const cancelItem = (orderId: string, itemId: string) =>
    api(`/admin/orders/${orderId}/payments/items/${itemId}/cancel`, 'POST', admin.headers, { refund: false });

  it('захиалга цуцлагдахад QR хаагдана; өмнөх мөр дээр хаагдахгүй', async () => {
    const { order, ids } = await seedOrder({ lines: 2 });
    expect((await cancelItem(order.id, order.items[0]!.id)).json.data.orderCancelled).toBe(false);
    expect(bank.status(ids.current)).toBe('OPEN');
    expect((await cancelItem(order.id, order.items[1]!.id)).json.data.orderCancelled).toBe(true);
    expect(bank.status(ids.current)).toBe('CANCELLED');
    expect((await invoiceRow(ids.current)).cancelledAt).toBeInstanceOf(Date);
  });

  it('төлөгдсөн бол бүртгээд 409 — мөр, захиалга хэвээр', async () => {
    const { order, ids } = await seedOrder();
    bank.pay(ids.current);
    expect((await cancelItem(order.id, order.items[0]!.id)).status).toBe(409);
    const after = await load(order.id);
    expect(after.status).toBe('ARRIVED');
    expect(after.items[0]!.cancelledAt).toBeNull();
    expect(after.payments).toHaveLength(1);
  });
});

describe('лизинг', () => {
  it('лизингийн админ цуцлахад лизингийн данс дахь QR хаагдана, төлөгдсөн бол 409', async () => {
    const operator = await seed.seedAdmin('LEASING');
    const free = await seedOrder({ leasing: true, operatorId: operator.admin.id });
    const paid = await seedOrder({ leasing: true, operatorId: operator.admin.id });
    bank.pay(paid.ids.current);
    const body = { status: 'CANCELLED' };
    expect((await api(`/leasing/orders/${free.order.id}/status`, 'PATCH', operator.headers, body)).status).toBe(200);
    expect(bank.status(free.ids.current)).toBe('CANCELLED');
    expect((await api(`/leasing/orders/${paid.order.id}/status`, 'PATCH', operator.headers, body)).status).toBe(409);
    expect((await load(paid.order.id)).payments.at(-1)).toMatchObject({
      payeeKind: 'LEASING', amount: paid.order.dueAmount, qpayInvoiceId: paid.ids.current,
    });
  });

  it('олноор цуцлахад мөн адил', async () => {
    const operator = await seed.seedAdmin('LEASING');
    const { order, ids } = await seedOrder({ leasing: true, operatorId: operator.admin.id });
    const res = await api('/leasing/orders/bulk-status', 'POST', operator.headers, { ids: [order.id], status: 'CANCELLED' });
    expect(res.json.data.succeeded).toBe(1);
    expect(bank.status(ids.current)).toBe('CANCELLED');
  });

  it('бүх барааг бэлэн бараанд шилжүүлэхэд QR хаагдана, төлөгдсөн бол шилжүүлэхгүй', async () => {
    const operator = await seed.seedAdmin('LEASING');
    const free = await seedOrder({ leasing: true, operatorId: operator.admin.id });
    const paid = await seedOrder({ leasing: true, operatorId: operator.admin.id });
    bank.pay(paid.ids.current);
    const transfer = (row: typeof free) => api(`/leasing/orders/${row.order.id}/ready-transfer`, 'POST', operator.headers, {
      reason: 'Захиалагч татгалзсан', lines: [{ orderItemId: row.order.items[0]!.id, qty: 1, resaleUnitPrice: 20_000 }],
    });
    await prisma.orderItem.updateMany({
      where: { orderId: { in: [free.order.id, paid.order.id] } }, data: { arrivedQty: 1, arrivedAt: new Date() },
    });
    const ok = await transfer(free);
    expect(ok.status, JSON.stringify(ok.json)).toBe(201);
    expect((await load(free.order.id)).status).toBe('CANCELLED');
    expect(bank.status(free.ids.current)).toBe('CANCELLED');
    expect((await transfer(paid)).status).toBe(409);
    const after = await load(paid.order.id);
    expect(after.status).not.toBe('CANCELLED');
    expect(after.payments).toHaveLength(2);
  });
});

describe('автомат цуцлалт', () => {
  it('төлөгдсөн захиалгыг бүртгээд үлдээнэ, төлөөгүйг QR-тай нь цуцална', async () => {
    const paid = await seedOrder({ old: true });
    const free = await seedOrder({ old: true });
    bank.pay(paid.ids.current);
    await cron.cancelUnpaidOrders();
    const kept = await load(paid.order.id);
    expect(kept).toMatchObject({ status: 'ARRIVED', deletedAt: null, dueAmount: 0 });
    expect(kept.payments).toHaveLength(1);
    const gone = await load(free.order.id);
    expect(gone.status).toBe('CANCELLED');
    expect(gone.deletedAt).toBeInstanceOf(Date);
    expect(bank.status(free.ids.current)).toBe('CANCELLED');
  });

  it('QPay хариу өгөхгүй бол алгасаж, дараагийн удаа цуцална; нэхэмжлэлгүйг хүлээлгэхгүй', async () => {
    const waiting = await seedOrder({ old: true });
    const plain = await seedOrder({ old: true, invoices: [] });
    bank.state.mode = 'down';
    await cron.cancelUnpaidOrders();
    expect(await load(waiting.order.id)).toMatchObject({ status: 'NEW', deletedAt: null });
    expect((await load(plain.order.id)).status).toBe('CANCELLED');
    bank.state.mode = 'ok';
    await cron.cancelUnpaidOrders();
    expect((await load(waiting.order.id)).status).toBe('CANCELLED');
    expect(bank.status(waiting.ids.current)).toBe('CANCELLED');
  });

  it('QPay гацвал нэг л удаа хүлээгээд бусдыг алгасна', async () => {
    const rows = [await seedOrder({ old: true }), await seedOrder({ old: true }), await seedOrder({ old: true })];
    bank.state.mode = 'hang';
    const asked = shortTimeouts();
    const started = Date.now();
    await cron.cancelUnpaidOrders();
    expect(Date.now() - started).toBeLessThan(3_000);
    expect(asked).toEqual([10_000]);
    for (const row of rows) expect((await load(row.order.id)).status).toBe('NEW');
    vi.restoreAllMocks();
    bank.state.mode = 'ok';
    await cron.cancelUnpaidOrders();
  });

  it('нэг удаад тоо болон хугацааны хязгаартай', async () => {
    const rows = [await seedOrder({ old: true }), await seedOrder({ old: true }), await seedOrder({ old: true })];
    const left = async () => (await Promise.all(rows.map((row) => load(row.order.id)))).filter((o) => o.status === 'NEW').length;
    expect(await cron.cancelUnpaidOrders(new Date(), { limit: 2 })).toBe(2);
    expect(await left()).toBe(1);
    // Хугацаа дууссан бол QPay-ээс шалгах шаардлагатай захиалгыг эхлүүлэхгүй.
    expect(await cron.cancelUnpaidOrders(new Date(), { budgetMs: 0 })).toBe(0);
    expect(await left()).toBe(1);
    await cron.cancelUnpaidOrders();
    expect(await left()).toBe(0);
  });

  it('шалгалтын дундуур callback-аар төлбөр орвол цуцлахгүй', async () => {
    const { order, ids } = await seedOrder({ old: true });
    let checks = 0;
    bank.hooks.beforeCheck = async (id) => {
      checks += 1;
      if (id !== ids.current || checks !== 2) return;
      // Дахин шалгалт "төлөөгүй" гэж хариулах мөчид өөр замаар мөнгө бүртгэгдсэн.
      const { recordPayment } = await import('../src/services/payments.js');
      await recordPayment({ orderId: order.id, kind: 'PAYMENT', amount: 1_000, actor: 'test' });
    };
    await cron.cancelUnpaidOrders();
    expect(await load(order.id)).toMatchObject({ status: 'NEW', deletedAt: null, paidAmount: 1_000 });
  });
});

describe('тойрог хаагдах', () => {
  const closed = () => ({ old: false, closeAt: new Date('2026-09-01T04:00:00.000Z') });

  it('төлөөгүйн QR-ыг хаагаад цуцална, төлсөн захиалгыг үлдээнэ', async () => {
    const free = await seedOrder(closed());
    const paid = await seedOrder(closed());
    bank.pay(paid.ids.current);
    await lifecycle.finalizeRoundClose(free.round.id, 'system');
    await lifecycle.finalizeRoundClose(paid.round.id, 'system');
    expect((await load(free.order.id)).status).toBe('CANCELLED');
    expect(bank.status(free.ids.current)).toBe('CANCELLED');
    const kept = await load(paid.order.id);
    expect(kept).toMatchObject({ deletedAt: null, dueAmount: 0 });
    // Төлбөр нь бүтэн орсон тул бусад төлсөн захиалгын адил замд гарна.
    expect(kept.status).toBe('IN_TRANSIT');
  });

  it('QPay хариу өгөхгүй бол алгасаж, cron дараагийн удаа цуцална (12 цаг хүлээхгүй)', async () => {
    const { order, ids, round } = await seedOrder(closed());
    await prisma.productRound.update({ where: { id: round.id }, data: { status: 'CLOSED' } });
    bank.state.mode = 'down';
    await lifecycle.finalizeRoundClose(round.id, 'system');
    expect(await load(order.id)).toMatchObject({ status: 'NEW', deletedAt: null });
    bank.state.mode = 'ok';
    await cron.cancelUnpaidOrders();
    const after = await load(order.id);
    expect(after.status).toBe('CANCELLED');
    expect(after.deletedAt).toBeInstanceOf(Date);
    expect(bank.status(ids.current)).toBe('CANCELLED');
  });
});

describe('Итгэлийн тооцоо', () => {
  it('ITGEL_SETTLEMENT нэхэмжлэлийг cron хөндөхгүй', async () => {
    const id = bank.add('shop', 7_000);
    await prisma.qpayInvoice.create({ data: { id, account: 'shop', purpose: 'ITGEL_SETTLEMENT', amount: 7_000 } });
    await api('/cron/unpaid-cancel', 'POST', { Authorization: 'Bearer isolated-test-cron' });
    expect(bank.status(id)).toBe('OPEN');
    expect(bank.calls.some((c) => c.invoiceId === id)).toBe(false);
    expect((await invoiceRow(id)).cancelledAt).toBeNull();
    await prisma.qpayInvoice.delete({ where: { id } });
  });
});
