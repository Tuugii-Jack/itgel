import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/** «Ачаа»: 500 бараа, 2,000 захиалгатай үед жагсаалт бүр 300 мс дотор, асуулгын тоо мөрийн тооноос хамаарахгүй. Хоосон түр сан дээр ажиллана. */
let app: { url: string; close: () => Promise<void> };
let prisma: typeof import('../src/prisma.js').prisma;
let headers: Record<string, string>;
let queries = 0;
const GOODS = 500, ORDERS = 2_000, DAY = 86_400_000, LIMIT_MS = 300;
const ago = (days: number) => new Date(Date.now() - days * DAY);

beforeAll(async () => {
  // Апп өөрийн холболтоо эндээс авна: асуулга бүрийг тоолно.
  const counted = new PrismaClient({ log: [{ emit: 'event', level: 'query' }] });
  counted.$on('query', () => { queries += 1; });
  (globalThis as unknown as { prisma: unknown }).prisma = counted;
  ({ prisma } = await import('../src/prisma.js'));
  const seed = await import('./helpers/seedAdmin.js'), http = await import('./helpers/httpApp.js');
  app = await http.startApp();
  headers = (await seed.seedAdmin('ADMIN')).headers;
  const { category } = await seed.seedCatalog(), id = (kind: string, i: number) => `perf-${kind}-${i}`, all = (count: number) => Array.from({ length: count }, (_, i) => i);
  // Гуравны нэг нь хэвлэх, гуравны нэг нь замд, үлдсэн нь ирсэн. Өдөрт 20 орчим бараа.
  const part = (i: number) => (['print', 'transit', 'arrived'] as const)[i % 3]!, day = (i: number) => 1 + Math.floor(i / 20);
  await prisma.product.createMany({ data: all(GOODS).map((i) => ({ id: id('p', i), name: `Гутал ${i}`, categoryId: category.id, images: [`https://img.test/${i}.jpg`] })) });
  await prisma.batch.createMany({ data: all(25).map((i) => ({ id: id('b', i), name: `Ачаа ${i}`, stage: 'IN_TRANSIT' as const, createdAt: ago(i + 1) })) });
  await prisma.productRound.createMany({ data: all(GOODS).map((i) => ({ id: id('r', i), productId: id('p', i), roundNo: 1, costPrice: 1, sellPrice: 20_000, cargoFee: 3_000, status: 'CLOSED' as const, closeAt: ago(day(i)), batchId: part(i) === 'print' ? null : id('b', day(i) - 1) })) });
  await prisma.customer.createMany({ data: all(ORDERS).map((i) => ({ id: id('c', i), name: `Хүн ${i}`, phone: String(80_000_000 + i) })) });
  const at = (i: number) => part(i % GOODS) === 'arrived' ? ago(1 + (i % 10)) : null;
  await prisma.order.createMany({ data: all(ORDERS).map((i) => ({ id: id('o', i), code: `PF-${i}`, customerId: id('c', i), status: at(i) ? 'ARRIVED' as const : part(i % GOODS) === 'print' ? 'CONFIRMED' as const : 'IN_TRANSIT' as const, batchId: part(i % GOODS) === 'print' ? null : id('b', day(i % GOODS) - 1), subtotal: 40_000, paidAmount: 40_000, shopPaidAmount: 40_000, arrivedAt: at(i), createdAt: ago(40) })) });
  await prisma.orderItem.createMany({ data: all(ORDERS).map((i) => ({ id: id('i', i), orderId: id('o', i), roundId: id('r', i % GOODS), productId: id('p', i % GOODS), nameSnapshot: `Гутал ${i % GOODS}`, qty: 2, unitPrice: 20_000, costPriceSnapshot: 1, selections: { Өнгө: i % 2 ? 'Улаан' : 'Хар' }, arrivedQty: at(i) ? 2 : 0, arrivedAt: at(i) })) });
  const landed = all(ORDERS).filter((i) => at(i));
  // Зургаагийн нэг нь ирэлтийн бүртгэлээс өмнө ирсэн: тэдгээр нь өөр замаар уншигдана.
  const arrived = landed.filter((i) => (i % GOODS) % 18 !== 2);
  await prisma.arrival.createMany({ data: arrived.map((i) => ({ id: id('a', i), groupId: `g${i % GOODS}`, roundId: id('r', i % GOODS), selections: { Өнгө: i % 2 ? 'Улаан' : 'Хар' }, cargoFee: 3_000, arrivedAt: at(i)!, actor: 'admin:test' })) });
  await prisma.arrivalAllocation.createMany({ data: arrived.map((i) => ({ arrivalId: id('a', i), orderItemId: id('i', i), qty: 2, cargoFee: 3_000, arrivedAt: at(i)! })) });
  await prisma.smsDispatch.createMany({ data: arrived.filter((i) => i % 2).map((i) => ({ idempotencyKey: `perf-${i}`, provider: 'verify', channel: 'shop', purpose: 'arrival', relatedType: 'customer', relatedId: id('c', i), phone: String(80_000_000 + i), status: 'delivered', covers: { [id('o', i)]: 2 }, acceptedAt: ago(1) })) });
  await prisma.$executeRawUnsafe('ANALYZE');
}, 60_000);
/** Өөрийн 2,000 захиалгаа буцааж устгана: нэг санд дараа нь ажиллах тестүүд бүх ирсэн барааг уншихдаа удаашрахгүй. */
afterAll(async () => {
  const mine = { startsWith: 'perf-' };
  await prisma?.arrivalAllocation.deleteMany({ where: { arrivalId: mine } });
  await prisma?.arrival.deleteMany({ where: { id: mine } });
  await prisma?.smsDispatch.deleteMany({ where: { idempotencyKey: mine } });
  await prisma?.orderItem.deleteMany({ where: { id: mine } });
  await prisma?.order.deleteMany({ where: { id: mine } });
  await prisma?.productRound.deleteMany({ where: { id: mine } });
  await prisma?.product.deleteMany({ where: { id: mine } });
  await prisma?.batch.deleteMany({ where: { id: mine } });
  await prisma?.customer.deleteMany({ where: { id: mine } });
  await app?.close();
});

