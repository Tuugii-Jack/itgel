import type { Prisma } from '@prisma/client';
import { AppError } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import { unpaidAutoDeleteWhere } from '../lib/unpaidCancel.js';
import { lockFreeOrders, lockOrders, lockRounds } from '../lib/orderLock.js';
import {
  commitReadyStock,
  consumeReadyStock,
  releaseReadyStock,
  reserveReadyStock,
  restoreReadyStock,
  selectionsFromItem,
  type ReadyRound,
} from './readyStock.js';

function holdOf(value: string | null | undefined): string {
  return value || 'NONE';
}

type Tx = Prisma.TransactionClient;

export async function setItemHold(tx: Tx, itemId: string, stockHold: string, stockShortfall = false) {
  await tx.orderItem.update({
    where: { id: itemId },
    data: { stockHold, stockShortfall },
  });
}

const WITH_ROUND = { round: { include: { skuStocks: true, product: { select: { name: true } } } } } satisfies Prisma.OrderItemInclude;

/** Захиалгын бэлэн барааны мөрүүд. Захиалга нь түгжигдсэн байна; гаргалтуудыг нь бүгдийг эхэлж түгжээд дараа нь уншина. */
async function lockedReadyItems(tx: Tx, where: Prisma.OrderItemWhereInput) {
  const ready = { ...where, round: { closeAt: null } };
  const rounds = await tx.orderItem.findMany({ where: ready, select: { roundId: true } });
  if (rounds.length === 0) return [];
  await lockRounds(tx, rounds.map((row) => row.roundId));
  return tx.orderItem.findMany({ where: ready, include: WITH_ROUND });
}

/** Хэд хэдэн захиалгын бэлэн барааны гаргалтыг нэг дор түгжинэ. Захиалгууд аль хэдийн түгжигдсэн үед. */
export async function lockReadyRounds(tx: Tx, orderIds: string[]): Promise<void> {
  const rows = await tx.orderItem.findMany({ where: { orderId: { in: orderIds }, cancelledAt: null, round: { closeAt: null } }, select: { roundId: true } });
  await lockRounds(tx, rows.map((row) => row.roundId));
}

/**
 * Хугацаа дууссан төлөөгүй нөөцийг худалдан авах боломжтой болгоно.
 * Түгжээ: эхлээд тэр захиалгууд, дараа нь гаргалтууд. Дуудагч нь гаргалт түгжихээс ӨМНӨ дуудна.
 * Захиалгыг цуцлахгүй — background cron цуцална. Хоцорсон төлбөр RELEASED замаар орно.
 */
export async function releaseExpiredReadyHoldsForRounds(
  tx: Tx,
  roundIds: string[],
  cutoff: Date | null,
  actor = 'system:checkout',
  /** Засаж буй, аль хэдийн түгжсэн захиалга: өөрийнх нь нөөцийг чөлөөлөхгүй, бусдын түгжээг хүлээхгүй. */
  exceptOrderId?: string,
): Promise<number> {
  const ids = [...new Set(roundIds.filter(Boolean))];
  if (!cutoff || ids.length === 0) return 0;
  const expired = {
    cancelledAt: null,
    stockHold: 'RESERVED',
    roundId: { in: ids },
    round: { closeAt: null },
    order: unpaidAutoDeleteWhere(cutoff),
  } satisfies Prisma.OrderItemWhereInput;
  const found = await tx.orderItem.findMany({ where: { ...expired, ...(exceptOrderId && { orderId: { not: exceptOrderId } }) }, select: { orderId: true } });
  if (found.length === 0) return 0;
  let orderIds = [...new Set(found.map((item) => item.orderId))];
  if (exceptOrderId) orderIds = await lockFreeOrders(tx, orderIds);
  else await lockOrders(tx, orderIds);
  await lockRounds(tx, ids);
  // Түгжээ хүлээж байх хооронд төлөгдсөн, цуцлагдсан нь хасагдана.
  const items = await tx.orderItem.findMany({ where: { ...expired, orderId: { in: orderIds } }, include: WITH_ROUND });
  let released = 0;
  for (const item of items) {
    if (holdOf(item.stockHold) !== 'RESERVED' || !item.round || item.round.closeAt !== null) continue;
    await releaseItemReadyStock(tx, item);
    released += 1;
    await audit(
      {
        actor,
        action: 'EXPIRED_HOLD_RELEASE',
        entity: 'OrderItem',
        entityId: item.id,
        after: { orderId: item.orderId, roundId: item.roundId, qty: item.qty },
      },
      tx,
    );
  }
  return released;
}

