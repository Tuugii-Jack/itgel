import type { Prisma } from '@prisma/client';
import { prisma } from '../prisma.js';
import { afterCommit } from '../lib/afterCommit.js';
import { lockedTransaction } from '../lib/retryDeadlock.js';
import { conflict, notFound } from '../lib/errors.js';
import { leasingFeeOf, leasingFeeSnapshot, leasingView } from '../lib/leasing.js';
import { getSettingsCached, leasingTiersOf } from './settings.js';
import { lockOrder } from '../lib/orderLock.js';
import { moneyText } from '../lib/money.js';

/**
 * Захиалгын мөнгөн дүнгийн цорын ганц эх сурвалж.
 *
 * Дүрэм: `Payment` дэвтэр ба идэвхтэй `OrderItem` мөрүүд нь ҮНЭН.
 * `Order` дээрх subtotal/paidAmount/refundedAmount/dueAmount багана нь
 * зөвхөн хайлт, эрэмбэлэлтэд зориулсан КЭШ бөгөөд энэ функцээр л
 * шинэчлэгдэнэ. Мөр цуцлах, төлбөр бүртгэх, карго нэмэх — юу ч
 * өөрчлөгдсөн бол энэ функцийг дуудна.
 *
 * Хүргэлтийн төлбөрийг дэлгүүр авдаггүй (хүргэлтийн компани өөрөө авна)
 * тул `deliveryFee` нийт дүнд ордоггүй.
 */

type Tx = Pick<Prisma.TransactionClient, 'order' | 'orderItem' | 'payment'>;

export interface OrderTotals {
  subtotal: number;
  deliveryFee: number;
  storageFee: number;
  cargoFee: number;
  /** Лизингийн шимтгэл (10%). Энгийн захиалгад 0. */
  leasingFee: number;
  /** Нийт төлөх ёстой дүн. */
  total: number;
  paidAmount: number;
  refundedAmount: number;
  /** Цэвэр орлого: төлсөн − буцаасан. */
  netPaid: number;
  /** SHOP дансанд орсон цэвэр мөнгө; лизингийн шимтгэлд ашиглахгүй. */
  shopPaidAmount?: number;
  /** Үлдсэн өрийн хаалт — Payment мөр биш. */
  writtenOffAmount: number;
  /** total − netPaid − writtenOffAmount. Сөрөг бол илүү төлсөн байна. */
  dueAmount: number;
}

/** Захиалгын дүнг дэвтэр ба мөрүүдээс дахин бодож, кэшийг шинэчилнэ. */
export async function recalcOrderTotals(tx: Tx, orderId: string): Promise<OrderTotals> {
  if (tx === prisma) {
    return lockedTransaction(async (lockedTx) => {
      await lockOrder(lockedTx, orderId);
      return recalcOrderTotals(lockedTx, orderId);
    });
  }
  const order = await tx.order.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      storageFee: true,
      cargoFee: true,
      isLeasing: true,
      leasingFee: true,
      subtotal: true,
      writtenOffAmount: true,
      dueAmount: true,
    },
  });
  if (!order) throw notFound('Захиалга олдсонгүй.');

  const [items, payments] = await Promise.all([
    tx.orderItem.findMany({
      where: { orderId, cancelledAt: null },
      select: { qty: true, unitPrice: true },
    }),
    tx.payment.groupBy({
      // Залруулга бүр тусдаа бүлэг болно: буцаалт биш, орсон дүнгээс хасагдана.
      by: ['kind', 'payeeKind', 'correctsId'],
      where: { orderId },
      _sum: { amount: true },
    }),
  ]);

  const subtotal = items.reduce((sum, i) => sum + i.unitPrice * i.qty, 0);
  const paidAmount = payments
    .filter((p) => p.kind === 'PAYMENT' || p.correctsId)
    .reduce((sum, p) => sum + (p.correctsId ? -1 : 1) * (p._sum.amount ?? 0), 0);
  const refundedAmount = payments
    .filter((p) => p.kind === 'REFUND' && !p.correctsId)
    .reduce((sum, p) => sum + (p._sum.amount ?? 0), 0);
  const shopPaidAmount = Math.max(
    0,
    payments
      .filter((p) => p.kind === 'PAYMENT' && p.payeeKind === 'SHOP')
      .reduce((sum, p) => sum + (p._sum.amount ?? 0), 0) -
      payments
        .filter((p) => p.kind === 'REFUND' && p.payeeKind === 'SHOP')
        .reduce((sum, p) => sum + (p._sum.amount ?? 0), 0),
  );
  let leasingFee = 0;
  if (order.isLeasing) {
    if (order.subtotal > 0 && order.leasingFee > 0) {
      leasingFee = leasingFeeSnapshot({
        isLeasing: true,
        previousSubtotal: order.subtotal,
        previousFee: order.leasingFee,
        nextSubtotal: subtotal,
        fallbackFee: 0,
      });
    } else {
      leasingFee = leasingFeeOf(subtotal, leasingTiersOf(await getSettingsCached()));
    }
  }

  const totals = computeTotals({
    subtotal,
    storageFee: order.storageFee,
    cargoFee: order.cargoFee,
    leasingFee,
    paidAmount,
    refundedAmount,
    shopPaidAmount,
    writtenOffAmount: order.writtenOffAmount,
  });

  await tx.order.update({
    where: { id: orderId },
    data: {
      subtotal: totals.subtotal,
      leasingFee: totals.leasingFee,
      paidAmount: totals.paidAmount,
      shopPaidAmount,
      refundedAmount: totals.refundedAmount,
      dueAmount: totals.dueAmount,
    },
  });
  // Төлөх дүн нь өөрчлөгдсөн: хуучин дүнгээр гарсан нийтийн QR төлөгдөхөд захиалга бүрийн мөнгө зөрнө.
  if (totals.dueAmount !== order.dueAmount) afterCommit(tx, closeStaleQr, orderId);

  return totals;
}