const get = async (path: string) => {
  const response = await fetch(`${app.url}/api${path}`, { headers: { ...headers, 'X-Forwarded-For': `10.0.${Math.floor(Math.random() * 250)}.7`, 'Idempotency-Key': randomUUID() } });
  expect(response.status, path).toBe(200);
  return ((await response.json()) as { data: any }).data;
};
/** Гурван удаагийн хамгийн хурдан, хамгийн цөөн асуулгатай нь: зэрэг ажиллаж байгаа өөр тест, хугацаа нь дууссан тохиргооны кэш үр дүнг өөрчлөхгүй. */
async function timed(path: string) {
  await get(path);
  let best = Infinity, data: any, asked = Infinity;
  for (let i = 0; i < 3; i += 1) { queries = 0; const started = performance.now(); data = await get(path); best = Math.min(best, performance.now() - started); asked = Math.min(asked, queries); }
  return { best: Math.round(best), data, asked };
}

describe('«Ачаа»-гийн хурд', () => {
  it('дөрвөн жагсаалт, өдөр нээх, хайлт 300 мс дотор', async () => {
    const results: Record<string, number> = {};
    for (const stage of ['print', 'transit', 'arrived']) {
      const { best, data } = await timed(`/admin/cargo/days?stage=${stage}`), first = data.days[0];
      results[stage] = best;
      expect(data.days.length).toBeGreaterThan(5);
      // Нэг санд өөр тестүүдийн үлдээсэн мөр байж болно: зөвхөн энэ тестийнхийг.
      const ids: string[] = data.days.flatMap((day: any) => day.goods.map((good: any) => good.id)).filter((one: string) => one.includes('perf-r-')).slice(0, 100), opened = await timed(`/admin/cargo/goods?stage=${stage}&ids=${encodeURIComponent(ids.join(','))}`);
      expect(opened.data).toHaveLength(ids.length);
      expect(first.images.length).toBeLessThanOrEqual(6);
      // Төрөл бүрээс нэг бараа, зуун бараа хоёр ижил тооны асуулгатай: мөр бүрд тусдаа асуухгүй.
      const old = (one: string) => one.startsWith('old:'), few = [ids.find((one) => !old(one)), ids.find(old)].filter((one) => one !== undefined);
      expect([ids.length, few.length], stage).toEqual([100, stage === 'arrived' ? 2 : 1]);
      expect((await timed(`/admin/cargo/goods?stage=${stage}&ids=${encodeURIComponent(few.join(','))}`)).asked, `${stage}: N+1`).toBe(opened.asked);
      expect(opened.asked, stage).toBeLessThanOrEqual(20);
      results[`${stage} нээх (${ids.length})`] = opened.best;
      results[`${stage} хайх`] = (await timed(`/admin/cargo/days?stage=${stage}&q=${encodeURIComponent('Гутал 1')}`)).best;
    }
    const people = await timed('/admin/cargo/people');
    results.people = people.best;
    expect(people.asked, 'people: N+1').toBeLessThanOrEqual(15);
    expect(people.data.filter((row: any) => row.id.startsWith('perf-c-'))).toHaveLength(Array.from({ length: ORDERS }, (_, i) => i).filter((i) => (i % GOODS) % 3 === 2).length);
    console.log('Ачаа, мс:', JSON.stringify(results));
    for (const [name, ms] of Object.entries(results)) expect(ms, `${name}: ${ms} мс`).toBeLessThan(LIMIT_MS);
  }, 60_000);
});
