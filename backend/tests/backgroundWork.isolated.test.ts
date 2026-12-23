import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { startFakeQpay } from './helpers/fakeQpay.js';

/** №22 — Vercel дээр хариуны дараах ажил тасардаг: мөнгө, үлдэгдэл хариунаас өмнө, бусад нь waitUntil-аар. */
let bank: Awaited<ReturnType<typeof startFakeQpay>>;
let app: { url: string; close: () => Promise<void> };
let prisma: typeof import('../src/prisma.js').prisma;
let cron: typeof import('../src/cron/index.js');
let seed: typeof import('./helpers/seedAdmin.js');
let settings: typeof import('../src/services/settings.js');
let signCustomerToken: typeof import('../src/lib/jwt.js').signCustomerToken;
let admin: Awaited<ReturnType<typeof seed.seedAdmin>>;
let prior: { unpaidCancelHours: number; autoCloseOnDeadline: boolean; storageFeePerDay: number; storageFreeDays: number };

const DAY = 24 * 60 * 60 * 1000;
const CONTEXT = Symbol.for('@vercel/request-context');
const secret = { Authorization: 'Bearer isolated-test-cron' };

beforeAll(async () => {
  bank = await startFakeQpay();
  bank.stubEnv();
  ({ prisma } = await import('../src/prisma.js'));
  cron = await import('../src/cron/index.js');
  settings = await import('../src/services/settings.js');
  seed = await import('./helpers/seedAdmin.js');
  ({ signCustomerToken } = await import('../src/lib/jwt.js'));
  const { startApp } = await import('./helpers/httpApp.js');
  app = await startApp();
  admin = await seed.seedAdmin('ADMIN');
  const now = await settings.getSettings();
  prior = { unpaidCancelHours: now.unpaidCancelHours, autoCloseOnDeadline: now.autoCloseOnDeadline, storageFeePerDay: now.storageFeePerDay, storageFreeDays: now.storageFreeDays };
  await prisma.setting.update({ where: { id: 1 }, data: { unpaidCancelHours: 12, autoCloseOnDeadline: true, storageFeePerDay: 1_000, storageFreeDays: 0 } });
  settings.invalidateSettingsCache();
});
afterAll(async () => {
  await prisma.setting.update({ where: { id: 1 }, data: prior });
  settings.invalidateSettingsCache();
  await app?.close();
  await bank?.close();
  vi.unstubAllEnvs();
});
afterEach(() => { bank.reset(); vi.restoreAllMocks(); delete (globalThis as any)[CONTEXT]; });

/** Vercel-ийн хүсэлтийн орчин: waitUntil-д өгсөн ажлуудыг цуглуулна. */
function onVercel() {
  const kept: Promise<unknown>[] = [];
  (globalThis as any)[CONTEXT] = { get: () => ({ waitUntil: (promise: Promise<unknown>) => { kept.push(promise); } }) };
  return kept;
}

