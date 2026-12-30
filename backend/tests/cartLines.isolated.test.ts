import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startFakeQpay } from './helpers/fakeQpay.js';

/** Сагсны бараа алга болохгүй, давхардахгүй: төлөөгүй захиалгыг нэг нэгээр өөрчлөх, автомат цуцлалтын дараа буцах, хоёр төхөөрөмж. */
let bank: Awaited<ReturnType<typeof startFakeQpay>>;
let app: { url: string; close: () => Promise<void> };
let prisma: typeof import('../src/prisma.js').prisma;
let seed: typeof import('./helpers/seedAdmin.js');
let jwt: typeof import('../src/lib/jwt.js');
let cron: typeof import('../src/cron/index.js');
let lifecycle: typeof import('../src/modules/orders/lifecycle.js');
let randomIp: typeof import('./helpers/httpApp.js').randomIp;
let admin: Headers;
type Headers = Record<string, string>;
const HOUR = 3_600_000;

beforeAll(async () => {
  bank = await startFakeQpay();
  bank.stubEnv();
  ({ prisma } = await import('../src/prisma.js'));
  seed = await import('./helpers/seedAdmin.js');
  jwt = await import('../src/lib/jwt.js');
  cron = await import('../src/cron/index.js');
  lifecycle = await import('../src/modules/orders/lifecycle.js');
  const http = await import('./helpers/httpApp.js');
  randomIp = http.randomIp;
  app = await http.startApp();
  admin = (await seed.seedAdmin('ADMIN')).headers;
}, 30_000);
afterAll(async () => { await app?.close(); await bank?.close(); vi.unstubAllEnvs(); });

let statuses: number[] = [], retries = 0;
beforeEach(() => { statuses = []; retries = 0; vi.spyOn(console, 'warn').mockImplementation((...args) => { if (String(args[0]).includes('[retry]')) retries += 1; }); });
afterEach(() => {
  bank.reset();
  vi.restoreAllMocks();
  expect(statuses.filter((status) => status >= 500), '5xx').toEqual([]);
  expect(retries, 'түгжрэл (deadlock)').toBe(0);
});

