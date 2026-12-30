import { afterAll, beforeAll, expect, it } from 'vitest';

/** Захиалсан → Замд → Ирсэн → Авсан. Замд нь зөвхөн ачааны багцад орсноор. Бэлэн бараанд «Замд» шат байхгүй. */
let app: { url: string; close: () => Promise<void> };
let prisma: typeof import('../src/prisma.js').prisma;
let seed: typeof import('./helpers/seedAdmin.js');
let sign: typeof import('../src/lib/jwt.js').signCustomerToken;
beforeAll(async () => {
  ({ prisma } = await import('../src/prisma.js'));
  ({ signCustomerToken: sign } = await import('../src/lib/jwt.js'));
  seed = await import('./helpers/seedAdmin.js');
  app = await (await import('./helpers/httpApp.js')).startApp();
});
afterAll(() => app?.close());

type Stage = { key: string; reached: boolean; current: boolean };
async function stagesOf(closeAt: Date | null, status: 'CONFIRMED' | 'IN_TRANSIT', withCancelledPreorder = false, inBatch = false) {
  const { customer, round, product, t } = await seed.seedCatalog();
  await prisma.productRound.update({ where: { id: round.id }, data: { closeAt, ...(inBatch && { batchId: (await prisma.batch.create({ data: { name: `PP-${t}` } })).id }) } });
  const line = { roundId: round.id, productId: product.id, nameSnapshot: 'x', qty: 1, unitPrice: 5_000, costPriceSnapshot: 1 };
  const other = withCancelledPreorder ? await prisma.productRound.create({ data: { productId: product.id, roundNo: 2, costPrice: 1, sellPrice: 1, closeAt: new Date() } }) : null;
  const order = await prisma.order.create({ data: {
    code: `PP-${t.toUpperCase()}`, customerId: customer.id, status, subtotal: 5_000, paidAmount: 5_000, dueAmount: 0,
    items: { create: [line, ...(other ? [{ ...line, roundId: other.id, cancelledAt: new Date() }] : [])] },
  } });
  const headers = { Authorization: `Bearer ${sign({ sub: customer.id, email: null, phone: customer.phone, tv: customer.tokenVersion })}` };
  const get = async (path: string) => ((await (await fetch(`${app.url}/api${path}`, { headers })).json()) as { data: any }).data;
  const one = (await get(`/orders/${order.code}`)).nextAction.progress as Stage[];
  const list = (await get('/me/orders')).find((row: { code: string }) => row.code === order.code).nextAction.progress as Stage[];
  expect(list, 'жагсаалт, дэлгэрэнгүй хоёр ижил').toEqual(one);
  return { keys: one.map((stage) => stage.key), now: one.find((stage) => stage.current)?.key };
}

it('хаалт дууссан ч багцад ороогүй бараа «Захиалсан»; багцад ормогц «Замд»', async () => {
  const closed = new Date(Date.now() - 86_400_000), keys = ['placed', 'transit', 'arrived', 'handed'];
  // Өмнөх журмаар хаагдангуутаа IN_TRANSIT болсон хуучин захиалга ч.
  expect(await stagesOf(closed, 'IN_TRANSIT')).toEqual({ keys, now: 'placed' });
  expect(await stagesOf(closed, 'IN_TRANSIT', false, true)).toEqual({ keys, now: 'transit' });
});

it('хаалт болоогүй захиалгын барааны дараагийн шат «Замд»; бэлэн бараанд энэ шат байхгүй', async () => {
  expect(await stagesOf(new Date(Date.now() + 86_400_000), 'CONFIRMED')).toEqual({ keys: ['placed', 'transit', 'arrived', 'handed'], now: 'placed' });
  const ready = { keys: ['placed', 'arrived', 'handed'], now: 'placed' };
  expect(await stagesOf(null, 'CONFIRMED')).toEqual(ready);
  expect(await stagesOf(null, 'CONFIRMED', true), 'цуцалсан мөр тооцогдохгүй').toEqual(ready);
});
