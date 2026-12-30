import { randomInt, randomUUID } from 'node:crypto';
import type { Router } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/prisma.js';
import { payoutDateForReturn, ubDateString } from '../src/lib/date.js';
import { adminRouter } from '../src/routes/admin/index.js';
import { recalcOrderTotals } from '../src/services/money.js';
import { randomIp, startApp } from './helpers/httpApp.js';
import { seedAdmin, seedCatalog } from './helpers/seedAdmin.js';

type Layer = {
  route?: { path: string; methods: Record<string, boolean> };
  handle: { stack?: Layer[] };
  regexp: RegExp;
  keys: { name: string }[];
};

/** Бүртгэлтэй GET зам бүр — шинэ зам нэмэгдвэл энд автоматаар орж ирнэ. */
function getRoutes(router: Router, base = ''): string[] {
  return (router as unknown as { stack: Layer[] }).stack.flatMap((layer) => {
    if (layer.route) return layer.route.methods.get ? [(base + layer.route.path).replace(/\/$/, '')] : [];
    if (!layer.handle.stack) return [];
    let key = 0;
    const mount = layer.regexp.source
      .replace('^', '')
      .replace('\\/?(?=\\/|$)', '')
      .replaceAll('\\/', '/')
      .replaceAll('(?:/([^/]+?))', () => `/:${layer.keys[key++]!.name}`);
    return getRoutes(layer.handle as unknown as Router, base + mount);
  });
}

let app: Awaited<ReturnType<typeof startApp>>;
const ip = randomIp();
const tag = randomUUID().slice(0, 8);
const BANK = {
  bankName: `Банк-${tag}`,
  bankAccountNumber: `77${randomInt(10 ** 9, 10 ** 10)}`,
  bankAccountName: `Эзэмшигч-${tag}`,
};
/** Хариуны аль ч хэсэгт (түүх, тэмдэглэл, шигтгэсэн объект) эдгээр утга байх ёсгүй. */
const secrets = Object.values(BANK);

let fx: Awaited<ReturnType<typeof fixture>>;
const auth: Record<string, Record<string, string>> = {};

/** Нэг хэрэглэгч бүх урсгалд: ирсэн бараа, багц, хүргэлт, олголт, төлбөр, буцаалт. */
async function fixture() {
  const catalog = await seedCatalog();
  const customerId = catalog.customer.id;
  await prisma.customer.update({ where: { id: customerId }, data: { ...BANK, email: `${tag}@bank.itgel.test` } });
  const batch = await prisma.batch.create({ data: { name: `B-${tag}`, stage: 'AT_WAREHOUSE' } });
  await prisma.productRound.update({ where: { id: catalog.round.id }, data: { batchId: batch.id, closeAt: new Date() } });
  const now = new Date();
  const order = async (code: string, status: 'ARRIVED' | 'HANDED_OVER', cancelled: boolean) => {
    const item = {
      roundId: catalog.round.id, productId: catalog.product.id, nameSnapshot: catalog.product.name,
      qty: 1, unitPrice: 20_000, costPriceSnapshot: 10_000,
    };
    const created = await prisma.order.create({
      data: {
        code: `${code}-${tag.toUpperCase()}`, customerId, status, batchId: batch.id, subtotal: 20_000,
        confirmedAt: now, arrivedAt: now, paymentClaimedAt: now, fulfilment: 'DELIVERY',
        ...(status === 'HANDED_OVER' ? { handedOverAt: now } : {}),
        items: {
          create: [
            { ...item, arrivedQty: 1, arrivedAt: now, ...(status === 'HANDED_OVER' ? { handedOverQty: 1, handedOverAt: now } : {}) },
            ...(cancelled ? [{ ...item, cancelledAt: now }] : []),
          ],
        },
        payments: { create: [{ kind: 'PAYMENT', amount: 40_000, method: 'BANK_TRANSFER', actor: 'seed' }] },
      },
    });
    return created;
  };
  const open = await order('ST', 'ARRIVED', true);
  const done = await order('SD', 'HANDED_OVER', false);
  await prisma.payment.create({ data: { orderId: open.id, kind: 'REFUND', amount: 20_000, method: 'BANK_TRANSFER', actor: 'admin:seed' } });
  await prisma.delivery.create({ data: { orderId: open.id, scheduledDay: now, district: 'СБД', status: 'ASSIGNED' } });
  await prisma.delivery.create({ data: { orderId: done.id, scheduledDay: now, district: 'СБД', status: 'DELIVERED' } });
  await recalcOrderTotals(prisma, open.id);
  return { ...catalog, customerId, batch, open, done };
}