/**
 * Төлбөр ормогц нөөцийг нэг удаа зарлагадана. Зөвхөн идэвхтэй захиалгын идэвхтэй мөр:
 * цуцлагдсан захиалга, мөрийн бараа зарагдахгүй тул үлдэгдлийг хөдөлгөхгүй.
 */
export async function commitOrderReadyStock(
  tx: Tx,
  order: { id: string; status: string; deletedAt: Date | null },
  actor: string,
): Promise<void> {
  if (order.status === 'CANCELLED' || order.deletedAt) return;
  const items = await lockedReadyItems(tx, { orderId: order.id, cancelledAt: null });

  for (const item of items) {
    if (!item.round || item.round.closeAt !== null) continue;
    const round = item.round;
    const selections = selectionsFromItem(item);

    if (item.stockHold === 'CONSUMED') continue;

    if (holdOf(item.stockHold) === 'RESERVED') {
      await commitReadyStock(tx, round, item.qty, selections);
      await setItemHold(tx, item.id, 'CONSUMED');
      continue;
    }

    if (item.stockHold === 'RELEASED') {
      try {
        await consumeReadyStock(tx, round, item.qty, selections);
        await setItemHold(tx, item.id, 'CONSUMED', false);
        await audit(
          {
            actor,
            action: 'STOCK_CONSUME_LATE',
            entity: 'OrderItem',
            entityId: item.id,
            after: { orderId: order.id, qty: item.qty, late: true },
          },
          tx,
        );
      } catch (error) {
        await setItemHold(tx, item.id, item.stockHold || 'RELEASED', true);
        await tx.moneyException.create({
          data: {
            kind: 'STOCK_SHORTFALL',
            orderId: order.id,
            amount: item.unitPrice * item.qty,
            note: `${item.nameSnapshot}: үлдэгдэл хүрэлцэхгүй. Төлбөр бүртгэгдсэн.`,
            actor,
          },
        });
        if (!(error instanceof AppError) || error.status !== 409) throw error;
        await audit(
          {
            actor,
            action: 'STOCK_SHORTFALL',
            entity: 'OrderItem',
            entityId: item.id,
            after: { orderId: order.id, qty: item.qty },
          },
          tx,
        );
      }
      continue;
    }

    if (item.stockHold === 'NONE') {
      await consumeReadyStock(tx, round, item.qty, selections);
      await setItemHold(tx, item.id, 'CONSUMED');
    }
  }
}

/** Цуцлалт: нөөц чөлөөлөх эсвэл борлуулсныг буцаах. */
export async function releaseOrderReadyStock(tx: Tx, orderId: string): Promise<void> {
  const items = await lockedReadyItems(tx, { orderId, cancelledAt: null, handedOverAt: null });
  for (const item of items) {
    if (!item.round || item.round.closeAt !== null) continue;
    const selections = selectionsFromItem(item);
    if (holdOf(item.stockHold) === 'RESERVED') {
      await releaseReadyStock(tx, item.round, item.qty, selections);
      await setItemHold(tx, item.id, 'RELEASED');
    } else if (holdOf(item.stockHold) === 'CONSUMED' || holdOf(item.stockHold) === 'NONE') {
      await restoreReadyStock(tx, item.round, item.qty, selections);
      await setItemHold(tx, item.id, 'RELEASED');
    }
  }
}

export async function releaseItemReadyStock(
  tx: Tx,
  item: {
    id: string;
    qty: number;
    stockHold: string;
    round: ReadyRound | null;
    selections: unknown;
    size: string | null;
    color: string | null;
  },
): Promise<void> {
  if (!item.round || item.round.closeAt !== null) return;
  const selections = selectionsFromItem(item);
  if (holdOf(item.stockHold) === 'RESERVED') {
    await releaseReadyStock(tx, item.round, item.qty, selections);
    await setItemHold(tx, item.id, 'RELEASED');
  } else if (holdOf(item.stockHold) === 'CONSUMED' || holdOf(item.stockHold) === 'NONE') {
    await restoreReadyStock(tx, item.round, item.qty, selections);
    await setItemHold(tx, item.id, 'RELEASED');
  }
}

/** Цуцлалтыг буцаахад нөөц/борлуулалтыг дахин авна. */
export async function reholdOrderReadyStock(tx: Tx, orderId: string): Promise<void> {
  const items = await lockedReadyItems(tx, { orderId, cancelledAt: null, handedOverAt: null });
  for (const item of items) {
    if (!item.round || item.round.closeAt !== null) continue;
    if (holdOf(item.stockHold) !== 'RELEASED' && holdOf(item.stockHold) !== 'NONE') continue;
    await reserveReadyStock(tx, item.round, item.qty, selectionsFromItem(item));
    await setItemHold(tx, item.id, 'RESERVED');
  }
}
