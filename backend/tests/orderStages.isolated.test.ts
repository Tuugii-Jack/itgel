import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/prisma.js';
import { randomIp, startApp } from './helpers/httpApp.js';
import { seedAdmin, seedCatalog } from './helpers/seedAdmin.js';

/** Идэвхтэй, Дууссан, Цуцлагдсан: гараар тэмдэглэдэггүй, бараа ба төлбөрөөс өөрөө гарна. */
type Headers = Record<string, string>;
let app: Awaited<ReturnType<typeof startApp>>;
let admin: Headers;
let staff: Headers;
beforeAll(async () => { app = await startApp(); admin = (await seedAdmin('ADMIN')).headers; staff = (await seedAdmin('STAFF')).headers; });
afterAll(async () => { await app.close(); });

const get = async (path: string, headers = admin) => {
  const response = await fetch(`${app.url}/api${path}`, { headers: { 'X-Forwarded-For': randomIp(), ...headers } });
  const json = (await response.json()) as { data: any; meta?: any };
  return { status: response.status, data: json.data, meta: json.meta };
};
const DAY = 86_400_000, ago = (days: number) => new Date(Date.now() - days * DAY);
type Line = { qty?: number; arrived?: number; handed?: number; at?: Date | null; cancelled?: boolean; fulfilment?: 'PICKUP' | 'DELIVERY'; name?: string };
/** `paidAt` — төлсөн цаг. Барааны нэгж үнэ 10,000. */
async function order(lines: Line[], { paid, paidAt = ago(5), courier, ...extra }: Record<string, unknown> & { paid?: number; paidAt?: Date; courier?: string } = {}) {
  const { customer, round, product, t } = await seedCatalog();
  const subtotal = lines.filter((line) => !line.cancelled).reduce((sum, line) => sum + (line.qty ?? 1) * 10_000, 0), money = paid ?? subtotal;
  const made = await prisma.order.create({ data: {
    code: `OS-${t.toUpperCase()}`, customerId: customer.id, status: 'ARRIVED', subtotal, paidAmount: money, shopPaidAmount: money, dueAmount: subtotal - money,
    ...(money > 0 && { payments: { create: { kind: 'PAYMENT', amount: money, method: 'QPAY', payeeKind: 'SHOP', actor: 'test', createdAt: paidAt } } }),
    ...(courier && { delivery: { create: { district: 'Баянгол', scheduledDay: ago(3), status: 'DELIVERED', courierName: courier } } }),
    items: { create: lines.map((line, i) => { const qty = line.qty ?? 1, handed = line.handed ?? 0; return {
      roundId: round.id, productId: product.id, nameSnapshot: line.name ?? `Бараа ${i + 1}`, qty, arrivedQty: line.arrived ?? qty, arrivedAt: ago(4), handedOverQty: handed, handedOverAt: line.at === undefined ? (handed > 0 ? ago(3) : null) : line.at,
      cancelledAt: line.cancelled ? ago(4) : null, fulfilment: line.fulfilment ?? null, unitPrice: 10_000, costPriceSnapshot: 1, stockHold: 'CONSUMED' as const,
    }; }) },
    ...extra,
  } });
  return { id: made.id, code: made.code };
}
type Placed = Awaited<ReturnType<typeof order>>;
const STAGES = ['active', 'done', 'cancelled'] as const;
/** Захиалга аль хэсэгт байна: яг нэгд нь байх ёстой. */
const where = async (one: Placed) => { const seen: string[] = []; for (const stage of STAGES) if ((await get(`/admin/orders?stage=${stage}&q=${one.code}`)).meta.total > 0) seen.push(stage); return seen; };
const row = async (one: Placed, query = '') => (await get(`/admin/orders?q=${one.code}${query}`)).data[0];
const detail = async (one: Placed) => (await get(`/admin/orders/${one.id}`)).data.completion;
const GIVEN = { status: 'HANDED_OVER', handedOverAt: ago(3) };

