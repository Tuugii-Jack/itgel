import type { Batch, BatchStage, OrderStatus, Prisma } from '@prisma/client';
import { prisma } from '../prisma.js';
import { audit } from '../lib/audit.js';
import { conflict, notFound } from '../lib/errors.js';
import {
  BATCH_STAGE_LABEL,
  canEditBatchComposition,
  canTransition,
  nextBatchStage,
  ORDER_STATUS_LABEL,
  orderStatusForBatchStage,
  previousBatchStage,
  stepsToStatus,
} from '../lib/orderStatus.js';
import { isOrdered } from '../modules/orders/state.js';
import { syncTransit } from '../modules/orders/transit.js';
import { lockedTransaction } from '../lib/retryDeadlock.js';
import { releaseArrivals } from './arrivals.js';
import { recalcOrdersTotals } from './money.js';
import { lowerStorageFees } from './storageFee.js';
import { lockOrders, lockRounds } from '../lib/orderLock.js';
import { qtyWithCourier, WITH_COURIER_WORDS } from '../modules/deliveries/withCourier.js';

/** Төлөв бүрийн огноог тэмдэглэх талбар. */
const STATUS_TIMESTAMP: Partial<Record<OrderStatus, string>> = {
  CONFIRMED: 'confirmedAt',
  IN_BATCH: 'inBatchAt',
  IN_TRANSIT: 'inTransitAt',
  ARRIVED: 'arrivedAt',
  HANDED_OVER: 'handedOverAt',
  CANCELLED: 'cancelledAt',
};

/** `isOrdered` шалгахад хэрэгтэй талбарууд. */
const ORDERED_SELECT = { status: true, subtotal: true, paidAmount: true, refundedAmount: true, leasingFee: true, shopPaidAmount: true } as const;

/** Багцад холбохдоо/салгахдаа хөндөхгүй захиалгын төлөв. */
const FROZEN_ORDER_STATUSES: OrderStatus[] = ['CANCELLED', 'HANDED_OVER'];

export type Tx = Prisma.TransactionClient;

/**
 * Багцын захиалгууд = `Order.batchId` ЭСВЭЛ багцын тойрогт захиалсан мөртэй.
 * Барааны «X ш · Y хүн» тоотой ижил хамрах хүрээ — жагсаалт зөрөхгүй.
 *
 * `omitted: false` (анхдагч) — идэвхтэй (шилжилтэнд орох).
 * `omitted: true` — багцаас хассан (төлбөр дутуу гэх мэт).
 * `omitted: 'all'` — хоёулаа.
 */
export async function findOrderIdsForBatch(
  tx: Tx | typeof prisma,
  batchId: string,
  roundIds?: string[],
  omitted: boolean | 'all' = false,
): Promise<string[]> {
  const rounds =
    roundIds ??
    (
      await tx.productRound.findMany({
        where: { batchId, deletedAt: null },
        select: { id: true },
      })
    ).map((r) => r.id);

  const omitFilter =
    omitted === 'all'
      ? {}
      : omitted
        ? { batchOmittedAt: { not: null } }
        : { batchOmittedAt: null };

  // Идэвхтэй жагсаалтад захиалсан бүгд орно: төлсөн, ADMIN оруулсан, засварын зөрүүтэй. Үлдэгдэл багцаас хасах ёсгүй.
  const paidSelect = {
    id: true,
    status: true,
    subtotal: true,
    paidAmount: true,
    refundedAmount: true,
    leasingFee: true,
    shopPaidAmount: true,
  } as const;

  const byBatch = await tx.order.findMany({
    where: {
      batchId,
      deletedAt: null,
      status: { not: 'CANCELLED' },
      ...omitFilter,
    },
    select: paidSelect,
  });

  const byRound =
    rounds.length === 0
      ? []
      : await tx.order.findMany({
          where: {
            deletedAt: null,
            status: { not: 'CANCELLED' },
            ...omitFilter,
            items: { some: { roundId: { in: rounds }, cancelledAt: null } },
          },
          select: paidSelect,
        });

  const merged = [...byBatch, ...byRound];
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const order of merged) {
    if (seen.has(order.id)) continue;
    seen.add(order.id);
    if (omitted !== true && !isOrdered(order)) continue;
    ids.push(order.id);
  }
  return ids;
}