const closeStaleQr = async (orderIds: string[]) => (await import('../integrations/qpay/combined.js')).closeStaleCombined({ orderIds });

/**
 * Нийтийн QR-т орох хэсэг: дэлгүүрийн дансанд төлөх бүтэн үлдэгдэл. Лизингийн захиалгаас зөвхөн карго, хураамж (барааны үнэ нь лизингийн данс).
 * Лизингийн эзний бэлэн бараа өөр данс тул `null`.
 */
export function shopShareOf(order: ShopDueInput & { status: string; dueAmount: number; deletedAt?: Date | null; debtClosedAt?: Date | null }): { amount: number; purpose: 'ORDER' | 'CARGO' } | null {
  if (order.payeeKind === 'LEASING' && !order.isLeasing) return null;
  const purpose = order.isLeasing ? 'CARGO' as const : 'ORDER' as const;
  if (order.status === 'CANCELLED' || order.deletedAt || order.debtClosedAt) return { amount: 0, purpose };
  return { amount: Math.max(0, order.isLeasing ? shopDueAmount(order) : order.dueAmount), purpose };
}

/** Цэвэр тооцоо — өгөгдлийн сангаас хамааралгүй тул тестлэхэд хялбар. */
export function computeTotals(input: {
  subtotal: number;
  /** Хүргэлтийн компани авна — нийт дүнд тооцохгүй. */
  deliveryFee?: number;
  storageFee?: number;
  cargoFee?: number;
  leasingFee?: number;
  paidAmount: number;
  refundedAmount: number;
  shopPaidAmount?: number | null;
  writtenOffAmount?: number;
}): OrderTotals {
  const storageFee = input.storageFee ?? 0;
  const cargoFee = input.cargoFee ?? 0;
  const leasingFee = input.leasingFee ?? 0;
  const writtenOffAmount = Math.max(0, input.writtenOffAmount ?? 0);
  const total = input.subtotal + leasingFee + storageFee + cargoFee;
  const netPaid = input.paidAmount - input.refundedAmount;
  return {
    subtotal: input.subtotal,
    deliveryFee: 0,
    storageFee,
    cargoFee,
    leasingFee,
    total,
    paidAmount: input.paidAmount,
    refundedAmount: input.refundedAmount,
    netPaid,
    shopPaidAmount: Math.max(0, input.shopPaidAmount ?? 0),
    writtenOffAmount,
    dueAmount: total - netPaid - writtenOffAmount,
  };
}

export type PaymentState = 'UNPAID' | 'PARTIAL' | 'PAID' | 'OVERPAID' | 'REFUNDED' | 'WRITTEN_OFF';

/**
 * Төлбөрийн байдал — хадгалагдахгүй, дүнгээс гарна.
 * Мөнгө орсон эсэхээр л шийднэ: 1₮ ч орсон бол «хэсэгчилсэн».
 */
