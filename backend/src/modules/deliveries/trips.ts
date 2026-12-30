import type { Prisma } from '@prisma/client';
import { audit } from '../../lib/audit.js';
import { selectionImage } from '../../lib/combos.js';
import { AppError, conflict, notFound } from '../../lib/errors.js';
import { handedQtyOf } from '../../lib/itemQty.js';
import { areaOf } from '../../lib/locations.js';
import { itemSelections, selectionsOf } from '../../lib/options.js';
import { lockOrder } from '../../lib/orderLock.js';
import { moneyText } from '../../lib/money.js';
import { lockedTransaction } from '../../lib/retryDeadlock.js';
import { prisma } from '../../prisma.js';
import { shopDueAmount } from '../../services/money.js';
import { LINE_PRODUCT } from '../../services/serialize.js';
import { handOverItems } from '../orders/handover.js';
import { byDistrict, readAreas } from './couriers.js';
import { chosenAtOf, lastShopPayment, OPEN_DELIVERY, qtyWithCourier, stampChosen, toPrepare, WITH_COURIER } from './withCourier.js';

/**
 * Хүргэлтийн гурван шат: Бэлдэх → Жолоочид өгсөн → Хүргэсэн.
 *
 * Бэлдэх нь хаана ч бичигддэггүй: хүргэлт сонгосон, агуулахад байгаа ширхгээс бодогдоно. Тиймээс хүргэгдэх хүртлээ жагсаалтаас
 * алга болохгүй, жолоочид өгснөөс хойш сонгосон бараа өөрөө тусдаа гарна. Гарсан бараа `DeliveryTrip`-д ширхэгээрээ бичигдэнэ.
 *
 * Дэлгүүрт төлөх үлдэгдэлтэй хүргэлт жолоочид очихгүй. Хугацаа нь сонгосон, эсвэл бүрэн төлсөн цагийн хожуугаас эхэлнэ.
 */
export type Stage = 'prepare' | 'out' | 'done';

const ORDER = {
  select: {
    id: true, code: true, status: true, dueAmount: true, cargoFee: true, note: true, fulfilment: true, customerId: true,
    isLeasing: true, payeeKind: true, subtotal: true, leasingFee: true, storageFee: true, paidAmount: true, refundedAmount: true, writtenOffAmount: true, shopPaidAmount: true,
    customer: { select: { name: true, phone: true } },
    items: { where: { cancelledAt: null }, orderBy: { id: 'asc' }, include: { product: { select: { images: true, combos: true, ...LINE_PRODUCT.include } } } },
  },
} satisfies Prisma.OrderDefaultArgs;
type OrderRow = Prisma.OrderGetPayload<typeof ORDER>;
type Place = { district: string; khoroo: string | null; addressText: string | null };

const plain = (text: string | null) => (text ?? '').trim().toLocaleLowerCase('mn').replace(/[\s,.]+/g, ' ');
/** Нэг хүний нэг хаяг: жагсаалт, хэвлэлтэд зэрэгцэж гарна. */
const doorOf = (order: OrderRow, place: Place) => [order.customerId, areaOf(place.district), plain(place.khoroo), plain(place.addressText)].join('|');

function serialize(order: OrderRow, place: Place, pieces: { item: OrderRow['items'][number]; qty: number }[]) {
  return {
    door: doorOf(order, place), district: place.district, khoroo: place.khoroo, addressText: place.addressText,
    order: {
      id: order.id, code: order.code, status: order.status, dueAmount: order.dueAmount, shopDueAmount: shopDueAmount(order), cargoFee: order.cargoFee, note: order.note, customer: order.customer,
      items: pieces.map(({ item, qty }) => ({
        itemId: item.id, name: item.nameSnapshot, qty, selections: selectionsOf(item.selections), size: item.size, color: item.color,
        image: selectionImage(item.product, itemSelections(item)),
      })),
    },
  };
}

