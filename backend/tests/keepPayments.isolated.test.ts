import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { startFakeQpay } from './helpers/fakeQpay.js';

/** №17 — төлбөрийн бүртгэл хэзээ ч устахгүй. */
let bank: Awaited<ReturnType<typeof startFakeQpay>>;
let app: { url: string; close: () => Promise<void> };
let prisma: typeof import('../src/prisma.js').prisma;
let cron: typeof import('../src/cron/index.js');
let seed: typeof import('./helpers/seedAdmin.js');

const DAY = 24 * 60 * 60 * 1000;

beforeAll(async () => {
  bank = await startFakeQpay();
  bank.stubEnv();
  ({ prisma } = await import('../src/prisma.js'));
  cron = await import('../src/cron/index.js');
  seed = await import('./helpers/seedAdmin.js');
  const { startApp } = await import('./helpers/httpApp.js');
  app = await startApp();
});
afterAll(async () => {
  await app?.close();
  await bank?.close();
  vi.unstubAllEnvs();
});

async function deletedOrder(daysAgo = 11) {
  const catalog = await seed.seedCatalog();
  const at = new Date(Date.now() - daysAgo * DAY);
  const order = await prisma.order.create({
    data: {
      code: `KP-${catalog.t.toUpperCase()}`, customerId: catalog.customer.id, status: 'CANCELLED',
      cancelledAt: at, deletedAt: at, subtotal: 20_000, dueAmount: 20_000,
      items: { create: { roundId: catalog.round.id, productId: catalog.product.id, nameSnapshot: 'x', qty: 1, unitPrice: 20_000, costPriceSnapshot: 1, stockHold: 'RELEASED' } },
    },
  });
  return { ...catalog, order };
}
const exists = async (id: string) => (await prisma.order.count({ where: { id } })) === 1;
const addInvoice = async (orderId: string, id = bank.add('shop', 20_000)) => {
  await prisma.qpayInvoice.create({ data: { id, orderId, account: 'shop', amount: 20_000 } });
  return id;
};

describe('10 хоногийн цэвэрлэгээ', () => {
  it('устгаснаас 11 хоногийн дараа callback ирэхэд төлбөр бүртгэгдэж, анхааруулга үүснэ', async () => {
    const { order } = await deletedOrder(11);
    const invoiceId = await addInvoice(order.id);
    await cron.purgeDeletedOrders();
    bank.pay(invoiceId);
    const res = await fetch(`${app.url}/api/orders/qpay/callback`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ invoice_id: invoiceId }),
    });
    expect([res.status, await res.text()]).toEqual([200, 'SUCCESS']);
    const after = await prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: { payments: true, moneyExceptions: true } });
    expect(after.payments).toMatchObject([{ kind: 'PAYMENT', amount: 20_000, qpayInvoiceId: invoiceId }]);
    expect(after.moneyExceptions).toMatchObject([{ kind: 'LATE_AFTER_CANCEL', status: 'OPEN', amount: 20_000 }]);
  });

  it.each([
    ['төлбөр', (id: string) => prisma.payment.create({ data: { orderId: id, kind: 'PAYMENT', amount: 1, actor: 'test' } })],
    ['буцаалт', (id: string) => prisma.payment.create({ data: { orderId: id, kind: 'REFUND', amount: 1, actor: 'test' } })],
    ['QPay нэхэмжлэл', (id: string) => addInvoice(id)],
    ['шийдсэн анхааруулга', (id: string) => prisma.moneyException.create({ data: { kind: 'LATE_AFTER_CANCEL', orderId: id, amount: 1, status: 'RESOLVED', actor: 'test' } })],
    ['бүртгэлгүй хуучин нэхэмжлэл', (id: string) => prisma.order.update({ where: { id }, data: { qpayInvoiceId: `old-${randomUUID()}` } })],
    ['бүртгэлгүй хуучин карго нэхэмжлэл', (id: string) => prisma.order.update({ where: { id }, data: { qpayCargoInvoiceId: `old-${randomUUID()}` } })],
  ])('%s-тэй захиалгыг устгахгүй', async (_name, attach) => {
    const { order } = await deletedOrder(400);
    await attach(order.id);
    await cron.purgeDeletedOrders();
    expect(await exists(order.id)).toBe(true);
    expect(await prisma.orderItem.count({ where: { orderId: order.id } })).toBe(1);
  });

  it('мөнгөний ямар ч ул мөргүй захиалгыг урьдын адил 10 хоногийн дараа устгана', async () => {
    const old = await deletedOrder(11);
    const fresh = await deletedOrder(9);
    await cron.purgeDeletedOrders();
    expect(await exists(old.order.id)).toBe(false);
    expect(await exists(fresh.order.id)).toBe(true);
  });

  it('үлдээх захиалга олон байсан ч цэвэрлэгээг гацаахгүй', async () => {
    const { order, customer } = await deletedOrder(500);
    const at = new Date(Date.now() - 600 * DAY);
    const tag = randomUUID().slice(0, 8);
    await prisma.order.createMany({
      data: Array.from({ length: 205 }, (_, i) => ({
        code: `KPB-${tag}-${i}`, customerId: customer.id, status: 'CANCELLED' as const, deletedAt: at,
        subtotal: 1, dueAmount: 1, qpayInvoiceId: `bulk-${tag}-${i}`,
      })),
    });
    await cron.purgeDeletedOrders();
    expect(await exists(order.id)).toBe(false);
    expect(await prisma.order.count({ where: { code: { startsWith: `KPB-${tag}` } } })).toBe(205);
    await prisma.order.deleteMany({ where: { code: { startsWith: `KPB-${tag}` } } });
  });

  it('админы «Устсан» жагсаалт үлдэх захиалгад устах хугацаа амлахгүй', async () => {
    const kept = await deletedOrder(3);
    await addInvoice(kept.order.id);
    const temporary = await deletedOrder(3);
    const admin = await seed.seedAdmin('ADMIN');
    const list = async (code: string) => {
      const res = await fetch(`${app.url}/api/admin/orders?deleted=true&q=${code}`, { headers: admin.headers });
      return ((await res.json()) as { data: { daysLeft: number | null; purgeAt: string | null }[] }).data[0];
    };
    expect(await list(kept.order.code)).toMatchObject({ daysLeft: null, purgeAt: null });
    expect((await list(temporary.order.code))?.daysLeft).toBe(7);
  });
});

