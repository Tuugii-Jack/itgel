import type { AuditLog, Payment } from '@prisma/client';
import { moneyText } from '../../lib/money.js';
import { orderTitle } from '../../lib/orderWords.js';
import { prisma } from '../../prisma.js';
import type { EditChange } from './edit.js';

/**
 * Хүний бүх захиалгын түүх нэг дор, шинэ нь дээрээ: хэн, хэзээ, юу хийсэн. Мөнгө `Payment`-ээс, бусад нь AuditLog-оос. Дотоод код гарахгүй.
 * Зөвхөн ADMIN, OWNER үзнэ: дуудагч шалгана.
 */
type HistoryOrder = { id: string; createdAt: Date; items: { id: string; nameSnapshot: string; cancelledAt: Date | null }[] };
export type HistoryEvent = { id: string; at: string; by: string; orderId: string; order: string; title: string; detail: string | null };

const LIMIT = 200;
const METHOD: Record<string, string> = { BANK_TRANSFER: 'дансаар', QPAY: 'QPay', CASH: 'бэлэн', CARD: 'карт', LEASING: 'лизинг', OTHER: 'бусад' };
const STATUS: Record<string, string> = { NEW: 'Төлөөгүй', CONFIRMED: 'Захиалсан', IN_BATCH: 'Багцад орсон', IN_TRANSIT: 'Замд', ARRIVED: 'Ирсэн', HANDED_OVER: 'Олгосон', CANCELLED: 'Цуцлагдсан' };
const LOGGED = ['CREATE', 'STATUS_CHANGE', 'STATUS_REVERT', 'ORDER_EDIT', 'ORDER_SWAP', 'HANDOVER', 'HANDOVER_PARTIAL', 'FULFILMENT', 'ITEM_CANCELLED', 'PAY_METHOD', 'BATCH_OMIT', 'BATCH_REINSTATE', 'READY_TRANSFER', 'ARRIVAL_SMS', 'SOFT_DELETE'] as const;

type Line = NonNullable<EditChange['from']>;
const lineWords = (line: Line) => [line.name, ...Object.values(line.selections ?? {}), `${line.qty} ширхэг`].filter(Boolean).join(', ');
export const changeWords = ({ from, to }: EditChange) => (from ? `${lineWords(from)} → ${to.map(lineWords).join(' + ')}` : `Нэмсэн: ${to.map(lineWords).join(' + ')}`);

function payment(row: Payment): Pick<HistoryEvent, 'title' | 'detail'> {
  const what = row.correctsId ? 'Буруу бүртгэснийг залруулсан' : row.kind === 'PAYMENT' ? 'Төлбөр' : 'Буцаалт';
  return { title: `${what} ${moneyText(row.amount)}, ${METHOD[row.method] ?? 'бусад'}`, detail: [row.payeeKind === 'LEASING' && 'Лизингийн данс', row.reference && !row.reference.startsWith('late-refund:') && row.reference, row.note].filter(Boolean).join(', ') || null };
}

