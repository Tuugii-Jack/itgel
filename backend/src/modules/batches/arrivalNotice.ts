import type { Order, Prisma, SmsDispatch } from '@prisma/client';
import { arrivalSmsEligibility, type ArrivalSmsItem } from '../../lib/arrivalSms.js';
import { smsPhoneOf, smsProviderOf, type SmsLifecycleStatus } from '../../services/sms.js';
import { canContinueSms, IN_FLIGHT_MS, sendClaimed } from '../../services/smsDispatch.js';
import { lockedTransaction } from '../../lib/retryDeadlock.js';
import { lockOrders } from '../../lib/orderLock.js';
import { prisma } from '../../prisma.js';

/**
 * «Бараа ирлээ» SMS нэг илгээлтэд нэг хүнд нэг явна. Мөр бүр аль захиалгын хэдэн ирсэн ширхгийг хэлснээ хадгална (`covers`): дараа нь
 * түүнээс олон ширхэг ирвэл тэр хүнд шинэ SMS явна, үгүй бол давхар явахгүй.
 */
type Db = Prisma.TransactionClient;
/** Яагаад алгассан: илгээх хэсэгт шалтгаан бүрээр хүнийг тоолно. `waiting` — өмнөх нь явсан эсэх тодорхойгүй. */
export type ArrivalSkipKind = 'no_phone' | 'already_sent' | 'waiting' | 'not_arrived' | 'handed_over' | 'closed';
const PURPOSE = 'arrival';

export const NOTICE_ORDER = {
  customer: { select: { id: true, name: true, phone: true } },
  items: { orderBy: { id: 'asc' }, select: { nameSnapshot: true, cancelledAt: true, arrivedAt: true, arrivedQty: true, qty: true, handedOverAt: true, handedOverQty: true } },
} satisfies Prisma.OrderInclude;
export type NoticeOrder = Prisma.OrderGetPayload<{ include: typeof NOTICE_ORDER }>;
type Row = Pick<SmsDispatch, 'id' | 'relatedType' | 'relatedId' | 'covers' | 'provider' | 'status' | 'error' | 'providerMessageId' | 'acceptedAt' | 'createdAt' | 'updatedAt'>;

/** Цуцалсан, сольсон мөрийн ирсэн ширхэг ч тоологдоно: солиход нийлбэр хэвээр тул «шинэ бараа» болохгүй. */
const arrivedPieces = (items: readonly Pick<ArrivalSmsItem, 'arrivedQty'>[]): number => items.reduce((sum, item) => sum + item.arrivedQty, 0);
const coversOf = (row: Pick<Row, 'covers'>): Record<string, number> => (row.covers ?? {}) as Record<string, number>;
const about = (row: Row, orderId: string): boolean => (row.relatedType === 'order' ? row.relatedId === orderId : orderId in coversOf(row));

/** Эдгээр захиалгын «бараа ирлээ» SMS, шинээс нь. Захиалга бүрээр явдаг байсан үеийн мөр ч орно. */
export async function arrivalDispatches(db: Db, orders: readonly { id: string; customerId: string }[]): Promise<Row[]> {
  if (orders.length === 0) return [];
  return db.smsDispatch.findMany({
    where: {
      purpose: PURPOSE,
      OR: [
        { relatedType: 'customer', relatedId: { in: [...new Set(orders.map((order) => order.customerId))] } },
        { relatedType: 'order', relatedId: { in: orders.map((order) => order.id) } },
      ],
    },
    orderBy: { createdAt: 'desc' },
    select: { id: true, relatedType: true, relatedId: true, covers: true, provider: true, status: true, error: true, providerMessageId: true, acceptedAt: true, createdAt: true, updatedAt: true },
  });
}

/** Хүн бүрийн мөрүүд: олон зуун хүний жагсаалтад захиалга бүр бүх мөрийг дахин гүйхгүй. */
export function byCustomer(orders: readonly { id: string; customerId: string }[], rows: Row[]): Map<string, Row[]> {
  const owner = new Map(orders.map((order) => [order.id, order.customerId])), out = new Map<string, Row[]>();
  for (const row of rows) {
    const id = row.relatedType === 'order' ? owner.get(row.relatedId!) : row.relatedId;
    if (id) out.set(id, [...(out.get(id) ?? []), row]);
  }
  return out;
}

