import { Prisma, type PaymentMethod } from '@prisma/client';
import { prisma } from '../../prisma.js';
import { audit } from '../../lib/audit.js';
import { beginActorIdempotency, hashActorPayload } from '../../lib/actorIdempotency.js';
import { conflict } from '../../lib/errors.js';
import { isLeasingResale } from '../../lib/inventoryOwner.js';
import { leasingHoldsGoods } from '../../lib/leasing.js';
import { handedQtyOf, pickableQtyOf } from '../../lib/itemQty.js';
import { lockOrders } from '../../lib/orderLock.js';
import { sqlTime } from '../../lib/sqlTime.js';
import { FEE_INCLUDE } from '../../lib/arrivedParts.js';
import { getSettingsCached } from '../../services/settings.js';
import { leavingStorageFee } from '../../services/storageFee.js';
import { isProductPaid, shopDueAmount } from '../../services/money.js';
import { recordPaymentWithTotals } from '../../services/payments.js';
import { HANDOVER_PAY_NOTE } from '../../services/handoverHistory.js';
import { promoteOrdersToArrived } from './lifecycle.js';
import { moneyText } from '../../lib/money.js';
import { assertCounterPayment, lockCounterPayment, type CounterCollection } from './counterPayment.js';
import { lockedTransaction } from '../../lib/retryDeadlock.js';
import { qtyWithCourier, stampChosen, toPrepare, WITH_COURIER, WITH_COURIER_WORDS } from '../deliveries/withCourier.js';

export interface HandOverLine {
  itemId: string;
  qty: number;
  expectedHandedQty: number;
}

export interface HandOverCollection {
  collectedAmount?: number;
  method?: PaymentMethod;
  /** complete/delivery: дутуу collectedAmount-ийг shop due-р нөхнө. partial: дутуу = 0. */
  autoCollectDue?: boolean;
  /** Public admin workflows require the customer's QPay payment before handing over. */
  qpayOnly?: boolean;
  /** Дэлгүүрт карт, бэлэн, дансаар авсан бүтэн үлдэгдэл (`counterPayment.ts`). Түгжээний дотор дахин шалгагдана. */
  counter?: CounterCollection;
}

export interface HandOverItemsResult {
  itemCount: number;
  pieceCount: number;
  orderIds: string[];
  completedOrderIds: string[];
  paymentIds: string[];
}

export const HANDOVER_MONEY_SELECT = {
  id: true,
  code: true,
  status: true,
  deletedAt: true,
  isLeasing: true,
  payeeKind: true,
  subtotal: true,
  leasingFee: true,
  storageFee: true,
  cargoFee: true,
  paidAmount: true,
  refundedAmount: true,
  dueAmount: true,
  shopPaidAmount: true,
  writtenOffAmount: true,
  debtClosedAt: true,
} as const;

function canonicalLines(lines: HandOverLine[]) {
  return [...lines]
    .map((line) => ({
      itemId: line.itemId,
      qty: line.qty,
      expectedHandedQty: line.expectedHandedQty,
    }))
    .sort((a, b) => a.itemId.localeCompare(b.itemId));
}

function handoverPayloadHash(input: {
  lines: HandOverLine[];
  collection?: HandOverCollection;
}): string {
  return hashActorPayload({
    lines: input.lines,
    collectedAmount: input.collection?.collectedAmount ?? null,
    method: input.collection?.method ?? null,
    autoCollectDue: Boolean(input.collection?.autoCollectDue),
    qpayOnly: Boolean(input.collection?.qpayOnly),
    ...(input.collection?.counter && { counter: [input.collection.counter.method, input.collection.counter.reference, input.collection.counter.dues] }),
  });
}

/**
 * Ирсэн ширхгийг хүлээлгэн өгнө. Олгосон тоо ирсэн тооноос хэтрэхгүй.
 * Дэлгүүрийн үлдэгдэл, олголт, төлбөр, idempotency нэг transaction.
 * Ижил key давхар бүртгэгдэхгүй; өөр хүсэлт үлдсэн ширхгийг олгоно.
 */
