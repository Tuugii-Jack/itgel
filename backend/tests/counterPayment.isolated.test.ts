import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startFakeQpay } from './helpers/fakeQpay.js';

/** Олгох үеийн төлбөр: карт, бэлэн, данс. Эрх, дүн, QPay-тэй давхцах, давхар ба зэрэг, касс. QPay нь хуурамч. */
let bank: Awaited<ReturnType<typeof startFakeQpay>>;
let app: { url: string; close: () => Promise<void> };
let prisma: typeof import('../src/prisma.js').prisma;
let seed: typeof import('./helpers/seedAdmin.js');
let jwt: typeof import('../src/lib/jwt.js');
let randomIp: typeof import('./helpers/httpApp.js').randomIp;
type Headers = Record<string, string>;
type Role = 'ADMIN' | 'STAFF' | 'OWNER' | 'LEASING';
const who = {} as Record<Role | 'STAFF2', { headers: Headers; id: string; name: string }>;

beforeAll(async () => {
  bank = await startFakeQpay();
  bank.stubEnv();
  ({ prisma } = await import('../src/prisma.js'));
  seed = await import('./helpers/seedAdmin.js');
  jwt = await import('../src/lib/jwt.js');
  const http = await import('./helpers/httpApp.js');
  randomIp = http.randomIp;
  app = await http.startApp();
  for (const [key, role] of [['ADMIN', 'ADMIN'], ['STAFF', 'STAFF'], ['STAFF2', 'STAFF'], ['OWNER', 'OWNER'], ['LEASING', 'LEASING']] as const) {
    const { headers, admin } = await seed.seedAdmin(role);
    who[key] = { headers, id: admin.id, name: admin.name };
  }
});
afterAll(async () => { await app?.close(); await bank?.close(); vi.unstubAllEnvs(); });
afterEach(() => { bank.reset(); vi.restoreAllMocks(); });

