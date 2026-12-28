import type { Prisma } from '@prisma/client';
import { conflict } from '../lib/errors.js';
import { prisma } from '../prisma.js';
import { lockOrder, lockOrders } from '../lib/orderLock.js';
import { lockedTransaction } from '../lib/retryDeadlock.js';

const LABEL: Record<string, string> = {
  LATE_AFTER_CANCEL: 'Цуцлагдсан захиалгад орсон төлбөр',
  QPAY_UNRECORDED: 'QPay-д төлөгдсөн, захиалгад бүртгэгдээгүй',
  QPAY_OVERPAID: 'Илүү төлсөн QPay төлбөр',
  QPAY_SHORT: 'Нийтийн QR дутуу төлөгдсөн',
  STOCK_SHORTFALL: 'Төлбөр орсон, үлдэгдэл хүрэлцээгүй',
  SETTLEMENT_OVERPAY: 'Итгэлийн тооцоо: илүү төлөлт',
  SETTLEMENT_MISMATCH: 'Итгэлийн тооцоо: дүн зөрсөн',
  SETTLEMENT_OWNER_MISSING: 'Итгэлийн тооцоо: хариуцагч сонгоогүй',
  SETTLEMENT_UNMATCHED: 'Итгэлийн тооцоо: эзэн нь олдоогүй төлбөр',
};

export function alertLabel(kind: string): string {
  return LABEL[kind] ?? 'Шалгах төлбөр';
}

/**
 * Цуцлагдсан, устгасан захиалгад мөнгө орлоо. Үлдэгдэл, төлөвт хүрэхгүй — хүн шийднэ.
 * Захиалгын түгжээн дотор дуудна. Нэг нэхэмжлэлд нэг нээлттэй анхааруулга.
 */
export async function recordLatePaymentAlert(
  tx: Prisma.TransactionClient,
  input: { orderId: string; deleted: boolean; amount: number; qpayInvoiceId?: string; reference?: string | null; actor: string },
): Promise<void> {
  const open = input.qpayInvoiceId
    ? await tx.moneyException.findFirst({
        where: { kind: 'LATE_AFTER_CANCEL', status: 'OPEN', orderId: input.orderId, qpayInvoiceId: input.qpayInvoiceId },
        select: { id: true },
      })
    : null;
  if (open) {
    await tx.moneyException.update({ where: { id: open.id }, data: { amount: { increment: input.amount } } });
    return;
  }
  await tx.moneyException.create({
    data: {
      kind: 'LATE_AFTER_CANCEL',
      orderId: input.orderId,
      qpayInvoiceId: input.qpayInvoiceId ?? null,
      reference: input.reference ?? null,
      amount: input.amount,
      note: input.deleted
        ? 'Захиалга цуцлагдаж, устгасан жагсаалтад орсны дараа мөнгө орсон.'
        : 'Захиалга цуцлагдсаны дараа мөнгө орсон.',
      actor: input.actor,
    },
  });
}

