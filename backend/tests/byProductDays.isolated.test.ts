import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { endOfUbDay, parseUbDay, ubDateString } from '../src/lib/date.js';
import { prisma } from '../src/prisma.js';
import { randomIp, startApp } from './helpers/httpApp.js';
import { seedAdmin, seedCatalog } from './helpers/seedAdmin.js';

/** «Бараагаар»: «Захиалга авч байгаа», «Хаагдсан» хоёр таб, өдрөөр. */
type Headers = Record<string, string>;
type Role = 'ADMIN' | 'OWNER' | 'STAFF' | 'LEASING';
type Day = { day: string | null; goods: { id: string; qty: number; total: number }[]; images: string[] };
type Reply = { days: Day[]; more: boolean; tab: 'open' | 'closed'; counts: { open: number; closed: number } };
let app: Awaited<ReturnType<typeof startApp>>;
const who = {} as Record<Role, Headers>;
const DAY = 86_400_000, HOUR = 3_600_000;
beforeAll(async () => {
  app = await startApp();
  for (const role of ['ADMIN', 'OWNER', 'STAFF', 'LEASING'] as const) who[role] = (await seedAdmin(role)).headers;
});
afterAll(async () => { await app?.close(); });

const ask = async (path: string, headers: Headers = who.STAFF) => {
  const response = await fetch(`${app.url}/api/admin/orders/by-product${path}`, { headers: { 'X-Forwarded-For': randomIp(), ...headers } });
  return { status: response.status, data: ((await response.json()) as { data: any }).data };
};
const dayOf = (at: Date) => ubDateString(at);
type Shape = { closeAt?: Date | null; status?: 'ACTIVE' | 'HIDDEN' | 'CLOSED' | 'ARCHIVED'; name?: string; qty?: number; batchId?: string };
/** Нэг `tag`-тай бараанууд: бусад тестийн бараатай хольж тоолохгүй. */
function world() {
  const tag = randomUUID().slice(0, 8), add = async ({ closeAt = new Date(Date.now() - DAY), status = 'CLOSED', name = 'Ор', qty = 1, batchId }: Shape = {}) => {
    const { round, product, customer } = await seedCatalog();
    await prisma.product.update({ where: { id: product.id }, data: { name: `${name} ${tag}`, images: [`https://example.test/${product.id}.jpg`] } });
    await prisma.productRound.update({ where: { id: round.id }, data: { closeAt, status, batchId } });
    const order = (count: number, extra: { paid?: boolean; arrivedQty?: number } = {}) => prisma.order.create({ data: {
      code: `BD-${randomUUID().slice(0, 8).toUpperCase()}`, customerId: customer.id, status: extra.paid === false ? 'NEW' : 'CONFIRMED', subtotal: count * 20_000, paidAmount: extra.paid === false ? 0 : count * 20_000, dueAmount: extra.paid === false ? count * 20_000 : 0,
      items: { create: { roundId: round.id, productId: product.id, nameSnapshot: product.name, qty: count, unitPrice: 20_000, costPriceSnapshot: 1, arrivedQty: extra.arrivedQty ?? 0 } },
    } });
    if (qty > 0) await order(qty);
    return { id: round.id, productId: product.id, image: `https://example.test/${product.id}.jpg`, order };
  };
  const days = async (query: string, q = tag) => (await ask(`/days?q=${encodeURIComponent(q)}&${query}`)).data as Reply;
  return { tag, add, days };
}
const flat = (reply: Reply) => reply.days.map((day) => [day.day, day.goods.map((one) => one.id)]);

