import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/prisma.js';
import { startApp } from './helpers/httpApp.js';
import { seedAdmin, seedCatalog } from './helpers/seedAdmin.js';

/** Төлөв урагшлуулах, буцаах: хариу нь тасарсны дараа дахин дарах, хоёр ажилтан зэрэг дарах нь хоёр алхам биш. */
describe('шат, төлөв нэг удаад нэг алхам', () => {
  let app: Awaited<ReturnType<typeof startApp>>;
  let admin: Awaited<ReturnType<typeof seedAdmin>>;
  beforeAll(async () => { app = await startApp(); admin = await seedAdmin('ADMIN'); });
  afterAll(async () => { await app.close(); });
  const post = async (path: string, body?: unknown) => {
    const response = await fetch(`${app.url}/api/admin${path}`, { method: 'POST', headers: admin.headers, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: response.status, error: ((await response.json()) as { error?: { message: string } }).error?.message };
  };
  const batchOf = (stage: 'IN_TRANSIT' | 'AT_WAREHOUSE') => prisma.batch.create({ data: { name: `Багц ${randomUUID().slice(0, 6)}`, stage } });
  const stage = async (id: string) => (await prisma.batch.findUniqueOrThrow({ where: { id } })).stage;

  it('багцын шат: гараар урагшлуулах, буцаах хаагдсан; хуучин хуудаснаас хоёр зэрэг дарахад ч шат нь хөдлөхгүй', async () => {
    for (const from of ['IN_TRANSIT', 'AT_WAREHOUSE'] as const) {
      const { id } = await batchOf(from);
      const replies = await Promise.all([post(`/batches/${id}/advance`, { from }), post(`/batches/${id}/advance`), post(`/batches/${id}/stage/revert`, { from }), post(`/batches/${id}/stage/revert`)]);
      for (const reply of replies) expect(reply).toEqual({ status: 410, error: 'Энэ үйлдэл хаагдсан. Хуудсаа шинэчлээд «Ачаа» цэсээс хийнэ үү.' });
      expect(await stage(id)).toBe(from);
    }
  });

  it('захиалгын төлөв буцаах ч адил', async () => {
    const catalog = await seedCatalog();
    const order = await prisma.order.create({ data: {
      code: `SO-${randomUUID().slice(0, 6).toUpperCase()}`, customerId: catalog.customer.id, subtotal: 1000, paidAmount: 1000, dueAmount: 0, status: 'ARRIVED', confirmedAt: new Date(), arrivedAt: new Date(),
      items: { create: { productId: catalog.product.id, roundId: catalog.round.id, nameSnapshot: 'x', qty: 1, unitPrice: 1000, costPriceSnapshot: 1 } },
    } });
    const now = async () => (await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status;
    expect((await post(`/orders/${order.id}/status/revert`, { from: 'ARRIVED' })).status).toBe(200);
    const after = await now();
    expect(after).not.toBe('ARRIVED');
    expect((await post(`/orders/${order.id}/status/revert`, { from: 'ARRIVED' })).status).toBe(409);
    expect(await now()).toBe(after);
  });
});
