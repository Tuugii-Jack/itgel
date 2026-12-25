import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/prisma.js';
import { phonePool } from './helpers/phones.js';
import { startApp } from './helpers/httpApp.js';
import { seedAdmin, seedCatalog } from './helpers/seedAdmin.js';

const phoneOf = await phonePool();

/** Ажилтан «Захиалга үүсгэх»-ийг дахин дарах: хариу нь тасарсан, 5 удаа дарсан. Нэг маягт — нэг захиалга. */
describe('админы захиалга давхардахгүй', () => {
  let app: Awaited<ReturnType<typeof startApp>>;
  let admin: Awaited<ReturnType<typeof seedAdmin>>;
  beforeAll(async () => { app = await startApp(); admin = await seedAdmin('ADMIN'); });
  afterAll(async () => { await app.close(); });

  type Reply = { status: number; data?: { id: string; code: string; status: string }; error?: { code: string; message: string; details?: { code?: string; orderCode?: string } } };
  const create = async (body: unknown, key?: string, who = admin): Promise<Reply> => {
    const res = await fetch(`${app.url}/api/admin/orders`, { method: 'POST', headers: { ...who.headers, ...(key ? { 'Idempotency-Key': key } : {}) }, body: JSON.stringify(body) });
    return { status: res.status, ...((await res.json()) as object) };
  };
  const catalog = async () => {
    const seeded = await seedCatalog();
    await prisma.productRound.update({ where: { id: seeded.round.id }, data: { closeAt: new Date(Date.now() + 7 * 86_400_000) } });
    return { ...seeded, body: { customerId: seeded.customer.id, items: [{ productId: seeded.round.id, qty: 1 }] }, orders: () => prisma.order.count({ where: { customerId: seeded.customer.id } }) };
  };
  const ready = async (stock: number) => {
    const seeded = await catalog();
    await prisma.productRound.update({ where: { id: seeded.round.id }, data: { closeAt: null, stock, available: stock } });
    return { ...seeded, left: async () => (await prisma.productRound.findUniqueOrThrow({ where: { id: seeded.round.id } })).available };
  };

  it('хариу нь тасраад дахин дарахад анхны захиалгаа авна', async () => {
    const { body, orders } = await catalog();
    const key = randomUUID();
    const first = await create(body, key);
    const again = await create(body, key);
    expect([first.status, again.status]).toEqual([201, 201]);
    expect(again.data).toMatchObject({ id: first.data!.id, code: first.data!.code });
    expect(await orders()).toBe(1);
  });

  it('зэрэг 5 даралт: нэг захиалга, нөөц нэг удаа хасагдана', async () => {
    const { body, orders, left } = await ready(3);
    const key = randomUUID();
    const replies = await Promise.all(Array.from({ length: 5 }, () => create(body, key)));
    expect(replies.map((reply) => reply.status)).toEqual([201, 201, 201, 201, 201]);
    expect(new Set(replies.map((reply) => reply.data!.id)).size).toBe(1);
    expect([await orders(), await left()]).toEqual([1, 2]);
  });

  it('сүүлийн ширхгийг өөрөө авсан захиалгыг давтахад «үлдэгдэл хүрэхгүй» гэж хэлэхгүй', async () => {
    const { body, orders, left } = await ready(1);
    const key = randomUUID();
    const first = await create(body, key);
    expect((await create(body, key)).data?.id).toBe(first.data!.id);
    expect([await orders(), await left()]).toEqual([1, 0]);
  });

  it('шинэ хэрэглэгч бичсэн маягтыг зэрэг 5 дарахад нэг хэрэглэгч, нэг захиалга', async () => {
    const { round } = await catalog();
    const phone = phoneOf();
    const key = randomUUID();
    const replies = await Promise.all(Array.from({ length: 5 }, () => create({ phone, name: 'Шинэ хүн', items: [{ productId: round.id, qty: 1 }] }, key)));
    expect(replies.map((reply) => reply.status)).toEqual([201, 201, 201, 201, 201]);
    expect(await prisma.order.count({ where: { customer: { phone } } })).toBe(1);
  });

  it('«Төлөөгүй ч баталгаажуулах» зэрэг дарахад нэг удаа баталгаажна', async () => {
    const { body, orders } = await catalog();
    const key = randomUUID();
    const replies = await Promise.all(Array.from({ length: 5 }, () => create({ ...body, status: 'CONFIRMED' }, key)));
    expect(await orders()).toBe(1);
    expect(replies.map((reply) => reply.data?.status)).toEqual(Array(5).fill(replies[0]!.data!.status));
    expect(replies[0]!.data!.status).not.toBe('NEW');
    expect(await prisma.auditLog.count({ where: { entityId: replies[0]!.data!.id, action: 'STATUS_CHANGE' } })).toBe(1);
  });

  it('үүсээд баталгаажихаасаа өмнө тасарсан бол дахин дарахад гүйцээнэ', async () => {
    const { body, orders } = await catalog();
    const key = randomUUID();
    const first = await create({ ...body, status: 'CONFIRMED' }, key);
    await prisma.order.update({ where: { id: first.data!.id }, data: { status: 'NEW', confirmedAt: null } });
    expect((await create({ ...body, status: 'CONFIRMED' }, key)).data).toMatchObject({ id: first.data!.id, status: first.data!.status });
    expect(await orders()).toBe(1);
  });

  it('ажилтан дараа нь цуцалсан захиалгыг давталт сэргээхгүй', async () => {
    const { body } = await catalog();
    const key = randomUUID();
    const first = await create({ ...body, status: 'CONFIRMED' }, key);
    await prisma.order.update({ where: { id: first.data!.id }, data: { status: 'CANCELLED' } });
    expect((await create({ ...body, status: 'CONFIRMED' }, key)).data).toMatchObject({ id: first.data!.id, status: 'CANCELLED' });
  });

  it('хоёр tab: өөр түлхүүртэй маягт бүр өөрийн захиалгатай; нэг түлхүүр өөр агуулгад ашиглагдахгүй', async () => {
    const { body, orders } = await catalog();
    const key = randomUUID();
    const [first, second] = await Promise.all([create(body, key), create(body, randomUUID())]);
    expect(first.data!.id).not.toBe(second.data!.id);
    const changed = await create({ ...body, items: [{ ...body.items[0], qty: 2 }] }, key);
    expect(changed.status).toBe(409);
    expect(changed.error?.details).toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED', orderCode: first.data!.code });
    expect(await orders()).toBe(2);
  });

  it('өөр ажилтны ижил түлхүүр бусдын захиалгыг харуулахгүй', async () => {
    const { body } = await catalog();
    const key = randomUUID();
    const first = await create(body, key);
    const other = await create(body, key, await seedAdmin('ADMIN'));
    expect(other.data!.id).not.toBe(first.data!.id);
  });

  it('бүтэлгүйтсэн оролдлого түлхүүрээ эзлэхгүй: засаад дахин дарахад үүснэ', async () => {
    const { body, orders, round } = await ready(0);
    const key = randomUUID();
    expect((await create(body, key)).status).toBe(409);
    await prisma.productRound.update({ where: { id: round.id }, data: { stock: 1, available: 1 } });
    expect((await create(body, key)).status).toBe(201);
    expect(await orders()).toBe(1);
  });

  it('түлхүүргүй хуучин хуудас өмнөхөөрөө ажиллана; буруу түлхүүр 400; STAFF-д хориотой хэвээр', async () => {
    const { body, orders } = await catalog();
    expect((await create(body)).status).toBe(201);
    expect((await create(body)).status).toBe(201);
    expect(await orders()).toBe(2);
    expect((await create(body, 'x')).status).toBe(400);
    expect((await create(body, randomUUID(), await seedAdmin('STAFF'))).status).toBe(403);
  });
});