/** Гаргалтыг захиалгуудтай нь өөрчлөхийн өмнө: эхлээд захиалгууд, дараа нь гаргалтууд (`orderLock.ts`-ийн дараалал). */
export async function lockRoundsWithOrders(tx: Tx, roundIds: string[]): Promise<void> {
  const items = await tx.orderItem.findMany({
    where: { roundId: { in: roundIds }, cancelledAt: null, order: { deletedAt: null, status: { notIn: FROZEN_ORDER_STATUSES } } },
    select: { orderId: true },
  });
  await lockOrders(tx, items.map((item) => item.orderId));
  await lockRounds(tx, roundIds);
}

/** Тойргийн захиалсан (`isOrdered`) захиалгуудыг багцад хавсаргана. */
export async function attachOrdersForRound(
  tx: Tx,
  roundId: string,
  batchId: string,
): Promise<number> {
  const items = await tx.orderItem.findMany({
    where: {
      roundId,
      cancelledAt: null,
      order: {
        deletedAt: null,
        status: { notIn: FROZEN_ORDER_STATUSES },
        OR: [{ batchId: null }, { batchId }],
      },
    },
    select: { orderId: true },
  });
  const candidateIds = [...new Set(items.map((i) => i.orderId))];
  if (candidateIds.length === 0) return 0;

  const paidOrders = await tx.order.findMany({
    where: {
      id: { in: candidateIds },
      deletedAt: null,
      status: { notIn: FROZEN_ORDER_STATUSES },
      OR: [{ batchId: null }, { batchId }],
    },
    select: { id: true, status: true, batchId: true, subtotal: true, paidAmount: true, refundedAmount: true, leasingFee: true, shopPaidAmount: true },
  });
  const paid = paidOrders.filter(isOrdered);
  // Багцын хуудас нээх бүрд дуудагддаг: аль хэдийн хавсаргасан захиалгыг дахин бичиж, төлбөрийг нь хүлээлгэхгүй.
  const orderIds = paid.filter((o) => o.batchId !== batchId).map((o) => o.id);
  const linked = paid.length - orderIds.length;
  if (orderIds.length === 0) return linked;
  await lockOrders(tx, orderIds);

  const result = await tx.order.updateMany({
    where: {
      id: { in: orderIds },
      deletedAt: null,
      status: { notIn: FROZEN_ORDER_STATUSES },
      OR: [{ batchId: null }, { batchId }],
    },
    data: { batchId },
  });
  return linked + result.count;
}

/**
 * Багцын шатанд тохирох захиалгын төлөв рүү ахиулна (жишээ: IN_TRANSIT).
 * Гаргалт холбосны дараа дуудна.
 */
export async function promoteOrdersForBatchStage(
  tx: Tx,
  batchId: string,
  stage: Batch['stage'],
  actor: string,
  orderIds: string[],
): Promise<number> {
  const target = orderStatusForBatchStage(stage);
  if (!target || orderIds.length === 0) return 0;

  await lockOrders(tx, orderIds);
  const orders = await tx.order.findMany({
    where: { id: { in: orderIds }, deletedAt: null, status: { notIn: FROZEN_ORDER_STATUSES } },
    select: { id: true, code: true, status: true },
  });

  const now = new Date();
  let moved = 0;
  const groups = new Map<OrderStatus, typeof orders>();
  for (const order of orders) {
    const list = groups.get(order.status) ?? [];
    list.push(order);
    groups.set(order.status, list);
  }

  for (const [from, group] of groups) {
    const sample = group[0];
    if (!sample) continue;
    const steps = stepsToStatus(from, target);
    if (steps.length === 0) continue;

    let current = from;
    const timestamps: Record<string, Date> = {};
    for (const step of steps) {
      if (!canTransition(current, step)) {
        throw conflict(
          `Захиалгыг «${ORDER_STATUS_LABEL[step]}» руу шилжүүлэх боломжгүй.`,
          { orderCode: sample.code, from: current, to: step },
        );
      }
      const field = STATUS_TIMESTAMP[step];
      if (field) timestamps[field] = now;
      current = step;
    }

    await tx.order.updateMany({
      where: { id: { in: group.map((o) => o.id) } },
      data: { status: target, batchId, ...timestamps },
    });

    await tx.auditLog.createMany({
      data: group.map((order) => ({
        actor,
        action: 'STATUS_CHANGE',
        entity: 'Order',
        entityId: order.id,
        before: { status: from },
        after: {
          status: target,
          reason: `Багц → ${BATCH_STAGE_LABEL[stage]}`,
        },
      })),
    });
    moved += group.length;
  }
  return moved;
}

