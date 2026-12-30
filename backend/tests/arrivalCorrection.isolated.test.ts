import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/prisma.js';
import { startApp } from './helpers/httpApp.js';
import { seedAdmin, seedCatalog } from './helpers/seedAdmin.js';

/** Нийт ирсэн тоог хоёр ажилтан зэрэг засах: сүүлийнх нь эхнийхийг чимээгүй дарахгүй. */
describe('нийт ирсэн тоог засах', () => {
  let app: Awaited<ReturnType<typeof startApp>>;
  let one: Awaited<ReturnType<typeof seedAdmin>>;
  let two: Awaited<ReturnType<typeof seedAdmin>>;
  beforeAll(async () => { app = await startApp(); [one, two] = [await seedAdmin('ADMIN'), await seedAdmin('ADMIN')]; });
  afterAll(async () => { await app.close(); });

  const call = async (who: typeof one, method: string, path: string, body?: unknown) => {
    const res = await fetch(`${app.url}/api/admin/batches${path}`, { method, headers: who.headers, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, ...((await res.json()) as { data?: any; error?: { message: string; details?: any } }) };
  };
  const batchOf = async (qty: number) => {
    const { customer, round, product, t } = await seedCatalog();
    const batch = await prisma.batch.create({ data: { name: `Багц ${t}`, stage: 'IN_TRANSIT' } });
    await prisma.productRound.update({ where: { id: round.id }, data: { batchId: batch.id, status: 'CLOSED', closeAt: new Date(Date.now() - 86_400_000) } });
    for (let i = 0; i < qty; i += 1) {
      await prisma.order.create({ data: {
        code: `AC-${t.toUpperCase()}${i}`, customerId: customer.id, status: 'IN_TRANSIT', subtotal: 20_000, paidAmount: 20_000, dueAmount: 0, batchId: batch.id, createdAt: new Date(Date.now() - (qty - i) * 60_000),
        items: { create: { roundId: round.id, productId: product.id, nameSnapshot: product.name, qty: 1, unitPrice: 20_000, costPriceSnapshot: 10_000, selections: { Өнгө: 'Хар' } } },
      } });
    }
    const line = { roundId: round.id, selections: { Өнгө: 'Хар' } };
    const shown = async (who = one) => (await call(who, 'GET', `/${batch.id}`)).data.products[0].variants[0].arrivedQty as number;
    const correct = (who: typeof one, arrivedQty: number, seen: number | undefined, reason?: string) =>
      call(who, 'POST', `/${batch.id}/arrivals`, { lines: [{ ...line, arrivedQty }], reason, ...(seen === undefined ? {} : { seen: [{ ...line, arrivedQty: seen }] }) });
    return { shown, correct };
  };

  it('дэлгэц дээр харсан тоо хэвээр бол засагдана', async () => {
    const { shown, correct } = await batchOf(5);
    expect((await correct(one, 3, await shown())).status).toBe(200);
    expect(await shown()).toBe(3);
    expect((await correct(one, 2, 3, 'Буруу тоолсон')).status).toBe(200);
    expect(await shown()).toBe(2);
  });

  it('өөр хүн түрүүлж зассан бол 409, шинэ тоог хэлнэ, юу ч өөрчлөхгүй', async () => {
    const { shown, correct } = await batchOf(5);
    const [seenOne, seenTwo] = [await shown(one), await shown(two)];
    expect((await correct(one, 4, seenOne)).status).toBe(200);
    const late = await correct(two, 1, seenTwo, 'Буруу тоолсон');
    expect(late.status).toBe(409);
    expect(late.error?.details).toMatchObject({ seen: 0, current: 4 });
    expect(late.error?.message).toMatch(/одоо 4/);
    expect(await shown()).toBe(4);
    expect((await correct(two, 1, 4, 'Дахин тоолсон')).status).toBe(200);
    expect(await shown()).toBe(1);
  });

  it('яг зэрэг дарахад нэг нь л хадгалагдана', async () => {
    const { shown, correct } = await batchOf(5);
    const replies = await Promise.all([correct(one, 4, 0, 'Тоолсон'), correct(two, 2, 0, 'Тоолсон')]);
    expect(replies.map((reply) => reply.status).sort()).toEqual([200, 409]);
    expect(await shown()).toBe(replies[0]!.status === 200 ? 4 : 2);
  });

  it('багасгахад шалтгаан шаардах дүрэм, харсан тоогүй хуучин хуудас хэвээр', async () => {
    const { shown, correct } = await batchOf(3);
    expect((await correct(one, 3, undefined)).status).toBe(200);
    expect((await correct(one, 1, 3)).status).toBeGreaterThanOrEqual(400);
    expect(await shown()).toBe(3);
  });
});
