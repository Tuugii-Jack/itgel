import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/prisma.js';
import { startApp } from './helpers/httpApp.js';
import { seedAdmin, seedCatalog } from './helpers/seedAdmin.js';

/** Шат урагшлуулах, буцаах: хариу нь тасарсны дараа дахин дарах, хоёр ажилтан зэрэг дарах нь хоёр алхам биш. */
describe('шат, төлөв нэг удаад нэг алхам', () => {
  let app: Awaited<ReturnType<typeof startApp>>;
  let admin: Awaited<ReturnType<typeof seedAdmin>>;
  beforeAll(async () => { app = await startApp(); admin = await seedAdmin('ADMIN'); });
  afterAll(async () => { await app.close(); });
  const post = async (path: string, body?: unknown) => {
    const response = await fetch(`${app.url}/api/admin${path}`, { method: 'POST', headers: admin.headers, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: response.status, error: ((await response.json()) as { error?: { message: string } }).error?.message };
  };
  const batchOf = () => prisma.batch.create({ data: { name: `Багц ${randomUUID().slice(0, 6)}`, stage: 'IN_TRANSIT' } });
  const stage = async (id: string) => (await prisma.batch.findUniqueOrThrow({ where: { id } })).stage;

  it('багцыг урагшлуулах: харсан шат нь өөрчлөгдсөн бол 409, хоёр шат алгасахгүй', async () => {
    const { id } = await batchOf();
    expect((await post(`/batches/${id}/advance`, { from: 'IN_TRANSIT' })).status).toBe(200);
    const again = await post(`/batches/${id}/advance`, { from: 'IN_TRANSIT' });
    expect(again).toEqual({ status: 409, error: 'Багц аль хэдийн «Агуулахад» шатанд байна. Шалгаад дахин дарна уу.' });
    expect(await stage(id)).toBe('AT_WAREHOUSE');
    expect((await post(`/batches/${id}/stage/revert`, { from: 'DONE' })).status).toBe(409);
    expect((await post(`/batches/${id}/stage/revert`, { from: 'AT_WAREHOUSE' })).status).toBe(200);
    expect(await stage(id)).toBe('IN_TRANSIT');
  });

  it('хоёр ажилтан зэрэг дарахад нэг нь л урагшлуулна; `from`-гүй хуучин хуудас өмнөх шигээ', async () => {
    const { id } = await batchOf();
    const replies = await Promise.all([post(`/batches/${id}/advance`, { from: 'IN_TRANSIT' }), post(`/batches/${id}/advance`, { from: 'IN_TRANSIT' })]);
    expect(replies.map((reply) => reply.status).sort()).toEqual([200, 409]);
    expect(await stage(id)).toBe('AT_WAREHOUSE');
    expect((await post(`/batches/${id}/advance`)).status).toBe(200);
    expect(await stage(id)).toBe('DONE');
  });

  it('захиалгын төлөв буцаах ч адил', async () => {
    const catalog = await seedCatalog();
    const order = await prisma.order.create({ data: {
      code: `SO-${randomUUID().slice(0, 6).toUpperCase()}`, customerId: catalog.customer.id, subtotal: 1000, paidAmount: 1000, dueAmount: 0, status: 'IN_TRANSIT', confirmedAt: new Date(), inTransitAt: new Date(),
      items: { create: { productId: catalog.product.id, roundId: catalog.round.id, nameSnapshot: 'x', qty: 1, unitPrice: 1000, costPriceSnapshot: 1 } },
    } });
    const now = async () => (await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status;
    expect((await post(`/orders/${order.id}/status/revert`, { from: 'IN_TRANSIT' })).status).toBe(200);
    const after = await now();
    expect(after).not.toBe('IN_TRANSIT');
    expect((await post(`/orders/${order.id}/status/revert`, { from: 'IN_TRANSIT' })).status).toBe(409);
    expect(await now()).toBe(after);
  });
});
