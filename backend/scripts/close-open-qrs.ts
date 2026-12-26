/**
 * Туршилтын өгөгдлийг цэвэрлэхийн ӨМНӨ: QPay дээр төлөгдөх боломжтой хэвээр байгаа QR бүрийг хаана.
 * Захиалга нь устсан QR-ыг хэн нэгэн төлбөл мөнгө эзэнгүй болно.
 *
 *   npx tsx scripts/close-open-qrs.ts           тоолж, QPay-ээс төлөгдсөн эсэхийг асууна. Юу ч өөрчлөхгүй
 *   npx tsx scripts/close-open-qrs.ts --apply   төлөгдөөгүйг нь цуцална
 *
 * Төлөгдсөн нь олдвол түүнийг хөндөхгүй, тоог хэлээд 1-ээр гарна: мөнгийг эхлээд хүн шийднэ. Захиалгын код, дүн хэвлэхгүй.
 */
import { prisma } from '../src/prisma.js';
import { cancelQpayInvoice, checkQpayInvoice, type QpayAccountKind } from '../src/integrations/qpay/client.js';

const apply = process.argv.includes('--apply');
const rows = await prisma.qpayInvoice.findMany({
  where: {
    cancelledAt: null,
    payments: { none: { kind: 'PAYMENT' } },
    OR: [{ settlementPaymentId: null }, { settlementPayment: { status: { not: 'CONFIRMED' } } }],
  },
  select: { id: true, account: true, purpose: true, orderId: true },
  orderBy: { createdAt: 'asc' },
});
const count = { closed: 0, unpaid: 0, recorded: 0, paid: 0, failed: 0 };

/**
 * Хуучин төлбөр QR-тайгаа холбоогүй, зөвхөн QPay-ийн дугаараар бүртгэгдсэн байж болно. Дугаар, дүн нь таарвал бүртгэлтэй:
 * `--apply` үед `applyQpayPayment`-ийн адил холбоно, шинэ төлбөр үүсгэхгүй.
 */
async function recordedBefore(orderId: string | null, id: string, paid: { paidAmount: number; paymentIds: string[] }): Promise<boolean> {
  if (!orderId || paid.paidAmount <= 0) return false;
  const where = { orderId, kind: 'PAYMENT' as const, method: 'QPAY' as const, qpayInvoiceId: null, reference: { in: [...paid.paymentIds, `qpay:${id}`] } };
  const { _sum } = await prisma.payment.aggregate({ where, _sum: { amount: true } });
  if ((_sum.amount ?? 0) < paid.paidAmount) return false;
  if (apply) await prisma.payment.updateMany({ where, data: { qpayInvoiceId: id } });
  return true;
}

for (const { id, account, purpose, orderId } of rows) {
  const kind = account as QpayAccountKind;
  try {
    const found = await checkQpayInvoice(id, kind);
    if (found.paid) {
      if (await recordedBefore(orderId, id, found)) count.recorded += 1;
      else count.paid += 1;
      continue;
    }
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
console.info(`Нээлттэй QR ${rows.length}: ${apply ? `хаасан ${count.closed}` : `төлөгдөөгүй ${count.unpaid}`}, төлөгдсөн, бүртгэлтэй ${count.recorded}, төлөгдсөн ч БҮРТГЭЛГҮЙ ${count.paid}, алдаа ${count.failed}.`);
if (count.paid > 0) console.error('Төлөгдсөн ч бүртгэлгүй QR байна: админаас «QPay төлбөр шалгах» дарж бүртгээд дахин ажиллуулна. Цэвэрлэгээ хийхгүй.');
await prisma.$disconnect();
process.exit(count.paid > 0 || count.failed > 0 ? 1 : 0);
