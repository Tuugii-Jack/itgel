/**
 * Туршилтын өгөгдлийг цэвэрлэхийн ӨМНӨ: QPay дээр төлөгдөх боломжтой хэвээр байгаа QR бүрийг хаана.
 * Захиалга нь устсан QR-ыг хэн нэгэн төлбөл мөнгө эзэнгүй болно.
 *
 *   npx tsx scripts/close-open-qrs.ts           тоолж, QPay-ээс төлөгдсөн эсэхийг асууна. Юу ч өөрчлөхгүй
 *   npx tsx scripts/close-open-qrs.ts --apply   төлөгдөөгүйг нь цуцална
 *   … --combined                                зөвхөн нийтийн QR: түүнийг танихгүй өмнөх хувилбар руу буцахын өмнө
 *
 * Төлөгдсөн нь олдвол түүнийг хөндөхгүй, тоог хэлээд 1-ээр гарна: мөнгийг эхлээд хүн шийднэ. Захиалгын код, дүн хэвлэхгүй.
 */
import { prisma } from '../src/prisma.js';
import { cancelQpayInvoice, checkQpayInvoice, type QpayAccountKind } from '../src/integrations/qpay/client.js';

const apply = process.argv.includes('--apply'), combined = process.argv.includes('--combined');
const rows = await prisma.qpayInvoice.findMany({
  where: {
    cancelledAt: null,
    ...(combined && { purpose: 'COMBINED' }),
    payments: { none: { kind: 'PAYMENT' } },
    OR: [{ settlementPaymentId: null }, { settlementPayment: { status: { not: 'CONFIRMED' } } }],
  },
  select: { id: true, account: true, purpose: true },
  orderBy: { createdAt: 'asc' },
});
const count = { closed: 0, unpaid: 0, paid: 0, failed: 0 };
for (const { id, account, purpose } of rows) {
  const kind = account as QpayAccountKind;
  try {
    if ((await checkQpayInvoice(id, kind)).paid) { count.paid += 1; continue; }
    if (!apply) { count.unpaid += 1; continue; }
    await cancelQpayInvoice(id, { kind });
    // Цуцалж байх зуур төлсөн байж болно.
    if ((await checkQpayInvoice(id, kind)).paid) { count.paid += 1; continue; }
    await prisma.qpayInvoice.update({ where: { id }, data: { cancelledAt: new Date() } });
    count.closed += 1;
  } catch (error) {
    count.failed += 1;
    console.error(`${purpose} (${kind}): ${(error as Error).message.slice(0, 120)}`);
  }
}
console.info(`Нээлттэй QR ${rows.length}: ${apply ? `хаасан ${count.closed}` : `төлөгдөөгүй ${count.unpaid}`}, төлөгдсөн ${count.paid}, алдаа ${count.failed}.`);
if (count.paid > 0) console.error('Төлөгдсөн QR байна: админаас «QPay төлбөр шалгах» дарж бүртгээд дахин ажиллуулна. Цэвэрлэгээ хийхгүй.');
await prisma.$disconnect();
process.exit(count.paid > 0 || count.failed > 0 ? 1 : 0);
