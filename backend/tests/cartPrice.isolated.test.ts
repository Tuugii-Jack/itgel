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
  error?: { code: string; message: string; details?: { code?: string; orderCode?: string; splitCodes?: string[]; items?: { productId: string; selections: object; price: number }[] } };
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
  const get = async (path: string) => {
    const response = await fetch(`${server.url}/api${path}`, { headers: { Authorization: `Bearer ${token}`, 'X-Forwarded-For': randomIp() } });
    return ((await response.json()) as { data: never }).data;
  };
  return { ...seed, id: seed.round.id, order, get, orders: () => prisma.order.count({ where: { customerId: customer.id } }) };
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

describe('өмнөх, төлөөгүй захиалгатай хүн', () => {
  const HIDDEN = /idempotency|key|түлхүүр/i;

  it('өөр агуулгатай давтвал аль захиалга үүссэнийг хэлнэ, техникийн бичвэргүй', async () => {
    const s = await shop();
    const key = randomUUID();
    const first = await s.order([{ productId: s.id, qty: 1 }], key);
    const other = await s.order([{ productId: s.id, qty: 2 }], key);
    expect(other.status).toBe(409);
    expect(other.error?.details).toEqual({ code: 'IDEMPOTENCY_KEY_REUSED', orderCode: first.data!.code, splitCodes: [] });
    expect(other.error?.message).not.toMatch(HIDDEN);
    expect(await s.orders()).toBe(1);
  });

  for (const [name, second] of [['ижил түлхүүргүй шинэ захиалга', 1], ['үлдсэнээс олон', 2]] as const) {
    it(`бараа нь өөрийнх нь захиалгад нөөцлөгдсөн бол тэр захиалгыг хэлнэ (${name})`, async () => {
      const s = await shop();
      await makeReady(s.id, second);
      const held = await s.order([{ productId: s.id, qty: 1 }], randomUUID());
      expect(held.status).toBe(201);
      const refused = await s.order([{ productId: s.id, qty: second }], randomUUID());
      expect(refused.status).toBe(409);
      expect(refused.error?.details).toEqual({ code: 'HELD_BY_OWN_ORDER', orderCode: held.data!.code });
      // Аль захиалга болохыг бараагаар нь хэлнэ: дотоод код бичвэрт гарахгүй, холбоосонд л хэрэгтэй.
      expect(refused.error?.message).toMatch(/таны төлөөгүй «[^»]+» захиалгад нөөцлөгдсөн байна/);
      expect(refused.error?.message).not.toContain(held.data!.code);
      expect(await s.orders()).toBe(1);
      expect(await prisma.productRound.findUniqueOrThrow({ where: { id: s.id } })).toMatchObject({ reserved: 1, available: second - 1 });
    });
  }

  it('сонголт бүрийн нөөцийг ялгана: M нөөцлөгдсөн ч XL дууссаныг өөрийнх гэж хэлэхгүй', async () => {
    const s = await shop();
    await addSizes(s, { M: 20_000, XL: 20_000 });
    await makeReady(s.id, 1);
    await prisma.roundSkuStock.createMany({ data: [{ roundId: s.id, skuKey: skuKeyOf({ Хэмжээ: 'M' }), selections: { Хэмжээ: 'M' }, stock: 1, available: 1 }, { roundId: s.id, skuKey: skuKeyOf({ Хэмжээ: 'XL' }), selections: { Хэмжээ: 'XL' }, stock: 0, available: 0 }] });
    await prisma.productRound.update({ where: { id: s.id }, data: { stock: 2, available: 2 } });
    const held = await s.order([{ productId: s.id, qty: 1, selections: { Хэмжээ: 'M' } }], randomUUID());
    expect(held.status).toBe(201);
    expect((await s.order([{ productId: s.id, qty: 1, selections: { Хэмжээ: 'XL' } }])).error?.details?.orderCode).toBeUndefined();
    expect((await s.order([{ productId: s.id, qty: 1, selections: { Хэмжээ: 'M' } }])).error?.details?.orderCode).toBe(held.data!.code);
  });

  it('өөр хүний захиалгыг хэзээ ч хэлэхгүй, төлсөн захиалга нөөц биш', async () => {
    const mine = await shop();
    const theirs = await shop();
    await makeReady(mine.id, 1);
    const held = await theirs.order([{ productId: mine.id, qty: 1 }], randomUUID());
    expect(held.status).toBe(201);
    const refused = await mine.order([{ productId: mine.id, qty: 1 }], randomUUID());
    expect(refused.status).toBe(409);
    expect(JSON.stringify(refused.error)).not.toContain(held.data!.code);
    await prisma.order.updateMany({ where: { code: held.data!.code }, data: { status: 'CONFIRMED' } });
    expect((await theirs.order([{ productId: mine.id, qty: 1 }], randomUUID())).error?.details?.orderCode).toBeUndefined();
  });
});