/**
 * Тойрог багцаас салахад: зөвхөн энэ тойргоор багцад орсон захиалгын batchId-г цэвэрлэнэ (бусад тойрог нь тэр багцад үлдээсэн
 * бол үлдээнэ). Хоосорсон захиалга өөр ачаанд бараатай бол тэр ачаанд нь холбогдоно.
 */
export async function detachOrdersForRound(
  tx: Tx,
  roundId: string,
  batchId: string,
): Promise<number> {
  const items = await tx.orderItem.findMany({
    where: {
      roundId,
      cancelledAt: null,
      order: { deletedAt: null, status: { notIn: FROZEN_ORDER_STATUSES }, OR: [{ batchId }, { batchId: null }] },
    },
    select: { orderId: true },
  });
  const candidateIds = [...new Set(items.map((i) => i.orderId))];
  if (candidateIds.length === 0) return 0;

  // Захиалгын бусад бараа аль ачаанд байгаа вэ.
  const others = await tx.orderItem.findMany({
    where: {
      orderId: { in: candidateIds },
      cancelledAt: null,
      roundId: { not: roundId },
      round: { batchId: { not: null }, deletedAt: null, batch: { deletedAt: null } },
    },
    select: { orderId: true, round: { select: { batchId: true } } },
    orderBy: { id: 'asc' },
  });
  const keep = new Set(others.filter((i) => i.round.batchId === batchId).map((i) => i.orderId));
  const clearIds = candidateIds.filter((id) => !keep.has(id));
  if (clearIds.length === 0) return 0;

  await lockOrders(tx, clearIds);
  const result = await tx.order.updateMany({
    where: {
      id: { in: clearIds },
      batchId,
      status: { notIn: FROZEN_ORDER_STATUSES },
    },
    data: { batchId: null },
  });

  const next = new Map<string, string[]>(), placed = new Set(keep);
  for (const { orderId, round } of others) {
    if (placed.has(orderId)) continue;
    placed.add(orderId);
    next.set(round.batchId!, [...(next.get(round.batchId!) ?? []), orderId]);
  }
  if (next.size > 0) {
    const ordered = new Set((await tx.order.findMany({ where: { id: { in: [...next.values()].flat() }, batchId: null, batchOmittedAt: null }, select: { id: true, ...ORDERED_SELECT } })).filter(isOrdered).map((o) => o.id));
    for (const [other, ids] of next) await tx.order.updateMany({ where: { id: { in: ids.filter((id) => ordered.has(id)) }, batchId: null }, data: { batchId: other } });
  }
  return result.count;
}

/**
 * Багцын ETA-г холбоотой захиалгын мөрүүдийн ирэх огноонд хуулна.
 * ETA байхгүй бол хөндөхгүй — хаагдах өдөр + хоногоор таамаг бодохгүй.
 */
export async function resyncArrivalsForBatch(
  tx: Tx,
  batch: Pick<Batch, 'id'> & { etaFrom?: Date | null; etaTo?: Date | null },
): Promise<number> {
  let etaFrom = batch.etaFrom ?? null;
  let etaTo = batch.etaTo ?? null;
  if (batch.etaFrom === undefined && batch.etaTo === undefined) {
    const row = await tx.batch.findUnique({
      where: { id: batch.id },
      select: { etaFrom: true, etaTo: true },
    });
    etaFrom = row?.etaFrom ?? null;
    etaTo = row?.etaTo ?? null;
  }
  if (!etaFrom && !etaTo) return 0;

  const from = etaFrom ?? etaTo!;
  const to = etaTo ?? etaFrom!;
  const rounds = await tx.productRound.findMany({
    where: { batchId: batch.id, deletedAt: null },
    select: { id: true },
  });

  let updated = 0;
  for (const round of rounds) {
    const result = await tx.orderItem.updateMany({
      where: {
        roundId: round.id,
        cancelledAt: null,
        order: {
          deletedAt: null,
          status: { notIn: FROZEN_ORDER_STATUSES },
        },
      },
      data: { arriveFrom: from, arriveTo: to },
    });
    updated += result.count;
  }
  return updated;
}

