import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';

/** QPay-тэй холбогдож чадахгүй, холболт тасарсан, ойлгомжгүй хариу ирсэн үед «Дотоод алдаа» биш, юу хийхийг нь хэлнэ. */
let mode: 'ok' | 'reset' | 'html' = 'ok';
const bank = http.createServer((req, res) => {
  if (mode === 'reset') return void req.socket.destroy();
  res.setHeader('Content-Type', mode === 'html' ? 'text/html' : 'application/json');
  if (mode === 'html') return void res.end('<html>Bad gateway</html>');
  if (req.url!.includes('/auth/')) return void res.end(JSON.stringify({ access_token: 'a', refresh_token: 'r', expires_in: 30 }));
  res.end(JSON.stringify({ invoice_id: `inv-${Date.now()}`, qr_text: 'qr', urls: [] }));
});
let app: { url: string; close: () => Promise<void> };
let prisma: typeof import('../src/prisma.js').prisma;
let seed: typeof import('./helpers/seedAdmin.js');
let sign: typeof import('../src/lib/jwt.js').signCustomerToken;

beforeAll(async () => {
  await new Promise<void>((resolve) => bank.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(bank.address() as AddressInfo).port}/v2`;
  for (const [name, value] of Object.entries({ QPAY_ENABLED: 'true', QPAY_BASE_URL: url, QPAY_USERNAME: 'shop', QPAY_PASSWORD: 'x', QPAY_INVOICE_CODE: 'T', QPAY_CALLBACK_URL: 'http://127.0.0.1:9/cb' })) vi.stubEnv(name, value);
  ({ prisma } = await import('../src/prisma.js'));
  ({ signCustomerToken: sign } = await import('../src/lib/jwt.js'));
  seed = await import('./helpers/seedAdmin.js');
  app = await (await import('./helpers/httpApp.js')).startApp();
});
afterAll(async () => { await app?.close(); bank.close(); vi.unstubAllEnvs(); });
afterEach(() => { mode = 'ok'; vi.restoreAllMocks(); });

async function order() {
  const { customer, round, product, t } = await seed.seedCatalog();
  const row = await prisma.order.create({ data: {
    code: `QU-${t.toUpperCase()}`, customerId: customer.id, subtotal: 5_000, dueAmount: 5_000,
    items: { create: { roundId: round.id, productId: product.id, nameSnapshot: 'x', qty: 1, unitPrice: 5_000, costPriceSnapshot: 1 } },
  } });
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${sign({ sub: customer.id, email: null, phone: customer.phone, tv: customer.tokenVersion })}` };
  return { id: row.id, ask: async (path: string) => {
    const response = await fetch(`${app.url}/api/orders/${row.code}${path}`, { method: 'POST', headers, body: '{}' });
    return { status: response.status, error: ((await response.json()) as { error?: { code: string; message: string } }).error };
  } };
}

it.each([
  ['холболт тасарсан', 'reset', 504, /QPay хариу өгсөнгүй/],
  ['ойлгомжгүй хариу', 'html', 409, /QPay хариу буруу ирлээ/],
  ['холболт татгалзсан', 'closed', 503, /QPay-тэй холбогдож чадсангүй/],
] as const)('%s: ойлгомжтой хариу өгч, «Дотоод алдаа» болохгүй', async (_name, how, status, message) => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  const { id, ask } = await order();
  if (how === 'closed') await new Promise<void>((resolve) => { bank.close(() => resolve()); bank.closeAllConnections(); });
  else mode = how;
  const made = await ask('/qpay/invoice');
  expect(made).toMatchObject({ status, error: { message: expect.stringMatching(message) } });
  expect(await prisma.qpayInvoice.count({ where: { orderId: id } })).toBe(0);
  expect(logged.mock.calls.filter(([first]) => first === '[error]')).toEqual([]);
  // «Төлбөр шалгах» ч мөн адил.
  await prisma.qpayInvoice.create({ data: { id: `held-${id}`, orderId: id, account: 'shop', amount: 5_000 } });
  await prisma.order.update({ where: { id }, data: { qpayInvoiceId: `held-${id}` } });
  expect(await ask('/qpay/verify')).toMatchObject({ status, error: { message: expect.stringMatching(message) } });
});
