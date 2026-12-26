import { afterAll, beforeAll, expect, it } from 'vitest';

let app: { url: string; close: () => Promise<void> };
let prisma: typeof import('../src/prisma.js').prisma;
let seed: typeof import('./helpers/seedAdmin.js');
let payments: typeof import('../src/services/payments.js');
let date: typeof import('../src/lib/date.js');
let signCustomerToken: typeof import('../src/lib/jwt.js').signCustomerToken;
beforeAll(async () => {
  ({ prisma } = await import('../src/prisma.js'));
  seed = await import('./helpers/seedAdmin.js');
  payments = await import('../src/services/payments.js');
  date = await import('../src/lib/date.js');
  ({ signCustomerToken } = await import('../src/lib/jwt.js'));
  app = await (await import('./helpers/httpApp.js')).startApp();
});
afterAll(() => app?.close());

async function seedOrder(paid: number) {
  const { customer, round, product, t } = await seed.seedCatalog();
  const line = { roundId: round.id, productId: product.id, nameSnapshot: 'Ширээ', qty: 1, unitPrice: 10_000, costPriceSnapshot: 1 };
  const order = await prisma.order.create({ data: {
    code: `RP-${t.toUpperCase()}`, customerId: customer.id, status: paid ? 'CONFIRMED' : 'NEW', subtotal: 20_000, paidAmount: paid, dueAmount: 20_000 - paid,
    payments: paid ? { create: { kind: 'PAYMENT', amount: paid, method: 'BANK_TRANSFER', payeeKind: 'SHOP', actor: 'admin:test' } } : undefined,
    items: { create: [line, line] },
  }, include: { items: { orderBy: { id: 'asc' } } } });
  const headers = { Authorization: `Bearer ${signCustomerToken({ sub: customer.id, email: customer.email, phone: customer.phone, tv: customer.tokenVersion })}` };
  const read = async (path: string) => ((await (await fetch(`${app.url}/api${path}`, { headers })).json()) as { data: any }).data;
  const seen = async () => {
    const own = await read(`/orders/${order.code}`);
    const listed = (await read('/me/orders')).find((row: { code: string }) => row.code === order.code);
    const pick = (row: any) => ({ order: row.refundPayoutOn, items: row.items.map((item: any) => item.refundPayoutOn) });
    expect(pick(listed)).toEqual(pick(own));
    return pick(own);
  };
  const cancel = (refund: boolean) => payments.cancelOrderItem({ orderId: order.id, itemId: order.items[0]!.id, actor: 'admin:test', refund, role: 'ADMIN' });
  return { order, seen, cancel };
}

it('төлөөгүй, эсвэл буцаалт бүртгээгүй мөрийг цуцлахад буцаалт амлахгүй', async () => {
  for (const paid of [0, 20_000]) {
    const { seen, cancel } = await seedOrder(paid);
    await cancel(false);
    expect(await seen()).toEqual({ order: null, items: [null, null] });
  }
});

it('буцаалт бүртгэсэн бол ажилтны жагсаалттай ижил өдрийг хэлнэ', async () => {
  const { seen, cancel } = await seedOrder(20_000);
  expect((await cancel(true)).refunded).toBe(10_000);
  const day = date.payoutDateForReturn(new Date());
  expect(await seen()).toEqual({ order: day, items: [day, null] });
});

it('цуцалснаас хойш тусад нь хийсэн буцаалт ч харагдана', async () => {
  const { order, seen, cancel } = await seedOrder(20_000);
  await cancel(false);
  await prisma.payment.create({ data: { orderId: order.id, kind: 'REFUND', amount: 10_000, method: 'BANK_TRANSFER', payeeKind: 'SHOP', actor: 'admin:test' } });
  const day = date.payoutDateForReturn(new Date());
  expect(await seen()).toEqual({ order: day, items: [day, null] });
});
