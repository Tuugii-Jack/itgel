import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { audit } from '../../lib/audit.js';
import { startOfUbDay } from '../../lib/date.js';
import { AppError, badRequest, conflict, notFound } from '../../lib/errors.js';
import { itemNeedsFulfilment, orderCanChooseFulfilment, syncOrderFulfilment } from '../../lib/itemFulfilment.js';
import { leasingHoldsGoods } from '../../lib/leasing.js';
import { areaOf, normalizeDeliveryPlace } from '../../lib/locations.js';
import { itemSelections } from '../../lib/options.js';
import { goodsLabel } from '../../lib/orderWords.js';
import { lockOrders } from '../../lib/orderLock.js';
import { lockedTransaction } from '../../lib/retryDeadlock.js';
import { prisma } from '../../prisma.js';
import { lineCargoFee, syncOrderCargoFee } from '../../services/cargoFee.js';
import { recalcOrderTotals, unpaidCargoFee } from '../../services/money.js';
import { publicDelivery } from '../../services/serialize.js';
import { districtNames, getSettings } from '../../services/settings.js';
import { syncOrderStorageFee } from '../../services/storageFee.js';
import { byDistrict, readAreas } from '../deliveries/couriers.js';

export const howToGetBody = z
  .object({
    type: z.enum(['PICKUP', 'DELIVERY']),
    payMethod: z.enum(['QPAY']).optional(),
    district: z.string().trim().max(60).optional(),
    khoroo: z.string().trim().max(60).optional(),
    address: z.string().trim().max(300).optional(),
    itemIds: z.array(z.string().min(1)).min(1).max(100),
  })
  .superRefine((v, ctx) => {
    if (v.type !== 'DELIVERY') return;
    if (!v.district) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['district'], message: 'Дүүрэг эсвэл аймаг заавал.' });
    }
    if (!v.khoroo) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['khoroo'], message: 'Хороо эсвэл сум заавал.' });
    }
    if (!v.address || v.address.length < 5) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['address'],
        message: 'Хүргэлтийн хаяг дор хаяж 5 тэмдэгт байна.',
      });
    }
  });
export type HowToGet = z.infer<typeof howToGetBody>;

const ORDER = { delivery: true, items: { orderBy: { id: 'asc' }, include: { round: { include: { cargoFees: true } } } } } satisfies Prisma.OrderInclude;
type OrderRow = Prisma.OrderGetPayload<{ include: typeof ORDER }>;
type Place = { district: string; khoroo: string | null; addressText: string | null };

/** Нэг захиалга нэг хүргэлтийн мөртэй. */
async function openDelivery(tx: Prisma.TransactionClient, order: OrderRow, place: Place): Promise<void> {
  const current = order.delivery;
  if (!current) {
    await tx.delivery.create({ data: { orderId: order.id, scheduledDay: startOfUbDay(new Date()), ...place, fee: 0, ...(await byDistrict(tx, place.district)) } });
    return;
  }
  // Дүүрэг нь солигдсон, эсвэл хүргэсний дараа дахин нээгдсэн бол шинээр оноогдоно. Үгүй бол гараар сонгосон нь хэвээр.
  const reopened = current.status === 'DELIVERED';
  await tx.delivery.update({
    where: { id: current.id },
    data: {
      ...place,
      ...(reopened || areaOf(current.district) !== areaOf(place.district) ? await byDistrict(tx, place.district) : {}),
      ...(reopened ? { scheduledDay: startOfUbDay(new Date()) } : {}),
    },
  });
}

/** Яг ижил хүсэлт дахин ирсэн: давхар даралт, хариу нь тасарсны дараах давталт. */
const alreadyChosen = (order: OrderRow, itemIds: ReadonlySet<string>, type: HowToGet['type'], place: Place | null): boolean =>
  order.items.filter((item) => itemIds.has(item.id)).every((item) => !item.cancelledAt && item.fulfilment === type) &&
  (!place || (order.delivery?.district === place.district && order.delivery.khoroo === place.khoroo && order.delivery.addressText === place.addressText));

/**
 * Ирсэн барааг яаж авахаа сонгоно: нэг эсвэл хэд хэдэн захиалгын барааг хамт, нэг хаягаар. Бүгд нэг transaction-д: аль нэг нь
 * болохгүй бол аль нь ч хадгалагдахгүй. Шалгуур бүр түгжээний дотор: хоёр төхөөрөмж зэрэг сонгоход нэг нь л болно.
 * `code` — зөвхөн энэ захиалгын барааг.
 */