/** Хамгийн удсан нь дээрээ, нэг хаяг руу очихууд нь түүнтэйгээ зэрэгцэнэ. */
function oldestFirst<T extends { door: string; chosenAt: string }>(rows: T[]): T[] {
  const first = new Map<string, string>();
  for (const row of rows) if (!first.has(row.door) || row.chosenAt < first.get(row.door)!) first.set(row.door, row.chosenAt);
  return rows.sort((a, b) => first.get(a.door)!.localeCompare(first.get(b.door)!) || a.door.localeCompare(b.door) || a.chosenAt.localeCompare(b.chosenAt));
}

async function toPrepareRows() {
  const deliveries = await prisma.delivery.findMany({ where: OPEN_DELIVERY, include: { order: ORDER } });
  const orderIds = deliveries.map((row) => row.orderId);
  const [out, paid] = await Promise.all([qtyWithCourier(prisma, { orderId: { in: orderIds } }), lastShopPayment(prisma, orderIds)]);
  return deliveries.flatMap((delivery) => {
    const pieces = toPrepare(delivery.order, out);
    if (pieces.length === 0) return [];
    const chosenAt = new Date(Math.min(...pieces.map(({ item }) => chosenAtOf(item, delivery, paid.get(delivery.orderId)).getTime())));
    return [{ delivery, pieces, chosenAt }];
  });
}

const PAGE = 100;

export async function deliveryBoard(stage: Stage, page = 1) {
  const [waiting, outCount, doneCount] = await Promise.all([toPrepareRows(), prisma.deliveryTrip.count({ where: WITH_COURIER }), prisma.deliveryTrip.count({ where: { deliveredAt: { not: null } } })]);
  const counts = { prepare: waiting.length, out: outCount, done: doneCount };
  if (stage === 'prepare') {
    const rows = waiting.map(({ delivery, pieces, chosenAt }) => ({
      id: delivery.id, stage, chosenAt: chosenAt.toISOString(), givenAt: null, deliveredAt: null, batchId: null,
      courierId: delivery.courierId, courierName: delivery.courierName?.trim() || null,
      /** Дүүргийн хүргэгч солигдоход дагахгүй: гараар сонгосон, эсвэл өмнө нэрийг нь бичсэн. */
      courierManual: delivery.courierManual || (delivery.courierId === null && Boolean(delivery.courierName)),
      ...serialize(delivery.order, delivery, pieces),
    }));
    // Төлбөр хүлээж байгаа нь хамгийн доор: хэдэн цаг болсон ч бэлдэх ажил биш.
    const [ready, unpaid] = [rows.filter((row) => row.order.shopDueAmount === 0), rows.filter((row) => row.order.shopDueAmount > 0)];
    return { rows: [...oldestFirst(ready), ...oldestFirst(unpaid)], counts, pages: 1 };
  }
  const trips = await prisma.deliveryTrip.findMany({
    where: stage === 'out' ? WITH_COURIER : { deliveredAt: { not: null } }, include: { order: ORDER, items: true },
    ...(stage === 'done' && { orderBy: [{ deliveredAt: 'desc' }, { id: 'asc' }], skip: (page - 1) * PAGE, take: PAGE }),
  });
  const rows = trips.map((trip) => ({
    id: trip.id, stage, chosenAt: trip.chosenAt.toISOString(), givenAt: trip.givenAt.toISOString(), deliveredAt: trip.deliveredAt?.toISOString() ?? null, batchId: trip.batchId,
    courierId: trip.courierId, courierName: trip.courierName, courierManual: false,
    ...serialize(trip.order, trip, trip.items.flatMap(({ orderItemId, qty }) => { const item = trip.order.items.find((row) => row.id === orderItemId); return item ? [{ item, qty }] : []; })),
  }));
  return { rows: stage === 'out' ? oldestFirst(rows) : rows, counts, pages: stage === 'done' ? Math.max(1, Math.ceil(doneCount / PAGE)) : 1 };
}

