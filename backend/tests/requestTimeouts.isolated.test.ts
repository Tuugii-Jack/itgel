import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { startFakeQpay } from './helpers/fakeQpay.js';

/** №19 — гадны үйлчилгээ, сан хариу өгөхгүй бол хүсэлт мөнхөд гацахгүй. */
let bank: Awaited<ReturnType<typeof startFakeQpay>>;
let app: { url: string; close: () => Promise<void> };
let prisma: typeof import('../src/prisma.js').prisma;
let qpay: typeof import('../src/services/qpay.js');
let seed: typeof import('./helpers/seedAdmin.js');
let signCustomerToken: typeof import('../src/lib/jwt.js').signCustomerToken;
/** Холболтыг хүлээж аваад хэзээ ч хариулдаггүй серверүүд. */
let silentHttp: http.Server;
let silentSmtp: net.Server;
const sockets = new Set<net.Socket>();

const listen = (server: net.Server) => new Promise<number>((resolve) => {
  server.on('connection', (socket) => { sockets.add(socket); socket.on('error', () => {}); });
  server.listen(0, '127.0.0.1', () => resolve((server.address() as net.AddressInfo).port));
});

beforeAll(async () => {
  bank = await startFakeQpay();
  bank.stubEnv();
  silentHttp = http.createServer(() => {});
  silentSmtp = net.createServer(() => {});
  const [httpPort, smtpPort] = await Promise.all([listen(silentHttp), listen(silentSmtp)]);
  vi.stubEnv('R2_ENDPOINT', `http://127.0.0.1:${httpPort}`);
  vi.stubEnv('R2_BUCKET', 'test');
  vi.stubEnv('R2_ACCESS_KEY_ID', 'test');
  vi.stubEnv('R2_SECRET_ACCESS_KEY', 'test');
  vi.stubEnv('R2_REGION', 'auto');
  vi.stubEnv('SMTP_HOST', '127.0.0.1');
  vi.stubEnv('SMTP_PORT', String(smtpPort));
  vi.stubEnv('SMTP_USER', 'test');
  vi.stubEnv('SMTP_PASS', 'test');
  vi.stubEnv('SUPABASE_URL', `http://127.0.0.1:${httpPort}`);
  vi.stubEnv('SUPABASE_SECRET_KEY', 'test');
  ({ prisma } = await import('../src/prisma.js'));
  qpay = await import('../src/services/qpay.js');
  seed = await import('./helpers/seedAdmin.js');
  ({ signCustomerToken } = await import('../src/lib/jwt.js'));
  const { startApp } = await import('./helpers/httpApp.js');
  app = await startApp();
});
afterAll(async () => {
  for (const socket of sockets) socket.destroy();
  silentHttp.close();
  silentSmtp.close();
  await app?.close();
  await bank?.close();
  vi.unstubAllEnvs();
});
afterEach(() => { bank.reset(); vi.restoreAllMocks(); });

/** Хязгаарыг тэмдэглэж, тестэд богиносгоно. */
function shortTimeouts(ms = 120) {
  const original = AbortSignal.timeout.bind(AbortSignal);
  const asked: number[] = [];
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((value: number) => {
    asked.push(value);
    return original(Math.min(value, ms));
  });
  return asked;
}
const limit = 3_000;

