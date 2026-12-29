import type {
  Batch,
  Order,
  OrderItem,
  OrderStatus,
  Prisma,
  ProductRound,
} from '@prisma/client';
import { prisma } from '../../prisma.js';
import { audit } from '../../lib/audit.js';
import { runInBackground } from '../../lib/background.js';
import { conflict, forbidden } from '../../lib/errors.js';
import { lockOrder } from '../../lib/orderLock.js';
import { canTransition, ORDER_STATUS_LABEL, previousInFlow, stepsToStatus } from '../../lib/orderStatus.js';
import { handedQtyOf, isFullyHanded } from '../../lib/itemQty.js';
import { isProductPaid } from '../../services/money.js';
import { releaseOrderReadyStock, reholdOrderReadyStock } from '../../services/stockHold.js';
import { notifyOrderPlaced } from './notify.js';
import { freshOrder, syncTransit } from './transit.js';
import { isCancelDeferred, startCancelRun, type CancelMode, type CancelRun } from './cancelRun.js';
import { lockedTransaction } from '../../lib/retryDeadlock.js';
import { returnToCart, takeBackFromCart } from './cartLines.js';
import { qtyWithCourier, WITH_COURIER_WORDS } from '../deliveries/withCourier.js';

export type OrderWithItems = Order & {
  items: (OrderItem & { round?: Pick<ProductRound, 'closeAt'> | null })[];
  batch?: Batch | null;
};

/** Төлөв бүрийн огноог тэмдэглэх талбар. */
const STATUS_TIMESTAMP: Partial<Record<OrderStatus, keyof Prisma.OrderUpdateInput>> = {
  CONFIRMED: 'confirmedAt',
  IN_BATCH: 'inBatchAt',
  IN_TRANSIT: 'inTransitAt',
  ARRIVED: 'arrivedAt',
  HANDED_OVER: 'handedOverAt',
  CANCELLED: 'cancelledAt',
};

export interface StatusChangeOptions {
  actor: string;
  /** Админы төлбөрийн шалгалт — төлөв солихтой нэг түгжээ дотор. */
  requirePayment?: boolean;
  /** Багц ахих үед олон алхмыг дараалуулан гүйцэтгэнэ. */
  reason?: string;
  now?: Date;
  /** Түгжээн дотор асууна. `false` бол захиалгыг хэвээр буцаана: алдаа, и-мэйл гарахгүй. */
  when?: (tx: Prisma.TransactionClient, order: Order) => Promise<boolean>;
  /** Хуучин төлбөрийг гүйцээж байна: и-мэйл явуулахгүй. */
  quiet?: boolean;
  /** Ажилтны хүсэлт: ADMIN-аас бусад нь бүтэн төлөгдөөгүй захиалгын «Захиалсан»-ыг өөрчлөхгүй. */
  role?: string;
  /** Зөвхөн CANCELLED: админ (анхдагч) эсвэл систем. `cancel.ts`-ийг үзнэ үү. */
  cancelMode?: CancelMode;
  /** Зөвхөн CANCELLED: цуцлалттай нэг transaction-д. Хэрэглэгчийн барааг сагсанд нь буцаахад. */
  whenCancelled?: (tx: Prisma.TransactionClient) => Promise<void>;
  /** Олон захиалга дараалуулан цуцлахад QPay-ийн хугацааг хуваалцана. */
  cancelRun?: CancelRun;
}

/** Дутуу төлсөн, төлөөгүй захиалгыг «Захиалсан»-д оруулах, эргүүлэх эрх. Дуудагч `role` өгөөгүй бол системийн үйлдэл. */
export function assertMayPlace(role: string | undefined): void {
  if (role !== undefined && role !== 'ADMIN') throw forbidden('Бүтэн төлөгдөөгүй захиалгыг зөвхөн үндсэн ADMIN «Захиалсан»-д оруулна.');
}

