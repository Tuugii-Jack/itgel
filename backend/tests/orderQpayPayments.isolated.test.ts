import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { startFakeQpay, type FakeAccount } from './helpers/fakeQpay.js';

let bank: Awaited<ReturnType<typeof startFakeQpay>>;
let app: { url: string; close: () => Promise<void> };
let prisma: typeof import('../src/prisma.js').prisma;
let seed: typeof import('./helpers/seedAdmin.js');

beforeAll(async () => {
  bank = await startFakeQpay();
  bank.stubEnv();
  ({ prisma } = await import('../src/prisma.js'));
  seed = await import('./helpers/seedAdmin.js');
  app = await (await import('./helpers/httpApp.js')).startApp();
});
afterAll(async () => { await app?.close(); await bank?.close(); vi.unstubAllEnvs(); });

/** Нээлттэй QR-тай захиалгын хуудас нээгдэхэд QPay-ийн алдаа гарч болохгүй. */
it.each<FakeAccount>(['shop', 'leasing'])('%s: нэхэмжлэлийн төлбөрийн мөр төлөхөөс өмнө хоосон, төлсний дараа дүнтэйгээ', async (account) => {
  const { headers } = await seed.seedAdmin('ADMIN');
  const { customer, t } = await seed.seedCatalog();
  const invoiceId = bank.add(account, 5_000);
  const leasing = account === 'leasing';
  const order = await prisma.order.create({ data: {
    code: `QP-${t.toUpperCase()}`, customerId: customer.id, subtotal: 5_000, dueAmount: 5_000, qpayInvoiceId: invoiceId, isLeasing: leasing,
    payeeKind: leasing ? 'LEASING' : 'SHOP', leasingOperatorAdminId: leasing ? (await seed.seedAdmin('LEASING')).admin.id : null,
    qpayInvoices: { create: { id: invoiceId, account, amount: 5_000 } },
  } });
  const read = async () => {
    const response = await fetch(`${app.url}/api/admin/orders/${order.id}/qpay/payments`, { headers });
    return { status: response.status, body: await response.json() };
  };
  expect(await read()).toEqual({ status: 200, body: { data: { count: 0, rows: [] } } });
  const invoice = bank.invoices.get(invoiceId)!;
  Object.assign(invoice, { paidAmount: 5_000, paymentId: `pay-${invoiceId}` });
  expect(await read()).toMatchObject({ status: 200, body: { data: { count: 1, rows: [{ paymentId: `pay-${invoiceId}`, status: 'PAID', amount: 5_000 }] } } });
});