async function get(role: string, path: string) {
  const res = await fetch(`${app.url}/api/admin${path}`, { headers: { ...auth[role], 'X-Forwarded-For': ip } });
  return { status: res.status, text: await res.text() };
}

beforeAll(async () => {
  app = await startApp();
  fx = await fixture();
  for (const role of ['STAFF', 'ADMIN', 'OWNER', 'LEASING'] as const) auth[role] = (await seedAdmin(role)).headers;
});
afterAll(async () => { await app?.close(); });

const today = ubDateString(new Date());
const [year, month] = today.split('-').map(Number);
const ym = `year=${year}&month=${month}`;

/** STAFF унших эрхтэй зам бүрийн бодит хүсэлтүүд. Шинэ зам нэмбэл энд заавал нэмнэ. */
const STAFF_REQUESTS: Record<string, () => string[]> = {
  '/auth/me': () => ['/auth/me'],
  '/rounds/:id': () => [`/rounds/${fx.round.id}`],
  '/rounds/:id/orders': () => [`/rounds/${fx.round.id}/orders`],
  '/orders': () => ['/orders?pageSize=100', `/orders?q=${tag}`, '/orders?claimed=1'],
  '/orders/people': () => ['ordered', 'arrived', 'taken'].map((tab) => `/orders/people?tab=${tab}&q=${tag}`),
  '/orders/people/:id': () => [`/orders/people/${fx.customerId}`],
  '/orders/export': () => [`/orders/export?ids=${fx.open.id},${fx.done.id}`],
  '/orders/by-product': () => ['/orders/by-product?closed=all', `/orders/by-product?closed=all&q=${fx.product.name}`],
  '/orders/by-product/days': () => ['/orders/by-product/days?tab=open', `/orders/by-product/days?tab=closed&q=${fx.product.name}`],
  '/orders/by-product/goods': () => [`/orders/by-product/goods?ids=${fx.round.id}`],
  '/orders/by-product/dates': () => ['/orders/by-product/dates', '/orders/by-product/dates?tab=closed'],
  '/orders/:id': () => [`/orders/${fx.open.id}`, `/orders/${fx.done.id}`],
  '/orders/:id/payments': () => [`/orders/${fx.open.id}/payments`],
  '/orders/:id/qpay': () => [`/orders/${fx.open.id}/qpay`],
  '/orders/:id/qpay/payments': () => [`/orders/${fx.open.id}/qpay/payments`],
  '/batches': () => ['/batches?pageSize=100'],
  '/batches/:id': () => [`/batches/${fx.batch.id}`, `/batches/${fx.batch.id}?slim=1`],
  '/batches/:id/arrival-sms/preview': () => [`/batches/${fx.batch.id}/arrival-sms/preview`],
  '/batches/:id/audit': () => [`/batches/${fx.batch.id}/audit`],
  '/handover/history': () => [`/handover/history?${ym}`],
  '/handover/lookup': () => [`/handover/lookup?code=${fx.open.code}`],
  '/handover/cashbox': () => ['/handover/cashbox'],
  '/handover/customer': () => [`/handover/customer?q=${fx.customer.phone}`],
  '/deliveries': () => ['/deliveries', `/deliveries?day=${today}`],
  '/deliveries/board': () => ['/deliveries/board', '/deliveries/board?stage=out', '/deliveries/board?stage=done'],
  '/deliveries/history': () => [`/deliveries/history?${ym}`],
  '/couriers': () => ['/couriers'],
  '/returns/calendar': () => [`/returns/calendar?${ym}`],
  '/returns': () => [`/returns?days=${payoutDateForReturn(new Date())}`],
  '/customers': () => [`/customers?q=${tag}`, '/customers?pageSize=100', '/customers?phone=unverified'],
  '/customers/:id': () => [`/customers/${fx.customerId}`],
  '/work/today': () => [
    '/work/today',
    ...['due_today', 'collected_today', 'unpaid_itgel', 'arrived_unhanded', 'short_cargo', 'money_exception', 'sms_failed', 'sms_unknown']
      .map((card) => `/work/today?card=${card}`),
  ],
};