describe('аль хэсэгт', () => {
  it('бүх ширхэг очсон, бүх төлбөр бүрэн бол л Дууссан; захиалга бүр яг нэг хэсэгт', async () => {
    const cases: [string, Placed, string][] = [
      ['олгосон, төлсөн', await order([{ handed: 1 }], GIVEN), 'done'],
      ['хоёр мөр, цуцалсан мөр тооцогдохгүй', await order([{ qty: 3, handed: 3 }, { cancelled: true }], GIVEN), 'done'],
      ['илүү төлсөн', await order([{ handed: 1 }], { ...GIVEN, paid: 12_000 }), 'done'],
      ['хуучин олголт: зөвхөн огноотой', await order([{ qty: 2, handed: 0, at: ago(3) }], GIVEN), 'done'],
      ['өр хаасан', await order([{ handed: 1 }], { ...GIVEN, paid: 4_000, dueAmount: 0, writtenOffAmount: 6_000, debtClosedAt: ago(1) }), 'done'],
      ['олгосон, карго дутуу', await order([{ handed: 1 }], { ...GIVEN, cargoFee: 5_000, dueAmount: 5_000 }), 'active'],
      ['олгосон, лизингийн үлдэгдэлтэй', await order([{ handed: 1 }], { ...GIVEN, isLeasing: true, leasingFee: 1_000, paid: 1_000, shopPaidAmount: 0, dueAmount: 10_000 }), 'active'],
      ['хагасыг нь авсан', await order([{ qty: 3, handed: 1 }]), 'active'],
      ['нэг мөр нь ирээгүй', await order([{ handed: 1 }, { arrived: 0 }]), 'active'],
      ['төлсөн, аваагүй', await order([{}]), 'active'],
      ['шинэ', await order([{ arrived: 0 }], { status: 'NEW', paid: 0 }), 'active'],
      ['цуцалсан', await order([{ cancelled: true }], { status: 'CANCELLED', paid: 0 }), 'cancelled'],
      ['цуцалсан, мөнгө нь үлдсэн', await order([{ cancelled: true }], { status: 'CANCELLED', paid: 10_000 }), 'cancelled'],
    ];
    for (const [name, one, stage] of cases) expect([name, await where(one)]).toEqual([name, [stage]]);
    // Гурван хэсгийн нийлбэр бүх захиалга: нэг нь ч алга болохгүй, давхардахгүй.
    const totals = await Promise.all([...STAGES.map((stage) => `?stage=${stage}`), ''].map(async (query) => (await get(`/admin/orders${query}`)).meta.total as number));
    expect(totals[0]! + totals[1]! + totals[2]!).toBe(totals[3]);
  });

  it('өөрөө тооцогдоно: төлбөр орсон, буцаасан, бараа өгсөн даруйд шилжинэ', async () => {
    const one = await order([{ handed: 1 }], { ...GIVEN, cargoFee: 5_000, dueAmount: 5_000 });
    expect(await row(one)).toMatchObject({ completion: { done: false, handed: true, completedAt: null, by: 'PICKUP' } });
    const send = (path: string, body: unknown) => fetch(`${app.url}/api/admin/orders/${one.id}/payments${path}`, { method: 'POST', headers: { ...admin, 'X-Forwarded-For': randomIp() }, body: JSON.stringify(body) });
    expect((await send('', { amount: 5_000, method: 'BANK_TRANSFER', reference: `OS${one.code}` })).status).toBe(201);
    expect(await where(one)).toEqual(['done']);
    // Олгосны дараа төлж дуусгасан: дууссан цаг нь төлбөрийнх.
    expect(Date.now() - Date.parse((await row(one)).completion.completedAt)).toBeLessThan(60_000);
    expect((await send('/refunds', { amount: 2_000, method: 'BANK_TRANSFER' })).status).toBe(201);
    expect(await where(one)).toEqual(['active']);
    expect((await detail(one)).missing).toEqual([{ kind: 'SHOP_DUE', amount: 2_000 }]);
  });
});

