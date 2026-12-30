import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { savedCombos } from '../src/lib/combos.js';
import { signCustomerToken } from '../src/lib/jwt.js';
import { skuKeyOf } from '../src/lib/skuStock.js';
import { prisma } from '../src/prisma.js';
import { randomIp, startApp } from './helpers/httpApp.js';
import { seedAdmin, seedCatalog } from './helpers/seedAdmin.js';

/** Хослол бүрийн үнэ, зураг, «Байхгүй» (`Product.combos`). */
let app: Awaited<ReturnType<typeof startApp>>;
beforeAll(async () => { app = await startApp(); });
afterAll(async () => { await app.close(); });

const pic = (name: string) => `https://img.example.test/${name}.jpg`;
const [FRONT, BLACK, BLACK_S] = [pic('front'), pic('black'), pic('black-s')];
const COLOR = { name: 'Өнгө', values: ['Хар', 'Цагаан'], images: { Хар: BLACK } };
const SIZE = { name: 'Хэмжээ', values: ['S', 'M'] };
const of = (color: string, size: string) => ({ Өнгө: color, Хэмжээ: size });
const ALL = [of('Хар', 'S'), of('Хар', 'M'), of('Цагаан', 'S'), of('Цагаан', 'M')];
type Headers = Record<string, string>;
const send = async (headers: Headers, method: string, path: string, body?: unknown) => {
  const response = await fetch(`${app.url}/api${path}`, { method, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': randomIp(), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = (await response.json()) as { data: any; error?: { message: string; details?: { code?: string } } };
  return { status: response.status, data: json.data, message: json.error?.message ?? '', code: json.error?.details?.code };
};

async function start(combos: unknown[] | undefined, extra: Record<string, unknown> = {}) {
  const { headers } = await seedAdmin('ADMIN');
  const { category, customer } = await seedCatalog();
  const made = await send(headers, 'POST', '/admin/products', { name: 'Гутал', categoryId: category.id, images: [FRONT, BLACK, BLACK_S], options: [COLOR, SIZE], ...(combos && { combos }), ...extra });
  const id = made.data?.id as string;
  const buyer: Headers = { Authorization: `Bearer ${signCustomerToken({ sub: customer.id, email: null, phone: customer.phone, tv: customer.tokenVersion })}` };
  const release = (body: Record<string, unknown> = {}) => send(headers, 'POST', `/admin/products/${id}/rounds`, { sellPrice: 50_000, status: 'ACTIVE', closeAt: new Date(Date.now() + 86_400_000).toISOString(), ...body });
  return {
    headers, buyer, customer, made, id, release,
    save: (body: unknown) => send(headers, 'PATCH', `/admin/products/${id}`, body),
    combos: async () => (await send(headers, 'GET', `/admin/products/${id}`)).data.combos,
    prices: async (roundId: string) => Object.fromEntries((await prisma.roundOptionPrice.findMany({ where: { roundId } })).map((row) => [row.skuKey, row.sellPrice])),
  };
}
const line = (productId: string, selections: object) => ({ productId, qty: 1, selections });

describe('барааны маягтаас хадгалах', () => {
  it('бөглөсөн хослол л хадгалагдана, хоосон нь үгүй; үнэ нь дэлгүүрт гарахгүй', async () => {
    const p = await start([{ selections: ALL[0], price: 60_000, image: BLACK_S }, { selections: ALL[1], unavailable: true }, { selections: ALL[2] }, { selections: ALL[3], price: null, image: null, unavailable: false }]);
    expect(p.made.status).toBe(201);
    const want = [{ selections: ALL[0], price: 60_000, image: BLACK_S }, { selections: ALL[1], unavailable: true }];
    expect(p.made.data.combos).toEqual(want);
    expect(await p.combos()).toEqual(want);
    const round = (await p.release()).data.currentRound.id;
    const shop = (await send({}, 'GET', `/products/${round}`)).data;
    expect(shop.combos).toEqual([{ selections: ALL[0], image: BLACK_S }, { selections: ALL[1], unavailable: true }]);
    expect(JSON.stringify(shop.combos)).not.toContain('60000');
  });

  it('хослолгүй хуучин бараа, хослолын талбаргүй хуучин хуудас хэвээр ажиллана', async () => {
    const p = await start(undefined);
    expect(p.made.data.combos).toEqual([]);
    await p.save({ combos: [{ selections: ALL[0], price: 60_000 }, { selections: ALL[3], price: 70_000 }] });
    await p.save({ name: 'Гутал 2' });
    expect(await p.combos()).toHaveLength(2);
    // Хуучин хуудас «Цагаан»-ыг хасаж хадгалсан: байхгүй болсон хослол нь үлдэхгүй.
    await p.save({ options: [{ name: 'Өнгө', values: ['Хар', 'Ягаан'] }, SIZE] });
    expect(await p.combos()).toEqual([{ selections: ALL[0], price: 60_000 }]);
  });

  it('утгын нэрийг солиход маягт шинэ нэрээр нь илгээнэ: үнэ, зураг, тэмдэг дагана', async () => {
    const p = await start([{ selections: ALL[0], price: 60_000, image: BLACK_S }, { selections: ALL[1], unavailable: true }]);
    const next = [{ selections: of('Хар мат', 'S'), price: 60_000, image: BLACK_S }, { selections: of('Хар мат', 'M'), unavailable: true }];
    const saved = await p.save({ options: [{ name: 'Өнгө', values: ['Хар мат', 'Цагаан'], images: { 'Хар мат': BLACK } }, SIZE], combos: next });
    expect(saved.data.combos).toEqual(next);
  });

  it('өөр барааны зураг, бүх хослол «Байхгүй» бол 400, юу ч өөрчлөгдөхгүй', async () => {
    const p = await start([{ selections: ALL[0], price: 60_000 }]);
    const foreign = await p.save({ name: 'x', combos: [{ selections: ALL[0], image: pic('foreign') }] });
    expect([foreign.status, foreign.message]).toEqual([400, expect.stringContaining('Хар, S')]);
    const none = await p.save({ name: 'x', combos: ALL.map((selections) => ({ selections, unavailable: true })) });
    expect([none.status, none.message]).toEqual([400, expect.stringContaining('Дор хаяж нэгийг')]);
    expect(await p.combos()).toEqual([{ selections: ALL[0], price: 60_000 }]);
    expect((await prisma.product.findUniqueOrThrow({ where: { id: p.id } })).name).toBe('Гутал');
  });

  it('барааны зургаас хассан бол хослолын холбоос цэвэрлэгдэж, үнэ нь үлдэнэ', async () => {
    const p = await start([{ selections: ALL[0], price: 60_000, image: BLACK_S }]);
    await send(p.headers, 'PATCH', `/admin/products/${p.id}/images`, { images: [FRONT, BLACK] });
    expect(await p.combos()).toEqual([{ selections: ALL[0], price: 60_000 }]);
  });

  it('эрхгүй хүн хадгалж чадахгүй', async () => {
    const p = await start([]);
    for (const role of ['STAFF', 'LEASING'] as const) expect((await send((await seedAdmin(role)).headers, 'PATCH', `/admin/products/${p.id}`, { combos: [{ selections: ALL[0], price: 1 }] })).status).toBe(403);
    expect((await send({}, 'PATCH', `/admin/products/${p.id}`, { combos: [] })).status).toBe(401);
  });

  it('төрлийн тоо, утга таараагүй, эвдэрхий мөр хаягдана', () => {
    const options = [COLOR, SIZE];
    expect(savedCombos(options, [], [{ selections: { Өнгө: 'Хар' }, price: 1 }, { selections: { ...ALL[0]!, Материал: 'Мод' }, price: 1 }, { selections: of('Хар', 'XL'), price: 1 }])).toEqual([]);
    expect(savedCombos(options, [], undefined, [null, 5, { selections: 'x' }, { selections: ALL[0], price: 'үнэ' }, { selections: ALL[1], price: 7 }])).toEqual([{ selections: ALL[1], price: 7 }]);
    expect(savedCombos([], [], [{ selections: ALL[0]!, price: 1 }])).toEqual([]);
  });
});

describe('гаргалтын үнэ', () => {
  it('үнэ илгээгээгүй шинэ гаргалт барааны үнийг авна; нээлттэй гаргалтын үнэ хөдлөхгүй', async () => {
    const p = await start([{ selections: ALL[0], price: 60_000 }]);
    const first = (await p.release()).data.currentRound.id;
    expect(await p.prices(first)).toEqual({ [skuKeyOf(ALL[0]!)]: 60_000 });
    await p.save({ combos: [{ selections: ALL[0], price: 90_000 }, { selections: ALL[1], price: 95_000 }] });
    expect(await p.prices(first)).toEqual({ [skuKeyOf(ALL[0]!)]: 60_000 });
    const quoted = await send({}, 'POST', '/cart/quote', { items: [line(first, ALL[0]!), line(first, ALL[1]!)] });
    expect(quoted.data.map((row: { price: number }) => row.price)).toEqual([60_000, 50_000]);
    const second = (await p.release()).data.rounds[0].id;
    expect(await p.prices(second)).toEqual({ [skuKeyOf(ALL[0]!)]: 90_000, [skuKeyOf(ALL[1]!)]: 95_000 });
    // Маягтаас үнэ ирсэн бол яг тэр: тэнд өөрчилж болно.
    const third = (await p.release({ optionPrices: [{ selections: ALL[0], sellPrice: 70_000 }] })).data.rounds[0].id;
    expect(await p.prices(third)).toEqual({ [skuKeyOf(ALL[0]!)]: 70_000 });
  });

  it('байхгүй хослолын үнэ, үлдэгдэл дэлгүүрийн «…₮-с», «… ширхэг»-д орохгүй; админд бүтнээрээ', async () => {
    const name = `Гутал ${randomIp()}`;
    const p = await start([{ selections: ALL[0], unavailable: true }], { name });
    const optionPrices = ALL.map((selections, i) => ({ selections, sellPrice: 10_000 * (i + 1) })), skuStocks = ALL.map((selections, i) => ({ selections, stock: i + 1 }));
    const made = (await p.release({ closeAt: null, optionPrices, skuStocks })).data.currentRound;
    expect([made.stock, made.skuStocks.map((row: { stock: number }) => row.stock)]).toEqual([10, [1, 2, 3, 4]]);
    for (const shop of [(await send({}, 'GET', `/products/${made.id}`)).data, (await send({}, 'GET', `/products?type=ready&q=${encodeURIComponent(name)}`)).data.find((row: { id: string }) => row.id === made.id)]) {
      expect([shop.price, shop.priceMax, shop.stock, shop.skuStocks.map((row: { stock: number }) => row.stock)]).toEqual([20_000, 40_000, 9, [0, 2, 3, 4]]);
    }
  });

  it('нэг сонголт зарагдсан ч сонголтын дараалал солигдохгүй: дэлгүүр, жагсаалт, админ', async () => {
    const name = `Гутал ${randomIp()}`;
    const p = await start([], { name });
    const { id } = (await p.release({ closeAt: null, skuStocks: ALL.map((selections) => ({ selections, stock: 5 })) })).data.currentRound;
    // Зарагдахад сан мөрийг өөр байранд бичиж болно (хуудас нь дүүрсэн үед). Тэр нүүлтийг давтана: мөр яг хэвээрээ, байр нь сүүлд.
    for (const at of [0, 2]) {
      const row = await prisma.roundSkuStock.delete({ where: { roundId_skuKey: { roundId: id, skuKey: skuKeyOf(ALL[at]!) } } });
      await prisma.roundSkuStock.create({ data: { ...row, selections: ALL[at]!, reserved: 1, available: 4 } });
    }
    const seen = [
      (await send({}, 'GET', `/products/${id}`)).data,
      (await send({}, 'GET', `/products?type=ready&q=${encodeURIComponent(name)}`)).data.find((row: { id: string }) => row.id === id),
      (await send(p.headers, 'GET', `/admin/products/${p.id}`)).data.rounds[0],
      (await send(p.headers, 'GET', `/admin/rounds/${id}`)).data,
    ];
    for (const round of seen) expect(round.skuStocks.map((row: { selections: unknown }) => row.selections)).toEqual(ALL);
  });
});

describe('байхгүй хослолыг авахгүй', () => {
  it('сагсны тооцоо, захиалга, гар захиалга, лизинг бүгд татгалзаж, аль хослол болохыг хэлнэ', async () => {
    const p = await start([]);
    const id = (await p.release()).data.currentRound.id as string;
    const quote = () => send({}, 'POST', '/cart/quote', { items: [line(id, ALL[0]!), line(id, ALL[1]!)] });
    expect((await quote()).data.map((row: { available: boolean }) => row.available)).toEqual([true, true]);
    // Сагсанд байхад нь админ тэмдэглэв.
    await p.save({ combos: [{ selections: ALL[0], unavailable: true }] });
    expect((await quote()).data).toEqual([
      { productId: id, selections: ALL[0], available: false, price: null, stock: null, reason: 'COMBO_UNAVAILABLE' },
      { productId: id, selections: ALL[1], available: true, price: 50_000, stock: null },
    ]);
    const before = await prisma.order.count();
    for (const leasing of [false, true]) {
      const order = await send(p.buyer, 'POST', '/orders', { items: [line(id, ALL[1]!), line(id, ALL[0]!)], leasing });
      expect([order.status, order.code, order.message]).toEqual([409, 'COMBO_UNAVAILABLE', '"Гутал" — Хар, S байхгүй. Өөр сонголт авна уу.']);
    }
    // Хуучин клиент хэмжээ, өнгийг тусад нь илгээдэг.
    expect((await send(p.buyer, 'POST', '/orders', { items: [{ productId: id, qty: 1, size: 'S', color: 'Хар' }] })).code).toBe('COMBO_UNAVAILABLE');
    const manual = await send(p.headers, 'POST', '/admin/orders', { customerId: p.customer.id, items: [line(id, ALL[0]!)] });
    expect([manual.status, manual.code]).toEqual([409, 'COMBO_UNAVAILABLE']);
    expect(await prisma.order.count()).toBe(before);
    expect((await send(p.buyer, 'POST', '/orders', { items: [line(id, ALL[1]!)] })).status).toBe(201);
    // Тэмдгийг авмагц дахин зарагдана.
    await p.save({ combos: [] });
    expect((await send(p.buyer, 'POST', '/orders', { items: [line(id, ALL[0]!)] })).status).toBe(201);
  });

  it('өмнө нь захиалсан хослолыг дараа нь «Байхгүй» болгоход тэр захиалга хэвээр, нөөц нь зөв суллагдана', async () => {
    const p = await start([]);
    const id = (await p.release({ closeAt: null, skuStocks: ALL.map((selections) => ({ selections, stock: 3 })) })).data.currentRound.id as string;
    const order = await send(p.buyer, 'POST', '/orders', { items: [line(id, ALL[0]!)] });
    expect(order.status).toBe(201);
    await p.save({ combos: [{ selections: ALL[0], unavailable: true }] });
    const mine = await send(p.buyer, 'GET', `/orders/${order.data.code}`);
    expect([mine.status, mine.data.items[0].selections, mine.data.subtotal]).toEqual([200, ALL[0], 50_000]);
    const sku = () => prisma.roundSkuStock.findFirstOrThrow({ where: { roundId: id, skuKey: skuKeyOf(ALL[0]!) }, select: { stock: true, reserved: true } });
    expect(await sku()).toEqual({ stock: 3, reserved: 1 });
    const row = await prisma.order.findUniqueOrThrow({ where: { code: order.data.code } });
    expect((await send(p.headers, 'PATCH', `/admin/orders/${row.id}/status`, { status: 'CANCELLED', reason: 'Туршилт' })).status).toBeLessThan(300);
    expect(await sku()).toEqual({ stock: 3, reserved: 0 });
  });
});

describe('зураг: хослолынх, утгынх, эхний зураг', () => {
  it('захиалгын мөр, хүргэлтийн жагсаалт ижил дүрэмтэй', async () => {
    const p = await start([{ selections: ALL[0], image: BLACK_S }]);
    const id = (await p.release()).data.currentRound.id as string;
    const images: Record<string, string> = {};
    for (const [i, selections] of ALL.entries()) {
      const { data } = await send(p.buyer, 'POST', '/orders', { items: [line(id, selections)] });
      images[i] = (await send(p.buyer, 'GET', `/orders/${data.code}`)).data.items[0].image;
      const order = await prisma.order.update({ where: { code: data.code }, data: { fulfilment: 'DELIVERY', status: 'ARRIVED' } });
      await prisma.delivery.create({ data: { orderId: order.id, scheduledDay: new Date(), district: 'Баянгол', khoroo: '1', addressText: 'x' } });
      const listed = (await send(p.headers, 'GET', '/admin/deliveries?pageSize=500')).data.deliveries ?? (await send(p.headers, 'GET', '/admin/deliveries?pageSize=500')).data;
      const mine = (Array.isArray(listed) ? listed : listed.items ?? []).find((row: { order: { id: string } }) => row.order.id === order.id);
      expect(mine.order.items[0].image).toBe(images[i]);
    }
    expect(images).toEqual({ 0: BLACK_S, 1: BLACK, 2: FRONT, 3: FRONT });
  });
});