export function paymentState(totals: OrderTotals): PaymentState {
  if (totals.netPaid <= 0) return totals.refundedAmount > 0 ? 'REFUNDED' : 'UNPAID';
  if (totals.dueAmount < 0) return 'OVERPAID';
  if (totals.writtenOffAmount > 0 && totals.dueAmount === 0 && totals.netPaid < totals.total) {
    return 'WRITTEN_OFF';
  }
  if (totals.dueAmount === 0) return 'PAID';
  return 'PARTIAL';
}

/**
 * Барааны үнэ бүрэн төлөгдсөн эсэх. Лизингт мөнгө эхлээд шимтгэлд орно. Карго, хураамж хамаарахгүй.
 * Ажилтан баталгаажуултал захиалга NEW хэвээр байдаг: хэрэглэгчид «төлөгдсөн»-ийг үүгээр хэлнэ.
 */
export function goodsPaid(order: { subtotal: number; leasingFee?: number | null; paidAmount?: number | null; refundedAmount?: number | null }): boolean {
  const paid = (order.paidAmount ?? 0) - (order.refundedAmount ?? 0);
  return paid > 0 && paid >= order.subtotal + (order.leasingFee ?? 0);
}

/** Баталгаажуулах босго: энгийн захиалгад барааны 100%, лизингт шимтгэл (10%). */
export function confirmThreshold(totals: {
  subtotal: number;
  leasingFee?: number;
}): number {
  return (totals.leasingFee ?? 0) > 0 ? totals.leasingFee! : totals.subtotal;
}

/** Захиалга баталгаажих болзол: бараа бүрэн төлөгдсөн байх (карго/агуулах хамаарахгүй). */
export function fullyPaid(totals: OrderTotals): boolean {
  return isProductPaid(totals);
}

/** Барааны үнэ төлөгдсөн эсэх — карго/агуулахын үлдэгдэл энд хамаарахгүй. */
export function isProductPaid(order: {
  subtotal: number;
  paidAmount: number;
  refundedAmount: number;
  leasingFee?: number | null;
  shopPaidAmount?: number | null;
}): boolean {
  const net = order.paidAmount - order.refundedAmount;
  if ((order.leasingFee ?? 0) > 0) {
    return net - Math.max(0, order.shopPaidAmount ?? 0) >= order.leasingFee!;
  }
  return net >= order.subtotal;
}

/**
 * Каргоноос үлдсэн төлбөр. Бараа, агуулахын дараа үлдсэн цэвэр орлогоос бодно.
 * Хүргэлтээр авахад энэ дүн > 0 бол карго төлүүлэх ёстой.
 */
export function unpaidCargoFee(input: {
  subtotal: number;
  storageFee?: number;
  cargoFee?: number;
  leasingFee?: number;
  paidAmount: number;
  refundedAmount: number;
  shopPaidAmount?: number | null;
}): number {
  const cargoFee = Math.max(0, input.cargoFee ?? 0);
  if (cargoFee <= 0) return 0;
  return Math.min(cargoFee, shopDueAmount(input));
}

type ShopDueInput = {
  isLeasing?: boolean | null;
  payeeKind?: string | null;
  subtotal: number;
  leasingFee?: number | null;
  storageFee?: number | null;
  cargoFee?: number | null;
  paidAmount: number;
  refundedAmount: number;
  writtenOffAmount?: number | null;
  shopPaidAmount?: number | null;
};

/**
 * Дэлгүүрийн кассанд авах дүн.
 * Лизингт бараа + 10% нь өөр данс тул энд зөвхөн карго/агуулах үлдэнэ.
 * Энгийн захиалгад нийт үлдэгдэлтэй ижил (сөрөгийг 0 болгоно).
 */
export function shopDueAmount(input: ShopDueInput): number {
  if (input.payeeKind === 'LEASING' && !Boolean(input.isLeasing)) return 0;
  const storageFee = Math.max(0, input.storageFee ?? 0);
  const cargoFee = Math.max(0, input.cargoFee ?? 0);
  const leasingFee = Math.max(0, input.leasingFee ?? 0);
  const netPaid = input.paidAmount - input.refundedAmount;
  const leasing = Boolean(input.isLeasing) || leasingFee > 0;
  if (!leasing) {
    return Math.max(0, input.subtotal + storageFee + cargoFee - netPaid - (input.writtenOffAmount ?? 0));
  }
  const shopPaid = Math.max(0, input.shopPaidAmount ?? 0);
  const leftoverToShop = Math.max(0, netPaid - shopPaid - leasingFee - input.subtotal);
  return Math.max(0, storageFee + cargoFee - shopPaid - leftoverToShop);
}

