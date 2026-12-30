import type {
  Batch,
  Category,
  Delivery,
  Order,
  OrderItem,
  Product,
  ProductRound,
  ProductVariant,
  RoundOptionPrice,
  RoundSkuStock,
  SizeChartRow,
  Prisma,
} from '@prisma/client';
import { computeArrival, payoutDateForReturn, toIso } from '../lib/date.js';
import { effectiveRoundStatus, roundNotStarted } from '../lib/roundShop.js';
import { marginPercent } from '../lib/money.js';
import {
  adminOptionPrices,
  displayPriceRange,
  publicOptionPrices,
} from '../lib/optionPrices.js';
import {
  optionsFromVariants,
  selectionsOf,
  sizeColorCompat,
  sizeColorFromSelections,
} from '../lib/options.js';
import { combosOf, selectionImage, unavailableIn } from '../lib/combos.js';
import { leasingFeeHold } from '../lib/leasing.js';
import { itemQtyStatusOf, qtySnapshotOf } from '../lib/itemQty.js';
import { CUSTOMER_STATE_LABEL, isOrdered, orderParts, partsText, TRANSIT_ROUND } from '../modules/orders/state.js';
import { BATCH_STAGE_LABEL, ORDER_STATUS_LABEL } from '../lib/orderStatus.js';
import { publicSkuStocks } from '../lib/skuStock.js';
import { lineCargo, type AllocatedPart } from '../lib/arrivedParts.js';

export type ProductWithRelations = Product & {
  category?: Category | null;
  variants?: ProductVariant[];
  sizeChart?: SizeChartRow[];
};

/** Тойрог нь өөрийн загвартайгаа — дэлгүүрт харагдах нэгж. */
export type RoundWithProduct = ProductRound & {
  product: ProductWithRelations;
  /** Аль багцад зориулж гаргасан бэ — админ жагсаалтад холбоос болно. */
  batch?: Pick<Batch, 'id' | 'name' | 'stage'> | null;
  optionPrices?: Pick<
    RoundOptionPrice,
    'kind' | 'value' | 'sellPrice' | 'costPrice' | 'selections'
  >[];
  skuStocks?: Pick<RoundSkuStock, 'selections' | 'stock' | 'reserved' | 'available'>[];
};

/**
 * Хэрэглэгчийн API — `costPrice` хэзээ ч энд гарахгүй.
 *
 * `id` нь ТОЙРГИЙН id. Дэлгүүрийн зүгээс «бараа» гэдэг нь нэг тойрог гэсэн үг
 * тул захиалга шууд тухайн тойрог руу холбогдоно.
 */
export function publicProduct(round: RoundWithProduct, now = new Date()) {
  const { product } = round;
  const arrival = round.closeAt === null ? computeArrival(null, 0, 0, now) : null;
  const options = optionsFromVariants(product.variants);
  const missing = unavailableIn(product.combos);
  // Байхгүй хослолын үнэ «…₮-с»-д, үлдэгдэл нь «… ширхэг үлдсэн»-д орохгүй.
  const range = displayPriceRange(round.sellPrice, round.optionPrices?.filter((row) => !missing(row.selections)));
  const ready = round.closeAt === null;
  const skuStocks = publicSkuStocks(round.skuStocks, { availableAsStock: ready }).map((row) => (missing(row.selections) ? { ...row, stock: 0 } : row));
  const hidden = (round.skuStocks ?? []).filter((row) => missing(row.selections)).reduce((sum, row) => sum + Math.max(0, row.available ?? row.stock - (row.reserved ?? 0)), 0);
  return {
    id: round.id,
    productId: product.id,
    roundNo: round.roundNo,
    name: product.name,
    description: product.description ?? null,
    categoryId: product.categoryId,
    category: product.category ? { id: product.category.id, name: product.category.name } : undefined,
    price: range.price,
    priceMax: range.priceMax,
    optionPrices: publicOptionPrices(round.optionPrices),
    skuStocks,
    stock: ready ? Math.max(0, (round.available ?? round.stock - (round.reserved ?? 0)) - hidden) : round.stock,
    type: ready ? ('ready' as const) : ('order' as const),
    ownerKind: round.ownerKind === 'LEASING' ? ('LEASING' as const) : ('SHOP' as const),
    status: effectiveRoundStatus(round.status, round.closeAt, now),
    closeAt: toIso(round.closeAt),
    /** Эхлээгүй үед л: эхэлсэн барааг хуучин цагтай нь буцаавал буруу цагтай утас «эхлээгүй» гэж үзнэ. */
    startAt: roundNotStarted(round, now) ? toIso(round.startAt) : null,
    leadMinDays: round.leadMinDays,
    leadMaxDays: round.leadMaxDays,
    arriveFrom: arrival?.arriveFrom.toISOString() ?? '',
    arriveTo: arrival?.arriveTo.toISOString() ?? '',
    images: product.images,
    options,
    // Санал болгох үнэ нь админых: дэлгүүрт зөвхөн гаргалтын үнэ.
    combos: combosOf(product.combos).flatMap(({ price: _price, ...combo }) => (combo.image || combo.unavailable ? [combo] : [])),
    ...sizeColorCompat(options),
    sizeChart: (product.sizeChart ?? []).map((row) => ({
      size: row.size,
      heightRange: row.heightRange,
      chestCm: row.chestCm,
    })),
    createdAt: round.createdAt.toISOString(),
  };
}

