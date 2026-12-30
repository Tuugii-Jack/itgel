import { afterAll, beforeAll, expect, it } from 'vitest';

let app: { url: string; close: () => Promise<void> };
let prisma: typeof import('../src/prisma.js').prisma;
let seed: typeof import('./helpers/seedAdmin.js');
beforeAll(async () => {
  ({ prisma } = await import('../src/prisma.js'));
  seed = await import('./helpers/seedAdmin.js');
  app = await (await import('./helpers/httpApp.js')).startApp();
});
afterAll(() => app?.close());

/** Лизингийн захиалга, `qty` ширхэг ирсэн бараатай. */
async function leased(qty: number) {
  const operator = await seed.seedAdmin('LEASING');
  const { customer, round, product, t } = await seed.seedCatalog();
  const order = await prisma.order.create({ data: {
    code: `RT-${t.toUpperCase()}`, customerId: customer.id, status: 'ARRIVED', isLeasing: true, payeeKind: 'LEASING', leasingOperatorAdminId: operator.admin.id,
    subtotal: 20_000 * qty, leasingFee: 2_000, paidAmount: 2_000, dueAmount: 20_000 * qty, confirmedAt: new Date(),
    payments: { create: { kind: 'PAYMENT', amount: 2_000, method: 'QPAY', payeeKind: 'LEASING', actor: 'test' } },
    items: { create: { roundId: round.id, productId: product.id, nameSnapshot: 'Ор', qty, arrivedQty: qty, arrivedAt: new Date(), unitPrice: 20_000, costPriceSnapshot: 1 } },
  }, include: { items: true } });
  const body = (n: number, reason = 'Хэрэглэгч авахгүй болсон') => ({ reason, lines: [{ orderItemId: order.items[0]!.id, qty: n, resaleUnitPrice: 15_000 }] });
  const send = async (payload: unknown, key?: string) => {
    const response = await fetch(`${app.url}/api/leasing/orders/${order.id}/ready-transfer`, { method: 'POST', headers: { ...operator.headers, ...(key ? { 'Idempotency-Key': key } : {}) }, body: JSON.stringify(payload) });
    const json = (await response.json()) as any;
    return { status: response.status, id: json.data?.transferId as string | undefined, code: json.error?.details?.code as string | undefined };
  };
  const state = async () => ({
    transfers: await prisma.readyStockTransfer.count({ where: { sourceOrderId: order.id } }),
    stock: (await prisma.productRound.aggregate({ where: { ownerAdminId: operator.admin.id }, _sum: { stock: true } }))._sum.stock,
    left: (await prisma.orderItem.aggregate({ where: { orderId: order.id, cancelledAt: null }, _sum: { qty: true } }))._sum.qty,
  });
  return { send, body, state };
}

it('нэг түлхүүртэй 5 зэрэг даралт, хожуу давталт бүгд нэг шилжүүлэг; хариу нь ижил', async () => {
  const { send, body, state } = await leased(5);
  const key = crypto.randomUUID();
  const replies = await Promise.all(Array.from({ length: 5 }, () => send(body(1), key)));
  expect(replies.map((r) => r.status)).toEqual([201, 201, 201, 201, 201]);
  expect(new Set(replies.map((r) => r.id)).size).toBe(1);
  expect(await send(body(1), key)).toEqual(replies[0]);
  expect(await state()).toEqual({ transfers: 1, stock: 1, left: 4 });
  // Өөр агуулгад тэр түлхүүр ашиглагдахгүй. Шинэ түлхүүртэй шинэ шилжүүлэг болно.
  expect(await send(body(2), key)).toMatchObject({ status: 409, code: 'IDEMPOTENCY_KEY_REUSED' });
  expect((await send(body(1), crypto.randomUUID())).status).toBe(201);
  expect(await state()).toEqual({ transfers: 2, stock: 2, left: 3 });
});

it('бүх барааг шилжүүлж захиалга цуцлагдсаны дараах давталт ч алдаа биш', async () => {
  const { send, body, state } = await leased(2);
  const key = crypto.randomUUID();
  const replies = await Promise.all([send(body(2), key), send(body(2), key), send(body(2), key)]);
  expect(replies.map((r) => r.status)).toEqual([201, 201, 201]);
  expect((await send(body(2), key)).id).toBe(replies[0]!.id);
  expect(await state()).toEqual({ transfers: 1, stock: 2, left: null });
});

it('түлхүүргүй хуучин хуудаснаас зэрэг дарсан, хоёр ажилтан зэрэг шилжүүлсэнд ч нэг нь л болно', async () => {
  const { send, body, state } = await leased(5);
  const replies = await Promise.all([send(body(1)), send(body(1)), send(body(1, 'Өөр ажилтан'), crypto.randomUUID()), send(body(1))]);
  expect(replies.filter((r) => r.status === 201)).toHaveLength(1);
  expect(replies.filter((r) => r.status === 409)).toHaveLength(3);
  expect(await state()).toEqual({ transfers: 1, stock: 1, left: 4 });
});