/** Ажилтан гараар сольж болох төлөв. Замд, ирсэн нь ачааны багц, ирэлтийн бүртгэлээс өөрөө гарна. */
export function assertManualStatus(to: OrderStatus): void {
  if (to === 'IN_BATCH' || to === 'IN_TRANSIT') throw conflict('Барааг ачааны багцад оруулахад захиалга өөрөө «Замд» болно.', { code: 'TRANSIT_BY_BATCH' });
  if (to === 'ARRIVED') throw conflict('Ирсэн тоог ачааны багцаас бүртгэхэд захиалга өөрөө «Ирсэн» болно.', { code: 'ARRIVED_BY_BATCH' });
}

/**
 * Захиалгын төлөв шилжүүлнэ. Буруу шилжилтэд 409.
 * Бараа ирсэн SMS автоматаар явахгүй — админ багцаас товчоор илгээнэ.
 */
export async function changeOrderStatus(
  orderId: string,
  to: OrderStatus,
  options: StatusChangeOptions,
): Promise<Order> {
  // Цуцлахын өмнө QPay-ийн нээлттэй нэхэмжлэлийг заавал шалгаж хаана.
  // (cancel → qpay → payments → lifecycle тойргийг таслахын тулд дуудах үедээ ачаална.)
  if (to === 'CANCELLED') return (await import('./cancel.js')).cancelOrder(orderId, options);
  return applyOrderStatus(orderId, to, options);
}

function assertTransition(from: OrderStatus, to: OrderStatus): void {
  if (canTransition(from, to)) return;
  throw conflict(
    `"${ORDER_STATUS_LABEL[from]}" төлвөөс "${ORDER_STATUS_LABEL[to]}" руу шилжих боломжгүй.`,
    { from, to },
  );
}

/** Жолоочид байгаа барааг цуцлах, ирээгүй болгохгүй: эхлээд хүргэнэ, эсвэл буцааж авна. */
async function assertNotWithCourier(db: Prisma.TransactionClient, orderId: string): Promise<void> {
  if ((await qtyWithCourier(db, { orderId })).size > 0) throw conflict(`Зарим бараа ${WITH_COURIER_WORDS}`, { code: 'WITH_COURIER' });
}

/** Захиалгыг бүтнээр нь цуцалж болох эсэх: төлөв, олгосон бараа. */
export async function assertOrderCancellable(db: Prisma.TransactionClient, orderId: string): Promise<void> {
  const order = await db.order.findUnique({ where: { id: orderId } });
  if (!order) throw conflict('Захиалга олдсонгүй.');
  assertTransition(order.status, 'CANCELLED');
  const live = await db.orderItem.findMany({
    where: { orderId, cancelledAt: null },
    select: { qty: true, arrivedQty: true, handedOverQty: true, handedOverAt: true, cancelledAt: true },
  });
  if (live.some((item) => handedQtyOf(item) > 0)) {
    throw conflict('Зарим барааг хүлээлгэн өгсөн тул үлдсэн барааг мөрөөр нь цуцална уу.');
  }
  await assertNotWithCourier(db, orderId);
}

/**
 * Төлөв солих DB хэсэг. CANCELLED-д шууд бүү дууд — `changeOrderStatus` QPay-г шалгана.
 * `guard` нь түгжээн дотор, бичихээс өмнө ажиллана.
 */