describe('өдрөөр бүлэглэсэн хоёр таб', () => {
  it('авч байгаа нь удахгүй хаагдахаасаа, бэлэн бараа сүүлд; хаагдсан нь сүүлийнхээсээ; гаргалт бүр яг нэг табд', async () => {
    const { add, days } = world(), now = Date.now(), at = (shift: number) => new Date(now + shift);
    const soon = await add({ closeAt: at(2 * DAY), status: 'ACTIVE', name: 'Б', qty: 2 }), twin = await add({ closeAt: at(2 * DAY), status: 'HIDDEN', name: 'А', qty: 3 }), later = await add({ closeAt: at(5 * DAY), status: 'ACTIVE' }), ready = await add({ closeAt: null, status: 'ACTIVE' });
    const late = await add({ closeAt: at(-1000), status: 'ACTIVE' }), past = await add({ closeAt: at(-3 * DAY) }), old = await add({ closeAt: at(-3 * DAY), status: 'ARCHIVED', name: 'А' }), early = await add({ closeAt: at(9 * DAY), status: 'CLOSED', name: 'А' }), gone = await add({ closeAt: null, status: 'CLOSED' });
    const open = await days('tab=open'), closed = await days('tab=closed');
    expect(flat(open)).toEqual([[dayOf(at(2 * DAY)), [twin.id, soon.id]], [dayOf(at(5 * DAY)), [later.id]], [null, [ready.id]]]);
    // Хугацаанаас нь өмнө хаасан нь өнөөдрийн мөрөнд, огноогүй хаагдсан бэлэн бараа сүүлд.
    expect(flat(closed)).toEqual([...(dayOf(at(-1000)) === dayOf(at(0)) ? [[dayOf(at(0)), [early.id, late.id]]] : [[dayOf(at(0)), [early.id]], [dayOf(at(-1000)), [late.id]]]), [dayOf(at(-3 * DAY)), [old.id, past.id]], [null, [gone.id]]]);
    for (const reply of [open, closed]) expect([reply.counts, reply.more]).toEqual([{ open: 4, closed: 5 }, false]);
    expect(open.days[0]!.goods).toEqual([{ id: twin.id, qty: 3, total: 60_000 }, { id: soon.id, qty: 2, total: 40_000 }]);
    expect(open.days[0]!.images).toEqual([twin.image, soon.image]);
  });

  it('төлөөгүй, цуцалсан, устгасан захиалга тоонд орохгүй; зөвхөн тийм захиалгатай, лизингийн бараа жагсаалтад гарахгүй', async () => {
    const { add, days } = world(), item = await add({ qty: 2 }), cart = await add({ qty: 0 }), lease = await add({ qty: 4 });
    await item.order(5, { paid: false });
    await cart.order(3, { paid: false });
    await prisma.order.update({ where: { id: (await item.order(7)).id }, data: { status: 'CANCELLED' } });
    await prisma.order.update({ where: { id: (await item.order(8)).id }, data: { deletedAt: new Date() } });
    await prisma.orderItem.updateMany({ where: { orderId: (await item.order(9)).id }, data: { cancelledAt: new Date() } });
    await prisma.productRound.update({ where: { id: lease.id }, data: { ownerKind: 'LEASING' } });
    const reply = await days('tab=closed');
    expect(reply.days.flatMap((day) => day.goods)).toEqual([{ id: item.id, qty: 2, total: 40_000 }]);
    expect(reply.counts).toEqual({ open: 0, closed: 1 });
    const { data } = await ask(`/goods?ids=${[item.id, cart.id, lease.id, 'байхгүй'].join(',')}`);
    expect(data.map((row: any) => [row.roundId, row.qty, row.unpaidQty, row.revenue])).toEqual([[item.id, 2, 5, 40_000]]);
  });

  it('өдөр нь Улаанбаатарынх: шөнө дундын хоёр талд хаагдсан бараа хоёр өөр өдөрт, огноогоор яг тэр өдөр, сар, он', async () => {
    const { add, days } = world(), last = await add({ closeAt: endOfUbDay(parseUbDay('2025-02-28')) }), first = await add({ closeAt: parseUbDay('2025-03-01') }), other = await add({ closeAt: parseUbDay('2024-12-31') });
    expect(flat(await days('tab=closed'))).toEqual([['2025-03-01', [first.id]], ['2025-02-28', [last.id]], ['2024-12-31', [other.id]]]);
    const pick = async (query: string) => { const reply = await days(`tab=closed&${query}`); return [reply.days.flatMap((day) => day.goods.map((one) => one.id)), reply.counts.closed]; };
    expect(await pick('year=2025')).toEqual([[first.id, last.id], 2]);
    expect(await pick('year=2025&month=2')).toEqual([[last.id], 1]);
    expect(await pick('year=2025&month=3&days=1,2')).toEqual([[first.id], 1]);
    expect(await pick('year=2025&month=3&days=2')).toEqual([[], 0]);
    const dates = (await ask('/dates?tab=closed')).data as { date: string; year: number; month: number; day: number; count: number }[];
    expect(dates).toEqual(expect.arrayContaining([expect.objectContaining({ date: '2025-02-28', year: 2025, month: 2, day: 28 }), expect.objectContaining({ date: '2024-12-31' })]));
    expect(dates.map((row) => row.date)).toEqual([...dates.map((row) => row.date)].sort().reverse());
    expect(((await ask('/dates?tab=open')).data as { date: string }[]).every((row) => row.date >= dayOf(new Date()))).toBe(true);
  });

  it('хаагдсан 30 өдрөөр хуудаслана, давхардахгүй, алдагдахгүй; нэрийн `%`, `_` тэмдэгт утгаараа', async () => {
    const { add, days, tag } = world(), made: string[] = [];
    for (let i = 0; i < 33; i += 1) made.push((await add({ closeAt: new Date(Date.now() - (i + 1) * DAY), name: i === 0 ? '50%_' : 'Ор' })).id);
    const first = await days('tab=closed'), rest = await days(`tab=closed&before=${first.days.at(-1)!.day}`);
    expect([first.days.length, first.more, rest.days.length, rest.more, first.counts.closed]).toEqual([30, true, 3, false, 33]);
    expect([...first.days, ...rest.days].flatMap((day) => day.goods.map((one) => one.id))).toEqual(made);
    expect((await days('tab=closed', `50%_ ${tag}`)).counts.closed).toBe(1);
    expect((await days('tab=closed', `5%_ ${tag}`)).counts.closed).toBe(0);
  });

  it('холбоосоор нээсэн нэг бараа: таб буруу байсан ч өөрийнх нь таб, өдөр', async () => {
    const { add } = world(), item = await add({ closeAt: new Date('2025-05-05T04:00:00Z') }), open = await add({ closeAt: new Date(Date.now() + DAY), status: 'ACTIVE' });
    const one = async (id: string, tab: string) => (await ask(`/days?tab=${tab}&good=${id}`)).data as Reply;
    expect(await one(item.id, 'open')).toMatchObject({ tab: 'closed', more: false, days: [{ day: '2025-05-05', goods: [{ id: item.id, qty: 1 }] }] });
    expect(await one(open.id, 'closed')).toMatchObject({ tab: 'open', days: [{ goods: [{ id: open.id }] }] });
    expect(await one('байхгүй', 'closed')).toMatchObject({ tab: 'closed', days: [], counts: { open: 0, closed: 0 } });
  });
});