/** Тойрог тус бүрийн захиалгын хураангуй — жагсаалтад шууд харуулна. */
export interface RoundStats {
  /** Хэдэн өөр хэрэглэгч захиалсан бэ. */
  customerCount: number;
  /** Захиалсан ширхэг (төлөөгүй, цуцлагдсаныг оруулахгүй). */
  qty: number;
  /** Сагсанд хүлээж байгаа, төлөөгүй ширхэг. */
  unpaidQty: number;
}

/** Админ — өртөг, ашгийн мэдээлэлтэй нэг тойрог. */
export function adminRound(
  round: RoundWithProduct,
  now = new Date(),
  stats?: RoundStats,
) {
  return {
    ...publicProduct(round, now),
    startAt: toIso(round.startAt),
    showBeforeStart: round.showBeforeStart ?? false,
    costPrice: round.costPrice,
    // `price` нь хэрэглэгчийн нэр — админд `sellPrice` гэж бас өгнө.
    sellPrice: round.sellPrice,
    optionPrices: adminOptionPrices(round.optionPrices),
    skuStocks: publicSkuStocks(round.skuStocks),
    stock: round.stock,
    reserved: round.reserved ?? 0,
    available: round.available ?? Math.max(0, round.stock - (round.reserved ?? 0)),
    profit: round.sellPrice - round.costPrice,
    marginPercent: marginPercent(round.sellPrice, round.costPrice),
    note: round.note,
    batchId: round.batchId,
    batch: round.batch
      ? {
          id: round.batch.id,
          name: round.batch.name,
          stage: round.batch.stage,
          stageLabel: BATCH_STAGE_LABEL[round.batch.stage],
        }
      : null,
    /** Хэн хэн авсныг задалж харахгүйгээр тоог нь мэдэх. */
    customerCount: stats?.customerCount ?? 0,
    orderedQty: stats?.qty ?? 0,
    unpaidQty: stats?.unpaidQty ?? 0,
    updatedAt: round.updatedAt.toISOString(),
    deletedAt: toIso(round.deletedAt),
  };
}

/**
 * Админы барааны жагсаалт — загвар ба түүний тойргууд.
 * Тойргийг шинэ дараалалаар нь өгнө: хамгийн сүүлийнх эхэнд.
 */
export function adminProduct(
  product: ProductWithRelations & {
    rounds?: (ProductRound & { batch?: Pick<Batch, 'id' | 'name' | 'stage'> | null })[];
  },
  now = new Date(),
  /** Тойргийн id → захиалгын хураангуй. Нэг асуулгаар бэлдэж дамжуулна. */
  statsByRound?: Map<string, RoundStats>,
) {
  const rounds = (product.rounds ?? []).map((round) =>
    adminRound({ ...round, product }, now, statsByRound?.get(round.id)),
  );
  const options = optionsFromVariants(product.variants);

  return {
    id: product.id,
    name: product.name,
    description: product.description,
    categoryId: product.categoryId,
    category: product.category ? { id: product.category.id, name: product.category.name } : undefined,
    images: product.images,
    options,
    combos: combosOf(product.combos),
    ...sizeColorCompat(options),
    sizeChart: (product.sizeChart ?? []).map((row) => ({
      id: row.id,
      size: row.size,
      heightRange: row.heightRange,
      chestCm: row.chestCm,
    })),
    rounds,
    roundCount: rounds.length,
    ownerKind: product.ownerKind === 'LEASING' ? ('LEASING' as const) : ('SHOP' as const),
    /** Одоо зарагдаж буй тойрог — жагсаалтад үнэ, төлвийг харуулахад. */
    currentRound:
      rounds.find((r) => r.status === 'ACTIVE') ??
      rounds[0] ??
      null,
    createdAt: product.createdAt.toISOString(),
    updatedAt: product.updatedAt.toISOString(),
    deletedAt: toIso(product.deletedAt),
  };
}

