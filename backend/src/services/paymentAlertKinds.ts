import type { Prisma } from '@prisma/client';
import { conflict } from '../lib/errors.js';

const LABEL: Record<string, string> = {
  LATE_AFTER_CANCEL: 'Цуцлагдсан захиалгад орсон төлбөр',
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