describe('бараанууд', () => {
  it('өгсөн дарааллаар, аль хэсэгт байгаа нь: хэвлэх, замд, хэсэгчлэн ирсэн, ирсэн, авч байгаа, бэлэн', async () => {
    const { add } = world(), batch = await prisma.batch.create({ data: { name: 'Т' } });
    const waiting = await add(), way = await add({ batchId: batch.id }), part = await add({ batchId: batch.id, qty: 0 }), done = await add({ batchId: batch.id, qty: 0 }), open = await add({ closeAt: new Date(Date.now() + DAY), status: 'ACTIVE' }), ready = await add({ closeAt: null, status: 'ACTIVE' });
    await part.order(7, { arrivedQty: 5 });
    await done.order(2, { arrivedQty: 2 });
    const ids = [ready, done, part, way, waiting, open].map((one) => one.id);
    const { data } = await ask(`/goods?ids=${ids.join(',')}`);
    expect(data.map((row: any) => [row.roundId, row.state, row.arrivedQty])).toEqual([[ready.id, 'ready', 0], [done.id, 'arrived', 2], [part.id, 'transit', 5], [way.id, 'transit', 0], [waiting.id, 'waiting', 0], [open.id, 'open', 0]]);
  });
});

describe('эрх, шалгалт', () => {
  it('ADMIN, OWNER, STAFF харна; LEASING 403, нэвтрээгүй 401; буруу хүсэлт 400', async () => {
    const { add } = world(), item = await add(), paths = ['/days?tab=open', '/days?tab=closed', `/goods?ids=${item.id}`, '/dates?tab=closed'];
    for (const path of paths) {
      for (const role of ['ADMIN', 'OWNER', 'STAFF'] as const) expect((await ask(path, who[role])).status, `${role} ${path}`).toBe(200);
      expect([(await ask(path, who.LEASING)).status, (await ask(path, {})).status], path).toEqual([403, 401]);
    }
    for (const path of ['/days', '/days?tab=all', '/days?tab=closed&month=2', '/days?tab=closed&year=2026&days=2', '/days?tab=closed&before=маргааш', '/goods', '/goods?ids=', '/dates?tab=other']) expect((await ask(path)).status, path).toBe(400);
  });
});

