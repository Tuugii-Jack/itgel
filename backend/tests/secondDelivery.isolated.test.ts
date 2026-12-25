import { afterAll, beforeAll, expect, it } from 'vitest';

let app: { url: string; close: () => Promise<void> };
let prisma: typeof import('../src/prisma.js').prisma;
let seed: typeof import('./helpers/seedAdmin.js');
beforeAll(async () => {
  ({ prisma } = await import('../src/prisma.js'));
  seed = await import('./helpers/seedAdmin.js');
  app = await (await import('./helpers/httpApp.js')).startApp();
});
afterAll(() => app?.close());

/** Захиалгын бараа хоёр өдөр ирсэн: хоёр удаа хүргэнэ. */
it('нэг захиалгыг хоёр удаа хүргэхэд хоёр дахь «Хүргэсэн» ч хадгалагдана; давхар дарвал нэг л удаа олгоно', async () => {
  const { headers } = await seed.seedAdmin('ADMIN');
  const { customer, round, product, t } = await seed.seedCatalog();
  const order = await prisma.order.create({ data: {
    code: `DL-${t.toUpperCase()}`, customerId: customer.id, status: 'ARRIVED', subtotal: 20_000, paidAmount: 20_000, dueAmount: 0, fulfilment: 'DELIVERY',
    payments: { create: { kind: 'PAYMENT', amount: 20_000, method: 'QPAY', payeeKind: 'SHOP', actor: 'test' } },
    items: { create: { roundId: round.id, productId: product.id, nameSnapshot: 'Ширээ', qty: 2, arrivedQty: 1, unitPrice: 10_000, costPriceSnapshot: 1, fulfilment: 'DELIVERY', stockHold: 'CONSUMED' } },
  }, include: { items: true } });
  const delivery = await prisma.delivery.create({ data: { orderId: order.id, district: 'Баянзүрх', scheduledDay: new Date() } });
  const itemId = order.items[0]!.id;
  const deliver = async () => {
    const response = await fetch(`${app.url}/api/admin/deliveries/${delivery.id}`, { method: 'PATCH', headers, body: JSON.stringify({ status: 'DELIVERED' }) });
    return { status: response.status, body: await response.json() };
  };
  const handed = async () => (await prisma.orderItem.findUniqueOrThrow({ where: { id: itemId } })).handedOverQty;

  expect(await deliver()).toMatchObject({ status: 200 });
  expect(await handed()).toBe(1);
  // Үлдсэн 1 ш нь дараа өдөр ирж, хүргэлт дахин товлогдсон.
  await prisma.orderItem.update({ where: { id: itemId }, data: { arrivedQty: 2 } });
  await prisma.order.update({ where: { id: order.id }, data: { status: 'ARRIVED' } });
  await prisma.delivery.update({ where: { id: delivery.id }, data: { status: 'PENDING' } });
  const twice = await Promise.all([deliver(), deliver()]);
  expect(twice.map((r) => r.status)).toContain(200);
  expect(await handed()).toBe(2);
  expect(await prisma.delivery.findUniqueOrThrow({ where: { id: delivery.id } })).toMatchObject({ status: 'DELIVERED' });
});
