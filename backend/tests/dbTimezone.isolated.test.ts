import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

/** Сангийн цагийн бүс ямар ч байсан өдрийн тооцоо, бичсэн цаг ижил. Багана `timestamp` (UTC), Date нь `timestamptz`-ээр очдог. */
describe.each(['UTC', 'Asia/Ulaanbaatar'])('сангийн цагийн бүс %s', (zone) => {
  let prisma: typeof import('../src/prisma.js').prisma;
  let seed: typeof import('./helpers/seedAdmin.js');

  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL!);
    url.searchParams.set('options', `-c TimeZone=${zone}`);
    vi.stubEnv('DATABASE_URL', url.toString());
    vi.resetModules();
    (globalThis as { prisma?: unknown }).prisma = undefined;
    ({ prisma } = await import('../src/prisma.js'));
    seed = await import('./helpers/seedAdmin.js');
  });
  afterAll(async () => {
    await prisma.$disconnect();
    (globalThis as { prisma?: unknown }).prisma = undefined;
    vi.unstubAllEnvs();
    vi.resetModules();
  });
  afterEach(() => { vi.restoreAllMocks(); });

  const seedItem = async (status: 'NEW' | 'ARRIVED' = 'NEW') => {
    const catalog = await seed.seedCatalog();
    const order = await prisma.order.create({
      data: {
        code: `TZ-${catalog.t.toUpperCase()}`, customerId: catalog.customer.id, status, subtotal: 20_000, paidAmount: 20_000, dueAmount: 0,
        items: { create: { roundId: catalog.round.id, productId: catalog.product.id, nameSnapshot: 'x', qty: 1, arrivedQty: 1, unitPrice: 20_000, costPriceSnapshot: 1 } },
      },
      include: { items: true },
    });
    return { ...catalog, order, item: order.items[0]! };
  };

  it('холболт үнэхээр тэр бүстэй', async () => {
    expect(await prisma.$queryRaw`SHOW timezone`).toEqual([{ TimeZone: zone }]);
  });

  it('санхүүгийн өдрийн нэгтгэл Улаанбаатарын 00:00–23:59:59.999-ийг яг хамарна', async () => {
    const { daySummary } = await import('../src/services/itgelSettlement.js');
    const ownerAdminId = `tz-${randomUUID()}`;
    // 12-р сарын 10 UB = 12-09T16:00Z – 12-10T15:59:59.999Z. Дүн бүр ялгаатай: аль нь орсныг нийлбэрээс нь мэднэ.
    const at = { before: '2026-12-09T15:59:59.999Z', first: '2026-12-09T16:00:00.000Z', noon: '2026-12-10T04:00:00.000Z', last: '2026-12-10T15:59:59.999Z', after: '2026-12-10T16:00:00.000Z' };
    for (const [i, confirmedAt] of Object.values(at).entries()) {
      const { order, item, customer, product, round } = await seedItem();
      const amount = 10 ** i;
      await prisma.itgelSettlement.create({ data: {
        sourceOrderItemId: item.id, sourceOrderId: order.id, sourceOrderCode: order.code, customerId: customer.id, ownerAdminId,
        productId: product.id, roundId: round.id, productName: 'x', qty: 1, unitPrice: amount, amount, remainingAmount: amount, confirmedAt: new Date(confirmedAt),
      } });
      await prisma.itgelSettlementPayment.create({ data: { ownerAdminId, method: 'BANK_TRANSFER', amount, status: 'CONFIRMED', confirmedAt: new Date(confirmedAt), claimedBy: 'tz' } });
    }
    const summary = await daySummary({ ownerAdminId, day: new Date(at.noon) });
    expect(summary).toMatchObject({
      day: '2026-12-10', totalUnpaidRemaining: 11_111,
      createdOnDayAmount: 1_110, createdOnDayCount: 3, createdOnDayOrders: 3, remainingAmount: 1_110,
      priorUnpaidAmount: 1, priorUnpaidCount: 1, paidOnDayAmount: 1_110, paidOnDayCount: 3,
    });
  });

  it('олгосон цаг яг тэр мөчөөрөө хадгалагдана', async () => {
    const { handOverItems } = await import('../src/modules/orders/handover.js');
    const { item } = await seedItem('ARRIVED');
    await handOverItems({ actor: 'tz', idempotencyKey: `tz-${randomUUID()}`, lines: [{ itemId: item.id, qty: 1, expectedHandedQty: 0 }] });
    const { handedOverAt } = await prisma.orderItem.findUniqueOrThrow({ where: { id: item.id } });
    expect(Math.abs(handedOverAt!.getTime() - Date.now())).toBeLessThan(10_000);
  });

  it('SMS дахин илгээхээр эзэмшсэн цаг яг тэр мөчөөрөө хадгалагдана', async () => {
    const { dispatchSms } = await import('../src/services/smsDispatch.js');
    const confirmKey = `tz-${randomUUID()}`;
    const { order, customer } = await seedItem();
    const { id } = await prisma.smsDispatch.create({ data: {
      channel: 'shop', purpose: 'arrival', provider: 'test', phone: customer.phone!, status: 'failed', relatedType: 'order', relatedId: order.id,
      idempotencyKey: `confirm:arrival:${confirmKey}:${order.id}`, attempt: 1,
    } });
    let claimedAt = 0;
    const provider = { name: 'test', tracksDelivery: true, send: async () => {
      claimedAt = (await prisma.smsDispatch.findUniqueOrThrow({ where: { id } })).updatedAt.getTime();
      return { accepted: true, status: 'queued' as const, id: 'm' };
    } };
    await dispatchSms({ channel: 'shop', purpose: 'arrival', phone: customer.phone!, text: 'бараа ирлээ', relatedType: 'order', relatedId: order.id, confirmKey, provider });
    expect(Math.abs(claimedAt - Date.now())).toBeLessThan(10_000);
  });
});