const send = async (headers: Headers, method: string, path: string, body?: unknown) => {
  const response = await fetch(`${app.url}/api${path}`, { method, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': randomIp(), 'Idempotency-Key': randomUUID(), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  statuses.push(response.status);
  const text = await response.text(), json = (text.startsWith('{') ? JSON.parse(text) : {}) as { data: any; error?: { message: string; details?: any } };
  return { status: response.status, data: json.data, message: json.error?.message ?? '', code: json.error?.details?.code as string | undefined };
};
async function goods(name = 'Ширээ', { ready = false, price = 20_000 } = {}) {
  const { round, product, t } = await seed.seedCatalog(), label = `${name} ${t}`;
  await prisma.product.update({ where: { id: product.id }, data: { name: label } });
  await prisma.productRound.update({ where: { id: round.id }, data: { sellPrice: price, status: 'ACTIVE', closeAt: ready ? null : new Date(Date.now() + 48 * HOUR), ...(ready && { stock: 5, available: 5 }) } });
  return { id: round.id, name: label, left: async () => (await prisma.productRound.findUniqueOrThrow({ where: { id: round.id } })).available, close: () => prisma.productRound.update({ where: { id: round.id }, data: { status: 'CLOSED', closeAt: new Date(Date.now() - HOUR) } }) };
}
type Goods = Awaited<ReturnType<typeof goods>>;
async function person() {
  const { customer } = await seed.seedCatalog();
  const buyer: Headers = { Authorization: `Bearer ${jwt.signCustomerToken({ sub: customer.id, email: null, phone: customer.phone, tv: customer.tokenVersion })}` };
  const cart = async (key?: string) => (await send({ ...buyer, ...(key && { 'Idempotency-Key': key }) }, 'GET', '/me/cart')).data as { orders: any[]; lines: any[]; placed: any[] };
  return { id: customer.id, buyer, cart, lines: async () => (await cart()).lines.map((line) => [line.name.split(' ')[0], line.qty]).sort() };
}
type Person = Awaited<ReturnType<typeof person>>;
async function bought(one: Person, list: [Goods, number][], extra: Record<string, unknown> = {}, headers: Headers = {}) {
  const made = await send({ ...one.buyer, ...headers }, 'POST', '/orders', { items: list.map(([item, qty]) => ({ productId: item.id, qty })), ...extra });
  expect(`${made.status} ${made.message}`).toBe('201 ');
  const { id, items } = await prisma.order.findUniqueOrThrow({ where: { code: made.data.code }, include: { items: { orderBy: { id: 'asc' } } } }), code = made.data.code as string;
  const itemOf = (item: Goods) => items.find((row) => row.roundId === item.id)!.id;
  return {
    id, code, itemOf,
    row: () => prisma.order.findUniqueOrThrow({ where: { id }, include: { payments: true, items: true } }),
    qr: async () => (await send(one.buyer, 'POST', `/orders/${code}/qpay/invoice`)).data.invoiceId as string,
    verify: () => send(one.buyer, 'POST', `/orders/${code}/qpay/verify`),
    change: (item: Goods, qty: number) => send(one.buyer, 'PATCH', `/me/cart/${code}`, { itemId: itemOf(item), qty }),
    remove: () => send(one.buyer, 'DELETE', `/me/cart/${code}`),
    /** 12 цаг өнгөрсөн. */
    age: () => prisma.order.update({ where: { id }, data: { createdAt: new Date(Date.now() - 13 * HOUR) } }),
  };
}
const notice = async (invoice: string) => { const response = await fetch(`${app.url}/api/orders/qpay/callback?invoice_id=${invoice}`); statuses.push(response.status); };
const times = async (count: number, lanes: number, run: (i: number) => Promise<void>) => {
  let next = 0;
  await Promise.all(Array.from({ length: lanes }, async () => { while (next < count) { const i = next; next += 1; await run(i); } }));
};

describe('нэг нэгээр өөрчлөх', () => {
  it('нэгийг хасахад QR хаагдаж, захиалга цуцлагдаж, үлдсэн нь сагсанд буцна; тоо, хасалт, дахин захиалах', async () => {
    const one = await person(), [table, chair, cup] = [await goods('Ширээ'), await goods('Сандал', { price: 5_000 }), await goods('Аяга', { ready: true, price: 3_000 })];
    const order = await bought(one, [[table, 1], [chair, 2], [cup, 1]], { note: 'Орой залгана уу' }), invoice = await order.qr();
    const [shown] = (await one.cart()).orders;
    expect([shown.editable, shown.items.map((item: any) => item.stock).sort()]).toEqual([true, [5, null, null].sort()]);
    expect(await cup.left()).toBe(4);
    expect((await order.change(table, 0)).data).toEqual({ changed: true, note: 'Орой залгана уу' });
    expect([bank.status(invoice), (await order.row()).status, await cup.left()]).toEqual(['CANCELLED', 'CANCELLED', 5]);
    const cart = await one.cart();
    expect([cart.orders, await one.lines()]).toEqual([[], [['Аяга', 1], ['Сандал', 2]]]);
    expect(cart.lines.find((line) => line.productId === cup.id)).toMatchObject({ type: 'ready', price: 3_000, priceWas: null, stock: 5, available: true });
    expect((await send(one.buyer, 'GET', '/me')).data.cartCount).toBe(3);

    const line = (item: Goods) => cart.lines.find((row) => row.productId === item.id);
    expect((await send(one.buyer, 'PATCH', `/me/cart/lines/${line(chair).id}`, { qty: 4 })).data).toEqual({ changed: true });
    expect((await send(one.buyer, 'DELETE', `/me/cart/lines/${line(cup).id}`)).data).toEqual({ changed: true });
    expect((await send(one.buyer, 'DELETE', `/me/cart/lines/${line(cup).id}`)).data).toEqual({ changed: false });
    expect(await one.lines()).toEqual([['Сандал', 4]]);
    // Хөтчийн 1, серверийн 4: нэг захиалга. Хариу нь тасарсан хүсэлтийн хөтчийн хэсэг нь 1 гэдгийг хэлнэ.
    const key = randomUUID();
    await bought(one, [[chair, 5]], { cartLines: [{ id: line(chair).id, qty: 4 }] }, { 'Idempotency-Key': key });
    const after = await one.cart(key);
    expect([after.lines, after.orders[0].items[0].qty, after.placed[0].items.map((item: any) => item.qty)]).toEqual([[], 5, [1]]);
  });

  it('тоог нь солиход бусад бараа хэвээр; ижил бараа хоёр захиалгаас буцвал нэг мөр', async () => {
    const one = await person(), table = await goods('Ширээ'), chair = await goods('Сандал');
    const [a, b] = [await bought(one, [[table, 1], [chair, 1]]), await bought(one, [[chair, 3]])];
    await a.change(table, 2);
    await b.change(chair, 2);
    expect(await one.lines()).toEqual([['Сандал', 3], ['Ширээ', 2]]);
  });

  it('төлөгдчихсөн бол юу ч өөрчлөхгүй, төлбөрийг бүртгэнэ; QPay хариу өгөхгүй бол хэвээр', async () => {
    const one = await person(), table = await goods(), chair = await goods('Сандал'), order = await bought(one, [[table, 1], [chair, 1]]), invoice = await order.qr();
    bank.state.mode = 'down';
    expect(await order.change(table, 0)).toMatchObject({ status: 409, code: 'CART_RETRY' });
    bank.state.mode = 'ok';
    expect([(await order.row()).status, await one.lines()]).toEqual(['NEW', []]);
    bank.pay(invoice);
    expect(await order.change(table, 0)).toMatchObject({ status: 409, code: 'ALREADY_ORDERED' });
    expect([(await order.row()).status, (await order.row()).paidAmount, (await order.row()).items.filter((item) => item.cancelledAt), await one.lines()]).toEqual(['CONFIRMED', 40_000, [], []]);
  });

  it('админы шивсэн, хэсэгчлэн төлсөн, өөр хүний захиалгыг эндээс өөрчлөхгүй', async () => {
    const one = await person(), table = await goods(), made = await send(admin, 'POST', '/admin/orders', { customerId: one.id, items: [{ productId: table.id, qty: 1 }], status: 'NEW' });
    const typed = await prisma.order.findUniqueOrThrow({ where: { id: made.data.id }, include: { items: true } });
    expect((await one.cart()).orders[0]).toMatchObject({ editable: false, removable: true });
    expect(await send(one.buyer, 'PATCH', `/me/cart/${typed.code}`, { itemId: typed.items[0]!.id, qty: 0 })).toMatchObject({ status: 409, code: 'NOT_EDITABLE' });
    expect((await send((await person()).buyer, 'PATCH', `/me/cart/${typed.code}`, { itemId: typed.items[0]!.id, qty: 0 })).status).toBe(404);
    // Бүхэлд нь хасах нь хэвээр, бараа нь буцаж ирэхгүй.
    expect((await send(one.buyer, 'DELETE', `/me/cart/${typed.code}`)).status).toBe(200);
    const part = await bought(one, [[table, 1]]);
    await send(admin, 'POST', `/admin/orders/${part.id}/payments`, { method: 'CASH', amount: 5_000, due: 20_000 });
    expect((await one.cart()).orders[0]).toMatchObject({ editable: false, removable: false });
    expect(await part.change(table, 0)).toMatchObject({ status: 409, code: 'PARTLY_PAID' });
    expect(await one.lines()).toEqual([]);
    expect((await send({}, 'PATCH', '/me/cart/lines/x', { qty: 1 })).status).toBe(401);
  });

  it('өөр хүний сагсны мөрийг өөрчлөх, захиалахгүй; хуучирсан сагсаар захиалга үүсэхгүй', async () => {
    const one = await person(), other = await person(), table = await goods(), chair = await goods('Сандал'), order = await bought(one, [[table, 2], [chair, 1]]);
    await order.change(chair, 0);
    const [line] = (await one.cart()).lines, ref = { id: line.id, qty: 2 };
    expect((await send(other.buyer, 'PATCH', `/me/cart/lines/${line.id}`, { qty: 9 })).data).toEqual({ changed: false });
    const place = (who: Person, cartLines: unknown[], qty = 2) => send(who.buyer, 'POST', '/orders', { items: [{ productId: table.id, qty }], cartLines });
    const count = await prisma.order.count();
    expect(await place(other, [ref])).toMatchObject({ status: 409, code: 'CART_CHANGED' });
    expect(await place(one, [{ id: line.id, qty: 1 }], 1)).toMatchObject({ status: 409, code: 'CART_CHANGED' });
    expect([await prisma.order.count(), await one.lines()]).toEqual([count, [['Ширээ', 2]]]);
    expect((await place(one, [ref])).status).toBe(201);
    expect(await one.lines()).toEqual([]);
  });
});

describe('автомат цуцлалт', () => {
  it('12 цаг: өөрийнх нь бараа сагсанд үлдэнэ, нөөц суллагдана, үнэ нь одоогийнх; хассан, админы шивсэн, хэсэгчлэн төлсөн нь буцахгүй', async () => {
    const one = await person(), table = await goods(), cup = await goods('Аяга', { ready: true }), gone = await goods('Хассан'), typed = await goods('Шивсэн'), part = await goods('Дутуу');
    const order = await bought(one, [[table, 2], [cup, 1]]), removed = await bought(one, [[gone, 1]]), partly = await bought(one, [[part, 1]]);
    await removed.remove();
    await send(admin, 'POST', `/admin/orders/${partly.id}/payments`, { method: 'CASH', amount: 5_000, due: 20_000 });
    const adminMade = await send(admin, 'POST', '/admin/orders', { customerId: one.id, items: [{ productId: typed.id, qty: 1 }], status: 'NEW' });
    await prisma.order.updateMany({ where: { customerId: one.id }, data: { createdAt: new Date(Date.now() - 13 * HOUR) } });
    await prisma.productRound.update({ where: { id: table.id }, data: { sellPrice: 25_000 } });
    await cron.cancelUnpaidOrders();
    expect([(await order.row()).status, (await prisma.order.findUniqueOrThrow({ where: { id: adminMade.data.id } })).status, (await partly.row()).status, await cup.left()]).toEqual(['CANCELLED', 'CANCELLED', 'NEW', 5]);
    const { lines, orders } = await one.cart();
    expect(lines.map((line) => [line.name.split(' ')[0], line.qty, line.price, line.priceWas]).sort()).toEqual([['Аяга', 1, 20_000, null], ['Ширээ', 2, 25_000, 20_000]]);
    expect(orders.map((row) => row.code)).toEqual([partly.code]);
    // Давтан cron, хэрэглэгчийн хассан мөр буцаж ирэхгүй.
    await send(one.buyer, 'DELETE', `/me/cart/lines/${lines.find((line) => line.productId === cup.id).id}`);
    await cron.cancelUnpaidOrders();
    expect(await one.lines()).toEqual([['Ширээ', 2]]);
    // Хуучин хуудсанд нээлттэй байсан захиалгыг өөрчлөх гэвэл сагсаа дахин уншихыг хэлнэ.
    expect((await order.change(table, 1)).data).toEqual({ changed: false, note: null });
    expect(await one.lines()).toEqual([['Ширээ', 2]]);
  });

  it('тойрог хаагдсан: бараа тайлбартай үлдэж, хасаж болно; бусад нь захиалагдана; сэргээвэл сагсанд давхардахгүй', async () => {
    const one = await person(), table = await goods(), chair = await goods('Сандал'), order = await bought(one, [[table, 1], [chair, 1]]);
    await table.close();
    expect(await lifecycle.cancelUnpaidOrdersForRound(table.id, 'system')).toBe(1);
    const { lines } = await one.cart();
    expect(lines.map((line) => [line.name.split(' ')[0], line.available, line.price]).sort()).toEqual([['Сандал', true, 20_000], ['Ширээ', false, 20_000]]);
    expect((await send(one.buyer, 'POST', '/orders', { items: [{ productId: table.id, qty: 1 }], cartLines: [{ id: lines.find((line) => line.productId === table.id).id, qty: 1 }] })).status).toBe(409);
    expect(await one.lines()).toHaveLength(2);
    await prisma.$transaction((tx) => lifecycle.revertOrderStatusInTx(tx, order.id, { actor: 'test', restoreDeleted: true }));
    expect([(await order.row()).status, await one.lines()]).toEqual(['NEW', []]);
  });
});

describe('зэрэгцээ', () => {
  /** Захиалга төлөгдсөн бол бараа захиалгадаа, цуцлагдсан бол сагсандаа: хоёуланд ч, аль нь ч биш ч байхгүй. */
  const settled = async (one: Person, order: Awaited<ReturnType<typeof bought>>, invoice: string, expected: [string, number][]) => {
    const row = await order.row(), paid = bank.invoices.get(invoice)!.paidAmount;
    expect(row.payments.reduce((sum, payment) => sum + payment.amount, 0)).toBe(paid);
    expect(row.payments).toHaveLength(paid > 0 ? 1 : 0);
    expect([row.status, await one.lines()]).toEqual(paid > 0 ? ['CONFIRMED', []] : ['CANCELLED', expected]);
    return paid > 0;
  };
  const moments = ['beforeCheck', 'beforeCancel', 'afterCancel'] as const;
  const plan = () => {
    const due = new Map<string, { at: string; pay: () => void }>();
    for (const at of moments) bank.hooks[at] = (id) => { const one = due.get(id); if (one?.at === at) { due.delete(id); one.pay(); } };
    return due;
  };
  const paying = (invoice: string, notices: Promise<unknown>[], verify: () => Promise<unknown>) => () => { if (bank.status(invoice) !== 'OPEN') return; bank.pay(invoice); notices.push(notice(invoice), verify(), notice(invoice)); };

  it('нэгийг хасах ба QPay төлөлт яг зэрэг, 60 удаа', async () => {
    const due = plan(), seen = { paid: 0, back: 0 };
    await times(60, 5, async (i) => {
      const one = await person(), table = await goods(), chair = await goods('Сандал'), order = await bought(one, [[table, 1], [chair, 2]]), invoice = await order.qr(), notices: Promise<unknown>[] = [];
      due.set(invoice, { at: moments[i % 3]!, pay: paying(invoice, notices, order.verify) });
      const changed = await order.change(table, 0);
      await Promise.all(notices);
      const paid = await settled(one, order, invoice, [['Сандал', 2]]);
      expect(changed.status, changed.message).toBe(paid ? 409 : 200);
      seen[paid ? 'paid' : 'back'] += 1;
    });
    expect(seen).toEqual({ paid: 40, back: 20 });
  }, 90_000);

  it('12 цагийн цуцлалт ба төлөлт яг зэрэг, 60 удаа', async () => {
    const due = plan(), seen = { paid: 0, back: 0 };
    // Cron нэг дор олон захиалга цуцалдаг: 6 удаа, тус бүр 10 захиалга.
    for (let run = 0; run < 6; run += 1) {
      const rows = await Promise.all(Array.from({ length: 10 }, async (_, i) => {
        const one = await person(), table = await goods(), order = await bought(one, [[table, 2]]), invoice = await order.qr(), notices: Promise<unknown>[] = [];
        await order.age();
        due.set(invoice, { at: moments[(i + run) % 3]!, pay: paying(invoice, notices, order.verify) });
        return { one, order, invoice, notices };
      }));
      await cron.cancelUnpaidOrders();
      await Promise.all(rows.flatMap((row) => row.notices));
      for (const { one, order, invoice } of rows) seen[(await settled(one, order, invoice, [['Ширээ', 2]])) ? 'paid' : 'back'] += 1;
    }
    expect(seen.paid + seen.back).toBe(60);
    expect(Math.min(seen.paid, seen.back)).toBeGreaterThan(10);
  }, 90_000);

  it('хоёр төхөөрөмж нэг захиалгын өөр өөр барааг зэрэг хасах, автомат цуцлалттай зэрэг, 60 удаа: давхардахгүй', async () => {
    await times(60, 5, async (i) => {
      const one = await person(), table = await goods(), chair = await goods('Сандал'), cup = await goods('Аяга'), order = await bought(one, [[table, 1], [chair, 1], [cup, 1]]);
      const [a, b] = await Promise.all([order.change(table, 0), i % 2 ? order.change(chair, 3) : lifecycle.changeOrderStatus(order.id, 'CANCELLED', { actor: 'system', cancelMode: 'auto', whenCancelled: async (tx) => (await import('../src/modules/orders/cartLines.js')).returnToCart(tx, order.id) }).then(() => ({ data: { changed: true } }), () => ({ data: { changed: false } }))]);
      const lines = await one.lines(), first = [['Аяга', 1], ['Сандал', 1]], second = i % 2 ? [['Аяга', 1], ['Сандал', 3], ['Ширээ', 1]] : [['Аяга', 1], ['Сандал', 1], ['Ширээ', 1]];
      expect([a.data.changed, b.data.changed].filter(Boolean)).toHaveLength(1);
      expect(lines).toEqual(a.data.changed ? first : second);
    });
  }, 90_000);

  it('хоёр төхөөрөмжөөс нэг сагсаар зэрэг захиалах, хариу нь тасарсан хүсэлтийг давтах, 60 удаа: нэг л захиалга', async () => {
    await times(60, 5, async (i) => {
      const one = await person(), table = await goods(), chair = await goods('Сандал'), order = await bought(one, [[table, 2], [chair, 1]]);
      await order.change(chair, 0);
      const [line] = (await one.cart()).lines, body = { items: [{ productId: table.id, qty: 2 }], cartLines: [{ id: line.id, qty: 2 }] }, key = randomUUID();
      const place = (own: string) => send({ ...one.buyer, 'Idempotency-Key': own }, 'POST', '/orders', body);
      const answers = await Promise.all(i % 2 ? [place(key), place(key), place(key)] : [place(randomUUID()), place(randomUUID())]);
      const open = await prisma.order.findMany({ where: { customerId: one.id, status: 'NEW' }, include: { items: true } });
      expect(open.map((row) => row.items.map((item) => item.qty))).toEqual([[2]]);
      expect([await one.lines(), new Set(answers.flatMap((row) => (row.status === 201 ? [row.data.code] : []))).size]).toEqual([[], 1]);
      // Хариу нь тасарсан хүн дахин илгээхэд өмнөх захиалгаа авна.
      if (i % 2) expect((await place(key)).data.code).toBe(open[0]!.code);
    });
  }, 90_000);
});
