import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomIp, startApp } from './helpers/httpApp.js';
import { seedAdmin, seedCatalog } from './helpers/seedAdmin.js';
import { prisma } from '../src/prisma.js';

/** «Лизингийн үлдэгдэл» зөвхөн лизингийн дансны өр. Дэлгүүрийн дансанд төлсөн энгийн захиалгын барааны үнэ энд орохгүй. */
let app: { url: string; close: () => Promise<void> };
let staff: Record<string, string>;
beforeAll(async () => {
  app = await startApp();
  staff = (await seedAdmin('STAFF')).headers;
});
afterAll(async () => { await app?.close(); });

const get = async (path: string) => {
  const res = await fetch(`${app.url}/api/admin${path}`, { headers: { 'X-Forwarded-For': randomIp(), ...staff } });
  const json = (await res.json()) as { data: any; error?: { message: string } };
  expect(json.error?.message ?? '').toBe('');
  return json.data;
};

const PRICE = 50_000, FEE = 5_000;
type Kind = 'SHOP' | 'LEASING' | 'RESALE';
async function person() {
  const { customer } = await seedCatalog(), name = `Хүн ${customer.id.slice(-10)}`;
  await prisma.customer.update({ where: { id: customer.id }, data: { name } });
  /** Ирсэн, олгоогүй нэг бараа. `paid` — барааны үнэ (лизингт шимтгэл, үндсэн)-д орсон мөнгө. */
  const order = async (kind: Kind, paid: number, cargo = 0) => {
    const { round, product, t } = await seedCatalog(), payeeKind = kind === 'SHOP' ? 'SHOP' as const : 'LEASING' as const, fee = kind === 'LEASING' ? FEE : 0;
    await prisma.productRound.update({ where: { id: round.id }, data: { cargoFee: cargo } });
    const made = await prisma.order.create({ data: {
      code: `LD-${t.toUpperCase()}`, customerId: customer.id, status: 'ARRIVED', fulfilment: 'PICKUP', isLeasing: kind === 'LEASING', payeeKind, leasingFee: fee,
      subtotal: PRICE, cargoFee: cargo, paidAmount: paid, shopPaidAmount: kind === 'SHOP' ? paid : 0, dueAmount: PRICE + fee + cargo - paid,
      ...(paid > 0 && { payments: { create: { kind: 'PAYMENT', amount: paid, method: 'QPAY', payeeKind, actor: 'system:qpay' } } }),
      items: { create: { roundId: round.id, productId: product.id, nameSnapshot: `Ор ${t}`, qty: 1, arrivedQty: 1, arrivedAt: new Date(), unitPrice: PRICE, costPriceSnapshot: 1, stockHold: 'CONSUMED', fulfilment: 'PICKUP' } },
    } });
    return made.id;
  };
  /** Олгох хуудас: нийт, захиалга, бараа бүрийн [дэлгүүр, лизинг]. «Захиалга», «Хүлээж байгаа» жагсаалтын мөр: [дэлгүүр, лизинг, нийт]. */
  const dues = async () => {
    const [one] = await get(`/handover/customer?id=${customer.id}`), pair = (row: any) => [row.shopDueAmount, row.leasingDueAmount];
    const [row] = await get(`/orders/people?tab=arrived&q=${encodeURIComponent(name)}`);
    return {
      totals: pair(one.totals),
      orders: Object.fromEntries(one.orders.map((order: any) => [order.orderId, pair(order)])),
      items: Object.fromEntries(one.items.map((item: any) => [item.orderId, pair(item)])),
      row: [row.shopDue, row.leasingDue, row.due],
    };
  };
  return { order, dues };
}

describe('лизинггүй хүн', () => {
  it('бүрэн төлсөн: лизингийн үлдэгдэл 0', async () => {
    const one = await person(), id = await one.order('SHOP', PRICE);
    expect(await one.dues()).toEqual({ totals: [0, 0], orders: { [id]: [0, 0] }, items: { [id]: [0, 0] }, row: [0, 0, 0] });
  });

  it('карго нь үлдсэн: зөвхөн карго, дэлгүүрт', async () => {
    const one = await person(), id = await one.order('SHOP', PRICE, 18_000);
    expect(await one.dues()).toEqual({ totals: [18_000, 0], orders: { [id]: [18_000, 0] }, items: { [id]: [18_000, 0] }, row: [18_000, 0, 18_000] });
  });

  it('барааны үнээ дутуу төлсөн ч дэлгүүрийн үлдэгдэл л', async () => {
    const one = await person(), id = await one.order('SHOP', 20_000);
    expect(await one.dues()).toEqual({ totals: [30_000, 0], orders: { [id]: [30_000, 0] }, items: { [id]: [30_000, 0] }, row: [30_000, 0, 30_000] });
  });
});

describe('лизингийн данс', () => {
  it('лизинг ба энгийн захиалгатай хүн: зөвхөн лизингийнх нь үлдэгдэл, карго нь дэлгүүрт', async () => {
    const one = await person();
    const paid = await one.order('SHOP', PRICE), cargo = await one.order('SHOP', PRICE, 18_000), leasing = await one.order('LEASING', FEE + 10_000, 7_000);
    const each = { [paid]: [0, 0], [cargo]: [18_000, 0], [leasing]: [7_000, 40_000] };
    expect(await one.dues()).toEqual({ totals: [25_000, 40_000], orders: each, items: each, row: [25_000, 40_000, 65_000] });
  });

  it('лизингээ бүрэн төлсөн бол 0, карго нь хэвээр', async () => {
    const one = await person(), id = await one.order('LEASING', FEE + PRICE, 7_000);
    expect(await one.dues()).toEqual({ totals: [7_000, 0], orders: { [id]: [7_000, 0] }, items: { [id]: [7_000, 0] }, row: [7_000, 0, 7_000] });
  });

  it('лизингийн эзний бэлэн бараа: төлөөгүй бол «бүрэн төлсөн» болж харагдахгүй, төлсөн бол 0', async () => {
    const one = await person(), id = await one.order('RESALE', 20_000);
    expect(await one.dues()).toEqual({ totals: [0, 30_000], orders: { [id]: [0, 30_000] }, items: { [id]: [0, 30_000] }, row: [0, 30_000, 30_000] });
    const other = await person(), paid = await other.order('RESALE', PRICE);
    expect(await other.dues()).toEqual({ totals: [0, 0], orders: { [paid]: [0, 0] }, items: { [paid]: [0, 0] }, row: [0, 0, 0] });
  });
});
