import type { Prisma } from '@prisma/client';
import { FEE_ITEM, moneyForFees, storedParts } from '../../lib/arrivedParts.js';
import { toIso, ubDateString } from '../../lib/date.js';
import { smsPhoneOf } from '../../services/sms.js';
import { prisma } from '../../prisma.js';
import { getSettingsCached } from '../../services/settings.js';
import { currentFees } from '../../services/orderFees.js';
import { arrivalDispatches, byCustomer, decideNotice, NOTICE_ORDER, type NoticeOrder } from '../batches/arrivalNotice.js';
import { qtyWithCourier } from '../deliveries/withCourier.js';

/**
 * «Ачаа»-гийн SMS хэсэг: ачаагаар ирсэн бараагаа аваагүй бүх хүн, аль ачааных нь ч байсан нэг хүн нэг мөр. Бараагаа автал, жолоочид өгтөл жагсаалтад
 * үлдэнэ. Бэлэн бараа орохгүй: түүнд «бараа ирлээ» SMS явдаггүй.
 */
/** `none` — огт яваагүй, `new` — өмнө нь явсан ч шинэ бараа ирсэн, `sent` — хэлсэн, `waiting` — явсан эсэх нь тодорхойгүй. */
export type SmsState = 'none' | 'new' | 'sent' | 'waiting' | 'no_phone';
export type CargoPerson = {
  id: string; name: string | null; phone: string | null;
  /** Агуулахад байгаа бараа. `names` нь хайлтад, нэг барааг нэрээр нь хэлэхэд. */
  names: string[]; images: string[]; pieces: number;
  /** Хамгийн удаан хүлээж байгаа бараа нь ирсэн цаг. Хуучин бүртгэлд огноогүй байж болно. */
  since: string | null;
  /** Хамгийн сүүлд бараа нь ирсэн өдөр: мөр үүгээр бүлэглэгдэнэ. */
  day: string | null;
  sms: SmsState; smsAt: string | null; smsFailed: boolean;
  /** Үнэгүй хоног, эсвэл нэмэгдсэн хураамж. Хүргүүлэх бараанд хураамж байхгүй. */
  freeDaysLeft: number | null; storageDue: number; delivery: boolean;
};

const IMAGES = 3;
/** Ачаагаар ирсэн, олгоогүй ширхэгтэй. */
export const arrivedItem = (): Prisma.OrderItemWhereInput => ({ cancelledAt: null, handedOverAt: null, round: { closeAt: { not: null } }, arrivedQty: { gt: prisma.orderItem.fields.handedOverQty } });
export const arrivedOrderWhere = (customerIds?: string[]): Prisma.OrderWhereInput => ({ deletedAt: null, status: { notIn: ['CANCELLED', 'HANDED_OVER'] }, ...(customerIds && { customerId: { in: customerIds } }), items: { some: arrivedItem() } });

const ITEM = { ...FEE_ITEM, id: true, nameSnapshot: true, product: { select: { images: true } } } satisfies Prisma.OrderItemSelect;

/** Хүний SMS-ийн төлөв: илгээх үеийн дүрмээр (`decideNotice`). Нэг захиалга нь хэлэгдээгүй байвал хүн нь илгээх жагсаалтад. */
function smsOf(orders: NoticeOrder[], rows: Awaited<ReturnType<typeof arrivalDispatches>>, now: number): Pick<CargoPerson, 'sms' | 'smsAt' | 'smsFailed'> {
  const decided = orders.map((order) => decideNotice(order, rows, { now })), told = rows.find((row) => row.acceptedAt || ['queued', 'sent', 'delivered'].includes(row.status));
  const at = told ? told.acceptedAt ?? told.createdAt : orders.map((order) => order.arrivalNotifiedAt).filter((date): date is Date => date !== null).sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
  const state = !smsPhoneOf(orders[0]!.customer.phone ?? '') ? 'no_phone' : decided.some((one) => one.ok) ? (at ? 'new' : 'none') : decided.some((one) => !one.ok && one.kind === 'waiting') ? 'waiting' : 'sent';
  return { sms: state, smsAt: toIso(at), smsFailed: decided.some((one) => one.last?.status === 'failed') };
}

export async function cargoPeople(now = new Date()): Promise<CargoPerson[]> {
  const orders = await prisma.order.findMany({
    where: arrivedOrderWhere(), orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    include: { customer: NOTICE_ORDER.customer, items: { orderBy: { id: 'asc' }, select: ITEM } },
  });
  if (orders.length === 0) return [];
  const [settings, out, dispatches] = await Promise.all([getSettingsCached(), qtyWithCourier(prisma, { order: arrivedOrderWhere() }), arrivalDispatches(prisma, orders)]);
  const people = new Map<string, typeof orders>(), rows = byCustomer(orders, dispatches);
  for (const order of orders) people.set(order.customerId, [...(people.get(order.customerId) ?? []), order]);

  return [...people].flatMap(([id, own]): CargoPerson[] => {
    const names = new Set<string>(), images = new Set<string>(), dates: Date[] = [];
    let pieces = 0, storageDue = 0, delivery = true, freeDaysLeft: number | null = null;
    for (const order of own) {
      for (const item of order.items) {
        const parts = item.round.closeAt === null ? [] : storedParts(item), qty = parts.reduce((sum, part) => sum + part.qty, 0) - (out.get(item.id) ?? 0);
        if (qty <= 0) continue;
        pieces += qty;
        names.add(item.nameSnapshot.trim());
        if (item.product.images[0]) images.add(item.product.images[0]);
        if (item.fulfilment !== 'DELIVERY') delivery = false;
        for (const part of parts) { const at = part.arrivedAt ?? order.arrivedAt; if (at) dates.push(at); }
      }
      const { storage, storageFee } = currentFees(order, settings, now);
      if (storage.freeDaysLeft !== null) freeDaysLeft = Math.min(freeDaysLeft ?? Infinity, storage.freeDaysLeft);
      // Захиалгад орсон мөнгө барааны үнийн дараа эхлээд хураамжид тооцогдоно.
      storageDue += storageFee - Math.min(storageFee, Math.max(0, moneyForFees(order)));
    }
    if (pieces === 0) return [];
    const { customer } = own[0]!, times = dates.map((date) => date.getTime()), latest = times.length > 0 ? new Date(Math.max(...times)) : null;
    return [{
      id, name: customer.name, phone: customer.phone, names: [...names], images: [...images].slice(0, IMAGES), pieces,
      since: times.length > 0 ? new Date(Math.min(...times)).toISOString() : null, day: latest && ubDateString(latest),
      ...smsOf(own, rows.get(id) ?? [], now.getTime()), freeDaysLeft, storageDue, delivery,
    }];
  });
}

/** Сонгосон ирэлтүүдийн бараагаа аваагүй хүмүүс: «SMS рүү» дарахад чагтлагдана. */
export async function peopleOfArrivals(ids: string[]): Promise<string[]> {
  const fresh = ids.filter((id) => !id.startsWith('old:')).map((id) => id.split(':')), old = ids.filter((id) => id.startsWith('old:')).map((id) => id.split(':')[1] ?? '');
  const rows = await prisma.order.findMany({
    where: {
      ...arrivedOrderWhere(),
      items: { some: { AND: [arrivedItem(), { OR: [{ arrivals: { some: { arrival: { undoneAt: null, OR: fresh.map(([groupId, roundId]) => ({ groupId: groupId!, roundId: roundId ?? '' })) } } } }, { roundId: { in: old } }] }] } },
    },
    select: { customerId: true }, distinct: ['customerId'],
  });
  return rows.map((row) => row.customerId);
}
