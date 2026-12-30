import type { Order, Prisma } from '@prisma/client';
import { prisma } from '../prisma.js';
import { loadActorIdempotency } from '../lib/actorIdempotency.js';
import { audit } from '../lib/audit.js';
import { lockRounds } from '../lib/orderLock.js';
import { idempotencyKeyReused } from '../lib/checkoutIdempotency.js';
import { pickSelections } from '../modules/orders/checkoutLines.js';
import { createOrderWithUniqueCode } from '../modules/orders/createWithCode.js';
import { snapshotOrderLines } from '../modules/orders/lineSnapshots.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { subtotalOf } from '../lib/money.js';
import { comboLabel, findSku } from '../lib/skuStock.js';
import { reserveReadyStock } from './readyStock.js';
import { releaseExpiredReadyHoldsForRounds } from './stockHold.js';
import { changeOrderStatus } from './orders.js';
import { recordPayment } from './payments.js';
import { confirmPaidOrder } from '../modules/orders/autoConfirm.js';
import { payNewOrder, type NewOrderPayment } from '../modules/orders/manualPayment.js';
import { getSettings, leasingFeeFromSettings } from './settings.js';
import { snapshotLeasingOperatorAdminId } from './itgelSettlement.js';
import { isLeasingOwned } from '../lib/inventoryOwner.js';
import { unpaidHoldCutoff } from '../lib/expiredReadyHold.js';
import { lockedTransaction } from '../lib/retryDeadlock.js';
import { roundNotStarted } from '../lib/roundShop.js';
import { holdStarted, notStartedError } from '../modules/orders/roundStart.js';

export interface CreateOrderItemInput {
  /** Тойргийн id (дэлгүүрийн productId). */
  productId: string;
  qty: number;
  selections?: Record<string, string>;
  size?: string;
  color?: string;
}

export interface CreateOrderInput {
  customerId: string;
  items: CreateOrderItemInput[];
  note?: string | null;
  actor: string;
  /** Админ: хаагдсан тойрог зөвшөөрөх. */
  allowClosed?: boolean;
  /** NEW (анхдагч) эсвэл CONFIRMED. */
  status?: 'NEW' | 'CONFIRMED';
  /** CONFIRMED үед бүрэн төлсөн гэж тэмдэглэх. */
  markPaid?: boolean;
  /** Хэрэглэгчийн нэрийг шинэчлэх. */
  customerName?: string;
  now?: Date;
  /** Лизингээр төлөх. */
  leasing?: boolean;
  /** Давтан ирсэн хүсэлт хоёр дахь захиалга үүсгэхгүй. */
  once?: OrderOnce;
  /** «Одоо төлсөн»: захиалгатайгаа хамт бүртгэнэ. */
  pay?: NewOrderPayment;
}

/** Нэг ажилтны нэг маягт. Өөр ажилтны ижил түлхүүр хамаарахгүй. */
export type OrderOnce = { actorId: string; key: string; payloadHash: string };
const ONCE_KIND = 'ADMIN_ORDER';

/** Энэ маягтаар аль хэдийн үүссэн захиалга. Түлхүүр захиалгатайгаа хамт хадгалагддаг тул хагас бүртгэл үлдэхгүй. */
async function savedOrder(once: OrderOnce): Promise<string | null> {
  const saved = await loadActorIdempotency(prisma, { kind: ONCE_KIND, ...once });
  if (!saved) return null;
  if (saved.payloadHash !== once.payloadHash) throw idempotencyKeyReused(saved.response);
  return (saved.response as { id: string }).id;
}

/**
 * Захиалгыг нэг л удаа үүсгэнэ. Зэрэг ирсэн ижил хүсэлт түрүүлснээ хүлээгээд түүний захиалгыг авна: түрүүлсэн нь
 * сүүлийн үлдэгдлийг авсан, шинэ хэрэглэгчийг бүртгэсэн байсан ч алдаа биш.
 */
export async function createOrderOnce(once: OrderOnce | undefined, create: () => Promise<Order>, status?: 'NEW' | 'CONFIRMED', actor = ''): Promise<Order> {
  if (!once) return create();
  let id = await savedOrder(once);
  if (!id) {
    try {
      return await create();
    } catch (error) {
      id = await savedOrder(once);
      if (!id) throw error;
    }
  }
  // Үүссэн ч баталгаажихаасаа өмнө тасарсан бол гүйцээнэ. Ажилтан дараа нь өөрчилсөн төлөвийг хөндөхгүй.
  if (status === 'CONFIRMED') await confirmNew(id, actor);
  else await confirmPaidOrder(id, actor, { fresh: true });
  return prisma.order.findUniqueOrThrow({ where: { id } });
}

async function confirmNew(orderId: string, actor: string, now = new Date()): Promise<void> {
  const current = await prisma.order.findUnique({ where: { id: orderId }, select: { status: true, confirmedAt: true, deletedAt: true } });
  if (current?.status !== 'NEW' || current.confirmedAt || current.deletedAt) return;
  await changeOrderStatus(orderId, 'CONFIRMED', { actor, reason: 'Админ гараар оруулсан', now });
}

/** Бичихийн өмнөх мөчид: энэ хооронд өөр админ эхлэх цагийг нь хойшлуулсан байж болно. */
const refuseWaiting = (round: Parameters<typeof notStartedError>[0]): void => { if (roundNotStarted(round)) throw notStartedError(round); };

