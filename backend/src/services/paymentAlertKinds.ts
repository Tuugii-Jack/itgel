import type { Prisma } from '@prisma/client';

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