type Options = { closeAt?: Date | null; createdAt?: Date; status?: 'NEW' | 'ARRIVED' | 'CANCELLED'; arrivedDaysAgo?: number; invoice?: boolean; deletedDaysAgo?: number };
async function seedOrder(opts: Options = {}) {
  const catalog = await seed.seedCatalog();
  await prisma.productRound.update({ where: { id: catalog.round.id }, data: { closeAt: opts.closeAt ?? null } });
  const arrivedAt = opts.arrivedDaysAgo ? new Date(Date.now() - opts.arrivedDaysAgo * DAY) : null;
  const deletedAt = opts.deletedDaysAgo ? new Date(Date.now() - opts.deletedDaysAgo * DAY) : null;
  const order = await prisma.order.create({
    data: {
      code: `BW-${catalog.t.toUpperCase()}`, customerId: catalog.customer.id, status: opts.status ?? 'NEW',
      subtotal: 20_000, dueAmount: 20_000, createdAt: opts.createdAt ?? new Date(), arrivedAt, deletedAt,
      items: { create: { roundId: catalog.round.id, productId: catalog.product.id, nameSnapshot: 'x', qty: 1, unitPrice: 20_000, costPriceSnapshot: 1, arrivedAt, arrivedQty: arrivedAt ? 1 : 0 } },
    },
  });
  let invoiceId = '';
  if (opts.invoice) {
    invoiceId = bank.add('shop', 20_000);
    await prisma.qpayInvoice.create({ data: { id: invoiceId, orderId: order.id, account: 'shop', amount: 20_000 } });
  }
  return { ...catalog, order, invoiceId };
}
const load = (id: string) => prisma.order.findUniqueOrThrow({ where: { id } });
const roundStatus = async (id: string) => (await prisma.productRound.findUniqueOrThrow({ where: { id } })).status;
const past = () => new Date(Date.now() - DAY);
const customerHeaders = (customer: { id: string; phone: string | null; tokenVersion: number }) => ({
  Authorization: `Bearer ${signCustomerToken({ sub: customer.id, email: null, phone: customer.phone, tv: customer.tokenVersion })}`,
});
async function api(path: string, headers: Record<string, string> = {}, method = 'GET') {
  const res = await fetch(`${app.url}/api${path}`, { method, headers });
  return { status: res.status, json: (await res.json()) as any };
}
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('арын ажлын нийтлэг туслах', () => {
  it('Vercel дээр waitUntil-д өгнө, алдаа нь хариуг унагаахгүй; өөр орчинд хэвийн ажиллана', async () => {
    const { runInBackground } = await import('../src/lib/background.js');
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const kept = onVercel();
    let done = 0;
    runInBackground('тест', async () => { await pause(20); done += 1; });
    runInBackground('алдаатай', async () => { throw new Error('boom'); });
    expect(kept).toHaveLength(2);
    await Promise.all(kept);
    expect(done).toBe(1);
    expect(errors).toHaveBeenCalledTimes(1);

    delete (globalThis as any)[CONTEXT];
    runInBackground('локал', async () => { done += 1; });
    await vi.waitFor(() => expect(done).toBe(2));
  });

  it('захиалга баталгаажсан и-мэйл waitUntil-аар хамгаалагдана', async () => {
    const { changeOrderStatus } = await import('../src/services/orders.js');
    const { order } = await seedOrder();
    const kept = onVercel();
    await changeOrderStatus(order.id, 'CONFIRMED', { actor: 'test' });
    expect(kept).toHaveLength(1);
    await Promise.all(kept);
  });

  it('src дотор хаягдсан promise байхгүй (void дуудлага)', () => {
    const root = fileURLToPath(new URL('../src/', import.meta.url));
    // Удаан ажилладаг локал процессын эхлэл, node-cron — Vercel дээр ажилладаггүй.
    const local = new Set(['index.ts', 'cron/index.ts']);
    const found = readdirSync(root, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.ts') && !local.has(file))
      .filter((file) => /^\s*void\s+[\w.]+\(/m.test(readFileSync(root + file, 'utf8')));
    expect(found).toEqual([]);
    expect(readFileSync(`${root}cron/index.ts`, 'utf8').split('export function startCron')[0]).not.toMatch(/\bvoid\s+\w+\(/);
  });
});

describe('мөнгө, үлдэгдэл хариунаас өмнө', () => {
  it('хэрэглэгч захиалгаа нээхэд хураамж хариунаас ӨМНӨ хадгалагдана', async () => {
    const { order, customer } = await seedOrder({ status: 'ARRIVED', arrivedDaysAgo: 3 });
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    const holding = prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${order.id} FOR UPDATE`;
      await released;
    });
    await pause(50);
    const pending = api(`/orders/${order.code}`, customerHeaders(customer));
    setTimeout(release, 300);
    const res = await pending;
    expect(res.json.data.storageFee).toBe(3_000);
    expect(await load(order.id)).toMatchObject({ storageFee: 3_000, dueAmount: 23_000 });
    await holding;
  });

  it('зочны хүсэлт цуцлалт, хаалтыг ардаа эхлүүлж орхихгүй', async () => {
    const expired = await seedOrder({ closeAt: past() });
    const unpaid = await seedOrder({ createdAt: new Date('2020-01-01') });
    for (const path of ['/home', '/products', `/products/${expired.round.id}`]) expect((await api(path)).status).toBe(200);
    await pause(300);
    expect((await load(unpaid.order.id)).status).toBe('NEW');
    expect((await load(expired.order.id)).status).toBe('NEW');
    expect(await roundStatus(expired.round.id)).toBe('ACTIVE');
  });

  it('админ барааны жагсаалт нээхэд хугацаа дууссан тойрог хариунаас өмнө хаагдсан байна', async () => {
    const { order, round, invoiceId } = await seedOrder({ closeAt: past(), invoice: true });
    bank.hooks.beforeCheck = async (id) => { if (id === invoiceId) await pause(150); };
    expect((await api('/admin/products', admin.headers)).status).toBe(200);
    expect(await roundStatus(round.id)).toBe('CLOSED');
    expect((await load(order.id)).status).toBe('CANCELLED');
    expect(bank.status(invoiceId)).toBe('CANCELLED');
  });
});

describe('цаг тутмын cron', () => {
  it('тойрог хааж, төлөөгүйг цуцалж, үлдсэн QR-ыг хаана', async () => {
    const expired = await seedOrder({ closeAt: past() });
    const unpaid = await seedOrder({ createdAt: new Date('2020-01-01') });
    const open = await seedOrder({ status: 'CANCELLED', invoice: true });
    const res = await api('/cron/unpaid-cancel', secret);
    expect(res.status).toBe(200);
    expect(res.json.data).toMatchObject({ ok: true });
    expect(await roundStatus(expired.round.id)).toBe('CLOSED');
    for (const row of [expired, unpaid]) expect((await load(row.order.id)).status).toBe('CANCELLED');
    expect(bank.status(open.invoiceId)).toBe('CANCELLED');
  });

  it('хаалт дундаа тасарвал дараагийн удаа үргэлжилнэ, нэг тойргийн алдаа бусдыг зогсоохгүй', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const broken = await seedOrder({ closeAt: past() });
    const fine = await seedOrder({ closeAt: past() });
    const { finalizeRoundClose } = await import('../src/services/orders.js');
    await cron.closeExpiredProducts(new Date(), {
      finalize: async (roundId, ...rest) => {
        if (roundId === broken.round.id) throw new Error('функц тасарсан');
        return finalizeRoundClose(roundId, ...rest);
      },
    });
    expect(await roundStatus(fine.round.id)).toBe('CLOSED');
    // Дуусаагүй тул нээлттэй үлдэж, дахин сонгогдоно.
    expect(await roundStatus(broken.round.id)).toBe('ACTIVE');
    await cron.closeExpiredProducts();
    expect(await roundStatus(broken.round.id)).toBe('CLOSED');
    expect((await load(broken.order.id)).status).toBe('CANCELLED');
  });

  it('хоёр удаа зэрэг ажиллахад нэг л удаа тооцогдоно', async () => {
    const { round, order } = await seedOrder({ closeAt: past() });
    const [a, b] = await Promise.all([cron.closeExpiredProducts(), cron.closeExpiredProducts()]);
    expect(a + b).toBe(1);
    expect(await roundStatus(round.id)).toBe('CLOSED');
    expect(await prisma.auditLog.count({ where: { action: 'SOFT_DELETE', entityId: order.id } })).toBe(1);
  });
});

describe('өдөр тутмын cron', () => {
  it('нууц түлхүүргүйгээр ажиллахгүй', async () => {
    expect((await api('/cron/daily')).status).toBe(401);
  });

  it('хураамж нэмэгдэнэ, хуучирсан захиалга тайлагнагдана, цэвэрлэгээ юу ч устгахгүй тоолно', async () => {
    const waiting = await seedOrder({ status: 'ARRIVED', arrivedDaysAgo: 4 });
    const purgeable = await seedOrder({ status: 'CANCELLED', deletedDaysAgo: 11 });
    const kept = await seedOrder({ status: 'CANCELLED', deletedDaysAgo: 11, invoice: true });
    const [first, second] = await Promise.all([api('/cron/daily', secret), api('/cron/daily', secret)]);
    for (const res of [first, second]) expect(res.status, JSON.stringify(res.json)).toBe(200);
    expect(await load(waiting.order.id)).toMatchObject({ storageFee: 4_000, dueAmount: 24_000 });

    expect(first.json.data.jobs).toContainEqual(expect.objectContaining({ name: 'purge-phone-verifications', ok: true }));
    const purge = first.json.data.jobs.find((job: any) => job.name === 'purge-deleted-orders');
    expect(purge.result.mode).toBe('preview');
    expect(purge.result.wouldDelete).toBeGreaterThanOrEqual(1);
    expect(purge.result.kept).toBeGreaterThanOrEqual(1);
    for (const row of [purgeable, kept]) expect(await prisma.order.count({ where: { id: row.order.id } })).toBe(1);

    const { ubDateString } = await import('../src/lib/date.js');
    const today = ubDateString(new Date());
    for (const action of ['STALE_ORDERS_REPORT', 'PURGE_PREVIEW']) {
      const logs = await prisma.auditLog.findMany({ where: { action, entityId: today } });
      expect(logs, action).toHaveLength(1);
      // Утасны дугаарыг бүртгэлд хуулахгүй.
      expect(JSON.stringify(logs[0]!.after)).not.toContain(waiting.customer.phone);
    }
    const preview = await prisma.auditLog.findFirstOrThrow({ where: { action: 'PURGE_PREVIEW', entityId: today } });
    expect((preview.after as { codes: string[] }).codes).toContain(purgeable.order.code);
    expect((preview.after as { codes: string[] }).codes).not.toContain(kept.order.code);
  });

  it('хүн зөвшөөрсний дараа (PURGE_DELETED_ORDERS=delete) л устгана', async () => {
    const purgeable = await seedOrder({ status: 'CANCELLED', deletedDaysAgo: 11 });
    const kept = await seedOrder({ status: 'CANCELLED', deletedDaysAgo: 11, invoice: true });
    const { runPurge } = cron;
    expect((await runPurge('preview')).mode).toBe('preview');
    expect(await prisma.order.count({ where: { id: purgeable.order.id } })).toBe(1);
    expect(await runPurge('delete')).toMatchObject({ mode: 'delete' });
    expect(await prisma.order.count({ where: { id: purgeable.order.id } })).toBe(0);
    expect(await prisma.order.count({ where: { id: kept.order.id } })).toBe(1);
  });

  it('нэг ажил унахад бусад нь үргэлжилж, эцэст нь 500 болж харагдана', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { runJobs } = await import('../src/cron/jobs.js');
    const ran: string[] = [];
    const report = await runJobs([
      { name: 'a', run: async () => { ran.push('a'); return 1; } },
      { name: 'b', run: async () => { throw new Error(`нууц ${randomUUID()}`); } },
      { name: 'c', run: async () => { ran.push('c'); return { n: 2 }; } },
    ]);
    expect(ran).toEqual(['a', 'c']);
    expect(report.ok).toBe(false);
    expect(report.jobs).toMatchObject([{ name: 'a', ok: true, result: 1 }, { name: 'b', ok: false }, { name: 'c', ok: true, result: { n: 2 } }]);
    expect(JSON.stringify(report)).not.toContain('нууц');
  });
});

describe('vercel.json', () => {
  const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8')) as {
    crons: { path: string; schedule: string }[]; functions: Record<string, { maxDuration?: number }>;
  };

  it('үнэгүй багцын хязгаарт таарна: 100-аас цөөн, бүртгэл бүр өдөрт нэг удаа, давхардаагүй', () => {
    expect(config.crons.length).toBeLessThanOrEqual(100);
    for (const { schedule } of config.crons) expect(schedule).toMatch(/^\d{1,2} \d{1,2} \* \* \*$/);
    expect(new Set(config.crons.map((row) => `${row.path} ${row.schedule}`)).size).toBe(config.crons.length);
  });

  it('цуцлалт цаг тутам, өдөр тутмын ажил 03:17-ийн нөөцөөс хойш; зам бүр ажилладаг', async () => {
    const hours = config.crons.filter((row) => row.path === '/api/cron/unpaid-cancel').map((row) => Number(row.schedule.split(' ')[1]));
    expect(hours.sort((a, b) => a - b)).toEqual(Array.from({ length: 24 }, (_, hour) => hour));
    // UTC 20 = Улаанбаатар 04. Нөөц хуулбар 19:17 UTC-д эхэлдэг.
    expect(config.crons.find((row) => row.path === '/api/cron/daily')?.schedule).toBe('0 20 * * *');
    for (const path of new Set(config.crons.map((row) => row.path))) {
      expect((await fetch(app.url + path)).status, path).toBe(401);
    }
    expect(config.functions['src/app.ts']!.maxDuration).toBeLessThanOrEqual(300);
  });
});
