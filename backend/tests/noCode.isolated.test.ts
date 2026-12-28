import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { startFakeQpay } from './helpers/fakeQpay.js';

/** Дотоод захиалгын код хэрэглэгчийн QPay-ийн утга, и-мэйл, SMS, алдааны бичвэрт гарахгүй. Жинхэнэ үйлчилгээ рүү юу ч гарахгүй. */
/** Дотоод код, хуучин «Баталгаажсан» төлөв хоёул хүнд харагдахгүй. */
const CODE = /PH-|[Бб]аталгааж(?:сан|лаа)/;
const mail = vi.hoisted(() => ({ sent: [] as { to: string; subject: string; text: string; html?: string }[] }));
vi.mock('../src/services/mail.js', async (original) => ({ ...await original<typeof import('../src/services/mail.js')>(), sendMail: async (letter: (typeof mail.sent)[number]) => { mail.sent.push(letter); return { ok: true }; } }));

let bank: Awaited<ReturnType<typeof startFakeQpay>>;
let app: { url: string; close: () => Promise<void> };
let prisma: typeof import('../src/prisma.js').prisma;
let seed: typeof import('./helpers/seedAdmin.js');
let signCustomerToken: typeof import('../src/lib/jwt.js').signCustomerToken;
beforeAll(async () => {
  bank = await startFakeQpay();
  bank.stubEnv();
  ({ prisma } = await import('../src/prisma.js'));
  ({ signCustomerToken } = await import('../src/lib/jwt.js'));
  seed = await import('./helpers/seedAdmin.js');
  app = await (await import('./helpers/httpApp.js')).startApp();
});
afterAll(async () => { await app?.close(); await bank?.close(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

async function made(names: string[], over: object = {}, person: object = {}) {
  const { customer, round, product } = await seed.seedCatalog();
  const who = await prisma.customer.update({ where: { id: customer.id }, data: person });
  await prisma.productRound.update({ where: { id: round.id }, data: { stock: 99, available: 99 } });
  const order = await prisma.order.create({ data: {
    code: `PH-${randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase()}`, customerId: who.id, subtotal: 60_000, dueAmount: 60_000, ...over,
    items: { create: names.map((nameSnapshot) => ({ roundId: round.id, productId: product.id, nameSnapshot, qty: 1, unitPrice: 60_000 / names.length, costPriceSnapshot: 1 })) },
  } });
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${signCustomerToken({ sub: who.id, email: who.email, phone: who.phone, tv: who.tokenVersion })}` };
  const call = async (path: string, method = 'GET', body?: unknown) => {
    const response = await fetch(`${app.url}/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: response.status, ...((await response.json()) as { data?: any; error?: { message: string } }) };
  };
  const invoice = async (body: object = {}) => {
    const result = await call(`/orders/${order.code}/qpay/invoice`, 'POST', body);
    expect(result.status, result.error?.message).toBe(201);
    return bank.invoices.get(result.data.invoiceId)!;
  };
  return { who, order, call, invoice };
}

describe('QPay-ийн утга', () => {
  it('«Итгэл <утас>, <бараа>»; дотоод дугаар нь нэхэмжлэлийн дугаартаа үлдэнэ', async () => {
    const one = await made(['Модон ор']), many = await made(['Модон ор', 'Ширээ', 'Ширээ', 'Сандал']);
    const [first, second] = [await one.invoice(), await many.invoice()];
    expect(first.description).toBe(`Итгэл ${one.who.phone}, Модон ор`);
    expect(second.description).toBe(`Итгэл ${many.who.phone}, Модон ор ба 2 бараа`);
    expect(first.senderNo).toMatch(new RegExp(`^${one.order.code}-`));
  });

  it('лизингийн шимтгэл, үндсэн төлбөр, карго нэрээрээ ялгагдана; мөнгө зөв дансанд', async () => {
    const lease = { isLeasing: true, payeeKind: 'LEASING', leasingFee: 6_000, dueAmount: 66_000 };
    const fee = await made(['Модон ор'], lease);
    expect(await fee.invoice()).toMatchObject({ account: 'leasing', amount: 6_000, description: `Лизинг шимтгэл ${fee.who.phone}, Модон ор` });
    const rest = await made(['Модон ор'], { ...lease, paidAmount: 6_000, dueAmount: 60_000, status: 'CONFIRMED' });
    expect(await rest.invoice()).toMatchObject({ account: 'leasing', description: `Лизинг үндсэн ${rest.who.phone}, Модон ор` });
    const cargo = await made(['Модон ор'], { ...lease, paidAmount: 6_000, cargoFee: 9_000, dueAmount: 69_000, status: 'ARRIVED' });
    expect(await cargo.invoice({ purpose: 'CARGO' })).toMatchObject({ account: 'shop', amount: 9_000, description: `Итгэл карго ${cargo.who.phone}, Модон ор` });
  });

  it('хязгаарт багтана, утас нь тасрахгүй; утасгүй хуучин бүртгэлд нэр нь', async () => {
    const { qpayDescription } = await import('../src/lib/orderWords.js');
    const long = qpayDescription('Лизинг шимтгэл', { name: 'Бат', phone: '99112233' }, [{ nameSnapshot: 'Урт нэртэй бараа '.repeat(30) }]);
    expect(long.startsWith('Лизинг шимтгэл 99112233, Урт нэртэй бараа')).toBe(true);
    expect([...long].length).toBeLessThanOrEqual(120);
    expect(Buffer.byteLength(long)).toBeLessThanOrEqual(255);
    expect(qpayDescription('Итгэл', { name: ' Бат ', phone: null }, [{ nameSnapshot: 'Ор' }])).toBe('Итгэл Бат, Ор');
    expect(qpayDescription('Итгэл', { name: null, phone: '12345' }, [{ nameSnapshot: 'Ор' }])).toBe('Итгэл, Ор');
    expect(qpayDescription('Итгэл', { name: null, phone: '+976 9911-2233' }, [{ nameSnapshot: 'Ор', cancelledAt: new Date() }, { nameSnapshot: 'Ширээ' }]), 'цуцалсныг нэрлэхгүй').toBe('Итгэл 99112233, Ширээ');
  });

  it('гүйлгээний утгыг систем уншдаггүй: төлбөр нэхэмжлэлийн дугаараар таарна', async () => {
    const { order, invoice, call } = await made(['Модон ор']);
    const made1 = await invoice();
    const id = [...bank.invoices].find(([, row]) => row === made1)![0];
    made1.description = 'өөр утга';
    bank.pay(id);
    expect(await call(`/orders/${order.code}/qpay/verify`, 'POST', {})).toMatchObject({ status: 200, data: { paid: true } });
    expect(await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).toMatchObject({ paidAmount: 60_000, dueAmount: 0 });
  });
});

it('«Төлбөр орлоо» и-мэйл бараагаа нэрлэнэ', async () => {
  const { order, who } = await made(['Модон ор', 'Ширээ'], { status: 'CONFIRMED', paidAmount: 120_000, dueAmount: 0 }, { email: `${randomUUID()}@itgel.test`, emailVerifiedAt: new Date(), notifyPayment: true });
  const { notifyOrderPlaced } = await import('../src/modules/orders/notify.js');
  mail.sent.length = 0;
  expect(await notifyOrderPlaced(order)).toBe(true);
  expect(mail.sent).toHaveLength(1);
  const [letter] = mail.sent;
  expect(letter).toMatchObject({ to: who.email, subject: 'Итгэл — Төлбөр орлоо: Модон ор ба 1 бараа' });
  expect(letter!.text).toContain('Таны «Модон ор ба 1 бараа» захиалгын төлбөр орлоо');
  expect(`${letter!.subject}\n${letter!.text}\n${letter!.html}`).not.toMatch(CODE);
});

it('лизингийн SMS-ийн үндсэн бичвэрт утас нь ордог', async () => {
  const admin = await seed.seedAdmin('LEASING');
  // Хуваарь нь болоогүй, үлдэгдэлтэй: ерөнхий сануулга.
  const { order, who } = await made(['Модон ор'], { isLeasing: true, payeeKind: 'LEASING', leasingFee: 6_000, paidAmount: 6_000, dueAmount: 60_000, status: 'CONFIRMED', leasingOperatorAdminId: admin.admin.id });
  const { data } = (await (await fetch(`${app.url}/api/leasing/orders/${order.id}/sms`, { headers: admin.headers })).json()) as { data: { text: string } };
  expect(data.text).toBe(`itgel ${who.phone} төлөх 60,000₮.`);
});

describe('QR уншихад тэр хүний бүх бараа', () => {
  const scan = async (admin: Awaited<ReturnType<typeof seed.seedAdmin>>, query: string) => {
    const response = await fetch(`${app.url}/api/admin/handover/customer?${query}`, { headers: admin.headers });
    return { status: response.status, ...((await response.json()) as { data?: any[]; error?: { message: string } }) };
  };

  it('шинэ, хуучин QR, холбоос дахь код; өөр хүний бараа гарахгүй', async () => {
    const admin = await seed.seedAdmin('STAFF'), paid = { status: 'ARRIVED', paidAmount: 60_000, dueAmount: 0 };
    const { who, order } = await made(['Модон ор'], paid), stranger = await made(['Ширээ'], paid);
    const second = await prisma.order.update({ where: { id: (await made(['Сандал'], paid)).order.id }, data: { customerId: who.id } });
    for (const raw of [`itgel:pickup:${order.code}`, order.code, order.code.toLowerCase(), `https://itgelshop.mn/t/${order.code}`, second.code]) {
      const { data } = await scan(admin, `code=${encodeURIComponent(raw)}`);
      expect(data!.map((row) => row.id), raw).toEqual([who.id]);
      expect(data![0].items.map((item: any) => item.name).sort(), raw).toEqual(['Модон ор', 'Сандал']);
    }
    expect((await scan(admin, `id=${stranger.who.id}`)).data!.map((row) => row.id)).toEqual([stranger.who.id]);
    expect((await scan(admin, `q=${who.phone}`)).data!.map((row) => row.id)).toEqual([who.id]);
  });

  it('танихгүй QR, шимтгэлгүй лизинг, хоосон хүсэлт', async () => {
    const admin = await seed.seedAdmin('STAFF');
    expect(await scan(admin, 'code=PH-ZZZZZZ')).toMatchObject({ status: 404, error: { message: 'Энэ QR-аар бараа олдсонгүй. Нэр, утсаар нь хайна уу.' } });
    expect((await scan(admin, 'id=байхгүй')).status).toBe(404);
    const hold = await made(['Ор'], { isLeasing: true, payeeKind: 'LEASING', leasingFee: 6_000, dueAmount: 66_000 });
    expect((await scan(admin, `code=${hold.order.code}`)).status).toBe(409);
    for (const query of ['', 'q=99&code=PH-ABC123']) expect((await scan(admin, query)).status, query).toBe(400);
  });
});