const send = async (headers: Headers, method: string, path: string, body?: unknown) => {
  const response = await fetch(`${app.url}/api${path}`, { method, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': randomIp(), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = (await response.json()) as { data: any; error?: { message: string; details?: any } };
  return { status: response.status, data: json.data, message: json.error?.message ?? '', code: json.error?.details?.code as string | undefined, details: json.error?.details };
};

/** Барааны үнэ төлөгдсөн, ирсэн, карго нь дутуу захиалга. */
async function order({ cargo = 18_000, qty = 1, customer, ...extra }: { cargo?: number; qty?: number; customer?: { id: string; phone: string | null; tokenVersion: number } } & Record<string, unknown> = {}) {
  const { customer: fresh, round, product, t } = await seed.seedCatalog(), owner = customer ?? fresh;
  await prisma.productRound.update({ where: { id: round.id }, data: { cargoFee: cargo } });
  const made = await prisma.order.create({ data: {
    code: `CP-${t.toUpperCase()}`, customerId: owner.id, status: 'ARRIVED', subtotal: qty * 10_000, paidAmount: qty * 10_000, shopPaidAmount: qty * 10_000, cargoFee: cargo * qty, dueAmount: cargo * qty, fulfilment: 'PICKUP',
    payments: { create: { kind: 'PAYMENT', amount: qty * 10_000, method: 'QPAY', payeeKind: 'SHOP', actor: 'system:qpay', createdAt: new Date(Date.now() - 3 * 86_400_000) } },
    items: { create: { roundId: round.id, productId: product.id, nameSnapshot: 'Ширээ', qty, arrivedQty: qty, arrivedAt: new Date(), unitPrice: 10_000, costPriceSnapshot: 1, stockHold: 'CONSUMED', fulfilment: 'PICKUP' } },
    ...extra,
  }, include: { items: true } });
  const buyer: Headers = { Authorization: `Bearer ${jwt.signCustomerToken({ sub: owner.id, email: null, phone: owner.phone, tv: owner.tokenVersion })}` };
  const now = () => prisma.order.findUniqueOrThrow({ where: { id: made.id }, include: { items: true, payments: { orderBy: { createdAt: 'asc' } } } });
  return {
    id: made.id, code: made.code, customer: owner, buyer, itemId: made.items[0]!.id, due: cargo * qty, now,
    line: (count = qty) => ({ itemId: made.items[0]!.id, qty: count, expectedHandedQty: 0 }),
    /** Олгох үед авсан төлбөрүүд, олгосон ширхэг, үлдэгдэл. */
    result: async () => { const row = await now(); return { paid: row.payments.slice(1).map((payment) => [payment.method, payment.amount, payment.reference]), handed: row.items[0]!.handedOverQty, due: row.dueAmount, status: row.status }; },
    qr: async () => { const made = await send(buyer, 'POST', `/orders/${(await now()).code}/qpay/invoice`); expect(made.message).toBe(''); return made.data.invoiceId as string; },
  };
}
type Placed = Awaited<ReturnType<typeof order>>;
const pay = (orders: Placed[], method: string, { by = who.STAFF, key = randomUUID(), dues, ...extra }: { by?: { headers: Headers }; key?: string; dues?: number[] } & Record<string, unknown> = {}) =>
  send({ ...by.headers, 'Idempotency-Key': key }, 'POST', '/admin/handover/pay', { items: orders.map((one) => one.line()), method, dues: orders.map((one, i) => ({ orderId: one.id, amount: dues?.[i] ?? one.due })), ...extra });
const UNTOUCHED = { paid: [], handed: 0, due: 18_000, status: 'ARRIVED' };
const ref = () => `ХБ ${randomUUID().slice(0, 8)}`;

describe('карт, бэлэн, данс', () => {
  it('бүтэн үлдэгдлийг авч, тэр дор нь олгоно: дэвтэр, түүх, үйлдлийн бүртгэл', async () => {
    for (const [method, by] of [['CARD', who.STAFF], ['CASH', who.ADMIN]] as const) {
      const one = await order();
      const done = await pay([one], method, { by });
      expect([done.message, done.data]).toEqual(['', { itemCount: 1, pieceCount: 1, orderIds: [one.id], completedOrderIds: [one.id], payments: 1 }]);
      expect(await one.result()).toEqual({ paid: [[method, 18_000, null]], handed: 1, due: 0, status: 'HANDED_OVER' });
      const [, payment] = (await one.now()).payments;
      expect(payment).toMatchObject({ actor: `admin:${by.id}`, payeeKind: 'SHOP', kind: 'PAYMENT', note: 'Хүлээлгэн өгөх үед авсан' });
      expect(await prisma.auditLog.findFirst({ where: { action: 'COUNTER_PAYMENT', entityId: one.id } })).toMatchObject({ actor: `admin:${by.id}`, after: { paymentId: payment!.id, amount: 18_000, method, reference: null } });
    }
  });

  it('данс: гүйлгээний дугаар заавал, давхардсан дугаар орохгүй, нэг гүйлгээг нэг захиалгад', async () => {
    const [a, b] = [await order(), await order()], reference = ref();
    expect((await pay([a], 'BANK_TRANSFER', { by: who.ADMIN })).status).toBe(400);
    expect((await pay([a], 'BANK_TRANSFER', { by: who.ADMIN, reference: '   ' })).status).toBe(400);
    expect((await pay([a], 'BANK_TRANSFER', { by: who.ADMIN, reference })).message).toBe('');
    expect(await a.result()).toEqual({ paid: [['BANK_TRANSFER', 18_000, reference.toUpperCase()]], handed: 1, due: 0, status: 'HANDED_OVER' });
    // Зай, том жижиг үсэг өөр ч ижил гүйлгээ. Гар бүртгэлийн замаас ч харагдана.
    expect((await pay([b], 'BANK_TRANSFER', { by: who.ADMIN, reference: ` ${reference.toLowerCase().replace(' ', '  ')} ` })).code).toBe('BANK_REFERENCE_USED');
    expect((await send(who.ADMIN.headers, 'POST', `/admin/orders/${b.id}/payments`, { amount: 18_000, method: 'BANK_TRANSFER', reference })).status).toBe(409);
    const manual = ref(), other = await order();
    expect((await send(who.ADMIN.headers, 'POST', `/admin/orders/${other.id}/payments`, { amount: 18_000, method: 'BANK_TRANSFER', reference: manual })).status).toBe(201);
    expect((await pay([b], 'BANK_TRANSFER', { by: who.ADMIN, reference: manual })).code).toBe('BANK_REFERENCE_USED');
    const c = await order({ customer: b.customer });
    expect((await pay([b, c], 'BANK_TRANSFER', { by: who.ADMIN, reference: ref() })).code).toBe('ONE_ORDER_PER_RECEIPT');
    expect([await b.result(), await c.result()]).toEqual([UNTOUCHED, UNTOUCHED]);
  });

  it('нэг хүний хоёр захиалга: төлбөр захиалга бүрд тусдаа, нэг нь болохгүй бол аль нь ч үгүй', async () => {
    const a = await order(), b = await order({ customer: a.customer, cargo: 5_000 }), free = await order({ customer: a.customer, cargo: 0 });
    expect((await pay([a, b], 'CARD', { dues: [18_000, 4_000] })).code).toBe('DUE_CHANGED');
    expect(await a.result()).toEqual(UNTOUCHED);
    const items = [a, b, free].map((one) => one.line());
    const done = await send({ ...who.STAFF.headers, 'Idempotency-Key': randomUUID() }, 'POST', '/admin/handover/pay', { items, method: 'CARD', dues: [{ orderId: a.id, amount: 18_000 }, { orderId: b.id, amount: 5_000 }] });
    expect([done.message, done.data.payments, done.data.pieceCount]).toEqual(['', 2, 3]);
    expect([(await a.result()).paid, (await b.result()).paid, (await free.result()).paid]).toEqual([[['CARD', 18_000, null]], [['CARD', 5_000, null]], []]);
  });
});

describe('эрх', () => {
  it('карт, бэлэн ADMIN ба STAFF; данс зөвхөн ADMIN; LEASING, OWNER, хэрэглэгч, зочин боломжгүй', async () => {
    const one = await order();
    for (const method of ['CARD', 'CASH', 'BANK_TRANSFER']) {
      for (const role of ['LEASING', 'OWNER'] as const) expect([role, method, (await pay([one], method, { by: who[role], reference: ref() })).status]).toEqual([role, method, 403]);
      expect((await pay([one], method, { by: { headers: one.buyer }, reference: ref() })).status).toBe(401);
      expect((await pay([one], method, { by: { headers: {} }, reference: ref() })).status).toBe(401);
    }
    const refused = await pay([one], 'BANK_TRANSFER', { reference: ref() });
    expect([refused.status, refused.message]).toEqual([403, 'Дансны орлогыг зөвхөн үндсэн ADMIN бүртгэнэ.']);
    expect((await pay([one], 'QPAY')).status).toBe(400);
    expect(await one.result()).toEqual(UNTOUCHED);
    expect(bank.calls.length).toBe(0);
  });

  it('дэлгүүрээс авах бараагүй захиалга, лизингийн үлдэгдэл: зөвхөн QPay, лизингийн данс', async () => {
    const delivery = await order();
    await prisma.orderItem.update({ where: { id: delivery.itemId }, data: { fulfilment: 'DELIVERY' } });
    expect(await pay([delivery], 'CASH')).toMatchObject({ status: 409, code: 'QPAY_REQUIRED' });
    const leasing = await order({ isLeasing: true, leasingFee: 1_000, paidAmount: 1_000, shopPaidAmount: 0, dueAmount: 28_000 });
    expect(await pay([leasing], 'CARD', { dues: [28_000] })).toMatchObject({ status: 409, code: 'LEASING_BALANCE_DUE' });
    for (const one of [delivery, leasing]) expect([(await one.result()).paid, (await one.result()).handed]).toEqual([[], 0]);
  });
});

describe('зарим барааг нь хүргүүлэх захиалга', () => {
  /** «Ширээ»-г дэлгүүрээс авна, «Аяга»-г хүргүүлнэ. Үлдэгдэлд хоёулангийнх нь карго орсон. */
  async function mixed() {
    const one = await order({ cargo: 18_000 }), item = (await one.now()).items[0]!;
    const cup = await prisma.orderItem.create({ data: { orderId: one.id, roundId: item.roundId, productId: item.productId, nameSnapshot: 'Аяга', qty: 1, arrivedQty: 1, arrivedAt: new Date(), unitPrice: 0, costPriceSnapshot: 0, stockHold: 'CONSUMED' } });
    const chosen = await send(one.buyer, 'POST', `/orders/${one.code}/fulfilment`, { type: 'DELIVERY', payMethod: 'QPAY', district: 'Баянгол', khoroo: '3', address: 'Байр 1, 20 тоот', itemIds: [cup.id] });
    expect([chosen.message, chosen.data.dueAmount]).toEqual(['', 36_000]);
    const state = async () => {
      const row = await prisma.order.findUniqueOrThrow({ where: { id: one.id }, include: { items: true, delivery: true, payments: { orderBy: { createdAt: 'asc' } } } });
      return { paid: row.payments.slice(1).map((payment) => [payment.method, payment.amount]), handed: [item.id, cup.id].map((id) => row.items.find((entry) => entry.id === id)!.handedOverQty), due: row.dueAmount, status: row.status, delivery: row.delivery!.status === 'DELIVERED' };
    };
    return { ...one, due: 36_000, cup: cup.id, state };
  }
  const IDLE = { paid: [], handed: [0, 0], due: 36_000, status: 'ARRIVED', delivery: false };

  it('дэлгүүрээс бараагаа авахдаа бүтэн үлдэгдлээ карт, бэлэн, дансаар төлнө; хүргэлтийн бараа олгогдохгүй, хүргэлтдээ үлдэнэ', async () => {
    for (const [method, by, extra] of [['CARD', who.STAFF, {}], ['CASH', who.STAFF, {}], ['BANK_TRANSFER', who.ADMIN, { reference: ref() }]] as const) {
      const one = await mixed();
      const done = await pay([one], method, { by, ...extra });
      expect([done.message, done.data?.pieceCount, done.data?.completedOrderIds]).toEqual(['', 1, []]);
      expect(await one.state()).toEqual({ paid: [[method, 36_000]], handed: [1, 0], due: 0, status: 'ARRIVED', delivery: false });
      expect((await prisma.orderItem.findUniqueOrThrow({ where: { id: one.cup } })).fulfilment).toBe('DELIVERY');
    }
  });

  it('хүргэлтийн барааг өөрийг нь, эсвэл хамт олгуулах гэвэл татгалзана; дутуу дүн авахгүй; эрх хэвээр', async () => {
    const one = await mixed(), items = [{ itemId: one.cup, qty: 1, expectedHandedQty: 0 }], dues = [{ orderId: one.id, amount: 36_000 }];
    for (const lines of [items, [one.line(), ...items]]) {
      const refused = await send({ ...who.ADMIN.headers, 'Idempotency-Key': randomUUID() }, 'POST', '/admin/handover/pay', { items: lines, method: 'CARD', dues });
      expect([refused.status, refused.code, refused.message]).toEqual([409, 'QPAY_REQUIRED', expect.stringContaining('"Аяга" хүргэлтээр очно')]);
    }
    expect((await pay([one], 'CARD', { dues: [18_000] })).code).toBe('DUE_CHANGED');
    expect((await pay([one], 'BANK_TRANSFER', { reference: ref() })).status).toBe(403);
    for (const role of ['OWNER', 'LEASING'] as const) expect((await pay([one], 'CARD', { by: who[role] })).status).toBe(403);
    expect(await one.state()).toEqual(IDLE);
  });

  it('карт ба QPay яг зэрэг: төлбөр яг нэг, хүргэлтийн бараа аль ч үед олгогдохгүй', async () => {
    for (let i = 0; i < 14; i += 1) {
      const one = await mixed(), invoice = await one.qr();
      const customer = async () => { await new Promise((resolve) => setTimeout(resolve, i * 2)); if (bank.status(invoice) === 'OPEN') bank.pay(invoice); await fetch(`${app.url}/api/orders/qpay/callback?invoice_id=${invoice}`); };
      const [card] = await Promise.all([pay([one], 'CARD'), customer(), customer()]);
      const { paid, handed, due, status, delivery } = await one.state();
      expect([paid.length, due, status, delivery], `${i}: ${card.message}`).toEqual([1, 0, 'ARRIVED', false]);
      expect([card.status, paid[0], handed]).toEqual(card.status === 200 ? [200, ['CARD', 36_000], [1, 0]] : [409, ['QPAY', 36_000], [0, 0]]);
    }
  });

  it('олгох гэж байтал хэрэглэгч сүүлийн бараагаа хүргүүлэхээр сонговол зэрэг болсон ч дэлгүүрээс олгож мөнгө авахгүй, эсвэл олгосон нь хүргэлтэд орохгүй', async () => {
    for (let i = 0; i < 10; i += 1) {
      const one = await order();
      await prisma.orderItem.update({ where: { id: one.itemId }, data: { fulfilment: null } });
      const choose = () => send(one.buyer, 'POST', `/orders/${one.code}/fulfilment`, { type: 'DELIVERY', payMethod: 'QPAY', district: 'Баянгол', khoroo: '3', address: 'Байр 1, 20 тоот', itemIds: [one.itemId] });
      const [card, chose] = await Promise.all([pay([one], 'CARD'), choose()]);
      const result = await one.result(), item = (await one.now()).items[0]!;
      expect([card.status, chose.status].sort(), `${i}: ${card.message} ${chose.message}`).toEqual([200, 409]);
      expect([result.paid.length, result.handed, item.fulfilment]).toEqual(card.status === 200 ? [1, 1, 'PICKUP'] : [0, 0, 'DELIVERY']);
    }
  });
});

describe('дүн', () => {
  it('дэлгэц дээрх дүн өөрчлөгдсөн бол юу ч хадгалахгүй, шинэ дүнг буцаана; хэсэгчлэн авахгүй', async () => {
    const one = await order();
    for (const amount of [17_999, 18_001, 1]) {
      const refused = await pay([one], 'CASH', { dues: [amount] });
      expect([refused.status, refused.details]).toEqual([409, { code: 'DUE_CHANGED', dues: { [one.id]: 18_000 } }]);
    }
    const item = (await one.now()).items[0]!;
    await prisma.productRound.update({ where: { id: item.roundId }, data: { cargoFee: 21_000 } });
    expect((await pay([one], 'CASH')).details).toEqual({ code: 'DUE_CHANGED', dues: { [one.id]: 21_000 } });
    expect(await one.result()).toEqual({ ...UNTOUCHED, due: 21_000 });
    expect((await pay([one], 'CASH', { dues: [21_000] })).message).toBe('');
    expect((await one.result()).paid).toEqual([['CASH', 21_000, null]]);
    // Төлбөргүй захиалгад энэ замаар мөнгө бүртгэхгүй.
    const free = await order({ cargo: 0 });
    expect((await pay([free], 'CASH', { dues: [5_000] })).code).toBe('DUE_CHANGED');
    expect((await free.result()).paid).toEqual([]);
  });

  it('буруу бүртгэлийг устгахгүй: ADMIN буцаалтаар засна, STAFF чадахгүй', async () => {
    const one = await order();
    expect((await pay([one], 'CASH')).message).toBe('');
    expect((await send(who.STAFF.headers, 'POST', `/admin/orders/${one.id}/payments/refunds`, { amount: 18_000, method: 'CASH' })).status).toBe(403);
    expect((await send(who.ADMIN.headers, 'POST', `/admin/orders/${one.id}/payments/refunds`, { amount: 18_000, method: 'CASH' })).status).toBe(201);
    expect((await one.now()).payments.map((row) => [row.kind, row.method, row.amount])).toEqual([['PAYMENT', 'QPAY', 10_000], ['PAYMENT', 'CASH', 18_000], ['REFUND', 'CASH', 18_000]]);
  });
});

describe('QPay-тэй давхцах', () => {
  it('нээлттэй QR эхэлж хаагдана, дараа нь мөнгө бүртгэгдэнэ', async () => {
    const one = await order(), invoice = await one.qr();
    bank.hooks.beforeCancel = async () => { expect((await one.result()).paid).toEqual([]); };
    expect((await pay([one], 'CARD')).message).toBe('');
    expect([bank.status(invoice), (await one.result()).paid]).toEqual(['CANCELLED', [['CARD', 18_000, null]]]);
  });

  it('яг тэр мөчид QPay-ээр төлөгдсөн бол бүртгээд дахин мөнгө авахгүй; дараа нь төлбөргүй олгоно', async () => {
    for (const moment of ['already', 'beforeCancel'] as const) {
      const one = await order(), invoice = await one.qr();
      if (moment === 'already') bank.pay(invoice);
      else bank.hooks.beforeCancel = (id) => { bank.pay(id); };
      const refused = await pay([one], 'CARD');
      expect([refused.status, refused.code]).toEqual([409, 'QPAY_PAID']);
      expect(refused.message).toContain('Дахин мөнгө бүү ав');
      expect(await one.result()).toMatchObject({ handed: 0, due: 0, paid: [['QPAY', 18_000, expect.anything()]] });
      bank.reset();
      expect((await send({ ...who.STAFF.headers, 'Idempotency-Key': randomUUID() }, 'POST', '/admin/handover/partial', { items: [one.line()] })).status).toBe(200);
      expect(await one.result()).toMatchObject({ handed: 1, due: 0, status: 'HANDED_OVER' });
      expect((await one.now()).payments.length).toBe(2);
    }
  });

  it('QPay хариу өгөхгүй бол зогсоно: төлбөр ч, олголт ч үгүй', async () => {
    const one = await order(), invoice = await one.qr();
    bank.state.mode = 'down';
    const refused = await pay([one], 'CASH');
    expect([refused.status, refused.code]).toEqual([409, 'QPAY_UNAVAILABLE']);
    expect(await one.result()).toEqual(UNTOUCHED);
    bank.state.mode = 'ok';
    expect(bank.status(invoice)).toBe('OPEN');
    expect((await pay([one], 'CASH')).message).toBe('');
  });

  it('хаасны дараа шинэ QR үүссэн, эсвэл төлбөр орсон бол бүртгэхгүй', async () => {
    const one = await order();
    await one.qr();
    bank.hooks.afterCancel = async () => { delete bank.hooks.afterCancel; await one.qr(); };
    expect((await pay([one], 'CARD')).code).toBe('CANCEL_NEW_INVOICE');
    expect(await one.result()).toEqual(UNTOUCHED);
    const two = await order();
    await two.qr();
    bank.hooks.afterCancel = async () => {
      delete bank.hooks.afterCancel;
      expect((await send(who.ADMIN.headers, 'POST', `/admin/orders/${two.id}/payments`, { amount: 18_000, method: 'BANK_TRANSFER', reference: ref() })).status).toBe(201);
    };
    expect((await pay([two], 'CARD')).status).toBe(409);
    expect((await two.result()).paid.map((row) => row[0])).toEqual(['BANK_TRANSFER']);
    expect((await two.result()).handed).toBe(0);
  });

  it('карт ба QPay яг зэрэг: төлбөр яг нэг, хэзээ ч хоёр удаа бүртгэгдэхгүй', async () => {
    for (let i = 0; i < 14; i += 1) {
      const one = await order(), invoice = await one.qr();
      const customer = async () => { await new Promise((resolve) => setTimeout(resolve, i * 2)); if (bank.status(invoice) === 'OPEN') bank.pay(invoice); return (await fetch(`${app.url}/api/orders/qpay/callback?invoice_id=${invoice}`)).status; };
      const [card] = await Promise.all([pay([one], 'CARD'), customer(), customer()]);
      const result = await one.result();
      expect(result.paid.length, `${i}: ${card.message}`).toBe(1);
      expect(result.due).toBe(0);
      // Картаар болсон бол олгогдсон; QPay түрүүлсэн бол олгоогүй, дахин мөнгө аваагүй.
      expect([card.status, result.paid[0]![0], result.handed]).toEqual(card.status === 200 ? [200, 'CARD', 1] : [409, 'QPAY', 0]);
    }
  });
});

describe('давхар, зэрэг', () => {
  it('ижил товчийг давхар дарсан, хариу нь тасраад дахин илгээсэн: нэг төлбөр, нэг олголт, ижил хариу', async () => {
    for (let i = 0; i < 6; i += 1) {
      const one = await order({ qty: 2 }), key = randomUUID();
      if (i % 2) await one.qr();
      const answers = await Promise.all(Array.from({ length: 4 }, () => pay([one], 'CARD', { key })));
      const good = answers.filter((row) => row.status === 200);
      expect(good.length).toBeGreaterThan(0);
      expect(answers.every((row) => row.status === 200 || row.status === 409)).toBe(true);
      const again = await pay([one], 'CARD', { key });
      expect([again.status, again.data]).toEqual([200, good[0]!.data]);
      expect(await one.result()).toEqual({ paid: [['CARD', 36_000, null]], handed: 2, due: 0, status: 'HANDED_OVER' });
      expect((await pay([one], 'CASH', { key })).code).toBe('IDEMPOTENCY_KEY_REUSED');
    }
  });

  it('хоёр ажилтан зэрэг олгоход мөнгө нэг л удаа, бараа нэг л удаа', async () => {
    for (let i = 0; i < 10; i += 1) {
      const one = await order();
      if (i % 2) await one.qr();
      const answers = await Promise.all([pay([one], 'CARD'), pay([one], 'CASH', { by: who.STAFF2 }), pay([one], 'BANK_TRANSFER', { by: who.ADMIN, reference: ref() })]);
      expect(answers.map((row) => row.status).sort(), answers.map((row) => row.message).join(' | ')).toEqual([200, 409, 409]);
      const result = await one.result();
      expect([result.paid.length, result.handed, result.due]).toEqual([1, 1, 0]);
    }
  });

  it('нэг гүйлгээний дугаарыг хоёр захиалгад зэрэг: нэг нь л', async () => {
    for (let i = 0; i < 8; i += 1) {
      const orders = await Promise.all(Array.from({ length: 5 }, () => order())), reference = ref();
      const answers = await Promise.all([
        ...orders.slice(1).map((one) => pay([one], 'BANK_TRANSFER', { by: who.ADMIN, reference })),
        send(who.ADMIN.headers, 'POST', `/admin/orders/${orders[0]!.id}/payments`, { amount: 18_000, method: 'BANK_TRANSFER', reference }),
      ]);
      expect(answers.filter((row) => row.status < 300).length).toBe(1);
      expect(await prisma.payment.count({ where: { reference: reference.toUpperCase() } })).toBe(1);
    }
  });
});

describe('Өнөөдрийн касс', () => {
  const box = async (by: { headers: Headers }) => (await send(by.headers, 'GET', '/admin/handover/cashbox')).data;
  const sums = (methods: any[]) => Object.fromEntries(methods.filter((row) => row.count || row.refundCount).map((row) => [row.method, [row.count, row.amount, row.refundCount, row.refundAmount]]));
  beforeEach(async () => { await prisma.payment.updateMany({ data: { createdAt: new Date(Date.now() - 3 * 86_400_000) } }); });

  it('арга бүрийн тоо, дүн; STAFF зөвхөн өөрийнхөө, ADMIN бүгдийг, хэн бүртгэснийг', async () => {
    const [a, b, c, d, e] = [await order(), await order(), await order({ cargo: 7_000 }), await order(), await order()];
    expect((await pay([a], 'CARD')).message).toBe('');
    expect((await pay([b], 'CASH')).message).toBe('');
    expect((await pay([c], 'CARD', { by: who.STAFF2 })).message).toBe('');
    expect((await pay([d], 'BANK_TRANSFER', { by: who.ADMIN, reference: ref() })).message).toBe('');
    bank.pay(await e.qr());
    expect((await send(e.buyer, 'POST', `/orders/${e.code}/qpay/verify`)).data.paid).toBe(true);
    // Лизингийн данс руу орсон мөнгө дэлгүүрийн кассанд гарахгүй.
    await prisma.payment.create({ data: { orderId: e.id, kind: 'PAYMENT', amount: 999, method: 'QPAY', payeeKind: 'LEASING', actor: 'system:leasing-qpay' } });
    expect((await send(who.ADMIN.headers, 'POST', `/admin/orders/${b.id}/payments/refunds`, { amount: 18_000, method: 'CASH' })).status).toBe(201);

    const mine = await box(who.STAFF);
    expect([mine.own, sums(mine.methods), mine.people]).toEqual([true, { CARD: [1, 18_000, 0, 0], CASH: [1, 18_000, 0, 0] }, []]);
    expect(mine.methods.map((row: any) => row.method)).toEqual(['CARD', 'CASH', 'BANK_TRANSFER', 'QPAY']);
    expect(mine.rows.map((row: any) => row.orderCode).sort()).toEqual([a.code, b.code].sort());
    expect(sums((await box(who.STAFF2)).methods)).toEqual({ CARD: [1, 7_000, 0, 0] });

    const all = await box(who.ADMIN);
    expect(sums(all.methods)).toEqual({ CARD: [2, 25_000, 0, 0], CASH: [1, 18_000, 1, 18_000], BANK_TRANSFER: [1, 18_000, 0, 0], QPAY: [1, 18_000, 0, 0] });
    expect(Object.fromEntries(all.people.map((row: any) => [row.name, sums(row.methods)]))).toEqual({
      [who.STAFF.name]: { CARD: [1, 18_000, 0, 0], CASH: [1, 18_000, 0, 0] }, [who.STAFF2.name]: { CARD: [1, 7_000, 0, 0] },
      [who.ADMIN.name]: { BANK_TRANSFER: [1, 18_000, 0, 0], CASH: [0, 0, 1, 18_000] }, 'Автоматаар': { QPAY: [1, 18_000, 0, 0] },
    });
    expect(all.rows.map((row: any) => [row.kind, row.method, row.by]).sort()).toEqual([['PAYMENT', 'BANK_TRANSFER', who.ADMIN.name], ['PAYMENT', 'CARD', who.STAFF.name], ['PAYMENT', 'CARD', who.STAFF2.name], ['PAYMENT', 'CASH', who.STAFF.name], ['REFUND', 'CASH', who.ADMIN.name]].sort());
  });

  it('тайланд давхардахгүй: картаар авсан захиалга QPay-ээр төлсөнтэй яг ижил дүнгээр орно, олголтын түүхэнд нэг удаа', async () => {
    const [card, qpay] = [await order(), await order()];
    const report = async (one: Placed) => { const { data } = await send(who.ADMIN.headers, 'GET', `/admin/reports/revenue?period=3m&productIds=${(await one.now()).items[0]!.productId}`); return JSON.stringify(data).replaceAll((await one.now()).items[0]!.productId, 'x'); };
    expect(await report(card)).toBe(await report(qpay));
    expect((await pay([card], 'CARD')).message).toBe('');
    bank.pay(await qpay.qr());
    expect((await send(qpay.buyer, 'POST', `/orders/${qpay.code}/qpay/verify`)).data.paid).toBe(true);
    expect((await send({ ...who.STAFF.headers, 'Idempotency-Key': randomUUID() }, 'POST', '/admin/handover/partial', { items: [qpay.line()] })).status).toBe(200);
    expect(await report(card)).toBe(await report(qpay));
    expect(await report(card)).toContain('10000');
    const today = new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10), [year, month] = today.split('-').map(Number);
    const { data: history } = await send(who.ADMIN.headers, 'GET', `/admin/handover/history?year=${year}&month=${month}`);
    const row = history.days.find((day: any) => day.date === today).rows.find((entry: any) => entry.orderCodes.includes(card.code));
    expect([row.cash, row.card, row.bank]).toEqual([0, 18_000, 0]);
  });

  it('OWNER кассыг ADMIN-тай яг ижил бүтнээр харна, төлбөр бүртгэхгүй', async () => {
    const [a, b] = [await order(), await order()];
    expect([(await pay([a], 'CARD')).message, (await pay([b], 'CASH', { by: who.ADMIN })).message]).toEqual(['', '']);
    const [owner, admin] = [await box(who.OWNER), await box(who.ADMIN)];
    expect(owner).toEqual(admin);
    expect([owner.own, owner.people.length, owner.rows.length]).toEqual([false, 2, 2]);
    const one = await order();
    for (const method of ['CARD', 'CASH', 'BANK_TRANSFER']) expect((await pay([one], method, { by: who.OWNER, reference: ref() })).status).toBe(403);
    expect((await send(who.OWNER.headers, 'POST', `/admin/orders/${one.id}/payments`, { amount: 18_000, method: 'BANK_TRANSFER', reference: ref() })).status).toBe(403);
    expect(await one.result()).toEqual(UNTOUCHED);
  });

  it('LEASING, хэрэглэгч касс харахгүй; өчигдрийнх орохгүй', async () => {
    expect((await send(who.LEASING.headers, 'GET', '/admin/handover/cashbox')).status).toBe(403);
    const one = await order();
    expect((await send(one.buyer, 'GET', '/admin/handover/cashbox')).status).toBe(401);
    expect((await pay([one], 'CARD')).message).toBe('');
    await prisma.payment.updateMany({ where: { orderId: one.id }, data: { createdAt: new Date(Date.now() - 86_400_000) } });
    expect(sums((await box(who.ADMIN)).methods)).toEqual({});
  });
});