export async function chooseFulfilment(customerId: string, body: HowToGet, code?: string) {
  const { type } = body, itemIds = new Set(body.itemIds);
  if (code && !(await prisma.order.findFirst({ where: { code, deletedAt: null, customerId }, select: { id: true } }))) throw notFound('Захиалга олдсонгүй.');
  const found = await prisma.orderItem.findMany({ where: { id: { in: [...itemIds] }, order: { customerId, deletedAt: null, ...(code && { code }) } }, select: { orderId: true } });
  if (found.length !== itemIds.size) throw code ? badRequest('Сонгосон бараа энэ захиалгад байхгүй.') : notFound('Сонгосон бараа олдсонгүй. Хуудсаа шинэчлээд дахин сонгоно уу.');
  const orderIds = [...new Set(found.map((row) => row.orderId))];

  const settings = await getSettings();
  const district = type === 'DELIVERY' ? normalizeDeliveryPlace(body.district!, districtNames(settings)) : null;
  if (type === 'DELIVERY' && !district) throw badRequest('Дүүрэг эсвэл аймаг буруу байна.');
  const place = district ? { district, khoroo: body.khoroo ?? null, addressText: body.address ?? null } : null;

  const saved = await lockedTransaction(async (tx) => {
    // Хамгийн түрүүнд: админ яг энэ агшинд дүүргийн хүргэгчийг солиход хуучин хүн дээр үлдэхгүй.
    if (place) await readAreas(tx);
    await lockOrders(tx, orderIds);
    const orders = await tx.order.findMany({ where: { id: { in: orderIds }, customerId, deletedAt: null }, include: ORDER, orderBy: { id: 'asc' } });
    if (orders.reduce((sum, order) => sum + order.items.filter((item) => itemIds.has(item.id)).length, 0) !== itemIds.size) {
      throw conflict('Захиалга энэ хооронд өөрчлөгдсөн байна. Хуудсаа шинэчлээд дахин сонгоно уу.', { code: 'ORDER_CHANGED' });
    }
    if (!orders.every((order) => alreadyChosen(order, itemIds, type, place))) {
      const cargo = orders.map((order) => check(order, itemIds, type));
      if (type === 'DELIVERY' && body.payMethod !== 'QPAY' && cargo.some((due) => due > 0)) throw badRequest('Хүргэлтээр авахад каргог зөвхөн QPay-ээр төлнө.');
      for (const [i, order] of orders.entries()) await choose(tx, order, order.items.filter((item) => itemIds.has(item.id)).map((item) => item.id), body, place, cargo[i]!);
    }
    return tx.order.findMany({ where: { id: { in: orderIds } }, include: { delivery: true, items: true }, orderBy: { id: 'asc' } });
  });

  return saved.map((order) => ({
    code: order.code, fulfilment: order.fulfilment, cargoPayMethod: order.cargoPayMethod, deliveryFee: order.deliveryFee,
    /** Одоогийн QPay нэхэмжлэл захиалга бүрд тусдаа, яг энэ дүнгээр. */
    dueAmount: order.dueAmount, cargoFee: order.cargoFee, storageFee: order.storageFee,
    delivery: publicDelivery(order.delivery), canChooseFulfilment: orderCanChooseFulfilment(order),
  }));
}

/** Сонгож болохгүй бол шалтгааныг нь хэлж зогсоно. Буцаах нь: дутуу карго. */
function check(order: OrderRow, itemIds: ReadonlySet<string>, type: HowToGet['type']): number {
  const stop = (message: string, code: string): AppError => conflict(`«${goodsLabel(order.items)}»: ${message}`, { code, orderCode: order.code });
  if (order.status !== 'ARRIVED') throw stop('Бараа агуулахад ирсний дараа авах хэлбэрээ сонгоно.', 'NOT_ARRIVED');
  if (leasingHoldsGoods(order)) throw stop('Лизингийн үлдэгдэл төлбөрөө эхлээд төлнө үү. Төлсний дараа бараагаа авна.', 'LEASING_BALANCE_DUE');
  const wrong = order.items.find((item) => itemIds.has(item.id) && !itemNeedsFulfilment(item));
  if (wrong) throw stop(`"${wrong.nameSnapshot}" аль хэдийн авах аргатай эсвэл ирээгүй байна. Хуудсаа шинэчлээд дахин сонгоно уу.`, 'ORDER_CHANGED');
  const cargoFee = order.items.filter((item) => item.cancelledAt == null).reduce((sum, item) => sum + lineCargoFee(item.qty, item.round, itemSelections(item)), 0);
  return unpaidCargoFee({ ...order, cargoFee, storageFee: type === 'DELIVERY' ? 0 : order.storageFee });
}

async function choose(tx: Prisma.TransactionClient, order: OrderRow, itemIds: string[], { type, payMethod }: HowToGet, place: Place | null, cargoDue: number): Promise<void> {
  await tx.orderItem.updateMany({ where: { id: { in: itemIds } }, data: { fulfilment: type } });
  if (place) await openDelivery(tx, order, place);
  await syncOrderFulfilment(tx, order.id);
  await syncOrderCargoFee(tx, order.id);
  await syncOrderStorageFee(order.id, new Date(), tx);
  await tx.order.update({ where: { id: order.id }, data: { deliveryFee: 0, cargoPayMethod: type === 'DELIVERY' && cargoDue > 0 ? 'QPAY' : order.cargoPayMethod } });
  await recalcOrderTotals(tx, order.id);
  const courier = place && (await tx.delivery.findUnique({ where: { orderId: order.id }, select: { courierName: true } }))?.courierName;
  await audit({
    actor: `customer:${order.customerId}`, action: 'FULFILMENT', entity: 'Order', entityId: order.id,
    after: { fulfilment: type, itemIds, payMethod, district: place?.district ?? null, courier: courier ?? null, cargoDue },
  }, tx);
}
