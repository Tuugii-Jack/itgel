import { prisma } from '../src/prisma.js';

async function main() {
  const codes = ['PH-FEB6DA', 'PL-FEB6DA', 'LG-FEB6DA', 'UN-FEB6DA', 'PC-FEB6DA', 'PB-FEB6DA'];
  const rows = await prisma.order.findMany({
    where: { code: { in: codes } },
    select: {
      code: true,
      status: true,
      deletedAt: true,
      dueAmount: true,
      paidAmount: true,
      isLeasing: true,
    },
  });
  const pending = await prisma.order.count({ where: { status: 'ARRIVED', deletedAt: null } });
  console.log(JSON.stringify({ rows, pending, found: rows.map((r) => r.code) }, null, 2));
}

main().finally(() => prisma.$disconnect());