/**
 * Төлөх ёстойгоос илүү орсон дүн. Лизингийн захиалгад дэлгүүрийн данс (карго, хураамж) тусдаа: үндсэн төлбөр
 * үлдсэн ч карго хоёр төлөгдсөн бол илүү. Хаасан өрийг дараа нь төлсөн нь илүү төлөлт биш.
 */
export function overpaidAmount(input: ShopDueInput, payeeKind: 'SHOP' | 'LEASING' | null): number {
  const total = Math.max(0, -computeTotals({
    subtotal: input.subtotal,
    storageFee: input.storageFee ?? 0,
    cargoFee: input.cargoFee ?? 0,
    leasingFee: input.leasingFee ?? 0,
    paidAmount: input.paidAmount,
    refundedAmount: input.refundedAmount,
  }).dueAmount);
  if (!input.isLeasing || payeeKind !== 'SHOP') return total;
  return Math.max(total, (input.shopPaidAmount ?? 0) - Math.max(0, input.storageFee ?? 0) - Math.max(0, input.cargoFee ?? 0));
}

/** Лизингийн дансны үлдэгдэл (шимтгэл + үндсэн). Дэлгүүрийн кассанд оруулахгүй. */
export function leasingAccountDue(input: ShopDueInput): number {
  if (input.payeeKind === 'LEASING' && !Boolean(input.isLeasing) && !(input.leasingFee ?? 0)) {
    return Math.max(0, computeTotals({
      subtotal: input.subtotal,
      storageFee: input.storageFee ?? 0,
      cargoFee: input.cargoFee ?? 0,
      leasingFee: 0,
      paidAmount: input.paidAmount,
      refundedAmount: input.refundedAmount,
      writtenOffAmount: input.writtenOffAmount ?? 0,
    }).dueAmount);
  }
  if (!Boolean(input.isLeasing) && !(input.leasingFee ?? 0)) return 0;
  const view = leasingView(input);
  return view.feeDue + view.principalDue;
}

export const PAYMENT_STATE_LABEL: Record<PaymentState, string> = {
  UNPAID: 'Төлөгдөөгүй',
  PARTIAL: 'Хэсэгчилсэн',
  PAID: 'Бүрэн төлсөн',
  OVERPAID: 'Илүү төлсөн',
  REFUNDED: 'Буцаасан',
  WRITTEN_OFF: 'Өр хаасан',
};

/** Буцаалт нь цэвэр орлогоос хэтрэхгүй байх. */
export function assertRefundable(totals: OrderTotals, amount: number): void {
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw conflict('Буцаах дүн 0-ээс их бүхэл төгрөг байх ёстой.');
  }
  if (amount > totals.netPaid) {
    throw conflict(
      `Буцаах дүн цэвэр орлогоос хэтэрсэн. Боломжит дээд хэмжээ: ${moneyText(totals.netPaid)}.`,
      { maxRefundable: totals.netPaid },
    );
  }
}

/**
 * Нэг QPay нэхэмжлэлээр орсон ба буцаасан мөнгө. Захиалгад өөр төлбөр байвал захиалгын нийт дүн
 * энэ мөнгийг буцаасан эсэхийг хэлж чадахгүй тул нэхэмжлэлээр нь тусад нь тооцно.
 */
export async function qpayInvoiceMoney(
  client: Pick<Prisma.TransactionClient, 'payment'>,
  orderId: string,
  qpayInvoiceId: string,
): Promise<{ paid: number; refunded: number; left: number }> {
  const rows = await client.payment.groupBy({
    by: ['kind'], where: { orderId, qpayInvoiceId }, _sum: { amount: true },
  });
  const sum = (kind: string) => rows.find((row) => row.kind === kind)?._sum.amount ?? 0;
  const paid = sum('PAYMENT');
  const refunded = sum('REFUND');
  return { paid, refunded, left: paid - refunded };
}

/** Захиалгын одоогийн дүнг уншина. */
export async function loadOrderTotals(orderId: string): Promise<OrderTotals> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      subtotal: true,
      storageFee: true,
      cargoFee: true,
      leasingFee: true,
      paidAmount: true,
      refundedAmount: true,
      shopPaidAmount: true,
      writtenOffAmount: true,
    },
  });
  if (!order) throw notFound('Захиалга олдсонгүй.');
  return computeTotals(order);
}
