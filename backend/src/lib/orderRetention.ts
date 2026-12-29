import type { Prisma } from '@prisma/client';

export const DELETED_RETENTION_MS = 10 * 24 * 60 * 60 * 1000;

/**
 * Мөнгөний ул мөр: төлбөр, QPay нэхэмжлэл (хуучин бүртгэлгүйг оролцуулаад), анхааруулга, Итгэлийн
 * тооцоо, бэлэн бараанд шилжүүлсэн бүртгэл.
 * Ийм захиалгыг хэзээ ч бүрмөсөн устгахгүй — QPay-ийн callback хэдэн хоногийн дараа ч ирж болно.
 */
export const MONEY_TRAIL_WHERE = {
  OR: [
    { payments: { some: {} } },
    { qpayInvoices: { some: {} } },
    { qpayShares: { some: {} } },
    { moneyExceptions: { some: {} } },
    { itgelSettlements: { some: {} } },
    { readyTransfers: { some: {} } },
    { qpayInvoiceId: { not: null } },
    { qpayCargoInvoiceId: { not: null } },
  ],
} satisfies Prisma.OrderWhereInput;

export const moneyTrailCount = {
  _count: {
    select: { payments: true, qpayInvoices: true, qpayShares: true, moneyExceptions: true, itgelSettlements: true, readyTransfers: true },
  },
} satisfies Prisma.OrderInclude;

export function hasMoneyTrail(order: {
  qpayInvoiceId: string | null;
  qpayCargoInvoiceId: string | null;
  _count: Record<keyof (typeof moneyTrailCount)['_count']['select'], number>;
}): boolean {
  return Object.values(order._count).some((count) => count > 0) || Boolean(order.qpayInvoiceId ?? order.qpayCargoInvoiceId);
}
