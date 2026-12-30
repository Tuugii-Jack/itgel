import type { Prisma } from '@prisma/client';
import { serializeLeasing } from '../../lib/leasing.js';
import { profitOf } from '../../lib/money.js';
import {
  computeTotals,
  PAYMENT_STATE_LABEL,
  paymentState,
} from '../../services/money.js';
import { goodsParts, orderParts, partsText } from './state.js';
import { buildTimeline } from './timeline.js';
import {
  adminOrderItem,
  batchSummary,
  ADMIN_ITEMS,
  publicDelivery,
} from '../../services/serialize.js';

export type AdminOrderDetailRecord = Prisma.OrderGetPayload<{
  include: {
    customer: true;
    items: typeof ADMIN_ITEMS;
    batch: true;
    delivery: true;
  };
}>;

export function adminOrderDetail(order: AdminOrderDetailRecord, payGaps?: number[] | null) {
  // Цуцлагдсан мөр ашгийн тооцоонд ордоггүй.
  const activeItems = order.items.filter((i) => i.cancelledAt === null);
  const totals = computeTotals(order);
  const state = paymentState(totals);
  const parts = orderParts(order);

  return {
    id: order.id,
    code: order.code,
    status: order.status,
    statusLabel: partsText(parts),
    /** Барааны төлөв, ширхгээр. */
    states: parts,
    /** Бүтэн төлөгдөөгүй байхад ADMIN оруулсан. */
    placedByAdminAt: order.placedByAdminAt?.toISOString() ?? null,
    customer: {
      id: order.customer.id,
      name: order.customer.name?.trim() || null,
      phone: order.customer.phone,
      email: order.customer.email,
    },
    items: order.items.map((item) => {
      const own = goodsParts(order, item);
      return { ...adminOrderItem(item), states: own, stateLabel: partsText(own) };
    }),
    subtotal: order.subtotal,
    deliveryFee: totals.deliveryFee,
    storageFee: order.storageFee,
    cargoFee: order.cargoFee,
    cargoPayMethod: order.cargoPayMethod,
    paidAmount: order.paidAmount,
    refundedAmount: order.refundedAmount,
    dueAmount: order.dueAmount,
    total: totals.total,
    netPaid: totals.netPaid,
    paymentState: state,
    paymentStateLabel: PAYMENT_STATE_LABEL[state],
    payeeKind: order.payeeKind,
    writtenOffAmount: order.writtenOffAmount,
    debtClosedAt: order.debtClosedAt?.toISOString() ?? null,
    debtCloseReason: order.debtCloseReason,
    isResale: order.payeeKind === 'LEASING' && !order.isLeasing,
    ...serializeLeasing(order, payGaps),
    paymentClaimedAt: order.paymentClaimedAt?.toISOString() ?? null,
    qpayInvoiceId: order.qpayInvoiceId,
    qpayInvoiceAt: order.qpayInvoiceAt?.toISOString() ?? null,
    profit: profitOf(activeItems),
    fulfilment: order.fulfilment,
    note: order.note,
    batch: batchSummary(order.batch),
    delivery: publicDelivery(order.delivery),
    timeline: buildTimeline(order),
    createdAt: order.createdAt.toISOString(),
    updatedAt: order.updatedAt.toISOString(),
  };
}