/** Энэ захиалгын сүүлийн SMS. */
export const lastArrivalSms = (rows: readonly Row[], orderId: string): Row | undefined => rows.find((row) => about(row, orderId));

const wasAccepted = (row: Row): boolean => Boolean(row.acceptedAt) || ['queued', 'sent', 'delivered'].includes(row.status);
const inFlight = (row: Row, now: number): boolean => row.status === 'pending' && !row.acceptedAt && now - row.updatedAt.getTime() <= IN_FLIGHT_MS;

export type NoticeDecision = { ok: true; last?: Row } | { ok: false; kind: ArrivalSkipKind; reason: string; last?: Row };

/** Энэ захиалгыг хүнд нь хэлэх үү. `resend` — өмнө хэлснийг үл тооно. */
export function decideNotice(order: Pick<Order, 'id' | 'deletedAt' | 'status' | 'arrivalNotifiedAt'> & { items: ArrivalSmsItem[] }, rows: readonly Row[], { resend = false, now = Date.now() } = {}): NoticeDecision {
  const own = rows.filter((row) => about(row, order.id)), last = own[0];
  const eligible = arrivalSmsEligibility(order);
  if (!eligible.ok) return { ok: false, kind: eligible.kind, reason: eligible.reason.replace(/\.$/, ''), last };
  if (last && !wasAccepted(last) && last.status !== 'failed') {
    // Огт явж үзээгүй, эсвэл ижил түлхүүрээр асууж болох нь л дахин жагсаалтад орно. Захиалга бүрээр явсан хуучин мөрийн бие өөр: давтахгүй.
    if (last.status === 'unsent' || (last.relatedType === 'customer' && canContinueSms(last, now))) return { ok: true, last };
    if (!resend || inFlight(last, now)) return { ok: false, kind: 'waiting', reason: 'Хүргэлт хүлээгдэж байна', last };
  }
  if (resend) return { ok: true, last };
  const accepted = own.filter(wasAccepted);
  // Захиалга бүрээр явдаг байсан үеийн мөрөнд тоо нь байхгүй: бүгдийг нь хэлсэн гэж үзнэ.
  const told = accepted.length === 0 ? (order.arrivalNotifiedAt ? Infinity : 0) : Math.max(...accepted.map((row) => coversOf(row)[order.id] ?? Infinity));
  return arrivedPieces(order.items) > told ? { ok: true, last } : { ok: false, kind: 'already_sent', reason: 'Аль хэдийн илгээсэн', last };
}

export type NoticeResult = {
  ok: boolean;
  skipped?: boolean;
  error?: string;
  status?: SmsLifecycleStatus;
  code?: string;
  /** Энэ баталгаажуулалтаар мөнгө хасагдсан SMS. Өмнөх илгээлтийнх бол `false`. */
  charged?: boolean;
};

/** Ижил хүнд дөнгөж сая явсан: хоёр ажилтан зэрэг «Дахин илгээх» дарсан. */
const JUST_SENT_MS = 60_000;

/**
 * Нэг хүнд нэг SMS. Хэлэх захиалгуудыг түгжээний дотор шинээр тогтооно: зэрэг илгээсэн хоёр ажилтны нэг нь л илгээнэ, яг тэр үед бүртгэгдсэн
 * бараа дараагийн SMS-д үлдэнэ. Хүлээн авбал бүх захиалга нь мэдэгдсэн болно, унавал аль нь ч болохгүй.
 */
