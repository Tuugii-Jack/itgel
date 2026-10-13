/**
 * Isolated browser session fixtures. Does not touch production.
 *
 *   DATABASE_URL=postgresql://itgel:itgel@127.0.0.1:5432/itgel \
 *   DIRECT_URL=postgresql://itgel:itgel@127.0.0.1:5432/itgel \
 *   JWT_SECRET=isolated-audit-fix-tests \
 *   ...isolated env... \
 *   npx tsx scripts/seed-isolated-browser.ts
 */
import { prisma } from '../src/prisma.js';
import { seedAdmin, seedCatalog } from '../tests/helpers/seedAdmin.js';
import { recalcOrderTotals } from '../src/services/money.js';

async function main() {
  const staff = await seedAdmin('STAFF');
  const admin = await seedAdmin('ADMIN');
  const leasingA = await seedAdmin('LEASING');
  const leasingB = await seedAdmin('LEASING');
  const owner = await seedAdmin('OWNER');
  const catalog = await seedCatalog();
  await prisma.productRound.update({
    where: { id: catalog.round.id },
    data: { closeAt: new Date() },
  });
  const pickup = await prisma.order.create({
    data: {
      code: `PH-${catalog.t.slice(0, 6).toUpperCase()}`,
      customerId: catalog.customer.id,
      status: 'ARRIVED',
      subtotal: 40_000,
      paidAmount: 30_000,
      dueAmount: 10_000,
      arrivedAt: new Date(),
    },
  });
  const pickupItem = await prisma.orderItem.create({
    data: {
      orderId: pickup.id,
      roundId: catalog.round.id,
      productId: catalog.product.id,
      nameSnapshot: catalog.product.name,
      qty: 2,
      unitPrice: 20_000,
      costPriceSnapshot: 10_000,
      arrivedQty: 2,
      arrivedAt: new Date(),
      handedOverQty: 0,
    },
  });
  await prisma.payment.create({
    data: {
      orderId: pickup.id,
      kind: 'PAYMENT',
      amount: 30_000,
      method: 'BANK_TRANSFER',
      actor: 'seed',
    },
  });
  await recalcOrderTotals(prisma, pickup.id);

  const leasingDue = await prisma.order.create({
    data: {
      code: `PL-${catalog.t.slice(0, 6).toUpperCase()}`,
      customerId: catalog.customer.id,
      status: 'ARRIVED',
      isLeasing: true,
      payeeKind: 'LEASING',
      leasingOperatorAdminId: leasingA.admin.id,
      subtotal: 100_000,
      leasingFee: 10_000,
      cargoFee: 10_000,
      paidAmount: 110_000,
      shopPaidAmount: 10_000,
      dueAmount: 10_000,
      arrivedAt: new Date(),
    },
  });
  await prisma.orderItem.create({
    data: {
      orderId: leasingDue.id,
      roundId: catalog.round.id,
      productId: catalog.product.id,
      nameSnapshot: catalog.product.name,
      qty: 1,
      unitPrice: 100_000,
      costPriceSnapshot: 50_000,
      arrivedQty: 1,
      arrivedAt: new Date(),
    },
  });
  await prisma.payment.create({
    data: {
      orderId: leasingDue.id,
      kind: 'PAYMENT',
      amount: 100_000,
      method: 'BANK_TRANSFER',
      actor: 'seed',
      payeeKind: 'LEASING',
    },
  });
  await prisma.payment.create({
    data: {
      orderId: leasingDue.id,
      kind: 'PAYMENT',
      amount: 10_000,
      method: 'CASH',
      actor: 'seed',
      payeeKind: 'SHOP',
    },
  });
  await recalcOrderTotals(prisma, leasingDue.id);

  console.log(JSON.stringify({
    api: 'http://127.0.0.1:4000/api',
    localStorageKey: 'itgel.admin.token',
    cookie: 'itgel_admin_session=1',
    staff: { jwt: staff.jwt, email: staff.admin.email },
    admin: { jwt: admin.jwt, email: admin.admin.email },
    leasingA: { jwt: leasingA.jwt, id: leasingA.admin.id },
    leasingB: { jwt: leasingB.jwt, id: leasingB.admin.id },
    owner: { jwt: owner.jwt, id: owner.admin.id },
    pickupCode: pickup.code,
    pickupItemId: pickupItem.id,
    leasingBlockedCode: leasingDue.code,
  }, null, 2));
}

main().finally(async () => {
  await prisma.$disconnect();
});
