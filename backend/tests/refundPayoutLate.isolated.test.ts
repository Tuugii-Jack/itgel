import { afterAll, beforeAll, expect, it } from 'vitest';

let app: { url: string; close: () => Promise<void> };
let prisma: typeof import('../src/prisma.js').prisma;
let seed: typeof import('./helpers/seedAdmin.js');
let date: typeof import('../src/lib/date.js');
let signCustomerToken: typeof import('../src/lib/jwt.js').signCustomerToken;
let headers: Record<string, string>;
beforeAll(async () => {
  ({ prisma } = await import('../src/prisma.js'));
  seed = await import('./helpers/seedAdmin.js');
  date = await import('../src/lib/date.js');
  ({ signCustomerToken } = await import('../src/lib/jwt.js'));
  app = await (await import('./helpers/httpApp.js')).startApp();
  ({ headers } = await seed.seedAdmin('ADMIN'));
});
afterAll(() => app?.close());

async function customerWithOrders(count: number) {
  const { customer, round, product, t } = await seed.seedCatalog();
  const orders = await Promise.all(Array.from({ length: count }, (_, i) => prisma.order.create({ data: {
    code: `L${i}-${t.toUpperCase()}`, customerId: customer.id, status: 'CONFIRMED', subtotal: 50_000, paidAmount: 50_000, dueAmount: 0,
    payments: { create: { kind: 'PAYMENT', amount: 50_000, method: 'QPAY', payeeKind: 'SHOP', actor: 'test' } },
    items: { create: { roundId: round.id, productId: product.id, nameSnapshot: 'x', qty: 1, unitPrice: 50_000, costPriceSnapshot: 1 } },
  } })));
  const own = { Authorization: `Bearer ${signCustomerToken({ sub: customer.id, email: customer.email, phone: customer.phone, tv: customer.tokenVersion })}` };
  const day = date.payoutDateForReturn(new Date());
  const post = async (path: string, body: unknown) => {
    const response = await fetch(`${app.url}/api/admin${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
    return { status: response.status, body: (await response.json()) as any };
  };
  return {
    orders, day,
    refund: async (index: number, amount: number) => expect((await post(`/orders/${orders[index]!.id}/payments/refunds`, { amount })).status).toBe(201),
    row: async () => (((await (await fetch(`${app.url}/api/admin/returns?days=${day}`, { headers })).json()) as any).data.payouts as any[]).find((row) => row.customerId === customer.id),
    confirm: (seen?: number) => post('/returns/payouts', { days: [day], customerIds: [customer.id], ...(seen === undefined ? {} : { seen: { [customer.id]: seen } }) }),
    told: async (index: number) => ((await (await fetch(`${app.url}/api/orders/${orders[index]!.code}`, { headers: own })).json()) as any).data.refundPaid as boolean,
    listed: async (index: number) => (((await (await fetch(`${app.url}/api/me/orders`, { headers: own })).json()) as any).data as any[]).find((row) => row.code === orders[index]!.code).refundPaid as boolean,
  };
}

it('«шилжүүлсэн» гэсний дараа нэмсэн буцаалт шилжүүлээгүй хэвээр, зөвхөн үлдсэн дүнгээрээ гарна', async () => {
  const c = await customerWithOrders(2);
  await c.refund(0, 5_000);
  expect(await c.row()).toMatchObject({ amount: 5_000, paidAmount: 0, paid: false });
  expect((await c.confirm(5_000)).status).toBe(200);
  expect(await c.row()).toMatchObject({ amount: 5_000, paidAmount: 5_000, paid: true });
  expect([await c.told(0), await c.listed(0)]).toEqual([true, true]);

  await c.refund(1, 7_000);
  expect(await c.row()).toMatchObject({ amount: 7_000, paidAmount: 5_000, paid: false });
  // Эхний буцаалт нь орсон хэвээр, шинэ нь хараахан ороогүй.
  expect([await c.told(0), await c.told(1), await c.listed(0), await c.listed(1)]).toEqual([true, false, true, false]);

  expect((await c.confirm(12_000)).status).toBe(200);
  expect(await c.row()).toMatchObject({ amount: 12_000, paidAmount: 12_000, paid: true });
  expect(await c.told(1)).toBe(true);
});

it('хуучирсан жагсаалтаас баталгаажуулбал 409: харуулаагүй мөнгө «шилжүүлсэн» болохгүй', async () => {
  const c = await customerWithOrders(1);
  await c.refund(0, 5_000);
  await c.refund(0, 7_000);
  const stale = await c.confirm(5_000);
  expect(stale).toMatchObject({ status: 409, body: { error: { details: { code: 'REFUND_CHANGED' } } } });
  expect(await c.row()).toMatchObject({ amount: 12_000, paid: false });
  // Хариу нь тасраад дахин дарсан, эсвэл хоёр зэрэг дарсан нь алдаа биш.
  expect((await Promise.all([c.confirm(12_000), c.confirm(12_000)])).map((r) => r.status)).toEqual([200, 200]);
  expect((await c.confirm(12_000)).status).toBe(200);
  expect(await c.row()).toMatchObject({ amount: 12_000, paid: true });
  expect(await prisma.refundPayout.count({ where: { customerId: c.orders[0]!.customerId } })).toBe(1);
});
