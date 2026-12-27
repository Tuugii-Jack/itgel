import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { startFakeQpay } from './helpers/fakeQpay.js';

/**
 * Нэг бэлэн бараан дээр төлбөр, шинэ захиалга, цуцлалт зэрэг явах. Түгжээний дараалал: захиалга → гаргалт → сонголтын үлдэгдэл.
 * QPay нь хуурамч. Нэг алхамд олон transaction зэрэг нээгддэг тул холболтын тоог нэмнэ: дараалалд орвол зөрчил гарахгүй, тест хоосон болно.
 */
let bank: Awaited<ReturnType<typeof startFakeQpay>>;
let app: { url: string; close: () => Promise<void> };
let prisma: typeof import('../src/prisma.js').prisma;
let seed: typeof import('./helpers/seedAdmin.js');
let jwt: typeof import('../src/lib/jwt.js');
let http: typeof import('./helpers/httpApp.js');
let skuKeyOf: typeof import('../src/lib/skuStock.js').skuKeyOf;
let admin: Headers;
type Headers = Record<string, string>;

beforeAll(async () => {
  bank = await startFakeQpay();
  bank.stubEnv();
  const url = new URL(process.env.DATABASE_URL!);
  url.searchParams.set('connection_limit', '16');
  vi.stubEnv('DATABASE_URL', url.toString());
  ({ prisma } = await import('../src/prisma.js'));
  seed = await import('./helpers/seedAdmin.js');
  jwt = await import('../src/lib/jwt.js');
  http = await import('./helpers/httpApp.js');
  ({ skuKeyOf } = await import('../src/lib/skuStock.js'));
  app = await http.startApp();
  admin = (await seed.seedAdmin('ADMIN')).headers;
  // Тохиргооны ганц мөр production-д байдаг: эхний зэрэг хүсэлтүүд түүнийг үүсгэх гэж мөргөлдөхгүй.
  await (await import('../src/services/settings.js')).getSettings();
});
afterAll(async () => { await app?.close(); await bank?.close(); vi.unstubAllEnvs(); });
afterEach(() => { bank.reset(); vi.restoreAllMocks(); });

