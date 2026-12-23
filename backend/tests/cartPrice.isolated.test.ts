import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { prisma } from '../src/prisma.js';
import { signCustomerToken } from '../src/lib/jwt.js';
import { skuKeyOf } from '../src/lib/skuStock.js';
import { randomIp, startApp } from './helpers/httpApp.js';
import { seedCatalog } from './helpers/seedAdmin.js';

let server: Awaited<ReturnType<typeof startApp>>;
beforeAll(async () => { server = await startApp(); });
afterAll(async () => { await server?.close(); });

type Item = { productId: string; qty: number; selections?: Record<string, string>; size?: string; expectedPrice?: unknown };
type Reply = {
  status: number;
  data?: { code: string; subtotal: number };
  error?: { code: string; message: string; details?: { code?: string; items?: { productId: string; selections: object; price: number }[] } };
};

/** Урьдчилсан захиалгын бараа, 20,000₮. */
async function shop() {
  const seed = await seedCatalog();
  await prisma.productRound.update({ where: { id: seed.round.id }, data: { closeAt: new Date(Date.now() + 86_400_000) } });
  const { customer } = seed;
  const token = signCustomerToken({ sub: customer.id, email: customer.email, phone: customer.phone, tv: customer.tokenVersion });
  const order = async (items: Item[], key?: string): Promise<Reply> => {
    const response = await fetch(`${server.url}/api/orders`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'X-Forwarded-For': randomIp(),
        ...(key ? { 'Idempotency-Key': key } : {}),
      },
      body: JSON.stringify({ items }),
    });
    return { status: response.status, ...((await response.json()) as object) };
  };
  return { ...seed, id: seed.round.id, order, orders: () => prisma.order.count({ where: { customerId: customer.id } }) };
}
const setPrice = (id: string, sellPrice: number) => prisma.productRound.update({ where: { id }, data: { sellPrice } });

async function addSizes(seed: { id: string; product: { id: string } }, prices: Record<string, number>) {
  await prisma.productVariant.createMany({ data: Object.keys(prices).map((value, i) => ({ productId: seed.product.id, kind: 'Хэмжээ', value, sortOrder: i })) });
  await prisma.roundOptionPrice.createMany({
    data: Object.entries(prices).map(([value, sellPrice]) => ({ roundId: seed.id, skuKey: skuKeyOf({ Хэмжээ: value }), selections: { Хэмжээ: value }, sellPrice })),
  });
}
async function makeReady(id: string, stock: number) {
  await prisma.productRound.update({ where: { id }, data: { closeAt: null, stock, available: stock, reserved: 0 } });
}

describe('захиалгын үнэ сагсанд харагдсан үнэтэй таарах', () => {
  for (const [name, price] of [['өссөн', 28_000], ['буурсан', 15_000]] as const) {
    it(`үнэ ${name} бол захиалга үүсгэхгүй, шинэ үнийг буцаана`, async () => {
      const s = await shop();
      await setPrice(s.id, price);
      const refused = await s.order([{ productId: s.id, qty: 2, expectedPrice: 20_000 }]);
      expect(refused.status).toBe(409);
      expect(refused.error?.details).toEqual({ code: 'PRICE_CHANGED', items: [{ productId: s.id, selections: {}, price }] });
      expect(await s.orders()).toBe(0);

      const accepted = await s.order([{ productId: s.id, qty: 2, expectedPrice: price }]);
      expect(accepted.status).toBe(201);
      expect(accepted.data?.subtotal).toBe(price * 2);
    });
  }

  it('сонголтын үнийг харьцуулна, барааны үндсэн үнийг биш', async () => {
    const s = await shop();
    await addSizes(s, { M: 20_000, XL: 26_500 });
    const line = { productId: s.id, qty: 1, selections: { Хэмжээ: 'XL' } };
    const base = await s.order([{ ...line, expectedPrice: 20_000 }]);
    expect(base.status).toBe(409);
    expect(base.error?.details?.items).toEqual([{ productId: s.id, selections: { Хэмжээ: 'XL' }, price: 26_500 }]);
    expect((await s.order([{ ...line, expectedPrice: 26_500 }])).data?.subtotal).toBe(26_500);

    await prisma.roundOptionPrice.updateMany({ where: { roundId: s.id, skuKey: skuKeyOf({ Хэмжээ: 'XL' }) }, data: { sellPrice: 28_000 } });
    expect((await s.order([{ ...line, expectedPrice: 26_500 }])).status).toBe(409);
    expect((await s.order([{ productId: s.id, qty: 1, selections: { Хэмжээ: 'M' }, expectedPrice: 20_000 }])).status).toBe(201);
  });

  it('нэг мөр зөрвөл бүх захиалга зогсож, нөөц хөдлөхгүй, зөвхөн зөрсөн мөрийг буцаана', async () => {
    const s = await shop();
    const ready = await seedCatalog();
    await makeReady(ready.round.id, 3);
    await setPrice(s.id, 21_000);
    const refused = await s.order([
      { productId: ready.round.id, qty: 1, expectedPrice: 20_000 },
      { productId: s.id, qty: 1, expectedPrice: 20_000 },
    ], randomUUID());
    expect(refused.status).toBe(409);
    expect(refused.error?.details?.items?.map((row) => row.productId)).toEqual([s.id]);
    expect(await s.orders()).toBe(0);
    expect(await prisma.productRound.findUniqueOrThrow({ where: { id: ready.round.id } })).toMatchObject({ available: 3, reserved: 0 });
  });

  it('expectedPrice илгээдэггүй хуучин клиент өмнөх шигээ захиална', async () => {
    const s = await shop();
    await setPrice(s.id, 28_000);
    const accepted = await s.order([{ productId: s.id, qty: 1 }]);
    expect(accepted.status).toBe(201);
    expect(accepted.data?.subtotal).toBe(28_000);
  });

  it('бүхэл биш, сөрөг, текст үнийг хүлээж авахгүй', async () => {
    const s = await shop();
    for (const expectedPrice of [20_000.5, -1, '20000']) {
      expect((await s.order([{ productId: s.id, qty: 1, expectedPrice }])).status, String(expectedPrice)).toBe(400);
    }
    expect(await s.orders()).toBe(0);
  });
});