export async function handOverItems(opts: {
  lines: HandOverLine[];
  actor: string;
  note?: string;
  now?: Date;
  idempotencyKey: string;
  collection?: HandOverCollection;
  /** Жолоочид өгсөн хүргэлт хүрсэн: түүний ширхгийг олгоно. Үүнгүйгээр жолоочид байгаа ширхэг олгогдохгүй. */
  trip?: { id: string; courierId: string | null; courierName: string };
}): Promise<HandOverItemsResult> {
  const now = opts.now ?? new Date();
  const lines = canonicalLines(opts.lines);
  if (lines.length === 0) throw conflict('Бараа сонгоогүй байна.');
  for (const line of lines) {
    if (!Number.isInteger(line.qty) || line.qty < 1) {
      throw conflict('Олгох ширхэг 1-ээс багагүй бүхэл тоо байна.');
    }
    if (!Number.isInteger(line.expectedHandedQty) || line.expectedHandedQty < 0) {
      throw conflict('Өмнө олгосон тоо буруу байна.');
    }
  }
  const itemIds = lines.map((line) => line.itemId);
  if (new Set(itemIds).size !== itemIds.length) {
    throw conflict('Нэг мөрийг хоёр удаа сонгосон байна.');
  }

  const payloadHash = handoverPayloadHash({ lines, collection: opts.collection });

  // Түгжээ барьж байхад хоёр дахь холболт авахгүй.
  const settings = await getSettingsCached();
  return lockedTransaction(async (tx) => {
    const requested = await tx.orderItem.findMany({
      where: { id: { in: itemIds } },
      select: { orderId: true },
    });
    const counter = opts.collection?.counter;
    if (counter) await lockCounterPayment(tx, counter);
    await lockOrders(tx, requested.map((item) => item.orderId));

    const { record: idem, created: idemCreated } = await beginActorIdempotency(tx, {
      kind: 'handover',
      actorId: opts.actor,
      key: opts.idempotencyKey,
      payloadHash,
    });
    if (idem.response && typeof idem.response === 'object') {
      return idem.response as HandOverItemsResult;
    }

    const items = await tx.orderItem.findMany({
      where: { id: { in: itemIds } },
      include: {
        ...FEE_INCLUDE,
        order: { include: { delivery: true } },
      },
    });
    if (items.length !== itemIds.length) throw conflict('Зарим бараа олдсонгүй.');

    const orderIds = [...new Set(items.map((i) => i.orderId))];
    const moneyByOrder = new Map(
      (
        await tx.order.findMany({
          where: { id: { in: orderIds } },
          select: HANDOVER_MONEY_SELECT,
        })
      ).map((row) => [row.id, row]),
    );

    const dues = new Map<string, number>();
    let totalDue = 0;
    for (const orderId of orderIds) {
      const order = moneyByOrder.get(orderId);
      if (!order) throw conflict('Захиалга олдсонгүй.');
      if (leasingHoldsGoods(order)) {
        throw conflict('Лизингийн үндсэн төлбөр дутуу. Лизингийн дансанд төлнө, дэлгүүрийн кассанд бүү ав.', {
          code: 'LEASING_BALANCE_DUE',
          orderId,
        });
      }
      if (isLeasingResale(order) && !isProductPaid(order)) {
        throw conflict('Лизингийн бэлэн барааны төлбөр дутуу. Лизингийн QPay-ээр төлнө.', {
          code: 'LEASING_RESALE_UNPAID',
          orderId,
        });
      }
      const due = shopDueAmount(order);
      dues.set(orderId, due);
      totalDue += due;
    }
    if (counter) await assertCounterPayment(tx, itemIds, counter, dues);
    else if (totalDue > 0) {
      if (opts.collection?.qpayOnly) throw conflict('Төлбөрөө QPay-ээр бүрэн төлсний дараа барааг олгоно.', { code: 'QPAY_REQUIRED', dueAmount: totalDue });
      const collected = opts.collection?.autoCollectDue
        ? (opts.collection.collectedAmount ?? totalDue)
        : (opts.collection?.collectedAmount ?? 0);
      if (collected < totalDue) {
        throw conflict(`Дэлгүүрийн үлдэгдэл ${moneyText(totalDue)} бүрэн төлөгдөөгүй байна.`, {
          dueAmount: totalDue,
          collected,
        });
      }
    }

    const byId = new Map(items.map((item) => [item.id, item]));
    const out = opts.trip ? new Map<string, number>() : await qtyWithCourier(tx, { id: { in: itemIds } });
    /** Захиалгад тооцсон хураамжаас олгосон ширхэгт хараахан тогтоогоогүй нь. */
    const storageLeft = new Map([...moneyByOrder.values()].map((order) => [order.id, order.storageFee]));
    for (const row of await tx.orderItem.findMany({ where: { orderId: { in: orderIds }, storageSettled: { gt: 0 } }, select: { orderId: true, storageSettled: true } })) {
      storageLeft.set(row.orderId, storageLeft.get(row.orderId)! - row.storageSettled);
    }
    let pieceCount = 0;

    for (const line of lines) {
      const item = byId.get(line.itemId);
      if (!item) throw conflict('Зарим бараа олдсонгүй.');
      if (item.cancelledAt) {
        throw conflict(`"${item.nameSnapshot}" цуцлагдсан тул өгөх боломжгүй.`);
      }
      if (item.order.deletedAt || item.order.status === 'CANCELLED') {
        throw conflict(`"${item.nameSnapshot}" барааны захиалга цуцлагдсан, эсвэл устсан байна.`);
      }
      if (item.order.status === 'HANDED_OVER') {
        throw conflict(`"${item.nameSnapshot}" барааны захиалгыг аль хэдийн бүтнээр өгсөн.`);
      }
      const currentHanded = handedQtyOf(item);
      if (!idemCreated && currentHanded === line.expectedHandedQty + line.qty) {
        pieceCount += line.qty;
        continue;
      }
      if (currentHanded !== line.expectedHandedQty) {
        throw conflict(`"${item.nameSnapshot}"-ийн олголт өөрчлөгдсөн. Дахин ачаална уу.`, {
          code: 'HANDOVER_STALE',
          itemId: item.id,
          expectedHandedQty: line.expectedHandedQty,
          handedOverQty: currentHanded,
          pickableQty: pickableQtyOf(item),
        });
      }
      const pickable = pickableQtyOf(item) - (out.get(item.id) ?? 0);
      if (line.qty > pickable) {
        if (out.has(item.id)) throw conflict(`"${item.nameSnapshot}" ${WITH_COURIER_WORDS}`, { code: 'WITH_COURIER', itemId: item.id });
        throw conflict(
          `"${item.nameSnapshot}": олгох ${line.qty} ш, одоо олгох боломжтой ${pickable} ш.`,
          {
            code: 'HANDOVER_EXCEEDS_ARRIVED',
            itemId: item.id,
            qty: line.qty,
            pickableQty: pickable,
            arrivedQty: item.arrivedQty,
            handedOverQty: currentHanded,
          },
        );
      }

      const updated = await tx.$executeRaw`
        UPDATE "OrderItem"
        SET "handedOverQty" = "handedOverQty" + ${line.qty},
            "handedOverAt" = ${sqlTime(now)}
        WHERE "id" = ${item.id}
          AND "cancelledAt" IS NULL
          AND "handedOverQty" = ${line.expectedHandedQty}
          AND "arrivedQty" >= ${line.expectedHandedQty + line.qty}
          AND "qty" >= ${line.expectedHandedQty + line.qty}
      `;
      if (updated !== 1) {
        throw conflict(`"${item.nameSnapshot}"-ийн төлөв өөрчлөгдсөн байна. Дахин ачаална уу.`, {
          code: 'HANDOVER_CONFLICT',
          itemId: item.id,
        });
      }
      const settled = opts.trip ? 0 : Math.min(Math.max(0, storageLeft.get(item.orderId)!), leavingStorageFee(item, line.qty, settings, now));
      if (settled > 0) {
        storageLeft.set(item.orderId, storageLeft.get(item.orderId)! - settled);
        await tx.orderItem.update({ where: { id: item.id }, data: { storageSettled: { increment: settled } } });
      }
      if (item.fulfilment == null) {
        await tx.orderItem.update({
          where: { id: item.id },
          data: { fulfilment: opts.trip ? 'DELIVERY' : 'PICKUP' },
        });
      }
      pieceCount += line.qty;
    }

    await tx.order.updateMany({
      where: { id: { in: orderIds }, fulfilment: null },
      data: { fulfilment: 'PICKUP' },
    });

    if (opts.trip) {
      const done = await tx.deliveryTrip.updateMany({ where: { id: opts.trip.id, ...WITH_COURIER }, data: { deliveredAt: now } });
      if (done.count !== 1) throw conflict('Энэ хүргэлтийн төлөв өөрчлөгдсөн байна. Хуудсаа шинэчилнэ үү.', { code: 'TRIP_CHANGED' });
      for (const orderId of orderIds) {
        await stampChosen(tx, orderId, now);
        // Бүх бараа нь хүрсэн бол хүргэлтийн мөр хаагдана; хэн хүргэснийг үлдээнэ.
        const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, select: { fulfilment: true, items: { where: { cancelledAt: null } } } });
        if (toPrepare(order, new Map()).length === 0) await tx.delivery.updateMany({ where: { orderId }, data: { status: 'DELIVERED', courierId: opts.trip.courierId, courierName: opts.trip.courierName } });
      }
    }

    const completedOrderIds: string[] = [];
    const paymentIds: string[] = [];

    for (const orderId of orderIds) {
      const remaining = await tx.orderItem.findMany({
        where: { orderId, cancelledAt: null },
        select: { qty: true, arrivedQty: true, handedOverQty: true, handedOverAt: true, cancelledAt: true },
      });
      const stillOpen = remaining.some((item) => handedQtyOf(item) < item.qty);
      const order = items.find((i) => i.orderId === orderId)!.order;
      const orderLines = lines.filter((line) => byId.get(line.itemId)?.orderId === orderId);

      if (stillOpen) {
        if (order.status !== 'ARRIVED' && order.status !== 'HANDED_OVER') {
          await promoteOrdersToArrived(
            tx,
            [orderId],
            opts.actor,
            opts.note ?? 'Хэсэгчилсэн хүлээлгэн өгөх',
            now,
          );
        }
        await audit(
          {
            actor: opts.actor,
            action: 'HANDOVER_PARTIAL',
            entity: 'Order',
            entityId: orderId,
            after: {
              lines: orderLines,
              note: opts.note,
            },
          },
          tx,
        );
      } else {
        if (order.status !== 'HANDED_OVER') {
          if (order.status !== 'ARRIVED') {
            await promoteOrdersToArrived(
              tx,
              [orderId],
              opts.actor,
              opts.note ?? 'Хүлээлгэн өгөх',
              now,
            );
          }
          const fresh = await tx.order.findUniqueOrThrow({ where: { id: orderId } });
          if (fresh.status === 'ARRIVED') {
            await tx.order.update({
              where: { id: orderId },
              data: { status: 'HANDED_OVER', handedOverAt: now },
            });
            await audit(
              {
                actor: opts.actor,
                action: 'STATUS_CHANGE',
                entity: 'Order',
                entityId: orderId,
                before: { status: 'ARRIVED' },
                after: { status: 'HANDED_OVER', reason: opts.note },
              },
              tx,
            );
          }
        }

        if (order.delivery) {
          await tx.delivery.update({
            where: { id: order.delivery.id },
            data: { status: 'DELIVERED' },
          });
        }

        await audit(
          {
            actor: opts.actor,
            action: 'HANDOVER',
            entity: 'Order',
            entityId: orderId,
            after: { note: opts.note, complete: true, pieceCount, lines: orderLines },
          },
          tx,
        );
        completedOrderIds.push(orderId);
      }

      const money = await tx.order.findUnique({
        where: { id: orderId },
        select: HANDOVER_MONEY_SELECT,
      });
      if (!money) throw conflict('Захиалга олдсонгүй.');
      if (leasingHoldsGoods(money)) {
        throw conflict('Лизингийн үндсэн төлбөр дутуу. Лизингийн дансанд төлнө, дэлгүүрийн кассанд бүү ав.', {
          code: 'LEASING_BALANCE_DUE',
          orderId,
        });
      }
      if (isLeasingResale(money) && !isProductPaid(money)) {
        throw conflict('Лизингийн бэлэн барааны төлбөр дутуу. Лизингийн QPay-ээр төлнө.', {
          code: 'LEASING_RESALE_UNPAID',
          orderId,
        });
      }
      const due = shopDueAmount(money);
      if (due > 0) {
        const collected = counter ? counter.dues[orderId]! : opts.collection?.autoCollectDue
          ? (opts.collection.collectedAmount ?? due)
          : (opts.collection?.collectedAmount ?? 0);
        if (collected < due) {
          throw conflict(`Дэлгүүрийн үлдэгдэл ${moneyText(due)} бүрэн төлөгдөөгүй байна.`, {
            dueAmount: due,
            collected,
          });
        }
        const payment = await recordPaymentWithTotals(tx, {
          orderId,
          kind: 'PAYMENT',
          amount: due,
          method: counter?.method ?? opts.collection?.method ?? 'CASH',
          reference: counter?.reference,
          // Олголтын түүх төлбөрийг энэ бичвэрээр нь олдог.
          note: counter ? [HANDOVER_PAY_NOTE, opts.note].filter(Boolean).join('. ') : opts.note ?? HANDOVER_PAY_NOTE,
          actor: opts.actor,
          payeeKind: 'SHOP',
        });
        paymentIds.push(payment.payment.id);
        if (counter) await audit({ actor: opts.actor, action: 'COUNTER_PAYMENT', entity: 'Order', entityId: orderId, after: { paymentId: payment.payment.id, amount: due, method: counter.method, reference: counter.reference } }, tx);
      }
    }

    const result: HandOverItemsResult = {
      itemCount: lines.length,
      pieceCount,
      orderIds,
      completedOrderIds,
      paymentIds,
    };
    await tx.actorIdempotency.update({
      where: { id: idem.id },
      data: { response: result as object },
    });
    return result;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
}
