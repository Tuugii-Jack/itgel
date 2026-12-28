import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { startFakeVerify } from './helpers/fakeVerify.js';

/** «Бараа ирлээ»: нэг илгээлтэд нэг хүнд нэг SMS. Жинхэнэ үйлчилгээ рүү юу ч гарахгүй. */
let verify: Awaited<ReturnType<typeof startFakeVerify>>;
let app: { url: string; close: () => Promise<void> };
let prisma: typeof import('../src/prisma.js').prisma;
let seed: typeof import('./helpers/seedAdmin.js');
let register: typeof import('../src/services/batchArrival.js').registerBatchArrivals;
let admin: Awaited<ReturnType<typeof seed.seedAdmin>>, other: typeof admin;
beforeAll(async () => {
  verify = await startFakeVerify();
  verify.stubEnv();
  vi.stubEnv('SHOP_ARRIVAL_SMS_PROVIDER', 'verify');
  for (const level of ['info', 'warn'] as const) vi.spyOn(console, level).mockImplementation(() => {});
  ({ prisma } = await import('../src/prisma.js'));
  ({ registerBatchArrivals: register } = await import('../src/services/batchArrival.js'));
  seed = await import('./helpers/seedAdmin.js');
  app = await (await import('./helpers/httpApp.js')).startApp();
  [admin, other] = [await seed.seedAdmin('ADMIN'), await seed.seedAdmin('ADMIN')];
});
afterAll(async () => { await app?.close(); await verify?.close(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });
afterEach(() => verify.reset());

const call = async (method: string, path: string, body?: unknown, headers = admin.headers) => {
  const response = await fetch(`${app.url}/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: response.status, ...((await response.json()) as { data?: any; error?: { message: string } }) };
};

const newBatch = () => prisma.batch.create({ data: { name: `A-${randomUUID()}`, stage: 'AT_WAREHOUSE' } });
/** Багцад холбосон гаргалт: ирэлтийг жинхэнэ замаар нь бүртгэнэ. */
async function roundIn(batchId: string, name = `Бараа ${randomUUID().slice(0, 6)}`) {
  const { product, round } = await seed.seedCatalog();
  await prisma.product.update({ where: { id: product.id }, data: { name } });
  await prisma.productRound.update({ where: { id: round.id }, data: { batchId, closeAt: new Date(Date.now() - 86_400_000), status: 'CLOSED' } });
  return { id: round.id, productId: product.id, name };
}
type Round = Awaited<ReturnType<typeof roundIn>>;
type Line = { round: Round; qty?: number; arrived?: number };
async function person(over: { name?: string | null; phone?: string | null } = {}) {
  const { customer } = await seed.seedCatalog();
  return prisma.customer.update({ where: { id: customer.id }, data: over });
}
async function order(customerId: string, batchId: string, lines: Line[], over: object = {}) {
  return prisma.order.create({ data: {
    code: `PH-${randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase()}`, customerId, batchId, subtotal: 1_000, paidAmount: 1_000, dueAmount: 0,
    status: lines.some((line) => (line.arrived ?? 1) > 0) ? 'ARRIVED' : 'IN_TRANSIT', ...over,
    items: { create: lines.map(({ round, qty = 1, arrived = 1 }) => ({ productId: round.productId, roundId: round.id, nameSnapshot: round.name, costPriceSnapshot: 1, unitPrice: 1_000, qty, arrivedQty: arrived, arrivedAt: arrived >= qty ? new Date() : null })) },
  } });
}
type Preview = { recipients: { orderId: string; customerId: string; name: string | null; phone: string; text: string; orders: { id: string; goods: string }[] }[]; skipped: { customerId: string; kind: string; reason: string; phone: string | null }[]; priceEach: number; previewToken: string };
const path = (batchId: string) => `/admin/batches/${batchId}/arrival-sms`;
const preview = async (batchId: string): Promise<Preview> => (await call('GET', `${path(batchId)}/preview`)).data;
const send = async (batchId: string, body: object = {}, who = admin) => call('POST', path(batchId), { previewToken: (await preview(batchId)).previewToken, sendKey: randomUUID(), ...body }, who.headers);
const notified = async (ids: string[]) => prisma.order.count({ where: { id: { in: ids }, arrivalNotifiedAt: { not: null } } });

describe('нэг хүнд нэг SMS', () => {
  it('1, 3, 10 захиалгатай хүн тус бүр нэг SMS; тоо, зардал хүнээр; бүх захиалга мэдэгдсэн болно; код хаана ч байхгүй', async () => {
    const batch = await newBatch(), round = await roundIn(batch.id, 'Модон ор'), table = await roundIn(batch.id, 'Ширээ');
    const people: { who: Awaited<ReturnType<typeof person>>; ids: string[] }[] = [];
    for (const count of [1, 3, 10]) {
      const who = await person();
      const ids: string[] = [];
      for (let i = 0; i < count; i++) ids.push((await order(who.id, batch.id, i === 0 ? [{ round }, { round: table }] : [{ round }])).id);
      people.push({ who, ids });
    }
    const draft = await preview(batch.id);
    expect(draft.recipients.map((row) => [row.phone, row.orders.length]).sort()).toEqual(people.map(({ who, ids }) => [who.phone, ids.length]).sort());
    expect(draft.recipients.find((row) => row.customerId === people[0]!.who.id)).toMatchObject({ text: `Tany ${people[0]!.who.phone} dugaartai zahialga belen bolloo.`, orders: [{ goods: 'Модон ор ба 1 бараа' }] });
    expect(draft.recipients.map((row) => row.text).join('\n')).not.toMatch(/PH-/);

    const done = await send(batch.id);
    expect(done.data).toMatchObject({ sent: 3, pending: 3, failed: [], unknown: 0, unsent: 0, spent: 3 * draft.priceEach });
    for (const { who, ids } of people) {
      expect(verify.to(who.phone!).map((sms) => [sms.type, sms.data])).toEqual([['order.ready', { orderId: who.phone }]]);
      expect(await notified(ids)).toBe(ids.length);
      expect(await prisma.smsDispatch.count({ where: { phone: who.phone! } })).toBe(1);
    }
    // verify.mn-ийн `orderId`: латин үсэг, тоо, зураас, 16 хүртэл.
    for (const sms of verify.calls) expect(sms.data.orderId).toMatch(/^[A-Za-z0-9-]{1,16}$/);
    expect(verify.calls.map((sms) => sms.raw).join('\n')).not.toMatch(/PH-/);
    expect((await preview(batch.id)).recipients).toEqual([]);
  });

  it('татгалзвал аль ч захиалга мэдэгдсэн болохгүй; дахин илгээхэд нэг л SMS', async () => {
    const batch = await newBatch(), round = await roundIn(batch.id), who = await person();
    const ids = (await Promise.all([1, 2, 3].map(() => order(who.id, batch.id, [{ round }])))).map((row) => row.id);
    verify.faults.push({ status: 400, body: { code: 'VALIDATION_FAILED' } });
    expect((await send(batch.id)).data).toMatchObject({ sent: 0, failedCount: 1, spent: 0, failed: [{ name: who.name, phone: who.phone }] });
    expect(await notified(ids)).toBe(0);
    expect((await preview(batch.id)).recipients).toHaveLength(1);
    expect((await send(batch.id)).data).toMatchObject({ sent: 1, spent: 70 });
    expect(await notified(ids)).toBe(3);
    expect(verify.delivered(who.phone!)).toBe(1);
  });

  it('хариу тасарсан: ижил ба шинэ даралтаар давтахад SMS нэг хэвээр, бүх захиалга мэдэгдэнэ', async () => {
    for (const sameKey of [true, false]) {
      const batch = await newBatch(), round = await roundIn(batch.id), who = await person();
      const ids = (await Promise.all([1, 2].map(() => order(who.id, batch.id, [{ round }])))).map((row) => row.id);
      const sendKey = randomUUID();
      verify.faults.push('accept-then-hang', { status: 502 }, { status: 502 });
      expect((await send(batch.id, { sendKey })).data).toMatchObject({ sent: 0, unknown: 1, failed: [] });
      expect(await notified(ids)).toBe(0);
      expect((await send(batch.id, { sendKey: sameKey ? sendKey : randomUUID() })).data).toMatchObject({ sent: 1, spent: 70 });
      expect(verify.delivered(who.phone!)).toBe(1);
      expect(await notified(ids)).toBe(2);
    }
  }, 30_000);

  it('явсны дараа сервер унаж бүртгэж амжаагүй: үргэлжлүүлэхэд давхар явахгүй', async () => {
    const batch = await newBatch(), round = await roundIn(batch.id), who = await person(), own = await order(who.id, batch.id, [{ round }]);
    await send(batch.id);
    const row = await prisma.smsDispatch.findFirstOrThrow({ where: { phone: who.phone! } });
    await prisma.order.update({ where: { id: own.id }, data: { arrivalNotifiedAt: null } });
    await prisma.$executeRaw`UPDATE "SmsDispatch" SET status = 'pending', "acceptedAt" = NULL, "providerMessageId" = NULL, "updatedAt" = "updatedAt" - interval '3 minutes' WHERE id = ${row.id}`;
    expect((await send(batch.id)).data).toMatchObject({ sent: 1 });
    expect(verify.delivered(who.phone!)).toBe(1);
    expect(await notified([own.id])).toBe(1);
  });
});

describe('зэрэгцээ', () => {
  it('хоёр ажилтан зэрэг, нэг ажилтан хоёр дарахад хүн бүрд нэг SMS (10 удаа)', async () => {
    for (let i = 0; i < 10; i++) {
      const batch = await newBatch(), round = await roundIn(batch.id);
      const people = await Promise.all([1, 3].map(async (count) => {
        const who = await person();
        return { who, ids: (await Promise.all(Array.from({ length: count }, () => order(who.id, batch.id, [{ round }])))).map((row) => row.id) };
      }));
      const { previewToken } = await preview(batch.id), sendKey = randomUUID();
      const press = (key: string, headers: typeof admin.headers) => call('POST', path(batch.id), { previewToken, sendKey: key }, headers);
      const replies = await Promise.all([press(sendKey, admin.headers), press(sendKey, admin.headers), press(randomUUID(), other.headers)]);
      // Түрүүлсэн нь дуусчихсан бол жагсаалт өөрчлөгдсөн гэж татгалзана.
      expect(replies.map((reply) => reply.status).filter((status) => status !== 200 && status !== 409)).toEqual([]);
      for (const { who, ids } of people) {
        expect(verify.delivered(who.phone!)).toBe(1);
        expect(await prisma.smsDispatch.count({ where: { phone: who.phone! } })).toBe(1);
        expect(await notified(ids)).toBe(ids.length);
      }
    }
  }, 60_000);

  it('SMS явж байх хооронд ирэлт бүртгэвэл шинэ бараа нь дараагийн SMS-д үлдэнэ, алга болохгүй (10 удаа)', async () => {
    for (let i = 0; i < 10; i++) {
      const batch = await newBatch(), round = await roundIn(batch.id), late = await roundIn(batch.id), who = await person();
      const first = await order(who.id, batch.id, [{ round }]);
      const second = await order(who.id, batch.id, [{ round: late, arrived: 0 }]);
      const same = await order(who.id, batch.id, [{ round }, { round: late, arrived: 0 }]);
      const [sent] = await Promise.all([send(batch.id), register(batch.id, [{ roundId: late.id, selections: {}, arrivedQty: 2 }], 'test')]);
      expect(sent.status, JSON.stringify(sent.error)).toBe(200);
      const total = verify.delivered(who.phone!);
      const { recipients } = await preview(batch.id);
      const { covers } = await prisma.smsDispatch.findFirstOrThrow({ where: { phone: who.phone! } });
      const told = covers as Record<string, number>;
      expect(told[first.id]).toBe(1);
      const rest = [second.id, same.id].filter((id) => told[id] !== (id === second.id ? 1 : 2));
      expect(recipients.flatMap((row) => row.orders.map((o) => o.id)).sort()).toEqual(rest.sort());
      if (rest.length > 0) expect((await send(batch.id)).data).toMatchObject({ sent: 1 });
      expect(verify.delivered(who.phone!)).toBe(total + (rest.length > 0 ? 1 : 0));
      expect(await notified([first.id, second.id, same.id])).toBe(3);
      expect((await preview(batch.id)).recipients).toEqual([]);
    }
  }, 60_000);

  it('илгээж байх хооронд ирэлтийг буцаавал тэр захиалга мэдэгдсэн болохгүй', async () => {
    const batch = await newBatch(), round = await roundIn(batch.id), gone = await roundIn(batch.id), who = await person();
    const kept = await order(who.id, batch.id, [{ round }]), reverted = await order(who.id, batch.id, [{ round: gone }]);
    verify.faults.push('hang');
    const sending = send(batch.id);
    await vi.waitFor(() => expect(verify.to(who.phone!).length).toBeGreaterThan(0));
    await register(batch.id, [{ roundId: gone.id, selections: {}, arrivedQty: 0 }], 'test', new Date(), { reason: 'буруу тоолсон' });
    expect((await sending).data).toMatchObject({ sent: 1 });
    expect([await notified([kept.id]), await notified([reverted.id])]).toEqual([1, 0]);
  }, 15_000);

  it('«Дахин илгээх»-ийг хоёр ажилтан зэрэг дарахад нэг л SMS нэмэгдэнэ', async () => {
    const batch = await newBatch(), round = await roundIn(batch.id), who = await person();
    const ids = (await Promise.all([1, 2].map(() => order(who.id, batch.id, [{ round }])))).map((row) => row.id);
    await send(batch.id);
    await prisma.$executeRaw`UPDATE "SmsDispatch" SET "createdAt" = "createdAt" - interval '1 hour' WHERE phone = ${who.phone}`;
    const { previewToken } = await preview(batch.id);
    const again = (headers: typeof admin.headers) => call('POST', path(batch.id), { previewToken, sendKey: randomUUID(), orderId: ids[1], resend: true }, headers);
    await Promise.all([again(admin.headers), again(other.headers)]);
    expect(verify.delivered(who.phone!)).toBe(2);
    const last = await prisma.smsDispatch.findFirstOrThrow({ where: { phone: who.phone! }, orderBy: { createdAt: 'desc' } });
    expect(Object.keys(last.covers as object).sort()).toEqual([...ids].sort());
  });
});

describe('дараагийн ачаа, хүмүүс', () => {
  it('ижил захиалгын үлдсэн бараа дараагийн багцад ирэхэд шинэ SMS явна; шинэ бараагүй хүнд явахгүй', async () => {
    const [a, b] = [await newBatch(), await newBatch()], [bed, chair] = [await roundIn(a.id, 'Модон ор'), await roundIn(b.id, 'Сандал')];
    const [both, onlyA] = [await person(), await person()];
    const split = await order(both.id, a.id, [{ round: bed }, { round: chair, arrived: 0 }]);
    await order(onlyA.id, a.id, [{ round: bed }]);
    expect((await send(a.id)).data).toMatchObject({ sent: 2 });
    expect((await preview(b.id)).recipients).toEqual([]);
    await register(b.id, [{ roundId: chair.id, selections: {}, arrivedQty: 1 }], 'test');
    expect((await preview(b.id)).recipients.map((row) => [row.phone, row.orders.map((o) => o.id)])).toEqual([[both.phone, [split.id]]]);
    expect((await send(b.id)).data).toMatchObject({ sent: 1, spent: 70 });
    expect([verify.delivered(both.phone!), verify.delivered(onlyA.phone!)]).toEqual([2, 1]);
    for (const id of [a.id, b.id]) expect((await preview(id)).recipients).toEqual([]);
  });

  it('ижил нэртэй хоёр хүн тусдаа; утасгүй, буруу дугаартай хуучин бүртгэл алгасагдана', async () => {
    const batch = await newBatch(), round = await roundIn(batch.id);
    const twins = [await person({ name: 'Бат' }), await person({ name: 'Бат' })];
    const silent = await person({ name: 'Утасгүй', phone: null }), wrong = await person({ name: 'Хуучин', phone: `1${randomUUID().replace(/\D/g, '').slice(0, 5).padEnd(5, '0')}` });
    for (const who of [...twins, silent, wrong]) for (let i = 0; i < 2; i++) await order(who.id, batch.id, [{ round }]);
    const draft = await preview(batch.id);
    expect(draft.recipients.map((row) => [row.name, row.phone, row.orders.length]).sort()).toEqual(twins.map((who) => ['Бат', who.phone, 2]).sort());
    expect(draft.skipped.map((row) => [row.customerId, row.kind, row.reason]).sort()).toEqual([[silent.id, 'no_phone', 'Утас алга'], [wrong.id, 'no_phone', 'Утасны дугаар буруу']].sort());
    expect((await send(batch.id)).data).toMatchObject({ sent: 2, failed: [] });
    expect(verify.calls).toHaveLength(2);
  });

  it('лизинг, энгийн захиалга холимог хүнд нэг SMS; ирээгүй, авсан захиалга нь тооцогдохгүй', async () => {
    const batch = await newBatch(), round = await roundIn(batch.id), who = await person();
    const shop = await order(who.id, batch.id, [{ round }]);
    const lease = await order(who.id, batch.id, [{ round }], { isLeasing: true, payeeKind: 'LEASING', leasingFee: 100, paidAmount: 1_100 });
    const waits = await order(who.id, batch.id, [{ round, arrived: 0 }]);
    const [row] = (await preview(batch.id)).recipients;
    expect(row!.orders.map((o) => o.id).sort()).toEqual([shop.id, lease.id].sort());
    expect((await send(batch.id)).data).toMatchObject({ sent: 1 });
    expect(verify.delivered(who.phone!)).toBe(1);
    expect([await notified([shop.id, lease.id]), await notified([waits.id])]).toEqual([2, 0]);
  });

  it('хуучин, захиалга бүрээр явсан SMS: дахин явахгүй, багцын хуудсанд төлөв нь харагдана', async () => {
    const batch = await newBatch(), round = await roundIn(batch.id), who = await person(), own = await order(who.id, batch.id, [{ round }]);
    await prisma.smsDispatch.create({ data: { channel: 'shop', purpose: 'arrival', provider: 'verify', phone: who.phone!, status: 'sent', relatedType: 'order', relatedId: own.id, idempotencyKey: randomUUID(), acceptedAt: new Date(), providerMessageId: randomUUID() } });
    expect((await preview(batch.id)).recipients).toEqual([]);
    const fresh = await person(), next = await order(fresh.id, batch.id, [{ round }]);
    await send(batch.id);
    const { data } = await call('GET', `/admin/batches/${batch.id}`);
    expect(Object.fromEntries(data.orders.map((row: any) => [row.id, row.arrivalSmsStatus]))).toEqual({ [own.id]: 'sent', [next.id]: 'queued' });
  });
});
