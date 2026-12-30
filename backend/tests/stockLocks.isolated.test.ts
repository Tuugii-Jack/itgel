import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { startFakeQpay } from './helpers/fakeQpay.js';
import { shipGoods } from './helpers/shipGoods.js';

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
// Дараалал зөв бол түгжрэл огт гарахгүй: дахин оролдлого алдааг далдлаагүйг шалгана.
let retries: unknown[][];
beforeEach(() => { retries = []; vi.spyOn(console, 'warn').mockImplementation((...args) => { if (String(args[0]).startsWith('[retry]')) retries.push(args); }); });
afterEach(() => { bank.reset(); vi.restoreAllMocks(); expect(retries, 'түгжрэл').toEqual([]); });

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

it('хоёр бараатай сагс урвуу дараалалтай: захиалах, төлөх, бүтнээр цуцлах, цуцлалтыг буцаах зэрэг', async () => {
  const failed: string[] = [];
  for (let round = 0; round < 10; round += 1) {
    const [a, b] = [await goods(40), await goods(40)];
    const pair = (i: number) => (i % 2 ? [line(a, 'Хар'), line(b, 'Цагаан')] : [line(b, 'Цагаан'), line(a, 'Хар')]);
    const paying = await Promise.all([0, 1, 2].map((i) => order(pair(i))));
    const cancelling = await Promise.all([0, 1].map((i) => order(pair(i))));
    const restoring = await Promise.all([0, 1].map((i) => order(pair(i))));
    for (const one of restoring) expect((await one.status('CANCELLED')).status).toBe(200);
    for (const one of paying) await one.paidAtBank();
    const buyers = await Promise.all(Array.from({ length: 4 }, shopper));
    const answers = await Promise.all([
      ...paying.map((one) => one.verify()), ...cancelling.map((one) => one.status('CANCELLED')), ...restoring.map((one) => one.revert()),
      ...buyers.map((buyer, i) => buyer.buy(pair(i))),
    ]);
    failed.push(...answers.filter((row) => row.status >= 300).map((row) => `${round}: ${row.status} ${row.message}`));
    await assertStock(a);
    await assertStock(b);
  }
  expect(failed).toEqual([]);
}, 60_000);

it('хугацаа нь дууссан нөөцийг шинэ захиалга авах, тэр захиалга нь төлөгдөх зэрэг: нэг ширхэг хоёр хүнд очихгүй', async () => {
  const failed: string[] = [];
  for (let round = 0; round < 12; round += 1) {
    const item = await goods(3);
    const old = await Promise.all([0, 1, 2].map(() => order([line(item, 'Хар')])));
    for (const one of old) await one.paidAtBank();
    await prisma.order.updateMany({ where: { id: { in: old.map((one) => one.id) } }, data: { createdAt: new Date(Date.now() - 90 * 86_400_000) } });
    const buyers = await Promise.all(Array.from({ length: 3 }, shopper));
    const answers = await Promise.all([old[0]!.verify(), old[1]!.verify(), ...buyers.map((buyer) => buyer.buy([line(item, 'Хар')]))]);
    failed.push(...bad(answers).map((row) => `${round}: ${row}`));
    expect(answers.slice(0, 2).map((row) => row.status)).toEqual([200, 200]);
    for (const one of old.slice(0, 2)) expect(await prisma.payment.count({ where: { orderId: one.id } })).toBe(1);
    // Мөнгө нь орсон ч бараа нь зарагдчихсан бол «үлдэгдэл хүрэлцээгүй» гэж хүнд очно. Байгаагаас илүү зарагдахгүй.
    const sku = await prisma.roundSkuStock.findUniqueOrThrow({ where: { roundId_skuKey: { roundId: item.id, skuKey: skuKeyOf(color('Хар')) } } });
    const held = await prisma.orderItem.findMany({ where: { roundId: item.id, stockHold: { in: ['RESERVED', 'CONSUMED'] } } });
    expect([held.length <= 3, sku.stock, sku.reserved, sku.available]).toEqual([true, 3 - held.filter((row) => row.stockHold === 'CONSUMED').length, held.filter((row) => row.stockHold === 'RESERVED').length, 3 - held.length]);
  }
  expect(failed).toEqual([]);
}, 60_000);