describe('ижил Idempotency-Key-ээр давтах', () => {
  it('үнэ өөрчлөгдсөн ч аль хэдийн үүссэн захиалгыг буцаана', async () => {
    const s = await shop();
    const key = randomUUID();
    const first = await s.order([{ productId: s.id, qty: 1, expectedPrice: 20_000 }], key);
    expect(first.status).toBe(201);
    await setPrice(s.id, 28_000);
    for (const expectedPrice of [20_000, 28_000, undefined]) {
      const again = await s.order([{ productId: s.id, qty: 1, expectedPrice }], key);
      expect(again.status, String(expectedPrice)).toBe(201);
      expect(again.data).toEqual(first.data);
    }
    expect(await s.orders()).toBe(1);
  });

  it('захиалга өөрөө сүүлийн үлдэгдлийг авсан байсан ч буцаана', async () => {
    const s = await shop();
    await makeReady(s.id, 1);
    const key = randomUUID();
    const first = await s.order([{ productId: s.id, qty: 1, expectedPrice: 20_000 }], key);
    expect(first.status).toBe(201);
    await setPrice(s.id, 28_000);
    const again = await s.order([{ productId: s.id, qty: 1, expectedPrice: 20_000 }], key);
    expect(again.status, again.error?.message).toBe(201);
    expect(again.data).toEqual(first.data);
  });

  it('үнэ зөрж зогссон түлхүүрээр шинэ үнээр захиалж болно', async () => {
    const s = await shop();
    const key = randomUUID();
    await setPrice(s.id, 28_000);
    expect((await s.order([{ productId: s.id, qty: 1, expectedPrice: 20_000 }], key)).status).toBe(409);
    expect((await s.order([{ productId: s.id, qty: 1, expectedPrice: 28_000 }], key)).status).toBe(201);
    expect(await s.orders()).toBe(1);
  });

  it('өөр сагсанд ашигласан түлхүүр өмнөх шигээ татгалзана', async () => {
    const s = await shop();
    const key = randomUUID();
    await s.order([{ productId: s.id, qty: 1, expectedPrice: 20_000 }], key);
    const other = await s.order([{ productId: s.id, qty: 2, expectedPrice: 20_000 }], key);
    expect(other.status).toBe(409);
    expect(other.error?.details?.code).toBe('IDEMPOTENCY_KEY_REUSED');
  });
});

describe('сагсны үнийг нэг хүсэлтээр шинэчлэх', () => {
  const quote = async (items: Omit<Item, 'qty' | 'expectedPrice'>[]) => {
    const response = await fetch(`${server.url}/api/cart/quote`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items }),
    });
    return { status: response.status, data: ((await response.json()) as { data?: Record<string, unknown>[] }).data };
  };

  it('зочинд бүх мөрийн одоогийн үнэ, үлдэгдлийг өгнө; тэр үнээр захиалга үүснэ', async () => {
    const s = await shop();
    await addSizes(s, { M: 20_000, XL: 26_500 });
    const ready = await seedCatalog();
    await makeReady(ready.round.id, 4);
    const items: Omit<Item, 'qty'>[] = [{ productId: s.id, selections: { Хэмжээ: 'XL' } }, { productId: ready.round.id, selections: {} }];
    const { status, data } = await quote(items);
    expect(status).toBe(200);
    expect(data).toEqual([
      { productId: s.id, selections: { Хэмжээ: 'XL' }, available: true, price: 26_500, stock: null },
      { productId: ready.round.id, selections: {}, available: true, price: 20_000, stock: 4 },
    ]);
    const placed = await s.order(items.map((item, i) => ({ ...item, qty: 1, expectedPrice: data![i]!.price })));
    expect(placed.status).toBe(201);
  });

  it('зарагдахгүй мөрийг тэмдэглэнэ: хаагдсан, нуугдсан, дууссан, байхгүй, сонголт нь алга болсон', async () => {
    const [open, closed, hidden, soldOut, noSize] = await Promise.all([shop(), shop(), shop(), shop(), shop()]);
    await prisma.productRound.update({ where: { id: closed.id }, data: { closeAt: new Date(Date.now() - 1000) } });
    await prisma.productRound.update({ where: { id: hidden.id }, data: { status: 'HIDDEN' } });
    await makeReady(soldOut.id, 0);
    await addSizes(noSize, { M: 20_000 });
    const { data } = await quote([
      { productId: open.id }, { productId: closed.id }, { productId: hidden.id }, { productId: soldOut.id },
      { productId: 'missing' }, { productId: noSize.id, selections: { Хэмжээ: 'S' } },
    ]);
    expect(data?.map((row) => row.available)).toEqual([true, false, false, false, false, false]);
    expect(data?.slice(1).every((row) => row.price === null)).toBe(true);
  });

  it('хязгааргүй том жагсаалт хүлээж авахгүй', async () => {
    expect((await quote(Array.from({ length: 31 }, () => ({ productId: 'x' })))).status).toBe(400);
    expect((await quote([])).status).toBe(400);
  });
});