export async function applyOrderStatus(
  orderId: string,
  to: OrderStatus,
  options: StatusChangeOptions,
  guard?: (tx: Prisma.TransactionClient, order: Order) => Promise<void>,
): Promise<Order> {
  const now = options.now ?? new Date();

  let changed = true;

  const updated = await lockedTransaction(async (tx) => {
    changed = true;
    await lockOrder(tx, orderId);
    const order = await tx.order.findUnique({ where: { id: orderId } });
    if (!order) throw conflict('Захиалга олдсонгүй.');
    if (options.when && !(await options.when(tx, order))) {
      changed = false;
      return order;
    }
    // Төлбөр орж өөрөө баталгаажсан захиалгыг хуучин дэлгэцээсээ баталгаажуулсан ажилтанд алдаа биш.
    if (to === 'CONFIRMED' && order.status !== 'NEW' && order.status !== 'CANCELLED') {
      changed = false;
      return order;
    }
    assertTransition(order.status, to);

    const unpaid = to === 'CONFIRMED' && !isProductPaid(order);
    if (unpaid && options.requirePayment) {
      throw conflict('Төлбөр дутуу байна. Барааны үнэ бүтэн ормогц захиалга өөрөө «Захиалсан» болно.');
    }

    if (to === 'CANCELLED') await assertOrderCancellable(tx, orderId);
    await guard?.(tx, order);

    const timestampField = STATUS_TIMESTAMP[to];
    const data: Prisma.OrderUpdateInput = { status: to };
    if (timestampField) (data as Record<string, unknown>)[timestampField] = now;
    if (unpaid) Object.assign(data, { placedByAdminAt: now, placedByAdmin: options.actor });

    // Багц-түрүүлэх урсгал: захиалгын урьдчилсан барааны бүх мөр нэг багцын
    // тойргоос бол баталгаажихдаа тэр багц руу автоматаар орно. Хоёр өөр
    // багцын бараа холилдсон ховор тохиолдолд админ гараар багцална.
    if (to === 'CONFIRMED' && !order.batchId) {
      const autoBatchId = await batchForOrder(tx, orderId);
      if (autoBatchId) data.batch = { connect: { id: autoBatchId } };
    }

    const next = await tx.order.update({ where: { id: orderId }, data });

    // Бэлэн бараа — баталгаажмагц авах боломжтой; ядаж нэг ирсэн бол ARRIVED.
    if (to === 'CONFIRMED') {
      await audit(
        {
          actor: options.actor,
          action: 'STATUS_CHANGE',
          entity: 'Order',
          entityId: orderId,
          before: { status: order.status },
          after: { status: 'CONFIRMED', reason: options.reason, ...(unpaid && { unpaid: true, subtotal: order.subtotal, netPaid: order.paidAmount - order.refundedAmount }) },
        },
        tx,
      );
      const readyCount = await markReadyItemsArrived(tx, orderId, now);
      if (readyCount > 0) {
        return advanceOrderInTx(tx, next, 'ARRIVED', { actor: options.actor, reason: 'Бэлэн бараа ирсэн', now });
      }
      // Тойрог нь аль хэдийн багцад орсон бол шууд замд.
      await syncTransit(tx, [orderId], { actor: options.actor, reason: 'Ачааны багцад орсон бараа', now });
      return freshOrder(tx, orderId);
    }

    // Захиалга ARRIVED болоход бэлэн барааг ирсэн гэж тэмдэглэнэ.
    // Урьдчилсан мөрийг бүү бүгдийг нь ирсэн болго — ирсэн тоог багцаас бүртгэнэ.
    if (to === 'ARRIVED') {
      await markReadyItemsArrived(tx, orderId, now);
    }
    if (to === 'HANDED_OVER') {
      const live = await tx.orderItem.findMany({
        where: { orderId, cancelledAt: null },
        select: { qty: true, arrivedQty: true, handedOverQty: true, handedOverAt: true, cancelledAt: true },
      });
      if (live.length === 0 || live.some((item) => !isFullyHanded(item))) {
        throw conflict('Ширхэг дутуу олгосон байна. Олголтын хуудсаар үлдсэнийг өгнө үү.', {
          code: 'HANDOVER_QTY_INCOMPLETE',
        });
      }
    }

    // Захиалга бүтнээрээ цуцлагдвал бэлэн барааны үлдэгдлийг буцаана.
    // Эс бөгөөс цуцалсан бүрд агуулахын тоо худал багасаж үлдэнэ.
    if (to === 'CANCELLED') {
      await releaseOrderReadyStock(tx, orderId);
      await options.whenCancelled?.(tx);
    }

    await audit(
      {
        actor: options.actor,
        action: 'STATUS_CHANGE',
        entity: 'Order',
        entityId: orderId,
        before: { status: order.status },
        after: { status: to, reason: options.reason },
      },
      tx,
    );

    return next;
  });

  // И-мэйлийг хүлээхгүй — админы товч SMTP-ээс гацахгүй. Төлөв аль хэдийн хадгалагдсан.
  if (to === 'CONFIRMED' && changed && !options.quiet) {
    runInBackground(`${updated.code} захиалсан и-мэйл`, () => notifyOrderPlaced(updated));
  }
  return updated;
}