it('захиалга засах, төлөх, худалдан авах, админ үлдэгдэл хадгалах зэрэг', async () => {
  const failed: string[] = [];
  for (let round = 0; round < 10; round += 1) {
    const [a, b] = [await goods(40), await goods(40)];
    const editing = await Promise.all([order([line(a, 'Хар'), line(b, 'Хар')]), order([line(b, 'Хар'), line(a, 'Хар')])]);
    const paying = await Promise.all([0, 1].map(() => order([line(a, 'Цагаан'), line(b, 'Хар')])));
    for (const one of paying) await one.paidAtBank();
    const plans = await Promise.all(editing.map(async (one, i) => {
      const version = (await send(admin, 'GET', `/admin/orders/${one.id}`)).data.edit.version as string;
      return { one, body: { version, lines: [{ itemId: one.items[0]!.id, productId: (i ? a : b).id, selections: color('Цагаан'), qty: 2 }], expected: { total: 60_000, dueAmount: 60_000 } } };
    }));
    const buyers = await Promise.all(Array.from({ length: 3 }, shopper));
    const answers = await Promise.all([
      ...plans.map(({ one, body }) => send({ ...admin, 'Idempotency-Key': randomUUID() }, 'POST', `/admin/orders/${one.id}/edit`, body)),
      ...paying.map((one) => one.verify()),
      ...buyers.map((buyer, i) => buyer.buy(i % 2 ? [line(a, 'Хар'), line(b, 'Хар')] : [line(b, 'Хар'), line(a, 'Хар')])),
      send(admin, 'PATCH', `/admin/rounds/${a.id}`, { note: `Тэмдэглэл ${round}` }),
    ]);
    failed.push(...answers.filter((row) => row.status >= 300).map((row) => `${round}: ${row.status} ${row.message}`));
    await assertStock(a);
    await assertStock(b);
  }
  expect(failed).toEqual([]);
}, 60_000);

it('админ үлдэгдэл хадгалахад сонголтын мөр шинээр үүсэх ч зэрэг орсон төлбөр, захиалга алдагдахгүй', async () => {
  const failed: string[] = [];
  for (let round = 0; round < 10; round += 1) {
    const item = await goods(20);
    const paying = await Promise.all([0, 1, 2].map((i) => order([line(item, COLORS[i % 2]!)])));
    for (const one of paying) await one.paidAtBank();
    const buyers = await Promise.all(Array.from({ length: 3 }, shopper));
    const rows = COLORS.map((value) => ({ selections: color(value), stock: 20 }));
    const answers = await Promise.all([
      send(admin, 'PATCH', `/admin/rounds/${item.id}`, { skuStocks: rows, seen: { stock: 40, skuStocks: rows } }),
      ...paying.map((one) => one.verify()), ...buyers.map((buyer, i) => buyer.buy([line(item, COLORS[i % 2]!)])),
    ]);
    failed.push(...answers.filter((row) => row.status >= 300).map((row) => `${round}: ${row.status} ${row.message}`));
    for (const one of paying) expect(await prisma.payment.count({ where: { orderId: one.id } })).toBe(1);
    await assertStock(item);
  }
  expect(failed).toEqual([]);
}, 60_000);

