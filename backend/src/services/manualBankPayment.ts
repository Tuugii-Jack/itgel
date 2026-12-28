import type { Payment, Prisma } from '@prisma/client';
import { badRequest, conflict } from '../lib/errors.js';
import { computeTotals, leasingAccountDue, shopDueAmount } from './money.js';

type MoneyOrder = Parameters<typeof shopDueAmount>[0];

export function manualBankRecipients(order: MoneyOrder) {
  const totalDue = Math.max(0, computeTotals({ ...order, storageFee: order.storageFee ?? 0, cargoFee: order.cargoFee ?? 0, leasingFee: order.leasingFee ?? 0, writtenOffAmount: order.writtenOffAmount ?? 0 }).dueAmount);
  if (order.isLeasing || order.payeeKind === 'LEASING') {
    return [
      { payeeKind: 'LEASING' as const, label: 'Лизинг — шимтгэл, барааны төлбөр', dueAmount: Math.min(totalDue, leasingAccountDue(order)) },
      ...(order.isLeasing ? [{ payeeKind: 'SHOP' as const, label: 'Итгэл — карго, агуулах', dueAmount: Math.min(totalDue, shopDueAmount(order)) }] : []),
    ];
  }
  return [{ payeeKind: 'SHOP' as const, label: 'Итгэл — бараа, карго, агуулах', dueAmount: totalDue }];
}

/** Банкны гүйлгээний дугаар. Хуулгаас хуулахад зай нь өөр ирж болно: нэг гүйлгээ хоёр бүртгэгдэхгүй. */
export function bankReference(raw: string): string {
  const reference = raw.trim().replace(/\s+/g, ' ').toUpperCase();
  if (!reference || reference.length > 120) throw badRequest('Банкны гүйлгээний давтагдашгүй дугаар оруулна уу.');
  return reference;
}

/** Global reference lock prevents one bank receipt being applied to two orders concurrently. Захиалгын түгжээнээс өмнө авна. */
export const lockBankReference = (tx: Prisma.TransactionClient, reference: string) =>
  tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`manual-bank:${reference}`}))`;

/** Энэ гүйлгээгээр өмнө бүртгэсэн төлбөр. Итгэлийн тооцоонд орсон бол зогсооно. Буруу бүртгэж залруулсан гүйлгээг зөв захиалгад нь дахин бүртгэж болно. */
export async function bankReceipt(tx: Prisma.TransactionClient, reference: string): Promise<Payment | null> {
  const settlementReceipt = await tx.itgelSettlementPayment.findFirst({ where: { OR: [
    { method: 'BANK_TRANSFER', bankRef: { equals: reference, mode: 'insensitive' }, status: { in: ['PENDING', 'CONFIRMED'] } },
    { method: 'QPAY', OR: [{ qpayInvoiceId: { equals: reference, mode: 'insensitive' } }, { senderInvoiceNo: { equals: reference, mode: 'insensitive' } }] },
  ] } });
  if (settlementReceipt) throw conflict('Энэ гүйлгээ Итгэлийн тооцоонд аль хэдийн бүртгэгдсэн.');
  return tx.payment.findFirst({ where: { kind: 'PAYMENT', correction: null, reference: { equals: reference, mode: 'insensitive' } } });
}
