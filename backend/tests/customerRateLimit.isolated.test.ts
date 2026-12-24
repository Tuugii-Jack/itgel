import { afterAll, beforeAll, expect, it } from 'vitest';

let app: { url: string; close: () => Promise<void> };
let prisma: typeof import('../src/prisma.js').prisma;
let seed: typeof import('./helpers/seedAdmin.js');
let signCustomerToken: typeof import('../src/lib/jwt.js').signCustomerToken;
beforeAll(async () => {
  ({ prisma } = await import('../src/prisma.js'));
  seed = await import('./helpers/seedAdmin.js');
  ({ signCustomerToken } = await import('../src/lib/jwt.js'));
  app = await (await import('./helpers/httpApp.js')).startApp();
});
afterAll(() => app?.close());

/** Гар утасны нэг IP-аас олон хэрэглэгч захиална. */
it('нэг IP-тай 12 хэрэглэгч бүгд захиална; нэг хэрэглэгчийн хязгаар хэвээр', async () => {
  const shop = await seed.seedCatalog();
  await prisma.productRound.update({ where: { id: shop.round.id }, data: { closeAt: new Date(Date.now() + 86_400_000), status: 'ACTIVE' } });
  const order = async (customer: { id: string; phone: string | null; tokenVersion: number }) => {
    const response = await fetch(`${app.url}/api/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json', 'Idempotency-Key': crypto.randomUUID(),
        Authorization: `Bearer ${signCustomerToken({ sub: customer.id, email: null, phone: customer.phone, tv: customer.tokenVersion })}`,
      },
      body: JSON.stringify({ items: [{ productId: shop.round.id, qty: 1 }] }),
    });
    return response.status;
  };
  const stamp = String(Date.now()).slice(-5);
  const customers = await Promise.all(Array.from({ length: 12 }, (_, i) =>
    prisma.customer.create({ data: { name: `Х${i}`, phone: `9${stamp}${String(i).padStart(2, '0')}`, phoneVerifiedAt: new Date() } })));
  const first: number[] = [];
  for (const customer of customers) first.push(await order(customer));
  expect(first).toEqual(Array(12).fill(201));
  const again: number[] = [];
  for (let i = 0; i < 11; i += 1) again.push(await order(customers[0]!));
  expect(again.at(-1)).toBe(429);
  expect(await order(customers[1]!)).toBe(201);
});
