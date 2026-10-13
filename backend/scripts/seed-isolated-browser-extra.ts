/**
 * Extra isolated fixtures for browser checks. Does not touch production.
 */
import { prisma } from '../src/prisma.js';
import { seedCatalog } from '../tests/helpers/seedAdmin.js';
import { recalcOrderTotals } from '../src/services/money.js';

async function main() {
  const pickup = await prisma.order.findFirst({
    where: { code: 'PH-FEB6DA' },
    include: { customer: true },
  });
  const leasing = await prisma.order.findFirst({ where: { code: 'PL-FEB6DA' } });
  if (!pickup || !leasing) throw new Error('seed orders missing');

  const leasingAId = leasing.leasingOperatorAdminId;
  if (!leasingAId) throw new Error('leasingA missing');
  const leasingB = await prisma.adminUser.findFirst({
    where: { role: 'LEASING', id: { not: leasingAId } },
    orderBy: { createdAt: 'desc' },
  });
  if (!leasingB) throw new Error('leasingB missing');

  const catalog = await seedCatalog();
  await prisma.productRound.update({
    where: { id: catalog.round.id },
    data: { closeAt: new Date() },
  });

  const existingLegacy = await prisma.order.findFirst({ where: { code: 'LG-FEB6DA' } });
  if (!existingLegacy) {
    const legacy = await prisma.order.create({
      data: {
        code: 'LG-FEB6DA',
        customerId: pickup.customerId,
        status: 'HANDED_OVER',
        subtotal: 20_000,
        paidAmount: 20_000,
        dueAmount: 0,
        arrivedAt: new Date(),
        handedOverAt: new Date(),
      },
    });
    await prisma.orderItem.create({
      data: {
        orderId: legacy.id,
        roundId: catalog.round.id,
        productId: catalog.product.id,
        nameSnapshot: catalog.product.name,
        qty: 2,
        unitPrice: 10_000,
        costPriceSnapshot: 5_000,
        arrivedQty: 2,
        arrivedAt: new Date(),
        handedOverQty: 2,
        handedOverAt: new Date(),
      },
    });
    await prisma.auditLog.create({
      data: {
        actor: 'admin:seed',
        action: 'HANDOVER',
        entity: 'Order',
        entityId: legacy.id,
        after: { note: 'legacy full without lines' },
      },
    });
  }

  const existingUnknown = await prisma.order.findFirst({ where: { code: 'UN-FEB6DA' } });
  if (!existingUnknown) {
    const unknown = await prisma.order.create({
      data: {
        code: 'UN-FEB6DA',
        customerId: pickup.customerId,
        status: 'ARRIVED',
        subtotal: 40_000,
        paidAmount: 20_000,
        dueAmount: 20_000,
        arrivedAt: new Date(),
      },
    });
    await prisma.orderItem.create({
      data: {
        orderId: unknown.id,
        roundId: catalog.round.id,
        productId: catalog.product.id,
        nameSnapshot: catalog.product.name,
        qty: 4,
        unitPrice: 10_000,
        costPriceSnapshot: 5_000,
        arrivedQty: 4,
        arrivedAt: new Date(),
        handedOverQty: 1,
        handedOverAt: new Date(),
      },
    });
    await prisma.auditLog.create({
      data: {
        actor: 'admin:seed',
        action: 'HANDOVER_PARTIAL',
        entity: 'Order',
        entityId: unknown.id,
        after: { note: 'lineless partial' },
      },
    });
  }

  const existingPiece = await prisma.order.findFirst({ where: { code: 'PC-FEB6DA' } });
  if (!existingPiece) {
    const piece = await prisma.order.create({
      data: {
        code: 'PC-FEB6DA',
        customerId: pickup.customerId,
        status: 'ARRIVED',
        subtotal: 40_000,
        paidAmount: 20_000,
        dueAmount: 20_000,
        arrivedAt: new Date(),
      },
    });
    const pieceItem = await prisma.orderItem.create({
      data: {
        orderId: piece.id,
        roundId: catalog.round.id,
        productId: catalog.product.id,
        nameSnapshot: catalog.product.name,
        qty: 4,
        unitPrice: 10_000,
        costPriceSnapshot: 5_000,
        arrivedQty: 4,
        arrivedAt: new Date(),
        handedOverQty: 1,
        handedOverAt: new Date(),
      },
    });
    await prisma.auditLog.create({
      data: {
        actor: 'admin:seed',
        action: 'HANDOVER_PARTIAL',
        entity: 'Order',
        entityId: piece.id,
        after: { lines: [{ itemId: pieceItem.id, qty: 1 }] },
      },
    });
  }

  let leasingBOrder = await prisma.order.findFirst({ where: { code: 'PB-FEB6DA' } });
  if (!leasingBOrder) {
    leasingBOrder = await prisma.order.create({
      data: {
        code: 'PB-FEB6DA',
        customerId: catalog.customer.id,
        status: 'ARRIVED',
        isLeasing: true,
        payeeKind: 'LEASING',
        leasingOperatorAdminId: leasingB.id,
        subtotal: 50_000,
        leasingFee: 5_000,
        cargoFee: 0,
        paidAmount: 50_000,
        dueAmount: 5_000,
        arrivedAt: new Date(),
      },
    });
    await prisma.orderItem.create({
      data: {
        orderId: leasingBOrder.id,
        roundId: catalog.round.id,
        productId: catalog.product.id,
        nameSnapshot: catalog.product.name,
        qty: 1,
        unitPrice: 50_000,
        costPriceSnapshot: 25_000,
        arrivedQty: 1,
        arrivedAt: new Date(),
      },
    });
    await recalcOrderTotals(prisma, leasingBOrder.id);
  }

  await prisma.smsDispatch.createMany({
    data: [
      {
        channel: 'leasing',
        purpose: 'leasing_schedule',
        provider: 'console',
        phone: pickup.customer.phone ?? '91116113',
        status: 'failed',
        attempt: 2,
        error: 'console-fail',
        relatedType: 'order',
        relatedId: leasing.id,
        idempotencyKey: 'browser-sms-fail-a',
      },
      {
        channel: 'leasing',
        purpose: 'leasing_schedule',
        provider: 'console',
        phone: pickup.customer.phone ?? '91116113',
        status: 'pending',
        attempt: 2,
        relatedType: 'order',
        relatedId: leasing.id,
        idempotencyKey: 'browser-sms-pending-a',
      },
      {
        channel: 'leasing',
        purpose: 'leasing_schedule',
        provider: 'console',
        phone: '99112233',
        status: 'failed',
        attempt: 1,
        error: 'other-owner',
        relatedType: 'order',
        relatedId: leasingBOrder.id,
        idempotencyKey: 'browser-sms-fail-b',
      },
      {
        channel: 'shop',
        purpose: 'arrival',
        provider: 'console',
        phone: pickup.customer.phone ?? '91116113',
        status: 'pending',
        attempt: 2,
        relatedType: 'order',
        relatedId: pickup.id,
        idempotencyKey: 'browser-shop-pending',
      },
    ],
    skipDuplicates: true,
  });

  console.log(JSON.stringify({
    pickup: pickup.code,
    customerPhone: pickup.customer.phone,
    customerName: pickup.customer.name,
    leasingA: leasing.code,
    leasingB: leasingBOrder.code,
    leasingBId: leasingB.id,
  }));
}

main().finally(async () => {
  await prisma.$disconnect();
});