describe('ажилтан баталгаажуулаагүй, бүтэн төлсөн захиалга', () => {
  type View = { status: string; statusLabel: string; paidAmount: number; timeline: { key: string; label: string; status: string; at: string | null; estimatedAt: string | null }[]; nextAction: { progress: { key: string; current: boolean }[] } };

  it('бүх хэсэгт «төлсөн» гэж нэг мөр харагдана; бодит төлөв, мөнгө хөдлөхгүй', async () => {
    const s = await shop();
    const { code } = (await s.order([{ productId: s.id, qty: 1 }], randomUUID())).data!;
    const views = async (): Promise<View[]> => [await s.get(`/orders/${code}`), (await s.get('/me/orders') as View[])[0]!];
    for (const view of await views()) {
      expect(view.statusLabel).toBe('Шинэ');
      expect(view.nextAction.progress.find((row) => row.current)?.key).toBe('placed');
      expect(view.timeline.find((row) => row.key === 'confirmed')?.status).toBe('pending');
    }

    await prisma.order.update({ where: { code }, data: { paidAmount: 20_000, dueAmount: 0 } });
    for (const view of await views()) {
      expect(view).toMatchObject({ status: 'NEW', statusLabel: 'Төлсөн', paidAmount: 20_000 });
      expect(view.nextAction.progress.find((row) => row.current)?.key).toBe('confirmed');
      expect(view.timeline.find((row) => row.key === 'placed')?.status).toBe('done');
      expect(view.timeline.find((row) => row.key === 'confirmed')).toMatchObject({ label: 'Төлбөр баталгаажсан', status: 'current', at: null, estimatedAt: null });
    }
    expect(await prisma.order.findUniqueOrThrow({ where: { code } })).toMatchObject({ status: 'NEW', confirmedAt: null });
  });
});

describe('захиалгын мөрийн зураг', () => {
  type Row = { items: { name: string; image: string | null }[] };

  it('барааны эхний зургийг өгнө, зураггүй бол null', async () => {
    const s = await shop();
    const bare = await seedCatalog();
    await prisma.productRound.update({ where: { id: bare.round.id }, data: { closeAt: new Date(Date.now() + 86_400_000) } });
    await prisma.product.update({ where: { id: s.product.id }, data: { images: ['https://img.test/one.jpg', 'https://img.test/two.jpg'] } });
    const { code } = (await s.order([{ productId: s.id, qty: 1 }, { productId: bare.round.id, qty: 1 }], randomUUID())).data!;
    const expected = [null, 'https://img.test/one.jpg'];
    for (const path of [`/orders/${code}`, '/me/orders']) {
      const data = await s.get(path) as Row | Row[];
      const row = Array.isArray(data) ? data[0]! : data;
      expect(row.items.map((item) => item.image).sort((a, b) => (a ?? '').localeCompare(b ?? '')), path).toEqual(expected);
    }
  });
});