export interface AdvanceResult {
  batch: Batch;
  ordersMoved: number;
  /** Аль хэдийн зорилтод хүрсэн тул хөдлөөгүй захиалга. */
  ordersSkipped: number;
}

/**
 * `from` — ажилтны дэлгэц дээр харсан шат. Хариу нь тасарсны дараа дахин дарсан, эсвэл өөр ажилтан түрүүлсэн бол хоёр дахь
 * алхам хийхгүй. Багцын мөрийг түгжсэн тул зэрэг ирсэн хүсэлт ч дараалж шалгагдана.
 */
async function assertStage(tx: Tx, batchId: string, from: BatchStage | undefined): Promise<void> {
  const [row] = await tx.$queryRaw<{ stage: BatchStage }[]>`SELECT stage FROM "Batch" WHERE id = ${batchId} FOR NO KEY UPDATE`;
  if (row && from && row.stage !== from) {
    throw conflict(`Багц аль хэдийн «${BATCH_STAGE_LABEL[row.stage]}» шатанд байна. Шалгаад дахин дарна уу.`, { code: 'STAGE_CHANGED', stage: row.stage });
  }
}

/**
 * Багцыг дараагийн шат руу ахиулна.
 *
 * Багц ба доторх захиалга НЭГ транзакцад шилжинэ.
 * Агуулахад ороход захиалга автоматаар ARRIVED болохгүй — ирсэн тоог
 * сонголт бүрээр бүртгэсний дараа FIFO-оор хуваарилагдана.
 */
export async function advanceBatch(batchId: string, actor: string, from?: BatchStage): Promise<AdvanceResult> {
  return lockedTransaction(async (tx) => {
    await assertStage(tx, batchId, from);
    const batch = await tx.batch.findFirst({
      where: { id: batchId, deletedAt: null },
      include: {
        rounds: { where: { deletedAt: null }, select: { id: true } },
      },
    });
    if (!batch) throw notFound('Багц олдсонгүй.');

    // Тойрогт захиалсан ч batchId-гүй захиалгуудыг эхлээд хавсаргана.
    for (const round of batch.rounds) {
      await attachOrdersForRound(tx, round.id, batch.id);
    }

    const orderIds = await findOrderIdsForBatch(
      tx,
      batch.id,
      batch.rounds.map((r) => r.id),
    );
    await lockOrders(tx, orderIds);
    const orders = await tx.order.findMany({
      where: { id: { in: orderIds } },
      select: { id: true, code: true, status: true },
    });

    const next = nextBatchStage(batch.stage);
    if (!next) throw conflict('Багц эцсийн шатанд байна.');

    const updatedBatch = await tx.batch.update({
      where: { id: batch.id },
      data: { stage: next },
    });

    const target = orderStatusForBatchStage(next);
    let moved = 0;
    let skipped = 0;
    const now = new Date();

    if (target) {

      // Ижил төлөвтэй захиалгуудыг бүлэглэж, бүлэг бүрд ганц updateMany +
      // createMany хийнэ. Захиалга бүрд тусдаа хоёр бичилт хийвэл том багц
      // ахиулахад олон секунд зарцуулагддаг байсан.
      const groups = new Map<OrderStatus, typeof orders>();
      for (const order of orders) {
        const list = groups.get(order.status) ?? [];
        list.push(order);
        groups.set(order.status, list);
      }

      for (const [from, group] of groups) {
        const sample = group[0];
        if (!sample) continue;
        const steps = stepsToStatus(from, target);
        if (steps.length === 0) {
          skipped += group.length;
          continue;
        }

        // Гинжин алхам бүр зөвшөөрөгдсөн эсэхийг шалгана — бүлэг доторх
        // захиалгууд ижил төлөвтэй тул нэг л удаа шалгахад хангалттай.
        let current = from;
        const timestamps: Record<string, Date> = {};
        for (const step of steps) {
          if (!canTransition(current, step)) {
            throw conflict(
              `Захиалгыг «${ORDER_STATUS_LABEL[step]}» руу шилжүүлэх боломжгүй.`,
              { orderCode: sample.code, from: current, to: step },
            );
          }
          const field = STATUS_TIMESTAMP[step];
          if (field) timestamps[field] = now;
          current = step;
        }

        await tx.order.updateMany({
          where: { id: { in: group.map((o) => o.id) } },
          data: { status: target, batchId: batch.id, ...timestamps },
        });

        await tx.auditLog.createMany({
          data: group.map((order) => ({
            actor,
            action: 'STATUS_CHANGE',
            entity: 'Order',
            entityId: order.id,
            before: { status: from },
            after: {
              status: target,
              reason: `Багц "${batch.name}" → ${BATCH_STAGE_LABEL[next]}`,
            },
          })),
        });

        moved += group.length;
      }
    } else {
      skipped = orders.length;
    }

    // Ирсэн тоог сонголт бүрээр бүртгэх хүртэл захиалга ARRIVED болохгүй.

    await audit(
      {
        actor,
        action: 'ADVANCE',
        entity: 'Batch',
        entityId: batch.id,
        before: { stage: batch.stage },
        after: { stage: next, ordersMoved: moved, ordersSkipped: skipped },
      },
      tx,
    );

    return { batch: updatedBatch, ordersMoved: moved, ordersSkipped: skipped };
  });
}

