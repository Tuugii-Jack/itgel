import { randomUUID } from 'node:crypto';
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

it('хоёр ажилтан нэг гаргалтыг зэрэг замд болгоход нэг нь л болж, захиалга нь тэр ачаандаа орно', async () => {
  const { headers } = await seed.seedAdmin('ADMIN');
  for (let round = 0; round < 6; round += 1) {
    const goods = await seed.seedCatalog();
    await prisma.productRound.update({ where: { id: goods.round.id }, data: { status: 'CLOSED', closeAt: new Date(Date.now() - 60_000) } });
    const order = await prisma.order.create({ data: {
      code: `BL-${goods.t.toUpperCase()}`, customerId: goods.customer.id, status: 'IN_TRANSIT', subtotal: 20_000, paidAmount: 20_000, dueAmount: 0,
      payments: { create: { kind: 'PAYMENT', amount: 20_000, method: 'QPAY', payeeKind: 'SHOP', actor: 'test' } },
      items: { create: { roundId: goods.round.id, productId: goods.product.id, nameSnapshot: 'x', qty: 1, unitPrice: 20_000, costPriceSnapshot: 1 } },
    } });
    const results = await Promise.all([1, 2].map(async () => {
      const response = await fetch(`${app.url}/api/admin/cargo/ship`, { method: 'POST', headers: { ...headers, 'Idempotency-Key': randomUUID() }, body: JSON.stringify({ rounds: [{ roundId: goods.round.id, qty: 1, variants: [{ selections: {}, qty: 1 }] }] }) });
      return { ok: response.ok, status: response.status, id: ((await response.json()) as { data?: { shipmentId: string } }).data?.shipmentId };
    }));
    const won = results.filter((row) => row.ok);
    expect(won, `${round}: ${results.map((row) => row.status)}`).toHaveLength(1);
    expect(results.find((row) => !row.ok)?.status).toBe(409);
    const { batchId } = await prisma.batchShipment.findUniqueOrThrow({ where: { id: won[0]!.id! } });
    expect((await prisma.productRound.findUniqueOrThrow({ where: { id: goods.round.id } })).batchId).toBe(batchId);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).batchId).toBe(batchId);
  }
});
