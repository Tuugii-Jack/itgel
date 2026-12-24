import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { prisma } from '../src/prisma.js';
import { seedAdmin, seedCatalog } from './helpers/seedAdmin.js';
import { startApp } from './helpers/httpApp.js';
let server: Awaited<ReturnType<typeof startApp>>;
beforeAll(async () => { server = await startApp(); });
afterAll(async () => { await server?.close(); });
async function fixture() {
  const catalog = await seedCatalog();
  await prisma.productRound.update({ where: { id: catalog.round.id }, data: { closeAt: new Date(Date.now() + 86_400_000) } });
  return catalog;
}
async function submit(body: unknown, role: 'ADMIN' | 'STAFF' = 'ADMIN') {
  const admin = await seedAdmin(role);
  const response = await fetch(server.url + '/api/admin/orders', { method: 'POST', headers: admin.headers, body: JSON.stringify(body) });
  const json = await response.json() as { data: { id: string; customer: { id: string } } };
  return { status: response.status, json };
}
describe('админы хялбар захиалга үүсгэх', () => {
  it('утас дангаар шинэ хэрэглэгч үүсгэж, анхдагчаар орлого бүртгэхгүй', async () => {
    const seed = await fixture(); const phone = seed.customer.phone!;
    await prisma.customer.update({ where: { id: seed.customer.id }, data: { phone: null } });
    const result = await submit({ phone, name: 'Утасны хэрэглэгч', items: [{ productId: seed.round.id, qty: 1 }] });
    expect(result.status).toBe(201);
    const order = await prisma.order.findUniqueOrThrow({ where: { id: result.json.data.id }, include: { customer: true, payments: true } });
    expect(order.customer.phone).toBe(phone); expect(order.customer.email).toBeNull();
    expect(order.status).toBe('NEW'); expect(order.paidAmount).toBe(0); expect(order.payments).toHaveLength(0);
  });
  it('өмнө бүртгэгдсэн утсыг дахин хэрэглэгч үүсгэлгүй ашиглана', async () => {
    const seed = await fixture();
    const result = await submit({ phone: seed.customer.phone, items: [{ productId: seed.round.id, qty: 1 }] });
    expect(result.status).toBe(201);
    expect(result.json.data.customer.id).toBe(seed.customer.id);
    expect(await prisma.customer.count({ where: { phone: seed.customer.phone } })).toBe(1);
  });
  it('бүртгэлтэй хүний нэрийг солихгүй, нэргүй бол нөхнө', async () => {
    const seed = await fixture(); const phone = seed.customer.phone;
    const nameOf = async () => (await prisma.customer.findUniqueOrThrow({ where: { id: seed.customer.id } })).name;
    const order = (name: string) => submit({ phone, name, items: [{ productId: seed.round.id, qty: 1 }] });
    await prisma.customer.update({ where: { id: seed.customer.id }, data: { name: null } });
    expect((await order('Анхны нэр')).status).toBe(201);
    expect(await nameOf()).toBe('Анхны нэр');
    expect((await order('Өөр нэр')).status).toBe(201);
    expect(await nameOf()).toBe('Анхны нэр');
  });
  it('утас ба и-мэйл өөр бүртгэл заахад нийлүүлж захиалга үүсгэхгүй', async () => {
    const seed = await fixture();
    const other = await prisma.customer.create({ data: { email: randomUUID() + '@ui.itgel.test' } });
    const result = await submit({ email: other.email, phone: seed.customer.phone, items: [{ productId: seed.round.id, qty: 1 }] });
    expect(result.status).toBe(409);
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: seed.customer.id } })).email).toBeNull();
    expect(await prisma.order.count({ where: { customerId: other.id } })).toBe(0);
  });
  it('и-мэйлээр олдсон, утас нь баталгаажаагүй бүртгэлд утас холбохгүй, 409 буцаана', async () => {
    const seed = await fixture(); const phone = seed.customer.phone!;
    await prisma.customer.update({ where: { id: seed.customer.id }, data: { phone: null } });
    for (const existing of [{ phone: null }, { phone }]) {
      const account = await prisma.customer.create({ data: { email: randomUUID() + '@ui.itgel.test', ...existing } });
      const result = await submit({ email: account.email, phone, items: [{ productId: seed.round.id, qty: 1 }] });
      expect(result.status).toBe(409);
      const after = await prisma.customer.findUniqueOrThrow({ where: { id: account.id } });
      expect(after.phone).toBe(existing.phone); expect(after.phoneVerifiedAt).toBeNull();
      expect(await prisma.order.count({ where: { customerId: account.id } })).toBe(0);
      // Админ бүртгэлийг өөрөө сонговол захиалга үүснэ, утас мөн л өөрчлөгдөхгүй.
      const picked = await submit({ customerId: account.id, items: [{ productId: seed.round.id, qty: 1 }] });
      expect(picked.status).toBe(201);
      expect((await prisma.customer.findUniqueOrThrow({ where: { id: account.id } })).phoneVerifiedAt).toBeNull();
    }
  });
  it('и-мэйлээр олдсон бүртгэлийн баталгаажсан утсыг өөр дугаараар солихгүй', async () => {
    const seed = await fixture(); const phone = seed.customer.phone!;
    await prisma.customer.update({ where: { id: seed.customer.id }, data: { phone: null } });
    const account = await prisma.customer.create({ data: { email: randomUUID() + '@ui.itgel.test', phone, phoneVerifiedAt: new Date() } });
    const other = '6' + phone.slice(1);
    const refused = await submit({ email: account.email, phone: other, items: [{ productId: seed.round.id, qty: 1 }] });
    expect(refused.status).toBe(409);
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: account.id } })).phone).toBe(phone);
    const same = await submit({ email: account.email, phone, items: [{ productId: seed.round.id, qty: 1 }] });
    expect(same.status).toBe(201);
    expect(same.json.data.customer.id).toBe(account.id);
  });
  it('QPay төлбөрөөс өмнө гараар бэлэн орлого бүртгэхийг хориглоно', async () => {
    const seed = await fixture();
    const result = await submit({ customerId: seed.customer.id, status: 'CONFIRMED', markPaid: true, items: [{ productId: seed.round.id, qty: 1 }] });
    expect(result.status).toBe(409);
    expect(await prisma.order.count({ where: { customerId: seed.customer.id } })).toBe(0);
  });
  it('төлбөр, цуцлалтын дараа барааны мөрүүдийн дараалал солигдохгүй', async () => {
    const seed = await fixture();
    const made = await submit({ customerId: seed.customer.id, items: [1, 2, 3].map((qty) => ({ productId: seed.round.id, qty })) });
    expect(made.status).toBe(201);
    const admin = await seedAdmin('ADMIN'); const id = made.json.data.id;
    const order = async () => ((await (await fetch(`${server.url}/api/admin/orders/${id}`, { headers: admin.headers })).json()) as { data: { items: { id: string; qty: number }[] } }).data.items.map((item) => item.qty);
    expect(await order()).toEqual([1, 2, 3]);
    // Мөр шинэчлэгдмэгц PostgreSQL түүнийг хүснэгтийн төгсгөлд бичдэг: дараалал заагаагүй уншилт солигдоно.
    await prisma.orderItem.updateMany({ where: { orderId: id, qty: 1 }, data: { stockHold: 'DEMAND' } });
    expect(await order()).toEqual([1, 2, 3]);
  });
  it('туслах админд үүсгэх эрх олгохгүй, холбоо барихгүй хүсэлтийг хориглоно', async () => {
    const seed = await fixture();
    const body = { customerId: seed.customer.id, items: [{ productId: seed.round.id, qty: 1 }] };
    expect((await submit(body, 'STAFF')).status).toBe(403);
    expect((await submit({ items: body.items })).status).toBe(400);
  });
});
