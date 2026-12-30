import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/prisma.js';
import { startApp } from './helpers/httpApp.js';
import { seedAdmin, seedCatalog } from './helpers/seedAdmin.js';

/** Буцаалтын хариу замдаа тасарвал ажилтан дахин дардаг: нэг буцаалт хоёр бүртгэгдвэл хүнд хоёр дахин мөнгө шилжинэ. */
describe('гар буцаалт нэг л удаа бүртгэгдэнэ', () => {
  let app: Awaited<ReturnType<typeof startApp>>;
  beforeAll(async () => { app = await startApp(); });
  afterAll(async () => { await app.close(); });

  async function fixture() {
    const catalog = await seedCatalog(); const admin = await seedAdmin('ADMIN');
    const order = await prisma.order.create({ data: {
      code: `RF-${randomUUID().slice(0, 6).toUpperCase()}`, customerId: catalog.customer.id, subtotal: 100_000, paidAmount: 100_000, dueAmount: 0, shopPaidAmount: 100_000, status: 'CONFIRMED',
      items: { create: { productId: catalog.product.id, roundId: catalog.round.id, nameSnapshot: catalog.product.name, qty: 1, unitPrice: 100_000, costPriceSnapshot: 1 } },
      payments: { create: { kind: 'PAYMENT', amount: 100_000, method: 'BANK_TRANSFER', payeeKind: 'SHOP', actor: 'test' } },
    } });
    const refund = async (body: unknown, key?: string, who = admin) => {
      const response = await fetch(`${app.url}/api/admin/orders/${order.id}/payments/refunds`, { method: 'POST', headers: { ...who.headers, ...(key ? { 'Idempotency-Key': key } : {}) }, body: JSON.stringify(body) });
      const json = await response.json() as { data?: { payment: { id: string }; totals: { refundedAmount: number } }; error?: { message: string } };
      return { status: response.status, id: json.data?.payment.id, refunded: json.data?.totals.refundedAmount, error: json.error?.message };
    };
    const saved = () => prisma.payment.findMany({ where: { orderId: order.id, kind: 'REFUND' }, select: { amount: true } }).then((rows) => rows.map((row) => row.amount));
    return { order, refund, saved };
  }

  it('ижил түлхүүртэй дахин, зэрэг ирсэн хүсэлт анхны буцаалтаа буцаана', async () => {
    const f = await fixture(); const key = randomUUID(); const body = { amount: 30_000, method: 'BANK_TRANSFER', note: 'Гэмтэлтэй' };
    const first = await f.refund(body, key);
    expect(first).toMatchObject({ status: 201, refunded: 30_000 });
    expect(await f.refund(body, key)).toEqual(first);
    const other = randomUUID();
    const race = await Promise.all([f.refund(body, other), f.refund(body, other), f.refund(body, other)]);
    expect(new Set(race.map((row) => `${row.status} ${row.id}`)).size).toBe(1);
    expect(await f.saved()).toEqual([30_000, 30_000]);
    expect(await prisma.order.findUniqueOrThrow({ where: { id: f.order.id } })).toMatchObject({ refundedAmount: 60_000 });
  });

  it('түлхүүр нь ижил ч дүн, захиалга, ажилтан өөр бол өмнөхийг буцаахгүй', async () => {
    const f = await fixture(), g = await fixture(); const key = randomUUID();
    expect((await f.refund({ amount: 10_000 }, key)).status).toBe(201);
    expect((await f.refund({ amount: 20_000 }, key)).status).toBe(409);
    const own = await seedAdmin('ADMIN');
    expect((await f.refund({ amount: 5_000 }, key, own)).status).toBe(201);
    expect((await g.refund({ amount: 10_000 }, key, own)).status).toBe(409);
    expect(await f.saved()).toEqual([10_000, 5_000]);
    expect(await g.saved()).toEqual([]);
  });

  it('татгалзсан хүсэлт түлхүүрээ эзлэхгүй; түлхүүргүй хуучин хуудас өмнөх шигээ', async () => {
    const f = await fixture(); const key = randomUUID();
    expect((await f.refund({ amount: 100_001 }, key)).status).toBe(409);
    expect((await f.refund({ amount: 100_000 }, key)).status).toBe(201);
    const g = await fixture();
    for (let i = 0; i < 2; i += 1) expect((await g.refund({ amount: 10_000 })).status).toBe(201);
    expect(await g.saved()).toEqual([10_000, 10_000]);
  });
});