it('500 бараа, 2,000 захиалгатай үед өдрийн жагсаалт 300 мс дотор, нэг өдрийн 80 бараа ч мөн', async () => {
  const { tag, days } = world(), { product, customer } = await seedCatalog(), products = Array.from({ length: 500 }, (_, i) => ({ id: `bp${tag}p${i}`, i }));
  const roundId = (i: number) => `bp${tag}r${i}`, orderId = (n: number) => `bp${tag}o${n}`;
  await prisma.product.createMany({ data: products.map(({ id, i }) => ({ id, name: `Ачаалал ${i} ${tag}`, categoryId: product.categoryId, images: ['https://example.test/a.jpg'] })) });
  await prisma.productRound.createMany({ data: products.map(({ id, i }) => ({ id: roundId(i), productId: id, roundNo: 1, costPrice: 1, sellPrice: 20_000, status: 'CLOSED' as const, closeAt: new Date(Date.now() - (1 + (i % 25)) * DAY - HOUR / 2) })) });
  await prisma.order.createMany({ data: Array.from({ length: 2000 }, (_, n) => ({ id: orderId(n), code: `BP${tag.slice(0, 6)}${n}`.toUpperCase(), customerId: customer.id, status: 'CONFIRMED' as const, subtotal: 40_000, paidAmount: 40_000, dueAmount: 0 })) });
  await prisma.orderItem.createMany({ data: Array.from({ length: 4000 }, (_, k) => ({ orderId: orderId(k % 2000), roundId: roundId(k % 500), productId: products[k % 500]!.id, nameSnapshot: 'x', qty: 1 + (k % 3), unitPrice: 20_000, costPriceSnapshot: 1 })) });
  try {
    await prisma.$executeRawUnsafe('ANALYZE');
    const timed = async (run: () => Promise<unknown>) => { const times: number[] = []; for (let i = 0; i < 5; i += 1) { const start = performance.now(); await run(); times.push(performance.now() - start); } return times.sort((a, b) => a - b)[2]!; };
    const list = await days('tab=closed');
    expect([list.days.length, list.counts.closed]).toEqual([25, 500]);
    expect(await timed(() => ask('/days?tab=closed'))).toBeLessThan(300);
    expect(await timed(() => days('tab=closed'))).toBeLessThan(300);
    expect(await timed(() => ask(`/goods?ids=${products.slice(0, 80).map(({ i }) => roundId(i)).join(',')}`))).toBeLessThan(300);
  } finally {
    await prisma.orderItem.deleteMany({ where: { orderId: { startsWith: `bp${tag}o` } } });
    await prisma.order.deleteMany({ where: { id: { startsWith: `bp${tag}o` } } });
    await prisma.productRound.deleteMany({ where: { id: { startsWith: `bp${tag}r` } } });
    await prisma.product.deleteMany({ where: { id: { startsWith: `bp${tag}p` } } });
  }
}, 60_000);