describe('QPay хариу өгөхгүй', () => {
  const calls: [string, () => Promise<unknown>][] = [
    ['нэхэмжлэл үүсгэх', () => qpay.createQpayInvoice({ orderCode: 'T', amount: 100, description: 'Итгэл' })],
    ['нэхэмжлэл шалгах', () => qpay.checkQpayInvoice('x')],
    ['нэхэмжлэл цуцлах', () => qpay.cancelQpayInvoice('x')],
    ['нэхэмжлэл хайх', () => qpay.listQpayInvoices({ senderInvoiceNo: 'x' })],
    ['нэхэмжлэл унших', () => qpay.getQpayInvoice('x')],
    ['төлбөр унших', () => qpay.getQpayPayment('x')],
    ['төлбөрийн жагсаалт', () => qpay.listQpayPayments({ objectId: 'x' })],
    ['төлбөр цуцлах', () => qpay.cancelQpayPayment('x')],
    ['төлбөр буцаах', () => qpay.refundQpayPayment('x')],
  ];
  it.each(calls)('%s: 10 секундээс ихгүй хүлээгээд 504', async (_name, call) => {
    const asked = shortTimeouts();
    bank.state.mode = 'hang';
    // Токен авах, жинхэнэ хүсэлт хоёрын аль нь ч гацсан байж болно.
    for (const op of ['token', null] as const) {
      bank.state.hangOp = op;
      await expect(call()).rejects.toMatchObject({ status: 504 });
    }
    expect(asked.length).toBeGreaterThan(0);
    expect(Math.max(...asked)).toBeLessThanOrEqual(10_000);
  }, limit);

  it('буцаалтын хариу ирээгүй бол "хийгдсэн байж магадгүй" гэж хэлнэ', async () => {
    shortTimeouts();
    bank.state.mode = 'hang';
    bank.state.hangOp = 'refund';
    await expect(qpay.refundQpayPayment('x')).rejects.toThrow(/хийгдсэн байж магадгүй/);
  }, limit);

  it('хэрэглэгчийн QR үүсгэхэд timeout болбол дахин үүсгэхгүй, хуучин QR-ыг үлдээхгүй', async () => {
    const { customer, round, product, t } = await seed.seedCatalog();
    const order = await prisma.order.create({
      data: {
        code: `TO-${t.toUpperCase()}`, customerId: customer.id, status: 'NEW', subtotal: 20_000, dueAmount: 20_000,
        items: { create: { roundId: round.id, productId: product.id, nameSnapshot: 'x', qty: 1, unitPrice: 20_000, costPriceSnapshot: 1 } },
      },
    });
    // Өмнөх QR байгаа нь хамгийн удаан зам: эхлээд хуучныг хааж, дараа нь шинийг үүсгэнэ.
    const previous = bank.add('shop', 20_000);
    await prisma.qpayInvoice.create({ data: { id: previous, orderId: order.id, account: 'shop', amount: 20_000 } });
    await prisma.order.update({ where: { id: order.id }, data: { qpayInvoiceId: previous } });
    const asked = shortTimeouts();
    bank.state.mode = 'hang';
    bank.state.hangOp = 'create';
    let creates = 0;
    const original = globalThis.fetch;
    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      if (String(input).endsWith('/v2/invoice') && init?.method === 'POST') creates += 1;
      return original(input, init);
    });
    const res = await original(`${app.url}/api/orders/${order.code}/qpay/invoice`, {
      method: 'POST', body: '{}',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${signCustomerToken({ sub: customer.id, email: null, phone: customer.phone, tv: customer.tokenVersion })}`,
      },
    });
    expect(res.status).toBe(504);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('QPAY_TIMEOUT');
    expect(creates).toBe(1);
    expect(await prisma.qpayInvoice.findMany({ where: { orderId: order.id }, select: { id: true } })).toEqual([{ id: previous }]);
    expect(bank.status(previous)).toBe('CANCELLED');
    // Вэб 15 секунд хүлээдэг тул сервер түүнээс өмнө хариулах ёстой.
    expect(asked.reduce((sum, ms) => sum + ms, 0)).toBeLessThanOrEqual(14_000);
  }, limit);
});

describe('бусад үйлчилгээ', () => {
  it('SMTP сервер хариу өгөхгүй бол алдаа буцаана, гацахгүй', async () => {
    const { sendMail } = await import('../src/services/mail.js');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const pending = sendMail({ to: 'a@itgel.test', subject: 'x', text: 'x' });
      await vi.advanceTimersByTimeAsync(10_000);
      await expect(pending).resolves.toMatchObject({ ok: false });
    } finally {
      vi.useRealTimers();
    }
  }, limit);

  it.each(['r2', 'supabase'])('%s storage хариу өгөхгүй бол 504', async (provider) => {
    vi.resetModules();
    vi.stubEnv('STORAGE_PROVIDER', provider);
    const asked = shortTimeouts();
    const { uploadProductImage } = await import('../src/services/storage.js');
    await expect(uploadProductImage('p1', 'image/webp', Buffer.from('x'))).rejects.toMatchObject({ status: 504 });
    // Вэб зургийг 60 секунд хүлээдэг.
    expect(Math.max(...asked)).toBeLessThan(60_000);
  }, limit);

  it('SMS-ийн нэг багц (8 дугаар, 4-өөр зэрэг) вэбийн 15 секундэд багтана', async () => {
    const { SMS_HTTP_TIMEOUT_MS } = await import('../src/services/sms.js');
    expect(2 * SMS_HTTP_TIMEOUT_MS).toBeLessThan(15_000);
  });

  it('серверийн fetch бүр signal-тай', () => {
    const root = fileURLToPath(new URL('../src/', import.meta.url));
    const missing = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.ts')).flatMap((file) => {
      const text = readFileSync(root + file, 'utf8');
      return [...text.matchAll(/(?<![\w.])fetch\(/g)]
        .filter((match) => !/\bsignal\b/.test(text.slice(match.index, match.index + 500)))
        .map((match) => `${file}:${text.slice(0, match.index).split('\n').length}`);
    });
    expect(missing).toEqual([]);
  });
});

describe('өгөгдлийн сан', () => {
  it('холболтын тохиргоо: query, холболт, дараалал бүр хязгаартай', async () => {
    const { datasourceUrl } = await import('../src/prisma.js');
    const params = new URL(datasourceUrl('postgresql://u:p@h:6543/db?pgbouncer=true&connection_limit=1')!).searchParams;
    expect(Object.fromEntries(params)).toMatchObject({ pgbouncer: 'true', connection_limit: '5', connect_timeout: '5', socket_timeout: '7' });
    expect(Number(params.get('pool_timeout'))).toBeLessThanOrEqual(10);
    // Гараар өгсөн утгыг дарж бичихгүй.
    expect(new URL(datasourceUrl('postgresql://u:p@h/db?socket_timeout=30')!).searchParams.get('socket_timeout')).toBe('30');
  });

  it('түгжээтэй мөрийг хүлээж буй хүсэлт таслагдаж, 503 ойлгомжтой мэдээлэл өгнө', async () => {
    vi.resetModules();
    const url = new URL(process.env.DATABASE_URL!);
    url.searchParams.set('socket_timeout', '1');
    // Production-ийн горим (Supabase transaction pooler).
    url.searchParams.set('pgbouncer', 'true');
    const before = process.env.DATABASE_URL;
    process.env.DATABASE_URL = url.href;
    // prisma.ts нь client-ийг globalThis-д хадгалдаг тул шинээр үүсгүүлнэ.
    const shared = globalThis as { prisma?: unknown };
    const kept = shared.prisma;
    delete shared.prisma;
    try {
      const short = await import('../src/prisma.js');
      const { errorHandler } = await import('../src/middleware/error.js');
      const { seedCatalog } = await import('./helpers/seedAdmin.js');
      const { customer } = await seedCatalog();
      let release!: () => void;
      const released = new Promise<void>((resolve) => { release = resolve; });
      const holding = prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Customer" WHERE id = ${customer.id} FOR UPDATE`;
        await released;
      }, { timeout: 20_000 });
      await new Promise((resolve) => setTimeout(resolve, 100));
      const started = Date.now();
      const answers: { status: number; body: any }[] = [];
      for (const work of [
        () => short.prisma.customer.update({ where: { id: customer.id }, data: { name: randomUUID() } }),
        () => short.prisma.$queryRaw`SELECT id FROM "Customer" WHERE id = ${customer.id} FOR UPDATE`,
      ]) {
        const error = await work().then(() => null, (e: unknown) => e);
        expect(error).not.toBeNull();
        const answer = { status: 0, body: null as any };
        const res = { status(code: number) { answer.status = code; return this; }, json(body: unknown) { answer.body = body; } };
        errorHandler(error, {} as never, res as never, () => {});
        answers.push(answer);
      }
      expect(Date.now() - started).toBeLessThan(6_000);
      for (const answer of answers) {
        expect(answer.status).toBe(503);
        expect(answer.body.error.code).toBe('TIMEOUT');
      }
      release();
      await holding;
      await short.prisma.$disconnect();
    } finally {
      shared.prisma = kept;
      process.env.DATABASE_URL = before;
    }
  }, 10_000);

  it('429-ийн Retry-After-ийг хөтөч уншиж чадна', async () => {
    const { corsMiddlewareOptions } = await import('../src/lib/cors.js');
    expect(corsMiddlewareOptions(true).exposedHeaders).toContain('Retry-After');
  });
});
