import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/** Барааны төрлийн бэлэн жагсаалт (`OptionType`) ба «Код» төрөл: сонголт, үлдэгдэл, Бараагаар. */
let app: { url: string; close: () => Promise<void> };
let prisma: typeof import('../src/prisma.js').prisma;
let seed: typeof import('./helpers/seedAdmin.js');
let sign: typeof import('../src/lib/jwt.js').signCustomerToken;
let presets: readonly string[];
let randomIp: typeof import('./helpers/httpApp.js').randomIp;
beforeAll(async () => {
  ({ prisma } = await import('../src/prisma.js'));
  ({ signCustomerToken: sign } = await import('../src/lib/jwt.js'));
  ({ OPTION_PRESETS: presets } = await import('../src/modules/catalog/optionTypes.js'));
  seed = await import('./helpers/seedAdmin.js');
  const http = await import('./helpers/httpApp.js');
  ({ randomIp } = http);
  app = await http.startApp();
});
afterAll(() => app?.close());

type Headers = Record<string, string>;
type Row = { id: string | null; name: string };
const send = async (headers: Headers, method: string, path: string, body?: unknown) => {
  const response = await fetch(`${app.url}/api${path}`, { method, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': randomIp(), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = (await response.json()) as { data: any; error?: { message: string } };
  return { status: response.status, data: json.data, message: json.error?.message ?? '' };
};
const LIST = '/admin/option-types';
const fresh = (word = 'Хээ') => `${word} ${randomUUID().slice(0, 8)}`;
const named = async (headers: Headers, name: string, path = LIST) => ((await send(headers, 'GET', path)).data as Row[]).filter((row) => row.name.toLowerCase() === name.toLowerCase());
const RACES = 60;

describe('бэлэн жагсаалт', () => {
  it('«Код» үндсэн нэрсэд; админы нэмсэн нь араас нь, бүх админд, лизингийн маягтад ч', async () => {
    const one = await seed.seedAdmin('ADMIN'), two = await seed.seedAdmin('ADMIN'), leasing = await seed.seedAdmin('LEASING'), name = fresh();
    expect(presets).toContain('Код');
    const made = await send(one.headers, 'POST', LIST, { name: `  ${name.replace(' ', '   ')} ` });
    expect([made.status, made.data.name]).toEqual([201, name]);
    const all = (await send(two.headers, 'GET', LIST)).data as Row[];
    expect(all.slice(0, presets.length)).toEqual(presets.map((preset) => ({ id: null, name: preset })));
    expect(all).toContainEqual(made.data);
    expect(await named(leasing.headers, name, '/leasing/products/option-types')).toEqual([made.data]);
    expect(await prisma.auditLog.count({ where: { entity: 'OptionType', entityId: made.data.id, action: 'CREATE' } })).toBe(1);
  });

  it('том, жижиг үсэг, илүү зайгаар ялгаатай ижил нэр нэг л удаа; үндсэн нэрийг ч давхардуулахгүй; хоосон, хэт уртыг авахгүй', async () => {
    const { headers } = await seed.seedAdmin('ADMIN'), name = fresh(), made = await send(headers, 'POST', LIST, { name });
    for (const same of [name, name.toUpperCase(), ` ${name.toLowerCase()} `, name.replace(' ', ' \t ')]) {
      const again = await send(headers, 'POST', LIST, { name: same });
      expect([again.status, again.data]).toEqual([200, made.data]);
    }
    expect(await named(headers, name)).toHaveLength(1);
    for (const same of ['код', ' КОД ', 'хэмжээ']) expect((await send(headers, 'POST', LIST, { name: same })).data.id).toBeNull();
    expect((await send(headers, 'POST', LIST, { name: 'КОД' })).data.name).toBe('Код');
    expect(await prisma.optionType.count({ where: { key: { in: ['код', 'хэмжээ'] } } })).toBe(0);
    for (const bad of ['', '   ', 'а'.repeat(41)]) expect((await send(headers, 'POST', LIST, { name: bad })).status).toBe(400);
  });

  it('өөрчлөхийг зөвхөн ADMIN: OWNER харна, STAFF, LEASING, хэрэглэгч, нэвтрээгүй хүн үгүй', async () => {
    const admin = await seed.seedAdmin('ADMIN'), { customer } = await seed.seedCatalog(), name = fresh(), { data } = await send(admin.headers, 'POST', LIST, { name });
    const owner = (await seed.seedAdmin('OWNER')).headers, staff = (await seed.seedAdmin('STAFF')).headers, leasing = (await seed.seedAdmin('LEASING')).headers;
    const buyer: Headers = { Authorization: `Bearer ${sign({ sub: customer.id, email: null, phone: customer.phone, tv: customer.tokenVersion })}` };
    expect((await send(owner, 'GET', LIST)).status).toBe(200);
    for (const [who, headers, read, status] of [['OWNER', owner, 200, 403], ['STAFF', staff, 403, 403], ['LEASING', leasing, 403, 403], ['хэрэглэгч', buyer, 401, 401], ['нэвтрээгүй', {}, 401, 401]] as const) {
      expect((await send(headers, 'GET', LIST)).status, who).toBe(read);
      expect((await send(headers, 'POST', LIST, { name: fresh() })).status, who).toBe(status);
      expect((await send(headers, 'DELETE', `${LIST}/${data.id}`)).status, who).toBe(status);
    }
    expect(await named(admin.headers, name)).toHaveLength(1);
  });

  it('хасахад жагсаалтаас л алга болно: барааны төрөл, хослолын үлдэгдэл хэвээр; дахин нэмж болно', async () => {
    const { headers } = await seed.seedAdmin('ADMIN'), { category } = await seed.seedCatalog(), name = fresh(), { data } = await send(headers, 'POST', LIST, { name });
    const product = (await send(headers, 'POST', '/admin/products', { name: 'Хөшиг', categoryId: category.id, options: [{ name, values: ['Цэцэг', 'Судал'] }] })).data;
    const stocks = [{ selections: { [name]: 'Цэцэг' }, stock: 3 }, { selections: { [name]: 'Судал' }, stock: 4 }];
    const round = await send(headers, 'POST', `/admin/products/${product.id}/rounds`, { sellPrice: 10_000, costPrice: 0, stock: 7, closeAt: null, status: 'ACTIVE', skuStocks: stocks });
    expect(round.status, round.message).toBe(201);
    const roundId = (await prisma.productRound.findFirstOrThrow({ where: { productId: product.id } })).id;
    expect(await prisma.roundSkuStock.count({ where: { roundId } })).toBe(2);
    const before = JSON.stringify([await prisma.productVariant.findMany({ where: { productId: product.id } }), await prisma.roundSkuStock.findMany({ where: { roundId }, orderBy: { id: 'asc' } })]);
    expect((await send(headers, 'DELETE', `${LIST}/${data.id}`)).status).toBe(200);
    expect(await named(headers, name)).toEqual([]);
    expect(JSON.stringify([await prisma.productVariant.findMany({ where: { productId: product.id } }), await prisma.roundSkuStock.findMany({ where: { roundId }, orderBy: { id: 'asc' } })])).toBe(before);
    expect((await send(headers, 'GET', `/admin/products/${product.id}`)).data.options).toEqual([{ name, values: ['Цэцэг', 'Судал'] }]);
    expect((await send(headers, 'DELETE', `${LIST}/${data.id}`)).status).toBe(404);
    expect((await send(headers, 'POST', LIST, { name })).status).toBe(201);
  });

  it(`зэрэгцээ, ${RACES} удаа: хоёр админ ижил нэр өөр бичлэгээр нэмэх, нэмэх ба хасах`, async () => {
    const one = (await seed.seedAdmin('ADMIN')).headers, two = (await seed.seedAdmin('ADMIN')).headers;
    for (let i = 0; i < RACES; i += 1) {
      const name = fresh(), replies = await Promise.all([send(one, 'POST', LIST, { name }), send(two, 'POST', LIST, { name: name.toUpperCase() }), send(one, 'POST', LIST, { name: ` ${name}  ` })]);
      expect(replies.map((row) => row.status).sort()).toEqual([200, 200, 201]);
      expect(new Set(replies.map((row) => JSON.stringify(row.data))).size).toBe(1);
      const [removed, added] = await Promise.all([send(one, 'DELETE', `${LIST}/${replies[0]!.data.id}`), send(two, 'POST', LIST, { name })]);
      expect(removed.status).toBe(200);
      expect([200, 201], added.message).toContain(added.status);
      expect(await prisma.optionType.count({ where: { key: name.toLowerCase() } })).toBeLessThanOrEqual(1);
    }
  }, 120_000);
});

describe('«Код» төрөлтэй бараа', () => {
  it('хэрэглэгч кодоо сонгоно; сагс, «Миний захиалга», Бараагаар, үлдэгдэл яг тэр кодоор', async () => {
    const { headers } = await seed.seedAdmin('ADMIN'), { category, customer } = await seed.seedCatalog(), name = fresh('Хөшиг');
    const product = (await send(headers, 'POST', '/admin/products', { name, categoryId: category.id, options: [{ name: 'Код', values: ['A-12', 'B-07'] }, { name: 'Өнгө', values: ['Хар'] }] })).data;
    const [a, b] = [{ Код: 'A-12', Өнгө: 'Хар' }, { Код: 'B-07', Өнгө: 'Хар' }];
    await send(headers, 'POST', `/admin/products/${product.id}/rounds`, { sellPrice: 10_000, costPrice: 0, stock: 7, closeAt: null, status: 'ACTIVE', skuStocks: [{ selections: a, stock: 3 }, { selections: b, stock: 4 }] });
    const round = await prisma.productRound.findFirstOrThrow({ where: { productId: product.id } });
    const buyer: Headers = { Authorization: `Bearer ${sign({ sub: customer.id, email: null, phone: customer.phone, tv: customer.tokenVersion })}`, 'Idempotency-Key': randomUUID() };
    const order = (selections: Record<string, string>) => send({ ...buyer, 'Idempotency-Key': randomUUID() }, 'POST', '/orders', { items: [{ productId: round.id, qty: 2, selections }] });
    expect((await order({ Өнгө: 'Хар' })).status, 'код сонгоогүй').toBe(400);
    const made = await order(b);
    expect(made.status, made.message).toBe(201);
    const row = await prisma.orderItem.findFirstOrThrow({ where: { roundId: round.id }, include: { order: true } });
    expect(row.selections).toEqual(b);
    const stocks = await prisma.roundSkuStock.findMany({ where: { roundId: round.id } });
    expect(stocks.map((sku) => [(sku.selections as Record<string, string>)['Код'], sku.stock - sku.reserved]).sort()).toEqual([['A-12', 3], ['B-07', 2]]);

    await prisma.order.update({ where: { id: row.orderId }, data: { status: 'CONFIRMED', confirmedAt: new Date(), paidAmount: row.order.subtotal } });
    const [goods] = (await send(headers, 'GET', `/admin/orders/by-product?closed=all&q=${encodeURIComponent(name)}`)).data;
    expect(goods.byVariant).toEqual([expect.objectContaining({ selections: b, qty: 2 })]);
    expect(goods.byKind).toContainEqual({ kind: 'Код', rows: [{ value: 'B-07', qty: 2 }] });
    expect(JSON.stringify((await send(buyer, 'GET', '/me/goods')).data ?? null)).toContain('B-07');
  });
});
