import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/prisma.js';
import { releaseFinishedSettlementLocks } from '../src/services/itgelSettlementPay.js';
import { startApp } from './helpers/httpApp.js';
import { seedAdmin, seedCatalog } from './helpers/seedAdmin.js';

let server: Awaited<ReturnType<typeof startApp>>;
beforeAll(async () => { server = await startApp(); });
afterAll(async () => { await server.close(); });

/** Нэг хариуцагчийн гурван лизингийн тооцоо, тус бүр 20,000₮. */
async function fixture() {
  const catalog = await seedCatalog(); const admin = await seedAdmin('ADMIN'); const operator = await seedAdmin('LEASING');
  const ids: string[] = [];
  for (let i = 0; i < 3; i += 1) {
    const order = await prisma.order.create({ data: {
      code: `ST-${randomUUID().slice(0, 6).toUpperCase()}`, customerId: catalog.customer.id, subtotal: 20_000, dueAmount: 0, status: 'CONFIRMED',
      isLeasing: true, payeeKind: 'LEASING', leasingFee: 2000, leasingOperatorAdminId: operator.admin.id,
      items: { create: { productId: catalog.product.id, roundId: catalog.round.id, nameSnapshot: catalog.product.name, qty: 1, unitPrice: 20_000, costPriceSnapshot: 1 } },
    }, include: { items: true } });
    const row = await prisma.itgelSettlement.create({ data: {
      sourceOrderItemId: order.items[0]!.id, sourceOrderId: order.id, sourceOrderCode: order.code, customerId: catalog.customer.id, ownerAdminId: operator.admin.id,
      productId: catalog.product.id, roundId: catalog.round.id, productName: catalog.product.name, qty: 1, unitPrice: 20_000, amount: 20_000, remainingAmount: 20_000,
      confirmedAt: new Date(Date.UTC(2026, 11, 1 + i)),
    } });
    ids.push(row.id);
  }
  const post = async (path: string, body: unknown = {}) => {
    const response = await fetch(`${server.url}/api/admin/leasing-settlements${path}`, { method: 'POST', headers: admin.headers, body: JSON.stringify(body) });
    return { status: response.status, body: await response.json() as { data: { payment: { id: string } } } };
  };
  const pay = (amount: number, settlementIds = ids) => post('/bank-payment', { settlementIds, method: 'BANK_TRANSFER', amount, ownerAdminId: operator.admin.id, bankRef: `KHAAN ${randomUUID()}`, bankDate: '2026-12-24' });
  const rows = async () => (await prisma.itgelSettlement.findMany({ where: { id: { in: ids } }, orderBy: { confirmedAt: 'asc' } })).map((row) => `${row.status} ${row.paidAmount}/${row.remainingAmount} ${row.lockPaymentId ? 'түгжээтэй' : '-'}`);
  return { ids, post, pay, rows, operator };
}

describe('хэд хэдэн тооцоо сонгоод дутуу дүн төлөх', () => {
  it('батлагдмагц мөнгө хуваарилагдаагүй тооцоо чөлөөлөгдөж, дараагийн төлөлтөд орно', async () => {
    const f = await fixture();
    const first = await f.pay(25_000);
    expect(first.status).toBe(201);
    const id = first.body.data.payment.id;
    expect(await f.rows()).toEqual(Array(3).fill('PENDING_BANK 0/20000 түгжээтэй'));
    expect((await f.post(`/payments/${id}/confirm`)).status).toBe(200);
    expect(await f.rows()).toEqual(['PAID 20000/0 -', 'OPEN 5000/15000 -', 'OPEN 0/20000 -']);
    const rest = await f.pay(35_000, f.ids.slice(1));
    expect(rest.status).toBe(201);
    expect((await f.post(`/payments/${rest.body.data.payment.id}/confirm`)).status).toBe(200);
    expect(await f.rows()).toEqual(Array(3).fill('PAID 20000/0 -'));
  });

  it('өмнө нь гацсан тооцоог чөлөөлнө; хүлээгдэж буй төлбөрийн түгжээ, дүнд хүрэхгүй', async () => {
    const stuck = await fixture(), waiting = await fixture();
    const old = await prisma.itgelSettlementPayment.create({ data: { ownerAdminId: stuck.operator.admin.id, method: 'QPAY', amount: 1000, status: 'CONFIRMED', claimedBy: 'test' } });
    await prisma.itgelSettlement.update({ where: { id: stuck.ids[0]! }, data: { status: 'INVOICED', lockPaymentId: old.id } });
    await prisma.itgelSettlement.update({ where: { id: stuck.ids[1]! }, data: { status: 'PENDING_BANK', lockPaymentId: old.id, paidAmount: 5000, remainingAmount: 15_000 } });
    expect((await waiting.pay(25_000)).status).toBe(201);
    expect(await releaseFinishedSettlementLocks()).toBeGreaterThanOrEqual(2);
    expect(await stuck.rows()).toEqual(['OPEN 0/20000 -', 'OPEN 5000/15000 -', 'OPEN 0/20000 -']);
    expect(await waiting.rows()).toEqual(Array(3).fill('PENDING_BANK 0/20000 түгжээтэй'));
    expect(await releaseFinishedSettlementLocks()).toBe(0);
  });
});