export async function sendArrivalNotice(input: {
  customerId: string;
  /** Энэ багц дахь тэр хүний бүх захиалга. */
  orderIds: string[];
  /** Ажилтны баталсан мөр: энэ нь хэлэгдсэн байвал дахин илгээхгүй. */
  confirmedOrderId: string;
  text: string;
  confirmKey: string;
  resend?: boolean;
}): Promise<NoticeResult> {
  const provider = smsProviderOf('shop', PURPOSE);
  const idempotencyKey = `confirm:${PURPOSE}:${input.confirmKey}:${input.customerId}`;
  const claim = await lockedTransaction(async (tx) => {
    await lockOrders(tx, input.orderIds);
    const now = Date.now();
    const orders = await tx.order.findMany({ where: { id: { in: input.orderIds }, customerId: input.customerId }, include: NOTICE_ORDER, orderBy: { createdAt: 'asc' } });
    const phone = smsPhoneOf(orders[0]?.customer.phone ?? '');
    if (!phone) return { stop: { ok: false, error: 'Утасны дугаар алга.' } };
    const rows = await arrivalDispatches(tx, orders);

    // Ижил баталгаажуулалтын давталт: хариу нь тасарсан, товч хоёр дарагдсан.
    const repeated = await tx.smsDispatch.findUnique({ where: { idempotencyKey } });
    if (repeated && repeated.status !== 'failed' && wasAccepted(repeated)) return { stop: { ok: true, status: repeated.status as SmsLifecycleStatus, charged: true } };

    const decided = orders.map((order) => ({ order, decision: decideNotice(order, rows, { resend: input.resend, now }) }));
    const due = decided.filter(({ decision }) => decision.ok);
    if (!due.some(({ order }) => order.id === input.confirmedOrderId)) {
      const own = decided.find(({ order }) => order.id === input.confirmedOrderId)?.decision;
      return { stop: own && !own.ok && own.kind !== 'already_sent' && own.kind !== 'waiting' ? { ok: false, error: `${own.reason}.` } : { ok: true, skipped: true } };
    }
    if (input.resend && rows.some((row) => row.id !== repeated?.id && row.status !== 'failed' && now - row.createdAt.getTime() < JUST_SENT_MS && due.some(({ order }) => about(row, order.id)))) {
      return { stop: { ok: false, error: 'Энэ хүнд дөнгөж сая SMS явсан. Дахин илгээх бол нэг минут хүлээнэ үү.' } };
    }

    const covers = Object.fromEntries(due.map(({ order }) => [order.id, arrivedPieces(order.items)]));
    // Хариугүй үлдсэн SMS-ийг ижил түлхүүрээр үргэлжлүүлнэ: аль хэдийн явсан байсан ч давхар очихгүй. Дугаар солигдсон бол бие өөр болно.
    const openId = provider.replaySafe ? due.map(({ decision }) => decision.last).find((row) => row?.relatedType === 'customer' && canContinueSms(row, now))?.id : undefined;
    const open = openId ? await tx.smsDispatch.findUniqueOrThrow({ where: { id: openId } }) : null;
    if (open && open.phone === phone) {
      // Огт явж үзээгүй бол одоогийн бараагаар нь. Явсан байж болох бол тэр үед хэлсэн нь хэвээр: шинээр ирсэн нь дараагийн SMS-д үлдэнэ.
      const kept = open.status === 'unsent' ? covers : coversOf(open);
      return { row: await tx.smsDispatch.update({ where: { id: open.id }, data: { status: 'pending', covers: kept } }), covers: kept };
    }
    if (repeated) return { row: await tx.smsDispatch.update({ where: { id: repeated.id }, data: { status: 'pending', phone, covers, attempt: { increment: 1 } } }), covers };
    const row = await tx.smsDispatch.create({
      data: { channel: 'shop', purpose: PURPOSE, provider: provider.name, phone, status: 'pending', relatedType: 'customer', relatedId: input.customerId, covers, idempotencyKey },
    });
    return { row, covers };
  });
  if (claim.stop) return claim.stop;

  const told = Object.keys(claim.covers);
  const { send } = await sendClaimed(claim.row, { text: input.text, template: { type: 'order.ready', data: { orderId: claim.row.phone } } }, provider, async (tx) => {
    await lockOrders(tx, told);
    // Илгээж байх хооронд ирэлтийг нь буцаасан захиалга мэдэгдсэн болохгүй.
    await tx.order.updateMany({ where: { id: { in: told }, items: { some: { arrivedQty: { gt: 0 } } } }, data: { arrivalNotifiedAt: new Date() } });
  });
  if (send.accepted) return { ok: true, status: send.status, charged: true };
  console.warn(`[sms] бараа ирсэн мэдэгдэл илгээгдсэнгүй: ${send.code ?? send.status}`);
  return { ok: false, error: send.error ?? 'SMS илгээгдсэнгүй.', status: send.status, code: send.code };
}

/** Самбарт, багцын хуудсанд: захиалгын сүүлийн SMS-ийн төлөв. */
export async function arrivalStatusByOrder(orders: readonly { id: string; customerId: string }[]): Promise<Map<string, { status: string; error: string | null }>> {
  const rows = await arrivalDispatches(prisma, orders);
  return new Map(orders.flatMap((order) => {
    const last = lastArrivalSms(rows, order.id);
    return last ? [[order.id, { status: last.status, error: last.error }] as const] : [];
  }));
}