/** Хаяг нь хэвлэсэн цаасан дээрх хаяг: хооронд нь солигдсон хүргэлт хуучин хаяг руу гарахгүй. */
export type GiveInput = { id: string; courierId: string | null; district: string; khoroo: string | null; addressText: string | null; items: { itemId: string; qty: number }[] };
type Failure = { id: string; code: string | null; name: string | null; message: string };

/** Нэг нь болохгүй бол бусад нь үргэлжилнэ: аль нь, яагаад гэдгийг буцаана. */
async function each<T extends { id: string }>(rows: T[], whoOf: (id: string) => Promise<Who>, run: (row: T) => Promise<void>): Promise<{ done: string[]; failed: Failure[] }> {
  const done: string[] = [], failed: Failure[] = [];
  for (const row of rows) {
    try {
      await run(row);
      done.push(row.id);
    } catch (error) {
      if (!(error instanceof AppError)) console.error('[deliveries] хүргэлт хадгалагдсангүй:', error);
      failed.push({ id: row.id, ...(await whoOf(row.id)), message: error instanceof AppError ? error.message : 'Хадгалж чадсангүй. Дахин оролдоно уу.' });
    }
  }
  return { done, failed };
}

/** Болоогүй хүргэлтийг хүний нэрээр хэлнэ: дотоод код админд харагдахгүй. */
type Who = { code: string | null; name: string | null };
const WHO = { order: { select: { code: true, customer: { select: { name: true, phone: true } } } } } as const;
const who = (row: { order: { code: string; customer: { name: string | null; phone: string | null } } } | null): Who => ({ code: row?.order.code ?? null, name: row ? row.order.customer.name?.trim() || row.order.customer.phone : null });
const byDelivery = async (id: string) => who(await prisma.delivery.findUnique({ where: { id }, select: WHO }));
const byTrip = async (id: string) => who(await prisma.deliveryTrip.findUnique({ where: { id }, select: WHO }));

/**
 * Хэвлэсэн жагсаалтыг жолоочид өгсөн. Зөвхөн хэвлэгдсэн ширхэг гарна: хооронд нь сонгосон бараа Бэлдэх дотор үлдэнэ.
 * `batchId` — нэг «Тийм»-ийн түлхүүр: давхар дарсан, тасраад дахин илгээсэн хүсэлт анхны өгсөн цагтай нь үлдээнэ.
 */
export async function giveToCourier(rows: GiveInput[], batchId: string, actor: string) {
  const first = await prisma.deliveryTrip.findFirst({ where: { batchId }, orderBy: { givenAt: 'asc' }, select: { givenAt: true } });
  const givenAt = first?.givenAt ?? new Date();
  return each(rows, byDelivery, (row) => giveOne(row, batchId, givenAt, actor));
}

/** Хэрэглэгч хүргэлтээ өөрөө очиж авахаар сольсон. */
export const GONE = 'Хэрэглэгч энэ барааг өөрөө очиж авахаар сольсон байна. Хуудсаа шинэчилнэ үү.';

