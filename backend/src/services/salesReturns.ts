import { REAL_PAYMENT } from '../lib/realPayment.js';
import { SHOP_SALES_ORDER_WHERE } from '../lib/inventoryOwner.js';
import { loadHandoverSales } from '../lib/handoverEvents.js';
import { prisma } from '../prisma.js';

export type SalesReturn = { at: Date; orderId: string; itemId: string; amount: number };

/** Дүнг жингээр нь хуваана. Нийлбэр нь яг таарна: үлдэгдэл төгрөг хамгийн их бутархайтайд очно. */
function split(amount: number, weights: [string, number][]): [string, number][] {
  const total = weights.reduce((sum, [, weight]) => sum + weight, 0);
  const parts = weights.map(([id, weight]) => ({ id, value: Math.floor((amount * weight) / total), rest: (amount * weight) % total }));
  let left = amount - parts.reduce((sum, part) => sum + part.value, 0);
  for (const part of [...parts].sort((a, b) => b.rest - a.rest)) {
    if (left <= 0) break;
    part.value += 1;
    left -= 1;
  }
  return parts.filter((part) => part.value > 0).map((part) => [part.id, part.value]);
}

/**
 * Бараа олгосны ДАРАА буцаасан мөнгө, буцаасан өдрөөр. Олгохоос өмнөх цуцлалт, буцаалт борлуулалтад ороогүй тул
 * энд ч орохгүй. Илүү төлсөн, цуцалсан мөрийн мөнгийг буцаасан нь борлуулалтыг бууруулахгүй: зөвхөн төлөх ёстой
 * дүнгээс доош буусан хэсгийг тоолно. Буцаалт захиалгаар бүртгэгддэг тул олгосон бараануудад дүнгээр нь хуваана.
 */
export async function loadReturnsAfterHandover(input: { from: Date; to: Date }): Promise<SalesReturn[]> {
  const refunded = await prisma.payment.findMany({
    where: { kind: 'REFUND', ...REAL_PAYMENT, createdAt: { gte: input.from, lt: input.to }, order: SHOP_SALES_ORDER_WHERE },
    select: { orderId: true },
    distinct: ['orderId'],
  });
  if (refunded.length === 0) return [];
  const orderIds = refunded.map((row) => row.orderId);
  const [orders, { events }] = await Promise.all([
    prisma.order.findMany({
      where: { id: { in: orderIds } },
      select: {
        id: true, subtotal: true, leasingFee: true, storageFee: true, cargoFee: true,
        items: { select: { id: true, unitPrice: true } },
        payments: { where: REAL_PAYMENT, select: { kind: true, amount: true, createdAt: true }, orderBy: { createdAt: 'asc' } },
      },
    }),
    loadHandoverSales({ from: new Date(0), to: input.to, orderIds }),
  ]);

  const out: SalesReturn[] = [];
  for (const order of orders) {
    const priceOf = new Map(order.items.map((item) => [item.id, item.unitPrice]));
    const handovers = events.filter((event) => event.orderId === order.id);
    const total = order.subtotal + order.leasingFee + order.storageFee + order.cargoFee;
    let net = 0;
    let returned = 0;
    for (const payment of order.payments) {
      if (payment.kind !== 'REFUND') {
        net += payment.amount;
        continue;
      }
      const spare = Math.max(0, net - total);
      net -= payment.amount;
      if (payment.createdAt >= input.to) continue;
      const handed = new Map<string, number>();
      for (const event of handovers) {
        if (event.at > payment.createdAt) continue;
        handed.set(event.itemId, (handed.get(event.itemId) ?? 0) + event.qty * (priceOf.get(event.itemId) ?? 0));
      }
      const handedAmount = [...handed.values()].reduce((sum, amount) => sum + amount, 0);
      const amount = Math.min(payment.amount - spare, handedAmount - returned);
      if (amount <= 0) continue;
      returned += amount;
      if (payment.createdAt < input.from) continue;
      for (const [itemId, part] of split(amount, [...handed])) out.push({ at: payment.createdAt, orderId: order.id, itemId, amount: part });
    }
  }
  return out;
}