describe('сангийн түвшний хамгаалалт', () => {
  it.each(['payment', 'invoice'] as const)('%s-тэй захиалгыг код алдаатай байсан ч сан устгуулахгүй', async (kind) => {
    const { order } = await deletedOrder();
    if (kind === 'payment') await prisma.payment.create({ data: { orderId: order.id, kind: 'PAYMENT', amount: 1, actor: 'test' } });
    else await addInvoice(order.id);
    await expect(prisma.order.delete({ where: { id: order.id } })).rejects.toThrow();
    await expect(prisma.order.deleteMany({ where: { id: order.id } })).rejects.toThrow();
    expect(await prisma.payment.count({ where: { orderId: order.id } })).toBe(kind === 'payment' ? 1 : 0);
    expect(await prisma.qpayInvoice.count({ where: { orderId: order.id } })).toBe(kind === 'invoice' ? 1 : 0);
  });

  it('буцаалт олгосон бүртгэлтэй хэрэглэгчийг сан устгуулахгүй', async () => {
    const { customer } = await seed.seedCatalog();
    await prisma.refundPayout.create({ data: { customerId: customer.id, payoutDay: '2026-12-20', amount: 1, actor: 'test' } });
    await expect(prisma.customer.delete({ where: { id: customer.id } })).rejects.toThrow();
    expect(await prisma.refundPayout.count({ where: { customerId: customer.id } })).toBe(1);
  });

  it('төлбөрийн дөрвөн холбоос RESTRICT', async () => {
    const rows = await prisma.$queryRaw<{ name: string; rule: string }[]>`
      SELECT conname AS name, confdeltype::text AS rule FROM pg_constraint
      WHERE conname IN ('Payment_orderId_fkey', 'QpayInvoice_orderId_fkey', 'ItgelSettlementPaymentLine_paymentId_fkey', 'RefundPayout_customerId_fkey')
      ORDER BY conname`;
    expect(rows).toEqual([
      { name: 'ItgelSettlementPaymentLine_paymentId_fkey', rule: 'r' },
      { name: 'Payment_orderId_fkey', rule: 'r' },
      { name: 'QpayInvoice_orderId_fkey', rule: 'r' },
      { name: 'RefundPayout_customerId_fkey', rule: 'r' },
    ]);
  });
});

describe('бусад устгах замууд', () => {
  it('серверийн код төлбөрийн хүснэгтээс мөр устгадаггүй', () => {
    const root = fileURLToPath(new URL('../src/', import.meta.url));
    const offenders = readdirSync(root, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.ts'))
      .filter((file) =>
        /\b(payment|qpayInvoice|moneyException|refundPayout|itgelSettlement\w*)\.delete(Many)?\(|DELETE\s+FROM|TRUNCATE/i.test(readFileSync(root + file, 'utf8')));
    expect(offenders).toEqual([]);
  });

  it.each(['prisma/seed.ts', 'scripts/seed-demo.ts'])('%s алсын санд --force-той ч ажиллахгүй', (script) => {
    const backend = fileURLToPath(new URL('../', import.meta.url));
    for (const url of ['postgresql://u:p@db.example.invalid:5432/localhost', 'postgresql://localhost:x@db.example.invalid/itgel']) {
      const run = spawnSync(process.execPath, ['node_modules/tsx/dist/cli.mjs', script, '--force'], {
        cwd: backend, encoding: 'utf8', timeout: 20_000,
        env: { ...process.env, DATABASE_URL: url, DIRECT_URL: url, NODE_ENV: 'development', SEED_ALLOW_DESTRUCTIVE: '1' },
      });
      expect(run.status).toBe(1);
      expect(run.stderr).toContain('зөвхөн локал');
    }
  }, 30_000);
});
