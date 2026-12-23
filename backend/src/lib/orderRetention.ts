import type { Prisma } from '@prisma/client';

export const DELETED_RETENTION_MS = 10 * 24 * 60 * 60 * 1000;

/**
 * Мөнгөний ул мөр: төлбөр, QPay нэхэмжлэл (хуучин бүртгэлгүйг оролцуулаад), анхааруулга.
 * Ийм захиалгыг хэзээ ч бүрмөсөн устгахгүй — QPay-ийн callback хэдэн хоногийн дараа ч ирж болно.
 */
export const MONEY_TRAIL_WHERE = {
  OR: [
    { payments: { some: {} } },
    { qpayInvoices: { some: {} } },
    { moneyExceptions: { some: {} } },
    { qpayInvoiceId: { not: null } },
    { qpayCargoInvoiceId: { not: null } },
  ],
} satisfies Prisma.OrderWhereInput;

export const moneyTrailCount = {
  _count: { select: { payments: true, qpayInvoices: true, moneyExceptions: true } },
} satisfies Prisma.OrderInclude;

export function hasMoneyTrail(order: {
  qpayInvoiceId: string | null;
  qpayCargoInvoiceId: string | null;
  _count: { payments: number; qpayInvoices: number; moneyExceptions: number };
}): boolean {
  const { payments, qpayInvoices, moneyExceptions } = order._count;
  return payments + qpayInvoices + moneyExceptions > 0 || Boolean(order.qpayInvoiceId ?? order.qpayCargoInvoiceId);
}
