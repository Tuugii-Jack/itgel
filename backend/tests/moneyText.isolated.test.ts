import { readdirSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/prisma.js';
import { startApp } from './helpers/httpApp.js';
import { seedAdmin, seedCatalog } from './helpers/seedAdmin.js';

/** Ажилтан, хэрэглэгчид харагдах дүн мянгатын таслалтай: «139000₮» биш «139,000₮». */
describe('серверийн бичвэр дэх дүн', () => {
  let app: Awaited<ReturnType<typeof startApp>>;
  let admin: Awaited<ReturnType<typeof seedAdmin>>;
  beforeAll(async () => {
    app = await startApp();
    admin = await seedAdmin('ADMIN');
  });
  afterAll(async () => { await app.close(); });

  const seedOrder = async (paidAmount: number) => {
    const { customer, t } = await seedCatalog();
    return prisma.order.create({ data: { code: `MT-${t.toUpperCase()}`, customerId: customer.id, status: 'NEW', subtotal: 1_139_000, paidAmount, dueAmount: 1_139_000 - paidAmount } });
  };
  const patch = async (path: string, method: string, body: unknown) => {
    const res = await fetch(`${app.url}/api/admin/orders/${path}`, { method, headers: admin.headers, body: JSON.stringify(body) });
    return (await res.json()) as { error?: { message: string }; data?: { failed: { message: string }[] } };
  };

  it('дутуу төлсөн захиалгыг баталгаажуулах алдаа', async () => {
    const order = await seedOrder(39_000);
    expect((await patch(`${order.id}/status`, 'PATCH', { status: 'CONFIRMED' })).error?.message).toContain('1,139,000₮-с 39,000₮ орсон');
    expect((await patch('bulk-status', 'POST', { ids: [order.id], status: 'CONFIRMED' })).data?.failed[0]?.message).toBe('Төлбөр дутуу: 1,100,000₮ ороогүй байна.');
  });

  it('кодонд таслалгүй дүн бичсэн газар алга', () => {
    // QPay руу явдаг нэхэмжлэлийн тайлбар: төлбөрийн хүсэлтийг хөндөхгүй.
    const src = new URL('../src/', import.meta.url);
    const raw = (readdirSync(src, { recursive: true, encoding: 'utf8' }) as string[]).filter((file) => file.endsWith('.ts')).flatMap((file) =>
      [...readFileSync(new URL(file, src), 'utf8').matchAll(/\$\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}₮/g)].filter(([, value]) => !value!.includes('toLocaleString')).map(([text]) => `${file}: ${text}`));
    expect(raw).toEqual(['services/itgelSettlementPay.ts: ${payment.amount}₮']);
  });
});