/** Захиалгыг `target` хүртэл нэг дор ахиулж, дундын төлөв бүрийн огноог тавина. Түгжээн дотор дуудна. */
export async function advanceOrderInTx(
  tx: Prisma.TransactionClient,
  order: Order,
  target: OrderStatus,
  options: { actor: string; reason: string; now: Date },
): Promise<Order> {
  const steps = stepsToStatus(order.status, target);
  if (steps.length === 0) return order;
  const timestamps = Object.fromEntries(steps.flatMap((step) => (STATUS_TIMESTAMP[step] ? [[STATUS_TIMESTAMP[step], options.now]] : [])));
  const next = await tx.order.update({ where: { id: order.id }, data: { status: target, ...timestamps } });
  await audit(
    {
      actor: options.actor,
      action: 'STATUS_CHANGE',
      entity: 'Order',
      entityId: order.id,
      before: { status: order.status },
      after: { status: target, reason: options.reason },
    },
    tx,
  );
  return next;
}

/**
 * Тойрог хаагдахад зөвхөн баталгаажаагүй, мөнгө огт ороогүй захиалгыг цуцална.
 * ARRIVED / хэсэгчилсэн олголт / хэсэгчилсэн төлбөр / лизингийн шимтгэл төлсөн
 * захиалгыг хугацаа өнгөрснөөр устгахгүй. Карго/агуулахын үлдэгдэл энд хамаарахгүй.
 */
export async function cancelUnpaidOrdersForRound(
  roundId: string,
  actor: string,
  reason = 'Захиалга хаагдсан — төлбөр ороогүй.',
  run = startCancelRun(ROUND_CLOSE_BUDGET_MS),
): Promise<number> {
  const candidates = await prisma.order.findMany({
    where: {
      deletedAt: null,
      status: 'NEW',
      paidAmount: 0,
      payments: { none: { kind: 'PAYMENT' } },
      items: { some: { roundId, cancelledAt: null } },
    },
    select: { id: true, code: true, subtotal: true, paidAmount: true, refundedAmount: true, leasingFee: true },
    take: 500,
  });
  const unpaid = candidates.filter((o) => !isProductPaid(o));
  if (unpaid.length === 0) return 0;

  let cancelled = 0;
  for (const order of unpaid) {
    const outcome = await cancelRoundOrder(order, roundId, { actor, reason, run });
    if (outcome === 'cancelled') cancelled += 1;
    if (outcome === 'deferred') {
      // cron дараагийн удаа энэ тэмдэглэгээгээр дахин оролдоно.
      await audit({
        actor, action: ROUND_CANCEL_DEFERRED, entity: 'Order', entityId: order.id,
        after: { reason, roundId, code: order.code },
      });
    }
  }

  if (cancelled > 0) {
    console.info(
      `[round-close] ${cancelled} төлөгдөөгүй захиалга цуцлагдлаа (тойрог ${roundId}).`,
    );
  }
  return cancelled;
}

/** Тойрог хаах хүсэлт QPay-г хүлээж хэт удахгүй; үлдсэнийг cron гүйцээнэ. */
const ROUND_CLOSE_BUDGET_MS = 10_000;
const ROUND_CANCEL_DEFERRED = 'ROUND_CANCEL_DEFERRED';

