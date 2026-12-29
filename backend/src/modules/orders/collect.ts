import type { Prisma } from '@prisma/client';
import { notFound } from '../../lib/errors.js';
import { pickableQtyOf } from '../../lib/itemQty.js';
import { leasingHoldsGoods } from '../../lib/leasing.js';
import { itemSelections } from '../../lib/options.js';
import { prisma } from '../../prisma.js';
import { lineCargoFee } from '../../services/cargoFee.js';
import { shopShareOf } from '../../services/money.js';
import { LINE_PRODUCT, publicOrderItem } from '../../services/serialize.js';
import { getSettingsCached } from '../../services/settings.js';
import { computeStorageFee, peekStorageFee } from '../../services/storageFee.js';
import { qtyWithCourier, toPrepare } from '../deliveries/withCourier.js';

type Method = 'PICKUP' | 'DELIVERY';
type Place = { district: string; khoroo: string | null; addressText: string | null };
const ORDER = { delivery: true, items: { orderBy: { id: 'asc' }, include: { product: LINE_PRODUCT, round: { include: { cargoFees: true } } } } } satisfies Prisma.OrderInclude;
type Row = Prisma.OrderGetPayload<{ include: typeof ORDER }>;

/** Авах аргаа сонгосон, дэлгүүрт бэлэн, жолоочид өгөөгүй мөр: сонголтыг нь сольж болно. */
export const canRechoose = (item: Parameters<typeof pickableQtyOf>[0] & { id: string; cancelledAt: Date | null; fulfilment: string | null }, out: ReadonlyMap<string, number>): boolean =>
  !item.cancelledAt && item.fulfilment !== null && pickableQtyOf(item) > 0 && (out.get(item.id) ?? 0) === 0;

/** Барааг ямар QPay дансанд төлөх вэ. Лизингийн эзний бэлэн бараа лизингийн дансанд бүтнээрээ. */
export const accountOf = (order: { payeeKind: string | null; isLeasing: boolean }): 'SHOP' | 'LEASING' => (order.payeeKind === 'LEASING' && !order.isLeasing ? 'LEASING' : 'SHOP');
type ShareInput = Parameters<typeof shopShareOf>[0] & { payeeKind: string | null; isLeasing: boolean };
/** Бараагаа авахын тулд энэ захиалгад QPay-ээр төлөх дүн. */
export const collectDue = (order: ShareInput): number => shopShareOf(order)?.amount ?? Math.max(0, order.dueAmount);

/**
 * «Бүгдийг нэг дор авах» хуудас: ирсэн, аваагүй бараа захиалга захиалгаар. Авах аргаа сонгосон ч жолоочид өгөөгүй нь `method`-той гарна.
 * `due` — захиалгын эдгээр мөрийг бүгдийг нь тэр аргаар авбал төлөх дүн: карго, хураамж, барааны үлдэгдэл. Карго захиалгаар бүтнээрээ төлөгддөг.
 * `code` — зөвхөн нэг захиалга, өөрийнх нь хуудаснаас.
 */
export async function arrivedGoods(customerId: string, code?: string) {
  const where = { customerId, deletedAt: null, ...(code && { code }) };
  if (code && !(await prisma.order.count({ where }))) throw notFound('Захиалга олдсонгүй.');
  const [orders, settings, customer] = await Promise.all([
    prisma.order.findMany({ where: { ...where, status: 'ARRIVED' }, include: ORDER, orderBy: { createdAt: 'desc' }, take: 200 }),
    getSettingsCached(),
    prisma.customer.findUniqueOrThrow({ where: { id: customerId }, select: { district: true, khoroo: true, addressText: true } }),
  ]);
  const out = await qtyWithCourier(prisma, { orderId: { in: orders.map((order) => order.id) } }), now = new Date();
  const fees = (items: Row['items']) => computeStorageFee(items, settings.storageFeePerDay, settings.storageFreeDays, now);

  const rows = orders.filter((order) => !leasingHoldsGoods(order)).flatMap((order) => {
    const lines = order.items.filter((item) => !item.cancelledAt && pickableQtyOf(item) > 0 && (item.fulfilment === null || canRechoose(item, out)));
    if (lines.length === 0) return [];
    const ids = new Set(lines.map((item) => item.id));
    const cargoFee = order.items.filter((item) => !item.cancelledAt).reduce((sum, item) => sum + lineCargoFee(item.qty, item.round, itemSelections(item)), 0);
    const due = (method: Method): number => {
      const items = order.items.map((item) => (ids.has(item.id) ? { ...item, fulfilment: method } : item));
      const { fee: storageFee } = peekStorageFee({ ...order, items }, settings, now);
      return collectDue({ ...order, cargoFee, storageFee, dueAmount: order.dueAmount - order.cargoFee - order.storageFee + cargoFee + storageFee });
    };
    return [{
      code: order.code, createdAt: order.createdAt.toISOString(), account: accountOf(order),
      due: { PICKUP: due('PICKUP'), DELIVERY: due('DELIVERY') },
      /** `due` дотор орсон барааны үнийн үлдэгдэл. */
      goodsDue: order.isLeasing ? 0 : Math.max(0, order.subtotal - (order.paidAmount - order.refundedAmount) - order.writtenOffAmount),
      /** Каргогоо дэлгүүрт төлнө гэж сонгосон. */
      payAtStore: order.cargoPayMethod === 'CASH',
      place: order.delivery && { district: order.delivery.district, khoroo: order.delivery.khoroo, addressText: order.delivery.addressText },
      /** Хүргэлтэд бэлдэж байгаа, гараагүй бараа: энэ захиалгад шинэ хаяг бичвэл тийш хамт очно. */
      preparing: toPrepare(order, out).map(({ item }) => ({ id: item.id, name: item.nameSnapshot })),
      lines: lines.map((item) => {
        const { id, name, image, selections, size, color, qty, arrivedQty, pickableQty, cargoFee: cargo, fulfilment: method } = publicOrderItem(item);
        /** `storage` — өөрөө авбал энэ мөрийн агуулахын хураамж. */
        return { id, name, image, selections, size, color, qty, arrivedQty, pickableQty, cargo, storage: fees([{ ...item, fulfilment: null }]).fee, method };
      }),
    }];
  });
  const chosen = rows.find((row) => row.place && row.preparing.length > 0)?.place;
  const saved: Place | null = customer.district ? { district: customer.district, khoroo: customer.khoroo, addressText: customer.addressText } : null;
  return {
    orders: rows,
    /** Хүргүүлэх хаяг: одоо бэлдэж байгаа хүргэлтийнх, үгүй бол хадгалсан. */
    place: chosen ?? saved,
    /** Хураамж эхлэхээс өмнө үлдсэн үнэгүй хоног. Хураамжгүй бол null. */
    freeDaysLeft: settings.storageFeePerDay <= 0 ? null : fees(rows.flatMap((row) => orders.find((order) => order.code === row.code)!.items.filter((item) => row.lines.some((line) => line.id === item.id)).map((item) => ({ ...item, fulfilment: null })))).freeDaysLeft,
  };
}
