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

it('хүргэсний дараа үлдсэн ширхэг ирэхэд хүргэлтийн жагсаалтад дахин гарна; ирэлтийг буцаавал алга болно', async () => {
  const { headers } = await seed.seedAdmin('ADMIN');
  const { customer, round, product, t } = await seed.seedCatalog();
  const batch = await prisma.batch.create({ data: { name: `Хүргэлт ${t}` } });
  await prisma.productRound.update({ where: { id: round.id }, data: { status: 'CLOSED', closeAt: new Date(Date.now() - 60_000), batchId: batch.id } });
  const make = (n: number, fulfilment: 'DELIVERY' | 'PICKUP') => prisma.order.create({ data: {
    code: `D${n}-${t.toUpperCase()}`, customerId: customer.id, status: 'IN_TRANSIT', batchId: batch.id, subtotal: 20_000, paidAmount: 20_000, dueAmount: 0, fulfilment,
    createdAt: new Date(Date.now() - 60_000 + n), payments: { create: { kind: 'PAYMENT', amount: 20_000, method: 'QPAY', payeeKind: 'SHOP', actor: 'test' } },
    items: { create: { roundId: round.id, productId: product.id, nameSnapshot: 'Ширээ', qty: 2, unitPrice: 10_000, costPriceSnapshot: 1, fulfilment } },
    ...(fulfilment === 'DELIVERY' ? { delivery: { create: { district: 'Баянзүрх', scheduledDay: new Date('2026-01-05T16:00:00Z') } } } : {}),
  }, include: { delivery: true, items: true } });
  const order = await make(1, 'DELIVERY');
  const call = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(`${app.url}/api/admin${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
    return { status: response.status, body: (await response.json()) as any };
  };
  const arrive = async (arrivedQty: number, reason?: string) => expect((await call('POST', `/batches/${batch.id}/arrivals`, { lines: [{ roundId: round.id, selections: {}, arrivedQty }], reason })).status).toBe(200);
  const waiting = async () => ((await call('GET', '/deliveries?status=PENDING&pageSize=100')).body.data as any[]).some((row) => JSON.stringify(row).includes(order.code));
  const deliver = () => call('PATCH', `/deliveries/${order.delivery!.id}`, { status: 'DELIVERED' });

  await arrive(1);
  expect(await waiting()).toBe(true);
  expect((await deliver()).status).toBe(200);
  expect(await waiting()).toBe(false);

  await arrive(2);
  expect(await waiting()).toBe(true);
  // Хуучин өдөр дээрээ биш, өнөөдрийн хүргэлт болно.
  expect((await prisma.delivery.findUniqueOrThrow({ where: { id: order.delivery!.id } })).scheduledDay.getTime()).toBeGreaterThan(Date.now() - 86_400_000);
  await arrive(1, 'Буруу тоолсон');
  expect(await waiting()).toBe(false);
  await arrive(2);
  expect((await deliver()).status).toBe(200);
  expect(await prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: { items: true } })).toMatchObject({ status: 'HANDED_OVER', items: [{ handedOverQty: 2 }] });
});
