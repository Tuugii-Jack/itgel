import { prisma } from '../src/prisma.js';

async function main() {
  const pickup = await prisma.order.findFirst({
    where: { code: 'PH-FEB6DA' },
    include: { items: { select: { roundId: true } } },
  });
  if (!pickup) throw new Error('PH-FEB6DA missing');

  const future = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
  const roundIds = [...new Set(pickup.items.map((i) => i.roundId))];
  if (roundIds.length > 0) {
    await prisma.productRound.updateMany({
      where: { id: { in: roundIds } },
      data: { closeAt: future, status: 'ACTIVE' },
    });
  }

  await prisma.order.update({
    where: { id: pickup.id },
    data: { status: 'ARRIVED', deletedAt: null, cancelledAt: null },
  });
  await prisma.orderItem.updateMany({
    where: { orderId: pickup.id },
    data: { cancelledAt: null },
  });

  console.log(JSON.stringify({ restored: pickup.code, roundIds, future: future.toISOString() }));
}

main().finally(() => prisma.$disconnect());