async function cancelRoundOrder(
  order: { id: string; code: string },
  roundId: string,
  opts: { actor: string; reason: string; run: CancelRun },
): Promise<'cancelled' | 'deferred' | 'kept'> {
  const now = new Date();
  try {
    await changeOrderStatus(order.id, 'CANCELLED', {
      actor: opts.actor, reason: opts.reason, now, cancelMode: 'auto', cancelRun: opts.run,
      whenCancelled: (tx) => returnToCart(tx, order.id),
    });
    await prisma.order.update({
      where: { id: order.id },
      data: { deletedAt: now },
    });
    await audit({
      actor: opts.actor,
      action: 'SOFT_DELETE',
      entity: 'Order',
      entityId: order.id,
      after: { reason: 'round_closed_unpaid', roundId, code: order.code },
    });
    return 'cancelled';
  } catch (error) {
    if (isCancelDeferred(error)) return 'deferred';
    console.error(`[round-close] ${order.code} цуцлаж чадсангүй:`, error);
    return 'kept';
  }
}

/** Тойрог хаагдахад QPay хариу өгөөгүйгээс хойшилсон захиалгуудыг дахин цуцална. */
export async function retryDeferredRoundCancels(run: CancelRun): Promise<number> {
  const marks = await prisma.auditLog.findMany({
    where: {
      entity: 'Order', action: ROUND_CANCEL_DEFERRED,
      createdAt: { gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) },
    },
    select: { entityId: true, after: true },
    orderBy: { createdAt: 'desc' },
    take: 500,
  });
  // Нэг захиалгад хэд хэдэн тэмдэглэгээ байвал хамгийн сүүлийнх нь үлдэнэ.
  const byOrder = new Map(marks.reverse().map((row) => [row.entityId, row.after as { roundId: string; reason: string }]));
  let cancelled = 0;
  for (const [orderId, mark] of byOrder) {
    // Тойргийг дахин нээсэн, төлбөр орсон, гараар өөрчилсөн бол хөндөхгүй.
    const order = await prisma.order.findFirst({
      where: {
        id: orderId, deletedAt: null, status: 'NEW', paidAmount: 0,
        payments: { none: { kind: 'PAYMENT' } },
        items: { some: { cancelledAt: null, round: { id: mark.roundId, status: 'CLOSED' } } },
      },
      select: { id: true, code: true },
    });
    if (!order) continue;
    if ((await cancelRoundOrder(order, mark.roundId, { actor: 'system', reason: mark.reason, run })) === 'cancelled') {
      cancelled += 1;
    }
  }
  return cancelled;
}

/** Тойрог хаагдсаны дараах стандарт үйлдэл: төлөгдөөгүйг цуцлах. Төлсөн нь «Замд» болохыг ачааны багц шийднэ (`transit.ts`). */
export async function finalizeRoundClose(roundId: string, actor: string, run?: CancelRun): Promise<void> {
  await cancelUnpaidOrdersForRound(roundId, actor, undefined, run);
}

/**
 * Төлвийг нэг алхам буцаана (админ санамсаргүй урагшлуулсан үед).
 * CANCELLED бол audit-аас цуцлахаас өмнөх төлөв рүү.
 */
export async function revertOrderStatus(
  orderId: string,
  options: StatusChangeOptions & { from?: OrderStatus },
): Promise<Order> {
  return lockedTransaction((tx) => revertOrderStatusInTx(tx, orderId, options));
}

