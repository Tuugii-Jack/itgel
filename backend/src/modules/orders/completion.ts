import { REAL_PAYMENT } from '../../lib/realPayment.js';
import type { Fulfilment, Prisma } from '@prisma/client';
import { handedQtyOf, pickableQtyOf, waitingQtyOf, type QtyItem } from '../../lib/itemQty.js';
import { prisma } from '../../prisma.js';
import { leasingAccountDue } from '../../services/money.js';

/**
 * Захиалга дууссан эсэх. Хаана ч бичигддэггүй, гараар тэмдэглэдэггүй: бүх ширхэг хэрэглэгчийн гарт очсон БА бүх төлбөр
 * (лизинг орно) бүрэн бол дууссан. Буцаалт, засвараар дахин дутуу болбол өөрөө Идэвхтэй рүү орно.
 */
export const ORDER_STAGES = ['active', 'done', 'cancelled'] as const;
export type OrderStage = (typeof ORDER_STAGES)[number];

/** `handedQtyOf`-той ижил: хуучин бүрэн олголт зөвхөн огноотой байж болно. */
const notHanded = () => ({
  cancelledAt: null,
  OR: [{ handedOverQty: { gt: 0, lt: prisma.orderItem.fields.qty } }, { handedOverQty: { lte: 0 }, handedOverAt: null }],
}) satisfies Prisma.OrderItemWhereInput;
const done = () => ({ status: { not: 'CANCELLED' }, dueAmount: { lte: 0 }, items: { some: { cancelledAt: null }, none: notHanded() } }) satisfies Prisma.OrderWhereInput;

/** Жагсаалтын гурван хэсэг. Захиалга бүр яг нэгд нь орно. */
export const stageWhere = (stage?: OrderStage): Prisma.OrderWhereInput[] =>
  stage === 'cancelled' ? [{ status: 'CANCELLED' }] : stage === 'done' ? [done()] : stage === 'active' ? [{ status: { not: 'CANCELLED' } }, { NOT: done() }] : [];

/** Сүүлийн төлбөрийн цаг: олгосны дараа төлж дуусгасан бол дууссан цаг нь тэр. */
export const LAST_PAYMENT = { where: { kind: 'PAYMENT', ...REAL_PAYMENT }, orderBy: { createdAt: 'desc' }, take: 1, select: { createdAt: true } } satisfies Prisma.Order$paymentsArgs;

type Item = QtyItem & { fulfilment: Fulfilment | null; nameSnapshot?: string; handedOverAt: Date | null };
type Row = Parameters<typeof leasingAccountDue>[0] & {
  status: string; dueAmount: number; handedOverAt: Date | null; debtClosedAt: Date | null;
  items: Item[]; delivery: { courierName: string | null } | null; payments: { createdAt: Date }[];
};

export type Missing =
  | { kind: 'WAITING' | 'TO_HAND' | 'TO_DELIVER'; name: string; qty: number }
  | { kind: 'SHOP_DUE' | 'LEASING_DUE'; amount: number };

/** Дуусахад дутуу зүйлс: бараа мөр бүрээр, төлбөр данс бүрээр. */
export function missingOf(order: Row): Missing[] {
  const missing: Missing[] = [];
  for (const item of order.items) {
    const waiting = waitingQtyOf(item), here = pickableQtyOf(item), name = item.nameSnapshot ?? '';
    if (waiting > 0) missing.push({ kind: 'WAITING', name, qty: waiting });
    if (here > 0) missing.push({ kind: item.fulfilment === 'DELIVERY' ? 'TO_DELIVER' : 'TO_HAND', name, qty: here });
  }
  const due = Math.max(0, order.dueAmount), leasing = Math.min(due, leasingAccountDue(order));
  if (due - leasing > 0) missing.push({ kind: 'SHOP_DUE', amount: due - leasing });
  if (leasing > 0) missing.push({ kind: 'LEASING_DUE', amount: leasing });
  return missing;
}

/** Цуцлагдсан захиалгад `null`. */
export function completionOf(order: Row) {
  const items = order.items.filter((item) => !item.cancelledAt);
  if (order.status === 'CANCELLED') return null;
  const handed = items.length > 0 && items.every((item) => handedQtyOf(item) >= item.qty), done = handed && order.dueAmount <= 0;
  const got = items.filter((item) => handedQtyOf(item) > 0), delivered = got.some((item) => item.fulfilment === 'DELIVERY'), picked = got.some((item) => item.fulfilment !== 'DELIVERY');
  const times = [order.handedOverAt, order.debtClosedAt, order.payments[0]?.createdAt, ...items.map((item) => item.handedOverAt)].flatMap((at) => (at ? [at.getTime()] : []));
  return {
    done,
    /** Бараа бүгд очсон. Дуусаагүй бол төлбөр нь дутуу. */
    handed,
    completedAt: done && times.length > 0 ? new Date(Math.max(...times)).toISOString() : null,
    /** Яаж авсан. */
    by: delivered && picked ? ('BOTH' as const) : delivered ? ('DELIVERY' as const) : picked ? ('PICKUP' as const) : null,
    courierName: delivered ? (order.delivery?.courierName?.trim() || null) : null,
  };
}