export async function createOrder(input: CreateOrderInput): Promise<Order> {
  const now = input.now ?? new Date();
  if (!input.items.length) throw badRequest('Дор хаяж нэг бараа сонгоно уу.');

  const customer = await prisma.customer.findUnique({ where: { id: input.customerId } });
  if (!customer) throw notFound('Хэрэглэгч олдсонгүй.');

  const rounds = await prisma.productRound.findMany({
    where: { id: { in: input.items.map((i) => i.productId) }, deletedAt: null },
    include: { product: { include: { variants: true } }, optionPrices: true, skuStocks: true },
  });
  const byId = new Map(rounds.map((r) => [r.id, r]));

  for (const item of input.items) {
    const round = byId.get(item.productId);
    if (!round) throw badRequest(`Бараа олдсонгүй: ${item.productId}`);
    const name = round.product.name;

    if (isLeasingOwned(round.ownerKind)) {
      throw conflict(`"${name}" нь лизингийн эзэмшлийн бараа. Дэлгүүрийн захиалгаар оруулах боломжгүй.`);
    }
    if (round.status !== 'ACTIVE' && !(input.allowClosed && round.status === 'CLOSED')) {
      throw conflict(`"${name}" одоогоор захиалах боломжгүй байна.`);
    }
    // Ажилтан ч: эхлээгүй гаргалтад захиалга байвал эхлэх цагийг нь солих боломжгүй болно. Эхлээд «Одоо эхлэх».
    if (roundNotStarted(round, now)) throw notStartedError(round, now);
    if (!input.allowClosed && round.closeAt && round.closeAt <= now) {
      throw conflict(`"${name}" барааны захиалга хаагдсан байна.`);
    }
    const picked = pickSelections(round.product, item);
    if (round.closeAt === null) {
      if (round.skuStocks.length > 0) {
        const sku = findSku(round.skuStocks, picked);
        if (!sku) {
          throw conflict(`"${name}" барааны сонголтыг сонгоно уу.`);
        }
        if (sku.stock < item.qty) {
          throw conflict(
            `"${name}" — ${comboLabel(picked)} үлдэгдэл хүрэлцэхгүй байна (${sku.stock}).`,
          );
        }
      } else if (round.stock < item.qty) {
        throw conflict(`"${name}" барааны үлдэгдэл хүрэлцэхгүй байна (${round.stock}).`);
      }
    }
  }

  const items = snapshotOrderLines(input.items, byId);

  const subtotal = subtotalOf(items);
  const isLeasing = Boolean(input.leasing);
  const leasingFee = isLeasing ? await leasingFeeFromSettings(subtotal) : 0;
  const holdCutoff = unpaidHoldCutoff((await getSettings()).unpaidCancelHours, now);

  const order = await lockedTransaction(async (tx) => {
    // Хамгийн түрүүнд: зэрэг ирсэн ижил хүсэлт энд хүлээж, үлдэгдэл хасахаас өмнө зогсоно.
    if (input.once) await tx.actorIdempotency.create({ data: { kind: ONCE_KIND, actorId: input.once.actorId, idempotencyKey: input.once.key, payloadHash: input.once.payloadHash } });
    if (input.customerName && !customer.name) {
      await tx.customer.update({
        where: { id: input.customerId },
        data: { name: input.customerName },
      });
    }

    const readyRoundIds = items
      .map((mapped) => byId.get(mapped.roundId))
      .filter((round): round is NonNullable<typeof round> => Boolean(round && round.closeAt === null))
      .map((round) => round.id);
    await releaseExpiredReadyHoldsForRounds(tx, readyRoundIds, holdCutoff);
    await lockRounds(tx, readyRoundIds);
    await holdStarted(tx, items.map((mapped) => mapped.roundId), refuseWaiting);

    for (const mapped of items) {
      const round = byId.get(mapped.roundId)!;
      if (round.closeAt !== null) continue;
      await reserveReadyStock(tx, round, mapped.qty, mapped.selections);
      mapped.stockHold = 'RESERVED';
    }

    const created = await createOrderWithUniqueCode(tx, {
      customerId: input.customerId,
      subtotal,
      isLeasing,
      leasingFee,
      payeeKind: isLeasing ? 'LEASING' : 'SHOP',
      leasingOperatorAdminId: await snapshotLeasingOperatorAdminId(tx, isLeasing),
      note: input.note ?? null,
      items,
    });

    await audit(
      {
        actor: input.actor,
        action: 'CREATE',
        entity: 'Order',
        entityId: created.id,
        after: { code: created.code, subtotal, isLeasing, leasingFee },
      },
      tx,
    );
    if (input.pay) await payNewOrder(tx, created.id, input.pay, input.actor);
    if (input.once) {
      await tx.actorIdempotency.update({
        where: { kind_actorId_idempotencyKey: { kind: ONCE_KIND, actorId: input.once.actorId, idempotencyKey: input.once.key } },
        data: { response: { id: created.id, code: created.code } satisfies Prisma.InputJsonObject },
      });
    }

    return created;
  });

  if (input.status === 'CONFIRMED') {
    if (input.markPaid) {
      await recordPayment({
        orderId: order.id,
        kind: 'PAYMENT',
        amount: subtotal,
        method: 'CASH',
        note: 'Админ гараар бүртгэсэн',
        actor: input.actor,
      });
    }
    await confirmNew(order.id, input.actor, now);
  }
  // «Одоо төлсөн» бүтэн бол шууд «Захиалсан».
  if (input.pay) await confirmPaidOrder(order.id, input.actor, { fresh: true });

  return prisma.order.findUniqueOrThrow({ where: { id: order.id } });
}