/** `restoreDeleted` — цуцлагдаад устгасан жагсаалтад орсон захиалгыг хамт сэргээнэ. */
export async function revertOrderStatusInTx(
  tx: Prisma.TransactionClient,
  orderId: string,
  options: StatusChangeOptions & { restoreDeleted?: boolean; from?: OrderStatus },
): Promise<Order> {
  await lockOrder(tx, orderId);
  const order = await tx.order.findUnique({ where: { id: orderId } });
  if (!order) throw conflict('Захиалга олдсонгүй.');
  // Дэлгэц дээр харсан төлөв нь өөрчлөгдсөн: дахин дарсан даралт хоёр дахь алхам буцаахгүй.
  if (options.from && order.status !== options.from) {
    throw conflict(`Захиалга аль хэдийн «${ORDER_STATUS_LABEL[order.status]}» төлөвтэй байна. Шалгаад дахин дарна уу.`, { code: 'STATUS_CHANGED', status: order.status });
  }
  if (order.deletedAt && !options.restoreDeleted) throw conflict('Устгасан захиалгын төлөв буцаах боломжгүй.');

  if (order.status === 'IN_TRANSIT' || order.status === 'IN_BATCH') {
    throw conflict('Замд эсэхийг ачааны багц шийднэ. Буцаах бол барааг нь багцаас хасна уу.', { code: 'TRANSIT_BY_BATCH' });
  }
  if (order.status === 'CONFIRMED') {
    if (isProductPaid(order)) throw conflict('Төлбөр бүтэн орсон тул «Захиалсан» хэвээр байна. Төлбөрийг буруу бүртгэсэн бол «Буруу бүртгэсэн»-ээр залруулна уу.', { code: 'ORDER_PAID' });
    assertMayPlace(options.role);
  }

  let to: OrderStatus | null = null;
  if (order.status === 'CANCELLED') {
    to = await previousStatusFromAudit(tx, orderId);
    if (!to || to === 'CANCELLED') {
      throw conflict('Цуцлахаас өмнөх төлөвийг олсонгүй. Гараар засаарай.');
    }
  } else {
    to = previousInFlow(order.status);
    if (!to) {
      throw conflict(`"${ORDER_STATUS_LABEL[order.status]}" төлвөөс буцаах боломжгүй.`);
    }
  }

  const from = order.status;
  const data: Prisma.OrderUpdateInput = { status: to };
  const qtyBefore = await tx.orderItem.findMany({
    where: { orderId, cancelledAt: null },
    select: { id: true, qty: true, arrivedQty: true, handedOverQty: true, handedOverAt: true, cancelledAt: true },
  });

  // Одоогийн төлвийн огноог цэвэрлэнэ.
  const clearField = STATUS_TIMESTAMP[from];
  if (clearField) (data as Record<string, unknown>)[clearField] = null;

  // Мөрийн нийцүүлэлт
  if (from === 'HANDED_OVER') {
    const live = await tx.orderItem.findMany({
      where: { orderId, cancelledAt: null },
      select: { qty: true, arrivedQty: true, handedOverQty: true, handedOverAt: true, cancelledAt: true },
    });
    if (live.some((item) => handedQtyOf(item) > 0)) {
      throw conflict('Олгосон барааны түүхийг төлөв буцаалтаар устгахгүй. Бараа буцаалтын хуудсаар бүртгэнэ.', {
        code: 'HANDOVER_REVERT_BLOCKED',
      });
    }
  }
  if (from === 'ARRIVED') {
    const live = await tx.orderItem.findMany({
      where: { orderId, cancelledAt: null },
      select: { qty: true, arrivedQty: true, handedOverQty: true, handedOverAt: true, cancelledAt: true },
    });
    if (live.some((item) => handedQtyOf(item) > 0)) {
      throw conflict('Олгосон ширхэгтэй захиалгын ирсэн төлвийг буцаахгүй. Бараа буцаалтын хуудсаар бүртгэнэ.', {
        code: 'ARRIVAL_REVERT_BLOCKED',
      });
    }
    await assertNotWithCourier(tx, orderId);
    // Аваагүй мөрүүдийн arrivedAt-ийг арилгана (буцааж «хүлээж» болгоно).
    await tx.orderItem.updateMany({
      where: { orderId, cancelledAt: null, handedOverQty: 0, handedOverAt: null },
      data: { arrivedAt: null, arrivedQty: 0 },
    });
    data.arrivalNotifiedAt = null;
  }
  if (from === 'CONFIRMED' && to === 'NEW') {
    // Бэлэн барааны arrivedAt-ийг баталгаажуулахад тавьсан тул буцаана.
    await tx.orderItem.updateMany({
      where: {
        orderId,
        cancelledAt: null,
        handedOverQty: 0,
        handedOverAt: null,
        round: { closeAt: null },
      },
      data: { arrivedAt: null, arrivedQty: 0 },
    });
    data.arrivalNotifiedAt = null;
    data.placedByAdminAt = null;
    data.placedByAdmin = null;
    if (order.batchId) data.batch = { disconnect: true };
  }
  if (from === 'CANCELLED') {
    data.cancelledAt = null;
    data.deletedAt = null;
    await reholdOrderReadyStock(tx, orderId);
    await takeBackFromCart(tx, orderId);
  }

  const next = await tx.order.update({ where: { id: orderId }, data });

  const qtyAfter = await tx.orderItem.findMany({
    where: { orderId, cancelledAt: null },
    select: { id: true, qty: true, arrivedQty: true, handedOverQty: true },
  });

  await audit(
    {
      actor: options.actor,
      action: 'STATUS_REVERT',
      entity: 'Order',
      entityId: orderId,
      before: {
        status: from,
        items: qtyBefore.map((item) => ({
          id: item.id,
          qty: item.qty,
          arrivedQty: item.arrivedQty,
          handedOverQty: handedQtyOf(item),
        })),
      },
      after: {
        status: to,
        reason: options.reason ?? 'Админ буцаасан',
        items: qtyAfter.map((item) => ({
          id: item.id,
          qty: item.qty,
          arrivedQty: item.arrivedQty,
          handedOverQty: item.handedOverQty,
        })),
      },
    },
    tx,
  );

  // Ирэлтийг буцаасан, цуцалсныг сэргээсэн захиалга замд байгаа эсэх нь одоогийн багцаараа.
  if (to === 'NEW') return next;
  await syncTransit(tx, [orderId], { actor: options.actor, reason: 'Төлөв буцаасны дараах багц' });
  return freshOrder(tx, orderId);
}