async function send(headers: Headers, method: string, path: string, body?: unknown) {
  const response = await fetch(`${app.url}/api${path}`, { method, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': http.randomIp(), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = (await response.json()) as { data: any; error?: { message: string; details?: { code?: string } } };
  return { status: response.status, data: json.data, message: json.error?.message ?? '' };
}

const COLORS = ['Хар', 'Цагаан'];
const color = (value: string) => ({ Өнгө: value });

/** Хоёр өнгөтэй бэлэн бараа, өнгө бүр `stock` ширхэг. */
async function goods(stock: number) {
  const { category, t } = await seed.seedCatalog();
  const product = await prisma.product.create({ data: { name: `Бараа ${t}`, categoryId: category.id, variants: { create: COLORS.map((value, sortOrder) => ({ kind: 'Өнгө', value, sortOrder })) } } });
  const round = await prisma.productRound.create({ data: {
    productId: product.id, roundNo: 1, costPrice: 1, sellPrice: 20_000, status: 'ACTIVE', closeAt: null, stock: stock * 2, available: stock * 2,
    skuStocks: { create: COLORS.map((value) => ({ skuKey: skuKeyOf(color(value)), selections: color(value), stock, available: stock })) },
  } });
  return { id: round.id, stock };
}
type Goods = Awaited<ReturnType<typeof goods>>;
const line = (item: Goods, value: string, qty = 1) => ({ productId: item.id, qty, selections: color(value) });

async function shopper() {
  const { customer } = await seed.seedCatalog();
  const headers: Headers = { Authorization: `Bearer ${jwt.signCustomerToken({ sub: customer.id, email: null, phone: customer.phone, tv: customer.tokenVersion })}` };
  return { id: customer.id, headers, buy: (items: ReturnType<typeof line>[]) => send({ ...headers, 'Idempotency-Key': randomUUID() }, 'POST', '/orders', { items }) };
}

/** Төлөөгүй захиалга. */
async function order(items: ReturnType<typeof line>[]) {
  const buyer = await shopper();
  const made = await buyer.buy(items);
  expect(`${made.status} ${made.message}`).toBe('201 ');
  const code = made.data.code as string;
  const { id } = await prisma.order.findUniqueOrThrow({ where: { code }, select: { id: true } });
  const items_ = await prisma.orderItem.findMany({ where: { orderId: id }, orderBy: { id: 'asc' } });
  return {
    id, code, items: items_,
    /** Банкны апп дээр төлсөн, мэдэгдэл нь хараахан бүртгэгдээгүй. */
    paidAtBank: async () => { const { data, message } = await send(buyer.headers, 'POST', `/orders/${code}/qpay/invoice`); expect(message).toBe(''); bank.pay(data.invoiceId); },
    verify: () => send(buyer.headers, 'POST', `/orders/${code}/qpay/verify`),
    cancelLine: (itemId: string) => send(admin, 'POST', `/admin/orders/${id}/payments/items/${itemId}/cancel`, { refund: false }),
    status: (status: string) => send(admin, 'PATCH', `/admin/orders/${id}/status`, { status }),
    revert: () => send(admin, 'POST', `/admin/orders/${id}/status/revert`, {}),
  };
}

/** Үлдэгдэл захиалгуудтайгаа яг таарна: өнгө бүрээр, гаргалтын нийтээр. */
async function assertStock(item: Goods) {
  const round = await prisma.productRound.findUniqueOrThrow({ where: { id: item.id }, include: { skuStocks: true } });
  const lines = await prisma.orderItem.findMany({ where: { roundId: item.id, cancelledAt: null, order: { status: { not: 'CANCELLED' }, deletedAt: null } } });
  const count = (value: string | null, hold: string) => lines.filter((row) => row.stockHold === hold && (!value || (row.selections as Record<string, string>).Өнгө === value)).reduce((sum, row) => sum + row.qty, 0);
  const want = (value: string | null, start: number) => { const stock = start - count(value, 'CONSUMED'), reserved = count(value, 'RESERVED'); return { stock, reserved, available: stock - reserved }; };
  for (const value of COLORS) expect(round.skuStocks.find((sku) => sku.skuKey === skuKeyOf(color(value))), value).toMatchObject(want(value, item.stock));
  expect(round, 'гаргалт').toMatchObject(want(null, item.stock * 2));
  expect(lines.filter((row) => !['CONSUMED', 'RESERVED'].includes(row.stockHold))).toEqual([]);
}
const bad = (answers: { status: number; message: string }[]) => answers.filter((row) => row.status >= 500).map((row) => `${row.status} ${row.message}`);

it('3 төлбөр, 5 шинэ захиалга, 2 мөр цуцлалт зэрэг, 20 удаа: 500 алдаагүй, төлбөр нэг удаа, үлдэгдэл яг таарна', async () => {
  const failed: string[] = [];
  for (let round = 0; round < 20; round += 1) {
    const item = await goods(30);
    const paying = await Promise.all([0, 1, 2].map((i) => order([line(item, COLORS[i % 2]!)])));
    const cancelling = [await order([line(item, 'Хар'), line(item, 'Цагаан')]), await order([line(item, 'Цагаан'), line(item, 'Хар')])];
    await cancelling[0]!.paidAtBank();
    await cancelling[0]!.verify();
    for (const one of paying) await one.paidAtBank();
    const buyers = await Promise.all(Array.from({ length: 5 }, shopper));
    const answers = await Promise.all([
      ...paying.map((one) => one.verify()),
      ...buyers.map((buyer, i) => buyer.buy([line(item, COLORS[i % 2]!)])),
      ...cancelling.map((one) => one.cancelLine(one.items[0]!.id)),
    ]);
    failed.push(...bad(answers).map((row) => `${round}: ${row}`));
    if (bad(answers).length > 0) continue;
    expect(answers.map((row) => row.status)).toEqual([200, 200, 200, 201, 201, 201, 201, 201, 200, 200]);
    for (const one of paying) expect((await prisma.payment.findMany({ where: { orderId: one.id } })).map((row) => row.amount)).toEqual([20_000]);
    await assertStock(item);
  }
  expect(failed).toEqual([]);
}, 60_000);
