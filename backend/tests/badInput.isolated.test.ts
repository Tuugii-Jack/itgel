import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';

/** Эвдэрхий, хэт том, хоосон утга: 500 биш, юуг засахыг нь хэлсэн 4xx. Санд юу ч бичигдэхгүй. */
let app: { url: string; close: () => Promise<void> };
let prisma: typeof import('../src/prisma.js').prisma;
let seed: typeof import('./helpers/seedAdmin.js');
let headers: Record<string, string>;
let sign: typeof import('../src/lib/jwt.js').signCustomerToken;
beforeAll(async () => {
  ({ prisma } = await import('../src/prisma.js'));
  ({ signCustomerToken: sign } = await import('../src/lib/jwt.js'));
  seed = await import('./helpers/seedAdmin.js');
  app = await (await import('./helpers/httpApp.js')).startApp();
  ({ headers } = await seed.seedAdmin('ADMIN'));
});
afterAll(() => app?.close());
afterEach(() => { vi.restoreAllMocks(); });

const send = async (method: string, path: string, body?: unknown, with_ = headers) => {
  const response = await fetch(`${app.url}/api${path}`, { method, headers: with_, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
  const json = (await response.json().catch(() => null)) as { data?: any; error?: { code: string; message: string } } | null;
  return { status: response.status, data: json?.data, message: json?.error?.message ?? '' };
};
const TOO_BIG = 2_147_483_648;

it('эвдэрхий JSON: 400, серверийн алдаа гэж бүртгэгдэхгүй', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  for (const [method, path] of [['POST', '/orders'], ['POST', '/admin/products'], ['PATCH', '/admin/settings'], ['POST', '/auth/phone/start']] as const) {
    for (const body of ['{"name": ', '{нэр: 1}', '[1,']) {
      const reply = await send(method, path, body);
      expect(reply.status, `${path} ${body}`).toBe(400);
      expect(reply.message).toMatch(/эвдэрхий/);
    }
  }
  expect((await send('GET', '/orders/%E0%A4%A')).status, 'эвдэрхий хаяг').toBe(400);
  expect(logged).not.toHaveBeenCalled();
});

it('үл харагдах \\u0000 тэмдэгт бичвэр, хайлт, хаягт: 400', async () => {
  const { product } = await seed.seedCatalog();
  for (const reply of [
    await send('POST', '/admin/categories', { name: 'Ширээ\u0000' }),
    await send('PATCH', `/admin/products/${product.id}`, { options: [{ name: 'Өнгө', values: ['Хар\u0000'] }] }),
    await send('GET', '/admin/orders?q=%00'),
    await send('GET', '/orders/PH-%00AA'),
  ]) expect(reply).toMatchObject({ status: 400, message: expect.stringMatching(/тэмдэгт/) });
});

it('хэт том үнэ, үлдэгдэл, дүн, огноо: 400, гаргалт үүсэхгүй', async () => {
  const { product, round } = await seed.seedCatalog();
  const good = { sellPrice: 1_000, costPrice: 1, closeAt: new Date(Date.now() + 86_400_000).toISOString() };
  for (const bad of [{ sellPrice: TOO_BIG }, { costPrice: TOO_BIG }, { stock: TOO_BIG, closeAt: null }, { sellPrice: 1e21 }, { closeAt: '+050000-01-01T00:00:00.000Z' }]) {
    const label = JSON.stringify(bad);
    expect((await send('POST', `/admin/products/${product.id}/rounds`, { ...good, ...bad })).status, label).toBe(400);
    expect((await send('PATCH', `/admin/rounds/${round.id}`, bad)).status, `засах ${label}`).toBe(400);
  }
  expect((await send('POST', `/admin/products/${product.id}/rounds`, { ...good, sellPrice: TOO_BIG })).message).toMatch(/хэт их/);
  expect(await prisma.productRound.count({ where: { productId: product.id } })).toBe(1);
  expect(await prisma.productRound.findUniqueOrThrow({ where: { id: round.id } })).toMatchObject({ sellPrice: round.sellPrice, costPrice: round.costPrice });
});

it('үнэ нь багтсан ч тоогоор үржихэд багтахгүй захиалга, хэт их буцаалт: 4xx', async () => {
  const { customer, round } = await seed.seedCatalog();
  await prisma.productRound.update({ where: { id: round.id }, data: { sellPrice: 2_000_000_000, closeAt: new Date(Date.now() + 86_400_000) } });
  const own = { 'Content-Type': 'application/json', 'Idempotency-Key': crypto.randomUUID(), Authorization: `Bearer ${sign({ sub: customer.id, email: null, phone: customer.phone, tv: customer.tokenVersion })}` };
  const order = await send('POST', '/orders', { items: [{ productId: round.id, qty: 2 }] }, own);
  expect(order.status).toBe(400);
  expect(order.message).toMatch(/хэт их/);
  expect(await prisma.order.count({ where: { customerId: customer.id } })).toBe(0);
  const paid = await prisma.order.create({ data: { code: `BI-${crypto.randomUUID().slice(0, 6)}`, customerId: customer.id, subtotal: 1, paidAmount: 1 } });
  expect((await send('POST', `/admin/orders/${paid.id}/payments/refunds`, { amount: TOO_BIG })).status).toBe(400);
});

it('хоосон үнэ 0₮ болж хадгалагдахгүй; зориуд бичсэн 0 өртөг хэвээр', async () => {
  const { category, product, round } = await seed.seedCatalog();
  const closeAt = new Date(Date.now() + 86_400_000).toISOString();
  for (const blank of ['', '  ', null, true, []]) {
    const label = JSON.stringify(blank);
    const made = await send('POST', `/admin/products/${product.id}/rounds`, { sellPrice: blank, costPrice: 1, closeAt });
    expect(made.status, `үүсгэх ${label}`).toBe(400);
    expect(made.message).toMatch(/Үнэ/);
    expect((await send('PATCH', `/admin/rounds/${round.id}`, { sellPrice: blank })).status, `засах ${label}`).toBe(400);
    expect((await send('PATCH', `/admin/rounds/${round.id}`, { optionPrices: [{ selections: { Өнгө: 'Хар' }, sellPrice: blank }] })).status, `сонголт ${label}`).toBe(400);
  }
  expect(await prisma.productRound.findUniqueOrThrow({ where: { id: round.id }, include: { optionPrices: true } })).toMatchObject({ sellPrice: round.sellPrice, optionPrices: [] });
  expect(await prisma.productRound.count({ where: { productId: product.id } })).toBe(1);
  // Тоог бичвэрээр илгээдэг хуучин маягт, 0 өртөг өмнөх шигээ.
  expect((await send('PATCH', `/admin/rounds/${round.id}`, { sellPrice: '15000', costPrice: 0 })).status).toBe(200);
  expect(await prisma.productRound.findUniqueOrThrow({ where: { id: round.id } })).toMatchObject({ sellPrice: 15_000, costPrice: 0 });
  expect(category.id).toBeTruthy();
});