it('замд болгох, буцаах, ирсэн болгох, захиалгад нь мөр нэмэх зэрэг явахад нэг нь ч 500 авахгүй', async () => {
  const failed: string[] = [];
  let saved = 0;
  for (let round = 0; round < 12; round += 1) {
    const made = await Promise.all([0, 1].map(async () => {
      const { product, round: row } = await seed.seedCatalog();
      await prisma.productRound.update({ where: { id: row.id }, data: { status: 'CLOSED', closeAt: new Date(Date.now() - 60_000) } });
      return { id: row.id, productId: product.id };
    }));
    const orders = await Promise.all([0, 1, 2, 3].map(async (i) => {
      const { customer, t } = await seed.seedCatalog();
      const lines = i % 2 ? made : [...made].reverse();
      return prisma.order.create({ include: { items: true }, data: {
        code: `LK-${t.toUpperCase()}`, customerId: customer.id, status: 'IN_TRANSIT', subtotal: 80_000, paidAmount: 80_000, dueAmount: 0,
        payments: { create: { kind: 'PAYMENT', amount: 80_000, method: 'QPAY', payeeKind: 'SHOP', actor: 'test' } },
        items: { create: lines.map((row) => ({ roundId: row.id, productId: row.productId, nameSnapshot: 'x', qty: 2, unitPrice: 20_000, costPriceSnapshot: 1 })) },
      } });
    }));
    const ship = () => shipGoods((method, path, body) => send({ ...admin, 'Idempotency-Key': randomUUID() }, method, `/admin${path}`, body), made.map((row) => row.id));
    const edits = await Promise.all(orders.map(async (one) => ({ id: one.id, version: (await send(admin, 'GET', `/admin/orders/${one.id}`)).data.edit.version as string, item: one.items[0]!.id })));
    const answers = await Promise.all([
      ship(),
      ...edits.map((one) => send({ ...admin, 'Idempotency-Key': randomUUID() }, 'POST', `/admin/orders/${one.id}/edit`, { version: one.version, lines: [{ itemId: one.item, qty: 3 }], expected: { total: 100_000, dueAmount: 20_000 } })),
      send(admin, 'GET', `/admin/cargo/goods/${made[0]!.id}`),
    ]);
    failed.push(...bad(answers).map((row) => `${round}: ${row}`));
    saved += answers.slice(1, 5).filter((row) => row.status === 200).length;
    // Тоо нь энэ хооронд засагдсан бол татгалзаж, юу ч өөрчлөхгүй: шинэ тоогоор дахин.
    if (answers[0]!.status !== 201) expect(answers[0]!.message).toBe('Хэвлэснээс хойш тоо өөрчлөгдсөн. Замд болгоогүй.');
    const shipped = answers[0]!.status === 201 ? answers[0]! : await ship();
    expect(shipped.status, shipped.message).toBe(201);
    const receive = send({ ...admin, 'Idempotency-Key': randomUUID() }, 'POST', '/admin/cargo/receive', { lines: [{ roundId: made[1]!.id, selections: {}, seen: 0, add: 1, cargoFee: 1_000 }] });
    const after = await Promise.all([send(admin, 'POST', `/admin/cargo/shipments/${shipped.data.shipmentId}/undo`), receive, send(admin, 'GET', '/admin/cargo/days?stage=transit'), send(admin, 'GET', `/admin/cargo/goods/${made[0]!.id}`)]);
    // Буцаах, ирсэн болгох хоёрын яг нэг нь болно.
    expect([after[0]!.status < 300, after[1]!.status < 300].filter(Boolean), `${after[0]!.message} | ${after[1]!.message}`).toHaveLength(1);
    failed.push(...bad(after).map((row) => `${round}: ${row}`));
  }
  expect(failed).toEqual([]);
  // Засвар бүгд татгалзагдсан бол энэ тест юу ч шалгаагүй.
  expect(saved).toBeGreaterThan(24);
}, 60_000);

it('төлбөр бүртгэх, «бүртгэгдээгүй мөнгө» анхааруулга үүсэх зэрэг: аль нь ч унахгүй, анхааруулга хаагдана', async () => {
  const { applyQpayPayment } = await import('../src/services/qpay.js');
  const { flagUnrecordedQpay } = await import('../src/services/paymentAlertKinds.js');
  const item = await goods(60);
  for (let round = 0; round < 15; round += 1) {
    const one = await order([line(item, 'Хар')]);
    await one.paidAtBank();
    const { qpayInvoiceId } = await prisma.order.findUniqueOrThrow({ where: { id: one.id }, select: { qpayInvoiceId: true } });
    const flag = () => flagUnrecordedQpay({ orderId: one.id, invoiceId: qpayInvoiceId!, amount: 20_000, reason: 'тест', actor: 'test' });
    await Promise.all([flag(), applyQpayPayment(one.id, qpayInvoiceId!, 20_000, `pay-${qpayInvoiceId}`), flag()]);
    expect(await prisma.payment.count({ where: { orderId: one.id } })).toBe(1);
    expect(await prisma.moneyException.count({ where: { orderId: one.id, status: 'OPEN' } })).toBe(0);
  }
  await assertStock(item);
}, 60_000);