describe('туслах админ (STAFF)', () => {
  it('тайлангийн бүх зам 403; ADMIN, OWNER-д хэвээр', async () => {
    const reports = getRoutes(adminRouter).filter((path) => path.startsWith('/reports'));
    expect(reports).toEqual(expect.arrayContaining(['/reports/revenue', '/reports/products', '/reports/summary']));
    for (const path of reports) {
      expect((await get('STAFF', path)).status, path).toBe(403);
      expect((await get('LEASING', path)).status, path).toBe(403);
      for (const role of ['ADMIN', 'OWNER']) expect((await get(role, path)).status, `${role} ${path}`).toBe(200);
    }
  });

  it('унших эрхтэй GET зам бүрийн хариунд хэрэглэгчийн данс, банк, эзэмшигчийн нэр байхгүй', async () => {
    const routes = getRoutes(adminRouter);
    expect(routes.length).toBeGreaterThan(40);
    const leaks: string[] = [];
    const unchecked: string[] = [];
    for (const route of routes) {
      const requests = STAFF_REQUESTS[route]?.();
      if (!requests) {
        // Жагсаалтад байхгүй зам STAFF-д хаалттай байх ёстой.
        const status = (await get('STAFF', route.replaceAll(/:\w+/g, 'x'))).status;
        if (status !== 403) unchecked.push(`${route} (${status})`);
        continue;
      }
      for (const path of requests) {
        const res = await get('STAFF', path);
        expect(res.status, path).toBe(200);
        if (secrets.some((secret) => res.text.includes(secret))) leaks.push(path);
      }
    }
    expect(unchecked).toEqual([]);
    expect(Object.keys(STAFF_REQUESTS).filter((route) => !routes.includes(route))).toEqual([]);
    expect(leaks).toEqual([]);
  });

  it('дансаас бусад мэдээллийг харсаар байна', async () => {
    const list = JSON.parse((await get('STAFF', `/customers?q=${tag}`)).text).data;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: fx.customerId, phone: fx.customer.phone, orderCount: 2 });
    expect(list[0]).not.toHaveProperty('bank');
    const payout = await payoutFor('STAFF');
    expect(payout).toMatchObject({ customerId: fx.customerId, amount: 20_000, phone: fx.customer.phone });
    for (const key of Object.keys(BANK)) expect(payout).not.toHaveProperty(key);
  });

  it('ADMIN, OWNER дансыг бүтнээр нь харна', async () => {
    for (const role of ['ADMIN', 'OWNER']) {
      const bank = { name: BANK.bankName, accountNumber: BANK.bankAccountNumber, accountName: BANK.bankAccountName };
      expect(JSON.parse((await get(role, `/customers?q=${tag}`)).text).data[0].bank, role).toMatchObject(bank);
      expect(JSON.parse((await get(role, `/customers/${fx.customerId}`)).text).data.bank, role).toMatchObject(bank);
      expect(await payoutFor(role), role).toMatchObject(BANK);
    }
  });
});

async function payoutFor(role: string) {
  const res = await get(role, STAFF_REQUESTS['/returns']!()[0]!);
  expect(res.status).toBe(200);
  return JSON.parse(res.text).data.payouts.find((p: { customerId: string }) => p.customerId === fx.customerId);
}