async function giveOne(input: GiveInput, batchId: string, givenAt: Date, actor: string): Promise<void> {
  const seen = await prisma.delivery.findUnique({ where: { id: input.id }, select: { orderId: true } });
  if (!seen) throw notFound('Хүргэлт олдсонгүй.');
  await lockedTransaction(async (tx) => {
    await readAreas(tx);
    await lockOrder(tx, seen.orderId);
    if (await tx.deliveryTrip.findUnique({ where: { deliveryId_batchId: { deliveryId: input.id, batchId } }, select: { id: true } })) return;
    const delivery = await tx.delivery.findUnique({ where: { id: input.id }, include: { order: { include: { items: { where: { cancelledAt: null } } } } } });
    if (!delivery) throw conflict(GONE);
    if (delivery.order.deletedAt || delivery.order.status === 'CANCELLED') throw conflict('Захиалга цуцлагдсан байна.');
    const courierName = delivery.courierName?.trim();
    if (!courierName) throw conflict('Хүргэгч оноогоогүй байна.');
    if (delivery.courierId !== input.courierId) throw conflict(`Хүргэгч нь ${courierName} болж солигдсон байна. Дахин хэвлэж өгнө үү.`);
    if (delivery.district !== input.district || delivery.khoroo !== input.khoroo || delivery.addressText !== input.addressText) throw conflict('Хаяг нь солигдсон. Дахин хэвлэнэ үү.');
    const due = shopDueAmount(delivery.order);
    if (due > 0) throw conflict(`Төлбөр ${moneyText(due)} дутуу байна. Бүрэн төлсний дараа жолоочид өгнө.`);
    const paidAt = (await lastShopPayment(tx, [delivery.orderId])).get(delivery.orderId);
    const waiting = new Map(toPrepare(delivery.order, await qtyWithCourier(tx, { orderId: delivery.orderId })).map((row) => [row.item.id, row]));
    const items = input.items.map(({ itemId, qty }) => {
      const row = waiting.get(itemId);
      if (!row || row.qty < qty) throw conflict(row ? `"${row.item.nameSnapshot}": бэлдэх ${row.qty} ширхэг үлдсэн байна. Хуудсаа шинэчилнэ үү.` : 'Бараа нь аль хэдийн өгөгдсөн эсвэл өөрчлөгдсөн байна. Хуудсаа шинэчилнэ үү.');
      return { orderItemId: itemId, qty, chosenAt: chosenAtOf(row.item, delivery, paidAt) };
    });
    const trip = await tx.deliveryTrip.create({ data: {
      deliveryId: delivery.id, orderId: delivery.orderId, batchId, courierId: delivery.courierId, courierName,
      district: delivery.district, khoroo: delivery.khoroo, addressText: delivery.addressText, givenAt,
      chosenAt: new Date(Math.min(...items.map((item) => item.chosenAt.getTime()))), items: { create: items },
    } });
    await stampChosen(tx, delivery.orderId);
    // Дараа сонгох бараа дүүргийнхээ хүргэгчид очно. Энэ удаагийн гараар сонгосон хүн зөвхөн гарсан хүргэлтэд хамаарна.
    if (delivery.courierManual) await tx.delivery.update({ where: { id: delivery.id }, data: await byDistrict(tx, delivery.district) });
    await audit({ actor, action: 'GIVEN_TO_COURIER', entity: 'Delivery', entityId: delivery.id, after: { tripId: trip.id, courierName, items: items.map(({ orderItemId, qty }) => ({ itemId: orderItemId, qty })) } }, tx);
  });
}

/** «Хүргэсэн»: зөвхөн жолоочид өгсөн ширхэг олгогдоно. Төлбөр дутуу бол тэр нь үлдэнэ. */
export const markDelivered = (ids: string[], actor: string) => each(ids.map((id) => ({ id })), byTrip, async ({ id }) => {
  const trip = await prisma.deliveryTrip.findUnique({ where: { id }, include: { items: { include: { orderItem: true } } } });
  if (!trip) throw notFound('Хүргэлт олдсонгүй.');
  if (trip.deliveredAt) return;
  if (trip.returnedAt) throw conflict('Буцаж ирсэн гэж тэмдэглэсэн байна. Хуудсаа шинэчилнэ үү.');
  try {
    await handOverItems({
      lines: trip.items.map(({ orderItem, qty }) => ({ itemId: orderItem.id, qty, expectedHandedQty: handedQtyOf(orderItem) })),
      actor, note: `Хүргэлтээр авсан — ${trip.courierName}`, idempotencyKey: `trip-${id}`, collection: { qpayOnly: true }, trip: { id, courierId: trip.courierId, courierName: trip.courierName },
    });
  } catch (error) {
    // Давхар дарсан, өөр ажилтан түрүүлсэн: хүргэгдсэн бол алдаа биш.
    if ((await prisma.deliveryTrip.findUnique({ where: { id }, select: { deliveredAt: true } }))?.deliveredAt) return;
    throw error;
  }
});