/**
 * Багцыг нэг алхам буцаана (админ санамсаргүй урагшлуулсан үед).
 * Хүлээлгэн өгсөн / цуцлагдсан захиалгыг хөндөхгүй.
 */
export async function revertBatch(batchId: string, actor: string, from?: BatchStage): Promise<AdvanceResult> {
  return lockedTransaction(async (tx) => {
    await assertStage(tx, batchId, from);
    const batch = await tx.batch.findFirst({
      where: { id: batchId, deletedAt: null },
      include: {
        rounds: { where: { deletedAt: null }, select: { id: true } },
      },
    });
    if (!batch) throw notFound('Багц олдсонгүй.');

    const prev = previousBatchStage(batch.stage);
    if (!prev) throw conflict('Багц эхний шатанд байна — буцаах боломжгүй.');

    const orderIds = await findOrderIdsForBatch(
      tx,
      batch.id,
      batch.rounds.map((r) => r.id),
    );
    await lockOrders(tx, orderIds);
    const orders = await tx.order.findMany({
      where: { id: { in: orderIds } },
      select: { id: true, code: true, status: true },
    });

    const fromStage = batch.stage;

    const updatedBatch = await tx.batch.update({
      where: { id: batch.id },
      data: { stage: prev },
    });

    let moved = 0;
    let skipped = 0;

    // Агуулахаас буцах: FIFO-оор ирсэн гэж тэмдэглэсэн захиалгыг зам дээр буцаана.
    if (fromStage === 'AT_WAREHOUSE') {
      if ((await qtyWithCourier(tx, { round: { batchId: batch.id } })).size > 0) throw conflict(`Энэ багцын зарим бараа ${WITH_COURIER_WORDS}`, { code: 'WITH_COURIER' });
      const movable = orders.filter((o) => o.status === 'ARRIVED');
      skipped = orders.length - movable.length;

      if (movable.length > 0) {
        await tx.order.updateMany({
          where: { id: { in: movable.map((o) => o.id) } },
          data: { status: 'IN_TRANSIT', arrivedAt: null, arrivalNotifiedAt: null },
        });

        await tx.auditLog.createMany({
          data: movable.map((order) => ({
            actor,
            action: 'STATUS_REVERT',
            entity: 'Order',
            entityId: order.id,
            before: { status: 'ARRIVED' },
            after: {
              status: 'IN_TRANSIT',
              reason: `Багц "${batch.name}" ← ${BATCH_STAGE_LABEL[prev]}`,
            },
          })),
        });
        moved = movable.length;
      }

      const back = await tx.orderItem.findMany({
        where: {
          cancelledAt: null,
          handedOverAt: null,
          round: { batchId: batch.id },
          order: {
            deletedAt: null,
            status: { notIn: FROZEN_ORDER_STATUSES },
          },
        },
        select: { id: true, orderId: true, arrivedQty: true },
      });
      const now = new Date(), touched = [...new Set(back.map((item) => item.orderId))];
      await tx.orderItem.updateMany({ where: { id: { in: back.map((item) => item.id) } }, data: { arrivedAt: null, arrivedQty: 0 } });
      await releaseArrivals(tx, back.map((item) => ({ orderItemId: item.id, qty: item.arrivedQty })), { waiting: true, now, undoneBy: actor });
      await lowerStorageFees(tx, touched, now);
      await recalcOrdersTotals(tx, touched);
    } else {
      skipped = orders.length;
    }

    await audit(
      {
        actor,
        action: 'REVERT',
        entity: 'Batch',
        entityId: batch.id,
        before: { stage: fromStage },
        after: { stage: prev, ordersMoved: moved, ordersSkipped: skipped },
      },
      tx,
    );

    return { batch: updatedBatch, ordersMoved: moved, ordersSkipped: skipped };
  });
}

