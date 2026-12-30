import { afterAll, beforeAll, expect, it } from 'vitest';

/** «Цэвэр» = олгосон барааны дүн − олгосны ДАРАА буцаасан дүн. */
let app: { url: string; close: () => Promise<void> };
let prisma: typeof import('../src/prisma.js').prisma;
let seed: typeof import('./helpers/seedAdmin.js');
let payments: typeof import('../src/services/payments.js');
let handover: typeof import('../src/modules/orders/handover.js');
let headers: Record<string, string>;
beforeAll(async () => {
  ({ prisma } = await import('../src/prisma.js'));
  seed = await import('./helpers/seedAdmin.js');
  payments = await import('../src/services/payments.js');
  handover = await import('../src/modules/orders/handover.js');
  app = await (await import('./helpers/httpApp.js')).startApp();
  ({ headers } = await seed.seedAdmin('ADMIN'));
});
afterAll(() => app?.close());

/** Мөр бүр өөр бараа, 1 ш. `prices` нь мөрийн үнэ. */
async function paidOrder(prices: number[], extra = 0) {
  const goods = await Promise.all(prices.map(() => seed.seedCatalog()));
  const subtotal = prices.reduce((sum, price) => sum + price, 0);
  const order = await prisma.order.create({ data: {
    code: `RN-${goods[0]!.t.toUpperCase()}`, customerId: goods[0]!.customer.id, status: 'ARRIVED', subtotal, paidAmount: subtotal + extra, dueAmount: -extra,
    payments: { create: { kind: 'PAYMENT', amount: subtotal + extra, method: 'QPAY', payeeKind: 'SHOP', actor: 'test' } },
    items: { create: prices.map((unitPrice, i) => ({ roundId: goods[i]!.round.id, productId: goods[i]!.product.id, nameSnapshot: `Б${i}`, qty: 1, arrivedQty: 1, arrivedAt: new Date(), unitPrice, costPriceSnapshot: 1 })) },
  }, include: { items: true } });
  const items = goods.map((row) => order.items.find((item) => item.productId === row.product.id)!);
  const productIds = goods.map((row) => row.product.id);
  const get = async (path: string) => ((await (await fetch(`${app.url}/api/admin/reports/${path}&productIds=${productIds.join(',')}`, { headers })).json()) as any).data;
  return {
    order,
    hand: (...index: number[]) => handover.handOverItems({ lines: index.map((i) => ({ itemId: items[i]!.id, qty: 1, expectedHandedQty: 0 })), actor: 'admin:test', idempotencyKey: `rn-${order.id}-${index.join('')}` } as any),
    refund: (amount: number) => payments.recordManualRefund({ orderId: order.id, amount, actor: 'admin:test', payeeKind: 'SHOP' }, 'ADMIN'),
    cancel: (index: number) => payments.cancelOrderItem({ orderId: order.id, itemId: items[index]!.id, actor: 'admin:test', refund: true, role: 'ADMIN' }),
    report: async () => {
      const { totals, series } = await get('revenue?period=6m');
      const rows = (await get('products?period=6m')) as any[];
      const byProduct = productIds.map((id) => { const row = rows.find((entry) => entry.productId === id); return row ? [row.soldAmount, row.returnedAmount, row.netAmount] : null; });
      expect(rows.reduce((sum, row) => sum + row.netAmount, 0)).toBe(totals.net);
      return { sold: totals.sold, returned: totals.returned, net: totals.net, byProduct, series: series as any[] };
    },
  };
}

it('олгосны дараа буцаасан мөнгө цэвэр дүнгээс хасагдаж, бараануудад дүнгээр нь хуваагдана', async () => {
  const one = await paidOrder([20_000, 10_000]);
  await one.hand(0, 1);
  await one.refund(6_000);
  expect(await one.report()).toMatchObject({ sold: 30_000, returned: 6_000, net: 24_000, byProduct: [[20_000, 4_000, 16_000], [10_000, 2_000, 8_000]] });
  await one.refund(1);
  const again = await one.report();
  expect(again).toMatchObject({ returned: 6_001, net: 23_999 });
});

it('олгохоос өмнөх цуцлалт, буцаалт цэвэр дүнг бууруулахгүй', async () => {
  const before = await paidOrder([20_000, 30_000]);
  await before.cancel(1);
  await before.hand(0);
  expect(await before.report()).toMatchObject({ sold: 20_000, returned: 0, net: 20_000, byProduct: [[20_000, 0, 20_000], null] });
  // Нэг бараа нь олгогдсон, нөгөө нь олгогдоогүй байхдаа цуцлагдсан.
  const after = await paidOrder([20_000, 30_000]);
  await after.hand(0);
  await after.cancel(1);
  expect(await after.report()).toMatchObject({ sold: 20_000, returned: 0, net: 20_000 });
  const none = await paidOrder([15_000]);
  await none.cancel(0);
  expect(await none.report()).toMatchObject({ sold: 0, returned: 0, net: 0 });
});

it('илүү төлсөн мөнгийг буцаасан нь борлуулалтын буцаалт биш', async () => {
  const twice = await paidOrder([20_000], 20_000);
  await twice.hand(0);
  await twice.refund(20_000);
  expect(await twice.report()).toMatchObject({ sold: 20_000, returned: 0, net: 20_000 });
  await twice.refund(3_000);
  expect(await twice.report()).toMatchObject({ returned: 3_000, net: 17_000 });
});

it('буцаасан сардаа тоологдоно: олголт нь өмнөх сард, эсвэл тайлангийн хугацаанаас өмнө байсан ч', async () => {
  const old = await paidOrder([20_000]);
  await old.hand(0);
  const past = new Date(); past.setUTCDate(1); past.setUTCMonth(past.getUTCMonth() - 1); past.setUTCDate(10);
  const move = async (at: Date) => {
    await prisma.auditLog.updateMany({ where: { entityId: old.order.id, action: { in: ['HANDOVER', 'HANDOVER_PARTIAL'] } }, data: { createdAt: at } });
    await prisma.orderItem.updateMany({ where: { orderId: old.order.id }, data: { handedOverAt: at } });
  };
  await move(past);
  await old.refund(5_000);
  const { series } = await old.report();
  expect(series.slice(-2).map((row) => [row.sold, row.returned, row.net])).toEqual([[20_000, 0, 20_000], [0, 5_000, -5_000]]);
  await move(new Date('2025-01-10T04:00:00Z'));
  expect(await old.report()).toMatchObject({ sold: 0, returned: 5_000, net: -5_000 });
});