function logged(log: AuditLog, nameOf: (itemId: string) => string | undefined): Pick<HistoryEvent, 'title' | 'detail'> | null {
  const after = (log.after ?? {}) as Record<string, unknown>, before = (log.before ?? {}) as Record<string, unknown>, reason = typeof after.reason === 'string' ? after.reason : null;
  const lines = (Array.isArray(after.lines) ? after.lines : []) as { itemId?: string; qty?: number }[];
  const goods = (ids: { itemId?: string; qty?: number }[]) => ids.flatMap((line) => { const name = line.itemId && nameOf(line.itemId); return name ? [line.qty ? `${name}, ${line.qty} ширхэг` : name] : []; }).join('; ') || null;
  switch (log.action) {
    case 'CREATE': return { title: log.actor.startsWith('customer:') ? 'Сайтаас захиалсан' : 'Захиалга шивсэн', detail: typeof after.subtotal === 'number' ? moneyText(after.subtotal) : null };
    case 'STATUS_CHANGE': return { title: `${STATUS[String(after.status)] ?? 'Төлөв'} болсон`, detail: [after.unpaid === true && 'Дутуу төлбөртэй', reason].filter(Boolean).join('. ') || null };
    case 'STATUS_REVERT': return { title: `Төлөв буцаасан: ${STATUS[String(before.status)] ?? ''} → ${STATUS[String(after.status)] ?? ''}`, detail: reason };
    case 'ORDER_EDIT': case 'ORDER_SWAP': return { title: log.action === 'ORDER_SWAP' ? 'Бараа сольсон' : 'Захиалга зассан', detail: [...((after.changes ?? []) as EditChange[]).map(changeWords), reason].filter(Boolean).join('. ') || null };
    case 'HANDOVER': case 'HANDOVER_PARTIAL': return { title: 'Бараа олгосон', detail: goods(lines) };
    case 'FULFILMENT': return { title: after.fulfilment === 'DELIVERY' ? 'Хүргүүлэхээр сонгосон' : 'Очиж авахаар сонгосон', detail: goods(((after.itemIds ?? []) as string[]).map((itemId) => ({ itemId }))) };
    case 'ITEM_CANCELLED': return { title: 'Бараа цуцалсан', detail: [typeof before.item === 'string' && before.item, reason].filter(Boolean).join('. ') || null };
    case 'PAY_METHOD': return { title: after.isLeasing === true ? 'Лизинг болгосон' : 'Бүтнээр төлөхөөр болгосон', detail: null };
    case 'BATCH_OMIT': return { title: 'Багцаас хассан', detail: reason };
    case 'BATCH_REINSTATE': return { title: 'Багцад буцааж оруулсан', detail: reason };
    case 'READY_TRANSFER': return { title: 'Бэлэн бараанд шилжүүлсэн', detail: reason };
    case 'ARRIVAL_SMS': return { title: '«Бараа ирлээ» SMS илгээсэн', detail: null };
    case 'SOFT_DELETE': return { title: 'Устгасан', detail: null };
    default: return null;
  }
}

export async function orderHistory(orders: readonly HistoryOrder[]): Promise<HistoryEvent[]> {
  if (orders.length === 0) return [];
  const ids = orders.map((order) => order.id);
  const [logs, payments] = await Promise.all([
    prisma.auditLog.findMany({ where: { entity: 'Order', entityId: { in: ids }, action: { in: [...LOGGED] } }, orderBy: { createdAt: 'desc' }, take: LIMIT }),
    prisma.payment.findMany({ where: { orderId: { in: ids } }, orderBy: { createdAt: 'desc' }, take: LIMIT }),
  ]);
  const staff = [...new Set([...logs, ...payments].flatMap((row) => (row.actor.startsWith('admin:') ? [row.actor.slice(6)] : [])))];
  const names = new Map(staff.length > 0 ? (await prisma.adminUser.findMany({ where: { id: { in: staff } }, select: { id: true, name: true } })).map((row) => [row.id, row.name]) : []);
  const by = (actor: string) => (actor.startsWith('admin:') ? names.get(actor.slice(6)) ?? 'Ажилтан' : actor.startsWith('customer:') ? 'Хэрэглэгч' : 'Систем');
  const titles = new Map(orders.map((order) => [order.id, orderTitle(order)])), items = new Map(orders.flatMap((order) => order.items.map((item) => [item.id, item.nameSnapshot])));
  const event = (row: { id: string; createdAt: Date; actor: string }, orderId: string, text: Pick<HistoryEvent, 'title' | 'detail'>): HistoryEvent => ({ id: row.id, at: row.createdAt.toISOString(), by: by(row.actor), orderId, order: titles.get(orderId)!, ...text });
  return [
    ...logs.flatMap((log) => { const text = logged(log, (id) => items.get(id)); return text ? [event(log, log.entityId, text)] : []; }),
    ...payments.map((row) => event(row, row.orderId, payment(row))),
  ].sort((a, b) => b.at.localeCompare(a.at)).slice(0, LIMIT);
}