/**
 * Багцаас захиалга хасах (Зам дээр байхад төлбөр дутууг урагшлуулахгүй).
 * batchId хэвээр үлдээнэ — төлбөр орвол дахин оруулна.
 */
export async function omitOrderFromBatch(
  batchId: string,
  orderId: string,
  actor: string,
): Promise<void> {
  await lockedTransaction(async (tx) => {
    const batch = await tx.batch.findFirst({ where: { id: batchId, deletedAt: null } });
    if (!batch) throw notFound('Багц олдсонгүй.');
    if (!canEditBatchComposition(batch.stage)) {
      throw conflict('Агуулахад орсон багцаас захиалга хасах боломжгүй.');
    }

    const order = await tx.order.findFirst({
      where: { id: orderId, deletedAt: null, status: { not: 'CANCELLED' } },
    });
    if (!order) throw notFound('Захиалга олдсонгүй.');
    if (order.batchOmittedAt) throw conflict('Захиалга аль хэдийн хассан.');

    const onBatch =
      order.batchId === batchId ||
      (await tx.orderItem.count({
        where: {
          orderId,
          cancelledAt: null,
          round: { batchId, deletedAt: null },
        },
      })) > 0;
    if (!onBatch) throw conflict('Энэ захиалга энэ багцад хамаарахгүй.');

    await tx.order.update({
      where: { id: orderId },
      data: {
        batchId: batchId,
        batchOmittedAt: new Date(),
      },
    });
    await syncTransit(tx, [orderId], { actor, reason: 'Багцаас хассан' });

    await audit(
      {
        actor,
        action: 'BATCH_OMIT',
        entity: 'Order',
        entityId: orderId,
        before: { batchId: order.batchId, batchOmittedAt: null },
        after: { batchId, batchOmittedAt: true, code: order.code },
      },
      tx,
    );
  });
}

/**
 * Хассан захиалгыг дахин оруулах — төлбөр бүрэн (эсвэл илүү) орсон үед.
 * Хоцорсон төлбөр ч хүлээн авна.
 */
export async function reinstateOrderInBatch(
  batchId: string,
  orderId: string,
  actor: string,
): Promise<void> {
  await lockedTransaction(async (tx) => {
    const batch = await tx.batch.findFirst({ where: { id: batchId, deletedAt: null } });
    if (!batch) throw notFound('Багц олдсонгүй.');
    if (batch.stage === 'DONE') {
      throw conflict('Дууссан багцад дахин оруулах боломжгүй.');
    }

    const order = await tx.order.findFirst({
      where: { id: orderId, deletedAt: null, batchId, batchOmittedAt: { not: null } },
    });
    if (!order) throw notFound('Хассан захиалга олдсонгүй.');

    if (!isOrdered(order)) {
      throw conflict(
        `Барааны төлбөр дутуу. Мөнгө бүрэн орсны дараа, эсвэл ADMIN «Захиалсан»-д оруулсны дараа дахин оруулна.`,
        { dueAmount: order.dueAmount },
      );
    }

    await tx.order.update({
      where: { id: orderId },
      data: { batchOmittedAt: null },
    });
    await syncTransit(tx, [orderId], { actor, reason: 'Багцад дахин оруулсан' });

    await audit(
      {
        actor,
        action: 'BATCH_REINSTATE',
        entity: 'Order',
        entityId: orderId,
        before: { batchOmittedAt: order.batchOmittedAt },
        after: { batchOmittedAt: null, code: order.code, latePayment: true },
      },
      tx,
    );
  });
}