/** «Буцаж ирсэн»: бараа Бэлдэх рүү анхны цагтайгаа буцна. */
export async function markReturned(id: string, actor: string): Promise<void> {
  const seen = await prisma.deliveryTrip.findUnique({ where: { id }, select: { orderId: true } });
  if (!seen) throw notFound('Хүргэлт олдсонгүй.');
  await lockedTransaction(async (tx) => {
    await lockOrder(tx, seen.orderId);
    const trip = await tx.deliveryTrip.findUniqueOrThrow({ where: { id }, include: { items: { include: { orderItem: true } } } });
    if (trip.returnedAt) return;
    if (trip.deliveredAt) throw conflict('Хүргэсэн гэж тэмдэглэсэн байна. Хуудсаа шинэчилнэ үү.');
    await tx.deliveryTrip.update({ where: { id }, data: { returnedAt: new Date() } });
    for (const { orderItem, chosenAt } of trip.items) {
      const kept = orderItem.deliveryChosenAt && orderItem.deliveryChosenAt < chosenAt ? orderItem.deliveryChosenAt : chosenAt;
      await tx.orderItem.update({ where: { id: orderItem.id }, data: { deliveryChosenAt: kept } });
    }
    await audit({ actor, action: 'RETURNED_BY_COURIER', entity: 'Delivery', entityId: trip.deliveryId, before: { courierName: trip.courierName, givenAt: trip.givenAt }, after: { tripId: id, items: trip.items.map((item) => ({ itemId: item.orderItemId, qty: item.qty })) } }, tx);
  });
}

export type CustomerTrip = {
  id: string; stage: 'chosen' | 'given' | 'received'; chosenAt: string; givenAt: string | null; deliveredAt: string | null;
  courierName: string | null; district: string; khoroo: string | null; addressText: string | null; items: { name: string; qty: number }[];
};

/** Хэрэглэгчийн захиалгын хуудас: хүргэлтийн явц. Огноо, цаг амлахгүй, зөвхөн болсон зүйл. */
export async function customerTrips(orderId: string): Promise<CustomerTrip[]> {
  const [delivery, trips] = await Promise.all([
    prisma.delivery.findUnique({ where: { orderId }, include: { order: { select: { fulfilment: true, status: true, items: { where: { cancelledAt: null }, orderBy: { id: 'asc' } } } } } }),
    prisma.deliveryTrip.findMany({ where: { orderId, returnedAt: null }, include: { items: { include: { orderItem: { select: { nameSnapshot: true } } } } }, orderBy: { givenAt: 'asc' } }),
  ]);
  if (!delivery || delivery.order.status === 'CANCELLED') return [];
  const rows = trips.map((trip): CustomerTrip => ({
    id: trip.id, stage: trip.deliveredAt ? 'received' : 'given', chosenAt: trip.chosenAt.toISOString(), givenAt: trip.givenAt.toISOString(), deliveredAt: trip.deliveredAt?.toISOString() ?? null,
    courierName: trip.courierName, district: trip.district, khoroo: trip.khoroo, addressText: trip.addressText, items: trip.items.map((item) => ({ name: item.orderItem.nameSnapshot, qty: item.qty })),
  }));
  const waiting = toPrepare(delivery.order, await qtyWithCourier(prisma, { orderId }));
  if (waiting.length > 0) {
    rows.push({
      id: delivery.id, stage: 'chosen', chosenAt: new Date(Math.min(...waiting.map(({ item }) => chosenAtOf(item, delivery).getTime()))).toISOString(), givenAt: null, deliveredAt: null,
      courierName: delivery.courierName, district: delivery.district, khoroo: delivery.khoroo, addressText: delivery.addressText, items: waiting.map(({ item, qty }) => ({ name: item.nameSnapshot, qty })),
    });
  }
  return rows;
}