/** Захиалгын мөрийн бараа: зургаа сонгоход хэрэгтэй холбоостой утгууд л. Бүх мөрийг нэг асуулгаар авна. */
export const LINE_PRODUCT = {
  include: { variants: { where: { imageUrl: { not: null } }, select: { kind: true, value: true, sortOrder: true, imageUrl: true } } },
} satisfies Prisma.ProductDefaultArgs;

/** Ажилтны захиалгын мөр: бараа, зураг, замд байгаа эсэхийг бодоход хэрэгтэй тойрог. */
export const ADMIN_ITEMS = { orderBy: { id: 'asc' }, include: { product: LINE_PRODUCT, round: TRANSIT_ROUND } } satisfies Prisma.Order$itemsArgs;

export function publicOrderItem(
  item: OrderItem & {
    round?: {
      batchId?: string | null;
      closeAt?: Date | null;
      cargoFee?: number;
      cargoFees?: { skuKey: string; cargoFee: number }[] | null;
    } | null;
    arrivals?: AllocatedPart[];
    product?: Parameters<typeof selectionImage>[0];
  },
  /** Ажилтны бүртгэсэн буцаалтууд (`CUSTOMER_REFUNDS`), шилжүүлсэн өдрүүд. */
  refund?: { rows: { id: string; createdAt: Date }[]; paidIds: ReadonlySet<string> },
) {
  const selections = (() => {
    const fromJson = selectionsOf(item.selections);
    if (Object.keys(fromJson).length > 0) return fromJson;
    return normalizeLegacy(item.size, item.color);
  })();
  const { size, color } = sizeColorFromSelections(selections);
  const qty = qtySnapshotOf(item);
  const itemStatus = itemQtyStatusOf(item);
  // Цуцлагдсан нь мөнгө буцна гэсэн үг биш (төлөөгүй, лизинг мөнгөө үлдээсэн): бүртгэсэн буцаалт л амлалт.
  const ownRefund = item.cancelledAt
    // Нэг transaction дотор буцаалтын цаг цуцлалтаас хэдэн мс эрт бичигдэж болно.
    ? refund?.rows.filter((row) => row.createdAt.getTime() >= item.cancelledAt!.getTime() - 60_000).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())[0]
    : undefined;
  const refundPayoutOn = ownRefund ? payoutDateForReturn(ownRefund.createdAt) : null;
  return {
    id: item.id,
    cancelled: item.cancelledAt !== null,
    productId: item.productId,
    roundId: item.roundId,
    name: item.nameSnapshot,
    /** Сонгосон утгынх нь зураг. Дуудагч `product: LINE_PRODUCT`-ыг хамт уншсан үед л гарна: мөр бүрд query хийхгүй. */
    image: selectionImage(item.product, selections),
    selections,
    size: size ?? item.size,
    color: color ?? item.color,
    qty: qty.qty,
    arrivedQty: qty.arrivedQty,
    handedOverQty: qty.handedOverQty,
    pickableQty: qty.pickableQty,
    waitingQty: qty.waitingQty,
    unitPrice: item.unitPrice,
    total: item.unitPrice * item.qty,
    /** Ирсэн ширхгийн карго. Ирээгүйд нь 0: ирэхэд нь тухайн ирэлтийн үнээр. */
    cargoFee: item.round?.cargoFee === undefined ? 0 : lineCargo({ ...item, round: { ...item.round, cargoFee: item.round.cargoFee } }).fee,
    /** Захиалах үед амласан огноо — тойрог дахин гарсан ч хөдлөхгүй. */
    arriveFrom: toIso(item.arriveFrom),
    arriveTo: toIso(item.arriveTo),
    arrivedAt: toIso(item.arrivedAt),
    cancelledAt: toIso(item.cancelledAt),
    handedOverAt: toIso(item.handedOverAt),
    transferredAt: toIso(item.transferredAt),
    transferredQty: item.transferredQty,
    fulfilment: item.fulfilment,
    /** waiting | arrived | handed_over | cancelled */
    itemStatus,
    /** Сар бүрийн 10/20/30 — бүртгэсэн буцаалт аль өдөрт орох. Буцаалт бүртгээгүй бол null. */
    refundPayoutOn,
    /** Админ данс руу шилжүүлснийг баталгаажуулсан. */
    refundPaid: Boolean(ownRefund && refund?.paidIds.has(ownRefund.id)),
  };
}

