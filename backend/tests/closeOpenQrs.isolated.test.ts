import { execFile } from 'node:child_process';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { startFakeQpay } from './helpers/fakeQpay.js';

/** scripts/close-open-qrs.ts: туршилтын өгөгдөл цэвэрлэхийн өмнөх шалгалт. */
let bank: Awaited<ReturnType<typeof startFakeQpay>>;
let prisma: typeof import('../src/prisma.js').prisma;
let seed: typeof import('./helpers/seedAdmin.js');
beforeAll(async () => {
  bank = await startFakeQpay();
  bank.stubEnv();
  ({ prisma } = await import('../src/prisma.js'));
  seed = await import('./helpers/seedAdmin.js');
  await prisma.qpayInvoice.updateMany({ where: { cancelledAt: null }, data: { cancelledAt: new Date() } });
});
afterAll(async () => { await bank?.close(); vi.unstubAllEnvs(); });

const run = (...args: string[]) => new Promise<{ code: number; text: string }>((resolve) =>
  execFile(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'scripts/close-open-qrs.ts', ...args], { env: process.env }, (error, out, err) =>
    resolve({ code: error ? Number(error.code) : 0, text: out + err })));

async function order(paid: number, record: { reference: string; amount: number } | null) {
  const { customer, t } = await seed.seedCatalog();
  const id = bank.add('shop', 1_000);
  if (paid) Object.assign(bank.invoices.get(id)!, { paidAmount: paid, paymentId: `pay-${id}` });
  const row = await prisma.order.create({ data: {
    code: `CQ-${t.toUpperCase()}`, customerId: customer.id, subtotal: 1_000, dueAmount: 1_000 - paid, paidAmount: paid,
    qpayInvoices: { create: { id, account: 'shop', amount: 0 } },
    payments: record ? { create: { kind: 'PAYMENT', method: 'QPAY', amount: record.amount, reference: record.reference.replace('<id>', id), actor: 'system:qpay' } } : undefined,
  } });
  return { id, payments: () => prisma.payment.findMany({ where: { orderId: row.id }, select: { amount: true, qpayInvoiceId: true } }) };
}

it('дугаараараа бүртгэлтэй хуучин төлбөрийг холбож, төлөөгүйг хаана; туршилт юу ч өөрчлөхгүй', async () => {
  const byPayment = await order(820, { reference: 'pay-<id>', amount: 820 });
  const byInvoice = await order(470, { reference: 'qpay:<id>', amount: 470 });
  const unpaid = await order(0, null);
  const dry = await run();
  expect(dry.text).toContain('Нээлттэй QR 3: төлөгдөөгүй 1, төлөгдсөн, бүртгэлтэй 2, төлөгдсөн ч БҮРТГЭЛГҮЙ 0');
  expect(dry.code).toBe(0);
  expect(await byPayment.payments()).toEqual([{ amount: 820, qpayInvoiceId: null }]);
  expect(bank.status(unpaid.id)).toBe('OPEN');

  expect((await run('--apply')).code).toBe(0);
  expect(await byPayment.payments()).toEqual([{ amount: 820, qpayInvoiceId: byPayment.id }]);
  expect(await byInvoice.payments()).toEqual([{ amount: 470, qpayInvoiceId: byInvoice.id }]);
  expect(bank.status(unpaid.id)).toBe('CANCELLED');
  expect((await run()).text).toContain('Нээлттэй QR 0');
}, 60_000);

it('бүртгэлгүй, дутуу эсвэл өөр дугаартай төлбөр олдвол зогсоно', async () => {
  const rows = [await order(900, null), await order(900, { reference: 'pay-<id>', amount: 500 }), await order(900, { reference: 'өөр', amount: 900 })];
  const result = await run('--apply');
  expect(result.text).toContain('төлөгдсөн, бүртгэлтэй 0, төлөгдсөн ч БҮРТГЭЛГҮЙ 3');
  expect(result.code).toBe(1);
  for (const row of rows) expect((await row.payments()).every((payment) => payment.qpayInvoiceId === null)).toBe(true);
}, 60_000);