describe('мөр, дэлгэрэнгүй', () => {
  it('дууссан мөрөнд: яаж авсан, хүргэгч, дууссан цаг, төлсөн дүн', async () => {
    const handedAt = ago(2);
    const picked = await order([{ handed: 1, at: handedAt }], { status: 'HANDED_OVER', handedOverAt: handedAt });
    const delivered = await order([{ handed: 1, at: handedAt, fulfilment: 'DELIVERY' }], { status: 'HANDED_OVER', handedOverAt: handedAt, courier: 'Б. Болд' });
    const both = await order([{ handed: 1, at: ago(3), fulfilment: 'DELIVERY' }, { handed: 1, at: handedAt, fulfilment: 'PICKUP' }], { status: 'HANDED_OVER', handedOverAt: handedAt, courier: 'Б. Болд' });
    const at = handedAt.toISOString();
    expect(await row(picked)).toMatchObject({ paidAmount: 10_000, completion: { done: true, completedAt: at, by: 'PICKUP', courierName: null } });
    expect(await row(delivered)).toMatchObject({ completion: { done: true, completedAt: at, by: 'DELIVERY', courierName: 'Б. Болд' } });
    expect((await row(both)).completion).toMatchObject({ completedAt: at, by: 'BOTH', courierName: 'Б. Болд' });
    expect((await detail(delivered)).missing).toEqual([]);
    expect((await row(await order([{ cancelled: true }], { status: 'CANCELLED', paid: 0 }))).completion).toBeNull();
    // Дууссан нь сүүлд авсан нь дээрээ.
    const late = await order([{ handed: 1, at: ago(0.01) }], { status: 'HANDED_OVER', handedOverAt: ago(0.01) }), early = await order([{ handed: 1, at: ago(30) }], { status: 'HANDED_OVER', handedOverAt: ago(30) });
    // Нэг санд бусад тестийн дууссан захиалга ч бий: бүх хуудсыг дараалуулж уншина.
    const codes: string[] = [];
    for (let page = 1, pages = 1; page <= pages; page += 1) {
      const { data, meta } = await get(`/admin/orders?stage=done&pageSize=100&page=${page}`);
      codes.push(...data.map((entry: any) => entry.code));
      pages = meta.pages;
    }
    expect(codes).toContain(early.code);
    expect(codes.indexOf(late.code)).toBeLessThan(codes.indexOf(picked.code));
    expect(codes.indexOf(picked.code)).toBeLessThan(codes.indexOf(early.code));
  });

  it('дуусахад дутуу зүйлс: ирээгүй, олгоогүй, хүргэгдээгүй ширхэг, дэлгүүр ба лизингийн үлдэгдэл тусдаа', async () => {
    const one = await order([{ name: 'Сандал', qty: 10, arrived: 6, handed: 2 }, { name: 'Ор', fulfilment: 'DELIVERY' }, { name: 'Аяга', cancelled: true }, { name: 'Таваг', handed: 1 }], { cargoFee: 5_000, dueAmount: 5_000 });
    expect(await detail(one)).toMatchObject({ done: false, handed: false, missing: [
      { kind: 'WAITING', name: 'Сандал', qty: 4 }, { kind: 'TO_HAND', name: 'Сандал', qty: 4 }, { kind: 'TO_DELIVER', name: 'Ор', qty: 1 }, { kind: 'SHOP_DUE', amount: 5_000 },
    ] });
    const leasing = await order([{ handed: 1 }], { ...GIVEN, isLeasing: true, leasingFee: 1_000, paid: 1_000, shopPaidAmount: 0, cargoFee: 5_000, dueAmount: 15_000 });
    expect((await detail(leasing)).missing).toEqual([{ kind: 'SHOP_DUE', amount: 5_000 }, { kind: 'LEASING_DUE', amount: 10_000 }]);
  });
});

it('өмнөх холбоосууд хэвээр: `stage`-гүй бол бүх захиалга, `status` хуучнаараа; Excel ч хэсгээрээ', async () => {
  const paid = await order([{ handed: 1 }], GIVEN), unpaid = await order([{ handed: 1 }], { ...GIVEN, cargoFee: 5_000, dueAmount: 5_000 });
  for (const one of [paid, unpaid]) {
    expect((await row(one)).code).toBe(one.code);
    expect((await row(one, '&status=HANDED_OVER')).code).toBe(one.code);
    expect((await get(`/admin/orders?q=${one.code}&status=ARRIVED`)).meta.total).toBe(0);
  }
  expect((await get(`/admin/orders?q=${paid.code}&status=HANDED_OVER&stage=active`)).meta.total).toBe(0);
  expect((await get(`/admin/orders?q=${unpaid.code}&status=HANDED_OVER&stage=active`)).meta.total).toBe(1);
  expect((await get(`/admin/orders/export?q=${paid.code}&stage=done`)).data.length).toBe(1);
  expect((await get(`/admin/orders/export?q=${paid.code}&stage=active`)).data.length).toBe(0);
  expect((await get('/admin/orders?stage=байхгүй')).status).toBe(400);
  expect((await get(`/admin/orders?stage=done&q=${paid.code}`, staff)).data[0].completion.done).toBe(true);
});