/** Нэг нэхэмжлэлийн анхааруулгыг үүсгэх, хаах хоёр зэрэг явахгүй. Захиалгын түгжээний ДАРАА авна. */
const lockInvoiceAlert = (tx: Prisma.TransactionClient, invoiceId: string) =>
  tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`qpay-unrecorded:${invoiceId}`}))`;

/**
 * QPay «төлөгдсөн» гэсэн ч захиалгад бүртгэж чадсангүй. QPay олон удаа мэдэгддэг тул нэг мөнгө нэг л анхааруулгатай:
 * ажилтан хаасны дараа ч шинээр гарахгүй. `amount` нь нэхэмжлэлээр орсон нийт дүн.
 */
export async function flagUnrecordedQpay(input: {
  orderId: string | null; invoiceId: string; amount: number; reference?: string | null; reason: string; actor: string;
  /** Нийтийн QR: захиалга бүрийн хэсгээр тусдаа анхааруулга үүснэ. */
  shares?: readonly { orderId: string; amount: number }[];
}): Promise<void> {
  await lockedTransaction(async (tx) => {
    if (input.orderId) await lockOrder(tx, input.orderId);
    if (input.shares) await lockOrders(tx, input.shares.map((share) => share.orderId));
    await lockInvoiceAlert(tx, input.invoiceId);
    const [recorded, flagged, open] = await Promise.all([
      tx.payment.aggregate({ where: { kind: 'PAYMENT', qpayInvoiceId: input.invoiceId }, _sum: { amount: true } }),
      tx.moneyException.aggregate({ where: { kind: 'QPAY_UNRECORDED', qpayInvoiceId: input.invoiceId }, _sum: { amount: true } }),
      tx.moneyException.findFirst({ where: { kind: 'QPAY_UNRECORDED', qpayInvoiceId: input.invoiceId, status: 'OPEN' }, select: { id: true } }),
    ]);
    const left = input.amount - (recorded._sum.amount ?? 0) - (flagged._sum.amount ?? 0);
    if (left <= 0) return;
    if (input.shares && input.shares.length > 0) return flagShares(tx, { ...input, shares: input.shares }, left);
    if (open) {
      await tx.moneyException.update({ where: { id: open.id }, data: { amount: { increment: left } } });
      return;
    }
    await tx.moneyException.create({
      data: {
        kind: 'QPAY_UNRECORDED', orderId: input.orderId, qpayInvoiceId: input.invoiceId, reference: input.reference ?? null,
        amount: left, note: input.reason, actor: input.actor,
      },
    });
  });
}

/** `left` төгрөгийг захиалгуудад хуваарийнх нь дагуу. Илүү гарвал эхний захиалга дээр: нийлбэр нь банкны дүнтэй тэнцүү. */
async function flagShares(tx: Prisma.TransactionClient, input: Parameters<typeof flagUnrecordedQpay>[0] & { shares: readonly { orderId: string; amount: number }[] }, left: number): Promise<void> {
  const flagged = await tx.moneyException.groupBy({ by: ['orderId'], where: { kind: 'QPAY_UNRECORDED', qpayInvoiceId: input.invoiceId }, _sum: { amount: true } });
  const before = new Map(flagged.map((row) => [row.orderId, row._sum.amount ?? 0]));
  let rest = left;
  const rows = input.shares.flatMap((share) => {
    const take = Math.min(rest, Math.max(0, share.amount - (before.get(share.orderId) ?? 0)));
    rest -= take;
    return take > 0 ? [{ orderId: share.orderId, amount: take }] : [];
  });
  if (rest > 0) { if (rows[0]) rows[0].amount += rest; else rows.push({ orderId: input.shares[0]!.orderId, amount: rest }); }
  await tx.moneyException.createMany({
    data: rows.map((row) => ({
      kind: 'QPAY_UNRECORDED', ...row, qpayInvoiceId: input.invoiceId, reference: input.reference ?? null, actor: input.actor,
      note: `${input.reason} ${input.shares.length} захиалгын нийтийн QR, нийт ${input.amount.toLocaleString('en-US')}₮.`,
    })),
  });
}

/** Нийтийн QR-аар орсон мөнгө энэ захиалгын хэсэгт хүрээгүй. Орсон нь бүртгэгдсэн, үлдсэнийг хүн шийднэ. */
export async function recordShortQpay(tx: Prisma.TransactionClient, input: { orderId: string; invoiceId: string; amount: number; short: number; reference?: string | null; actor: string }): Promise<void> {
  await tx.moneyException.create({
    data: {
      kind: 'QPAY_SHORT', orderId: input.orderId, qpayInvoiceId: input.invoiceId, reference: input.reference ?? null, amount: input.amount, actor: input.actor,
      note: `Нийтийн QR дутуу төлөгдсөн: энэ захиалгад ${input.amount.toLocaleString('en-US')}₮ орж, ${input.short.toLocaleString('en-US')}₮ дутсан.`,
    },
  });
}

/** Мөнгө нь эцэстээ бүртгэгдсэн: хүн шийдэх зүйл үлдээгүй. Бүртгэсэн transaction дотор дуудна. */
export async function resolveUnrecordedQpay(tx: Prisma.TransactionClient, invoiceId: string, actor: string): Promise<void> {
  await lockInvoiceAlert(tx, invoiceId);
  await tx.moneyException.updateMany({
    where: { kind: 'QPAY_UNRECORDED', qpayInvoiceId: invoiceId, status: 'OPEN' },
    data: { status: 'RESOLVED', resolvedAt: new Date(), resolvedBy: actor },
  });
}

/** Нэхэмжлэл бүрийн илүү төлсөн хэсэг. Захиалгын түгжээн дотор, төлбөр бүрд нэг удаа дуудна. */
export async function recordOverpaidQpay(
  tx: Prisma.TransactionClient,
  input: { orderId: string; invoiceId: string; amount: number; reference?: string | null; actor: string },
): Promise<void> {
  const open = await tx.moneyException.findFirst({
    where: { kind: 'QPAY_OVERPAID', status: 'OPEN', orderId: input.orderId, qpayInvoiceId: input.invoiceId },
    select: { id: true },
  });
  if (open) {
    await tx.moneyException.update({ where: { id: open.id }, data: { amount: { increment: input.amount } } });
    return;
  }
  await tx.moneyException.create({
    data: {
      kind: 'QPAY_OVERPAID', orderId: input.orderId, qpayInvoiceId: input.invoiceId, reference: input.reference ?? null,
      amount: input.amount, note: 'Захиалгын төлөх дүнгээс илүү орсон. Хоёр QR төлөгдсөн байж болно.', actor: input.actor,
    },
  });
}

/**
 * Захиалгын хуудаснаас бүртгэсэн буцаалт аль төлбөрийнх болохыг мэддэггүй. Хоцорсон мөнгө шийдэгдээгүй
 * байхад бичвэл дараа нь «Шалгах төлбөр»-өөс дахин бичигдэнэ. Тиймээс эхлээд тэндээс нь шийднэ.
 * QPay-ийн буцаалтад хамаарахгүй: тэр нь нэхэмжлэлээрээ шалгагддаг (`assertInvoiceNotRefunded`).
 */
export async function assertNoOpenLatePayment(
  client: Pick<Prisma.TransactionClient, 'moneyException'>,
  orderId: string,
  role?: string,
): Promise<void> {
  const open = await client.moneyException.count({ where: { orderId, kind: 'LATE_AFTER_CANCEL', status: 'OPEN' } });
  if (open === 0) return;
  throw conflict(
    'Энэ захиалгад хоцорч орсон төлбөр шийдэгдээгүй байна. Эхлээд «Шалгах төлбөр» хуудсаар шийднэ үү.' +
      (role === 'LEASING' ? ' Тэр хуудсыг үндсэн админ эсвэл эзэмшигч нээнэ.' : ''),
    { code: 'LATE_PAYMENT_OPEN' },
  );
}