/** Ажилтны буцаалтын жагсаалтад (services/returns.ts) ордог буцаалтууд: хэрэглэгчид зөвхөн эдгээрийг амлана. */
export const CUSTOMER_REFUNDS = {
  where: { kind: 'REFUND', actor: { startsWith: 'admin:' } },
  select: { id: true, createdAt: true },
} satisfies Prisma.PaymentFindManyArgs;

/** Захиалгын буцаалтын 10/20/30 өдрүүд (давхардалгүй, өсөхөөр). */
export function refundPayoutDatesFor(refunds: { createdAt: Date }[]): string[] {
  return [...new Set(refunds.map((row) => payoutDateForReturn(row.createdAt)))].sort();
}

/** Захиалгын бүх буцаалт нь орсон өдрүүд: нэг нь ч үлдсэн бол тэр өдөр орохгүй. */
export function paidDaysOf(refunds: { id: string; createdAt: Date }[], paidIds: ReadonlySet<string>): Set<string> {
  const waiting = new Set(refunds.filter((row) => !paidIds.has(row.id)).map((row) => payoutDateForReturn(row.createdAt)));
  return new Set(refundPayoutDatesFor(refunds).filter((day) => !waiting.has(day)));
}

/** Төлөгдөөгүй хамгийн ойрын өдөр; бүгд орсон бол сүүлийн өдөр + paid. */
export function refundPayoutStatus(
  dates: string[],
  paidDays: ReadonlySet<string>,
): { refundPayoutOn: string | null; refundPaid: boolean } {
  if (dates.length === 0) return { refundPayoutOn: null, refundPaid: false };
  const unpaid = dates.filter((day) => !paidDays.has(day));
  if (unpaid.length === 0) {
    return { refundPayoutOn: dates[dates.length - 1]!, refundPaid: true };
  }
  return { refundPayoutOn: unpaid[0]!, refundPaid: false };
}

function normalizeLegacy(size: string | null, color: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (size) out['Хэмжээ'] = size;
  if (color) out['Өнгө'] = color;
  return out;
}

export function adminOrderItem(item: Parameters<typeof publicOrderItem>[0]) {
  const cancelled = item.cancelledAt !== null;
  return {
    ...publicOrderItem(item),
    costPriceSnapshot: item.costPriceSnapshot,
    // Цуцлагдсан мөр ашиг үүсгэхгүй.
    profit: cancelled ? 0 : (item.unitPrice - item.costPriceSnapshot) * item.qty,
    cancelled,
    cancelledAt: toIso(item.cancelledAt),
    cancelReason: item.cancelReason,
  };
}

export function publicDelivery(delivery: Delivery | null | undefined) {
  if (!delivery) return null;
  return {
    scheduledDay: delivery.scheduledDay.toISOString(),
    district: delivery.district,
    khoroo: delivery.khoroo,
    addressText: delivery.addressText,
    fee: delivery.fee,
    status: delivery.status,
    courierName: delivery.courierName,
  };
}

export function batchSummary(batch: Batch | null | undefined) {
  if (!batch) return null;
  return {
    id: batch.id,
    name: batch.name,
    stage: batch.stage,
    stageLabel: BATCH_STAGE_LABEL[batch.stage],
    deadline: toIso(batch.deadline),
    closedAt: toIso(batch.closedAt),
    weightKg: batch.weightKg,
    etaFrom: toIso(batch.etaFrom),
    etaTo: toIso(batch.etaTo),
    cargoRef: batch.cargoRef ?? null,
  };
}

export const orderStatusLabel = (status: Order['status']) => ORDER_STATUS_LABEL[status];

/** Хэрэглэгчид: «Захиалсан», «Замд», «Ирсэн», «Авсан», «Цуцлагдсан». Шимтгэл төлөгдөхөөс өмнө лизингийн захиалга үүсээгүй. */
export function customerFacingStatusLabel(order: Parameters<typeof leasingFeeHold>[0] & Parameters<typeof isOrdered>[0], goods?: Parameters<typeof orderParts>[0]): string {
  if (leasingFeeHold(order)) return 'Шимтгэл хүлээгдэж байна';
  if (goods) return partsText(orderParts(goods), CUSTOMER_STATE_LABEL);
  if (order.status === 'NEW') return CUSTOMER_STATE_LABEL[isOrdered(order) ? 'ORDERED' : 'UNPAID'];
  return order.status === 'HANDED_OVER' ? CUSTOMER_STATE_LABEL.TAKEN : orderStatusLabel(order.status);
}