async function previousStatusFromAudit(
  tx: Prisma.TransactionClient,
  orderId: string,
): Promise<OrderStatus | null> {
  const logs = await tx.auditLog.findMany({
    where: { entity: 'Order', entityId: orderId, action: { in: ['STATUS_CHANGE', 'STATUS_REVERT'] } },
    orderBy: { createdAt: 'desc' },
    take: 20,
  });
  for (const log of logs) {
    const after = log.after as { status?: string } | null;
    if (after?.status === 'CANCELLED') {
      const before = log.before as { status?: OrderStatus } | null;
      if (before?.status && before.status !== 'CANCELLED') return before.status;
    }
  }
  return null;
}

/**
 * Захиалга аль багцад орох ёстойг тодорхойлно.
 *
 * Идэвхтэй, урьдчилсан (closeAt заасан) мөрүүдийн тойргууд бүгд НЭГ багцад
 * харьяалагдаж, тэр багц нь захиалга хүлээн авах шатандаа байвал тэр багцын
 * id-г буцаана. Бусад тохиолдолд null — одоогийн гар аргын урсгал хэвээр.
 */
export async function batchForOrder(
  tx: Prisma.TransactionClient,
  orderId: string,
): Promise<string | null> {
  const items = await tx.orderItem.findMany({
    where: { orderId, cancelledAt: null },
    select: { round: { select: { batchId: true, closeAt: true } } },
  });

  const preorder = items.filter((i) => i.round.closeAt !== null);
  if (preorder.length === 0) return null;

  const batchIds = new Set(preorder.map((i) => i.round.batchId));
  if (batchIds.size !== 1) return null;
  const [batchId] = batchIds;
  if (!batchId) return null;

  const batch = await tx.batch.findFirst({
    where: { id: batchId, deletedAt: null, stage: 'IN_TRANSIT' },
    select: { id: true },
  });
  return batch?.id ?? null;
}

/** Мөрүүдийг бүтнээр ирсэн гэж тэмдэглэнэ (arrivedQty = qty). */
async function stampItemsFullyArrived(
  tx: Prisma.TransactionClient,
  where: Prisma.OrderItemWhereInput,
  now: Date,
): Promise<number> {
  const items = await tx.orderItem.findMany({
    where,
    select: { id: true, qty: true },
  });
  if (items.length === 0) return 0;
  for (const item of items) {
    await tx.orderItem.update({
      where: { id: item.id },
      data: { arrivedAt: now, arrivedQty: item.qty },
    });
  }
  return items.length;
}

/** Бэлэн барааны мөрүүдийг ирсэн гэж тэмдэглэнэ (closeAt null). */
export async function markReadyItemsArrived(
  tx: Prisma.TransactionClient,
  orderId: string,
  now = new Date(),
): Promise<number> {
  return stampItemsFullyArrived(
    tx,
    {
      orderId,
      cancelledAt: null,
      arrivedAt: null,
      round: { closeAt: null },
    },
    now,
  );
}

/**
 * Багцын тойргийн бүх мөрийг бүтнээр ирсэн гэж тэмдэглэнэ.
 * Нөлөөлсөн захиалгын id-уудыг буцаана.
 */
export async function markItemsArrivedForBatch(
  tx: Prisma.TransactionClient,
  batchId: string,
  now = new Date(),
): Promise<string[]> {
  const items = await tx.orderItem.findMany({
    where: {
      cancelledAt: null,
      arrivedAt: null,
      round: { batchId },
    },
    select: { id: true, orderId: true, qty: true },
  });
  if (items.length === 0) return [];

  for (const item of items) {
    await tx.orderItem.update({
      where: { id: item.id },
      data: { arrivedAt: now, arrivedQty: item.qty },
    });
  }

  return [...new Set(items.map((i) => i.orderId))];
}

/**
 * Ирсэн мөртэй захиалгуудыг `ARRIVED` хүртэл ахиулна (алхам алхмаар).
 * Аль хэдийн ARRIVED/HANDED_OVER/CANCELLED бол алгасна.
 */
export async function promoteOrdersToArrived(
  tx: Prisma.TransactionClient,
  orderIds: string[],
  actor: string,
  reason: string,
  now = new Date(),
): Promise<string[]> {
  if (orderIds.length === 0) return [];

  const orders = await tx.order.findMany({
    where: {
      id: { in: orderIds },
      deletedAt: null,
      status: { notIn: ['ARRIVED', 'HANDED_OVER', 'CANCELLED'] },
    },
    select: { id: true, code: true, status: true },
  });

  const promoted: string[] = [];
  for (const order of orders) {
    const steps = stepsToStatus(order.status, 'ARRIVED');
    if (steps.length === 0) continue;

    let current = order.status;
    const timestamps: Record<string, Date> = {};
    for (const step of steps) {
      if (!canTransition(current, step)) {
        throw conflict(
          `Захиалгыг «${ORDER_STATUS_LABEL[step]}» руу шилжүүлэх боломжгүй.`,
          { orderCode: order.code, from: current, to: step },
        );
      }
      const field = STATUS_TIMESTAMP[step];
      if (field) timestamps[field as string] = now;
      current = step;
    }

    await tx.order.update({
      where: { id: order.id },
      data: { status: 'ARRIVED', ...timestamps },
    });
    await audit(
      {
        actor,
        action: 'STATUS_CHANGE',
        entity: 'Order',
        entityId: order.id,
        before: { status: order.status },
        after: { status: 'ARRIVED', reason },
      },
      tx,
    );
    promoted.push(order.id);
  }
  return promoted;
}

