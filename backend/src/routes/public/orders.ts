import { Prisma, type Order } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../prisma.js';
import { audit } from '../../lib/audit.js';
import { qtyWithCourier } from '../../modules/deliveries/withCourier.js';
import { canRechoose } from '../../modules/orders/collect.js';
import { chooseFulfilment, howToGetBody, type HowToGet } from '../../modules/orders/chooseFulfilment.js';
import { consumeCartLines } from '../../modules/orders/cartLines.js';
import { holdStarted } from '../../modules/orders/roundStart.js';
import { createOrderWithUniqueCode } from '../../modules/orders/createWithCode.js';
import { assertExpectedPrices, checkOrderable, loadCheckout } from '../../modules/orders/checkoutLines.js';
import { assertCancelStillSafe, closeInvoicesToSwitch } from '../../modules/orders/cancel.js';
import { snapshotOrderLines } from '../../modules/orders/lineSnapshots.js';
import {
  hashCheckoutPayload,
  idempotencyInFlight,
  idempotencyKeyReused,
  isUniqueConstraintError,
  readCheckoutIdempotencyKey,
} from '../../lib/checkoutIdempotency.js';
import { conflict, notFound } from '../../lib/errors.js';
import { subtotalOf } from '../../lib/money.js';
import { lockOrder, lockRounds } from '../../lib/orderLock.js';
import { customerRateLimit } from '../../lib/rateLimit.js';
import { requireCustomer, actorOf } from '../../middleware/auth.js';
import { asyncHandler, param, validate } from '../../middleware/validate.js';
import { reserveReadyStock } from '../../services/readyStock.js';
import { releaseExpiredReadyHoldsForRounds } from '../../services/stockHold.js';
import { customerNextActionOf, isReadyStockOrder } from '../../modules/orders/customerNextAction.js';
import { explainOwnHold } from '../../modules/orders/ownHold.js';
import { customerTrips } from '../../modules/deliveries/trips.js';
import { CUSTOMER_STATE_LABEL, goodsParts, isOnTheWay, isOrdered, partsText } from '../../modules/orders/state.js';
import { customerTimeline } from '../../modules/orders/timeline.js';
import { batchSummary, CUSTOMER_REFUNDS, LINE_PRODUCT, publicDelivery, publicOrderItem, customerFacingStatusLabel, paidDaysOf, refundPayoutDatesFor, refundPayoutStatus } from '../../services/serialize.js';
import { paidRefundIds } from '../../services/returns.js';
import { computeTotals, paymentState, recalcOrderTotals, shopShareOf } from '../../services/money.js';
import { syncOrderCargoFee, lineCargoFee } from '../../services/cargoFee.js';
import { getSettingsCached, leasingFeeFromSettings, leasingTiersOf, leasingPayGapsOf } from '../../services/settings.js';
import { snapshotLeasingOperatorAdminId } from '../../services/itgelSettlement.js';
import { peekStorageFee, syncOrderStorageFee } from '../../services/storageFee.js';
import { orderCanChooseFulfilment } from '../../lib/itemFulfilment.js';
import { itemSelections } from '../../lib/options.js';
import { leasingFlagOf, serializeLeasing } from '../../lib/leasing.js';
import {
  orderContactKindOf,
  publicLeasingContactOf,
  serializeOrderContact,
} from '../../lib/leasingContact.js';
import { checkoutFlagsForGroup, splitCheckoutGroups } from '../../lib/inventoryOwner.js';
import { lockedTransaction } from '../../lib/retryDeadlock.js';

export const publicOrdersRouter = Router();

export const MAX_CHECKOUT_LINES = 30;

export const checkoutLineBody = z.object({
  productId: z.string().min(1),
  selections: z.record(z.string().trim().min(1).max(40), z.string().trim().min(1).max(40)).optional(),
  /** Хуучин клиент. */
  size: z.string().trim().max(40).optional(),
  color: z.string().trim().max(40).optional(),
});

const createBody = z.object({
  /** Хуучин клиент. Эзэн болон профайлыг энэ талбараар солихгүй. */
  name: z.string().trim().min(1).max(80).optional(),
  note: z.string().trim().max(500).optional(),
  leasing: z.boolean().optional(),
  idempotencyKey: z
    .string()
    .trim()
    .min(8)
    .max(128)
    .regex(/^[A-Za-z0-9._:-]+$/)
    .optional(),
  items: z
    .array(
      checkoutLineBody.extend({
        qty: z.coerce.number().int().min(1).max(50),
        /** Хэрэглэгчийн харсан нэгж үнэ. Зөрвөл захиалга үүсгэхгүй. Хуучин клиент илгээдэггүй. */
        expectedPrice: z.number().int().min(0).optional(),
      }),
    )
    .min(1, 'Дор хаяж нэг бараа сонгоно уу.')
    .max(MAX_CHECKOUT_LINES),
  /** Серверийн сагснаас орсон мөрүүд: `items`-ийн тоонд багтсан, захиалга үүсэхтэй хамт сагснаас гарна. */
  cartLines: z.array(z.object({ id: z.string().min(1).max(60), qty: z.number().int().min(1).max(50) })).max(MAX_CHECKOUT_LINES).optional(),
});

/** POST /api/orders — нэвтэрсэн хэрэглэгч. Нэг хэрэглэгч 10 минутад 10 захиалга. */
publicOrdersRouter.post(
  '/',
  requireCustomer,
  customerRateLimit(10, 10 * 60 * 1000),
  validate({ body: createBody }),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof createBody>;
    const customerId = req.auth!.sub;
    const idempotencyKey = readCheckoutIdempotencyKey(
      req.headers['idempotency-key'],
      body.idempotencyKey,
    );
    const payloadHash = hashCheckoutPayload(body);

    /** Энэ түлхүүрээр аль хэдийн үүссэн захиалга. */
    const savedOrder = async () => {
      if (!idempotencyKey) return null;
      const existing = await prisma.checkoutIdempotency.findUnique({
        where: { customerId_idempotencyKey: { customerId, idempotencyKey } },
      });
      if (!existing) return null;
      if (existing.payloadHash !== payloadHash) throw idempotencyKeyReused(existing.response);
      if (existing.response == null) throw idempotencyInFlight();
      return existing.response;
    };
    // Үнэ, үлдэгдэл шалгахаас өмнө: давтан хүсэлт хариу нь хүрээгүй захиалгаа авна, тэр захиалга
    // өөрөө сүүлийн үлдэгдлийг авсан байсан ч.
    const repeated = await savedOrder();
    if (repeated) {
      res.status(201).json({ data: repeated });
      return;
    }

    const customer = await prisma.customer.findUnique({ where: { id: customerId } });
    if (!customer) throw notFound('Хэрэглэгч олдсонгүй.');

    const checkout = await loadCheckout(body.items);
    const { byId, readyIds, holdCutoff } = checkout;

    // Захиалахын өмнө бүх мөрийг шалгана — хэсэгчилсэн захиалга үүсгэхгүй.
    for (const item of body.items) {
      try {
        const { label, stock } = checkOrderable(item, checkout);
        if (stock !== null && stock < item.qty) {
          throw conflict(`${label} үлдэгдэл хүрэлцэхгүй байна (${stock}).`);
        }
      } catch (refusal) {
        throw await explainOwnHold(customerId, item, byId.get(item.productId), refusal);
      }
    }

    const items = snapshotOrderLines(body.items, byId);
    const checkoutGroups = await Promise.all(
      splitCheckoutGroups(items, byId).map(async (group) => {
        const flags = checkoutFlagsForGroup(
          group.ownerKind,
          group.ownerKind === 'SHOP' && Boolean(body.leasing),
        );
        const subtotal = subtotalOf(group.items);
        return {
          ...group,
          flags,
          subtotal,
          leasingFee: flags.isLeasing ? await leasingFeeFromSettings(subtotal) : 0,
        };
      }),
    );

    const persistOrders = async (tx: Prisma.TransactionClient) => {
      // Түлхүүр бүртгэсний дараа: зэрэг ирсэн ижил хүсэлт үнийн алдаа биш, түрүүлсэн захиалгыг авна.
      assertExpectedPrices(body.items, items);
      await releaseExpiredReadyHoldsForRounds(tx, readyIds, holdCutoff);
      await lockRounds(tx, readyIds);
      await holdStarted(tx, body.items.map((item: { productId: string }) => item.productId));
      for (const mapped of items) {
        const round = byId.get(mapped.roundId)!;
        if (round.closeAt !== null) continue;
        await reserveReadyStock(tx, round, mapped.qty, mapped.selections);
        mapped.stockHold = 'RESERVED';
      }

      const created: Order[] = [];
      for (const group of checkoutGroups) {
        const order = await createOrderWithUniqueCode(tx, {
          customerId,
          subtotal: group.subtotal,
          isLeasing: group.flags.isLeasing,
          leasingFee: group.leasingFee,
          payeeKind: group.flags.payeeKind,
          leasingOperatorAdminId: await snapshotLeasingOperatorAdminId(tx, group.flags.isLeasing),
          note: body.note ?? null,
          items: group.items,
        });
        await audit(
          {
            actor: actorOf(req),
            action: 'CREATE',
            entity: 'Order',
            entityId: order.id,
            after: {
              code: order.code,
              subtotal: group.subtotal,
              isLeasing: group.flags.isLeasing,
              leasingFee: group.leasingFee,
              payeeKind: order.payeeKind,
              ownerAdminId: group.ownerAdminId,
            },
          },
          tx,
        );
        created.push(order);
      }
      return { created, fromCart: await consumeCartLines(tx, customerId, body.cartLines ?? []) };
    };

    const serializeCreated = ({ created: createdOrders, fromCart }: Awaited<ReturnType<typeof persistOrders>>) => {
      const order = createdOrders[0]!;
      const extras = createdOrders.slice(1);
      return {
        code: order.code,
        status: order.status,
        statusLabel: customerFacingStatusLabel(order),
        subtotal: order.subtotal,
        dueAmount: order.dueAmount,
        isLeasing: order.isLeasing,
        leasingFee: order.leasingFee,
        payeeKind: order.payeeKind,
        createdAt: order.createdAt.toISOString(),
        /** Серверийн сагснаас авсан ширхэг: хөтчийн сагснаас дахин хасахгүй. */
        ...(fromCart.length > 0 && { fromCart }),
        splitOrders: extras.map((row) => ({
          code: row.code,
          status: row.status,
          statusLabel: customerFacingStatusLabel(row),
          subtotal: row.subtotal,
          dueAmount: row.dueAmount,
          isLeasing: row.isLeasing,
          leasingFee: row.leasingFee,
          payeeKind: row.payeeKind,
          createdAt: row.createdAt.toISOString(),
        })),
      };
    };

    if (!idempotencyKey) {
      const createdOrders = await lockedTransaction(persistOrders);
      res.status(201).json({ data: serializeCreated(createdOrders) });
      return;
    }

    try {
      const createdOrders = await lockedTransaction(
        async (tx) => {
          await tx.checkoutIdempotency.create({
            data: { customerId, idempotencyKey, payloadHash },
          });
          const saved = await persistOrders(tx);
          const data = serializeCreated(saved);
          await tx.checkoutIdempotency.update({
            where: { customerId_idempotencyKey: { customerId, idempotencyKey } },
            data: {
              response: data as Prisma.InputJsonValue,
              orderIds: saved.created.map((row) => row.id),
            },
          });
          return saved;
        },
        // Вэбийн 15 секундээс өмнө эцсийн хариу гарна: амжихгүй бол бүтнээр нь буцаана.
        { timeout: 12_000 },
      );
      res.status(201).json({ data: serializeCreated(createdOrders) });
      return;
    } catch (error) {
      if (!isUniqueConstraintError(error)) throw error;
    }

    const saved = await savedOrder();
    if (!saved) throw conflict('Захиалга давхардсан байна. Дахин оролдоно уу.');
    res.status(201).json({ data: saved });
  }),
);

/** Карго/хадгалалтыг GET-ийн хариуны дараа ард нь бичнэ. */
async function persistPublicOrderFees(
  orderId: string,
  flags: { storage: boolean; cargo: boolean },
): Promise<void> {
  try {
    if (flags.storage) await syncOrderStorageFee(orderId);
    if (flags.cargo) await syncOrderCargoFee(prisma, orderId);
  } catch (err) {
    console.error('[public.order.get] persist failed', err);
  }
}

/** GET /api/orders/:code — нэвтэрсэн хэрэглэгчийн өөрийн захиалга. */
publicOrdersRouter.get(
  '/:code',
  requireCustomer,
  validate({ params: z.object({ code: z.string().min(3).max(20) }) }),
  asyncHandler(async (req, res) => {
    const code = param(req, 'code').toUpperCase();
    const order = await prisma.order.findFirst({
      where: { code, deletedAt: null, customerId: req.auth!.sub },
      include: {
        items: { orderBy: { id: 'asc' }, include: { product: LINE_PRODUCT, round: { include: { cargoFees: true } } } },
        batch: true,
        delivery: true,
        customer: true,
        payments: CUSTOMER_REFUNDS,
      },
    });

    if (!order) throw notFound('Захиалга олдсонгүй.');

    // Хариуг одоогийн мөрөөс бодно. Хадгалсан дүн зөрсөн бол хариунаас ӨМНӨ бичнэ: төлөх дүн өөрчлөгддөг
    // тул Vercel дээр тасарч болох арын ажил болгохгүй. Бичиж чадаагүй ч хариу зөв дүнтэй гарна.
    const settings = await getSettingsCached();
    const storage = peekStorageFee(order, settings);
    const expectedCargo = order.items
      .filter((item) => item.cancelledAt == null)
      .reduce(
        (sum, item) => sum + lineCargoFee(item.qty, item.round, itemSelections(item)),
        0,
      );
    const frozen = order.status === 'HANDED_OVER' || order.status === 'CANCELLED';
    const cargoFee = frozen ? order.cargoFee : expectedCargo;
    const storageFee = storage.fee;
    const paidAmount = order.paidAmount;
    const refundedAmount = order.refundedAmount;
    const subtotal = order.subtotal;
    const totals = computeTotals({
      subtotal,
      storageFee,
      cargoFee,
      leasingFee: order.leasingFee,
      paidAmount,
      refundedAmount,
      writtenOffAmount: order.writtenOffAmount,
    });
    const dueAmount = totals.dueAmount;
    const leasing = serializeLeasing(
      { ...order, subtotal, storageFee, cargoFee, dueAmount },
      leasingPayGapsOf(settings),
    );

    const persistStorage = storageFee !== order.storageFee;
    const persistCargo = !frozen && expectedCargo !== order.cargoFee;
    if (persistStorage || persistCargo) {
      await persistPublicOrderFees(order.id, {
        storage: persistStorage,
        cargo: persistCargo,
      });
    }

    const dates = refundPayoutDatesFor(order.payments);
    const paidIds = await paidRefundIds(order.customerId, dates);
    const refund = refundPayoutStatus(dates, paidDaysOf(order.payments, paidIds));
    const out = order.items.some((item) => item.fulfilment) ? await qtyWithCourier(prisma, { orderId: order.id }) : new Map<string, number>();

    res.json({
      data: {
        code: order.code,
        status: order.status,
        statusLabel: customerFacingStatusLabel(order, order),
        subtotal,
        deliveryFee: 0,
        storageFee,
        cargoFee,
        cargoPayMethod: order.cargoPayMethod === 'CASH' || order.cargoPayMethod === 'QPAY'
          ? order.cargoPayMethod
          : null,
        storage: {
          freeDays: storage.freeDays,
          feePerDay: storage.feePerDay,
          freeDaysLeft: storage.freeDaysLeft,
          billableItemDays: storage.billableItemDays,
          fee: storage.fee,
        },
        paidAmount,
        refundedAmount,
        dueAmount,
        paymentState: paymentState(totals),
        payeeKind: order.payeeKind,
        writtenOffAmount: order.writtenOffAmount,
        debtClosedAt: order.debtClosedAt?.toISOString() ?? null,
        ...leasing,
        contact: serializeOrderContact({
          kind: orderContactKindOf(order),
          shop: settings,
          leasing: publicLeasingContactOf(settings),
        }),
        paymentClaimedAt: order.paymentClaimedAt?.toISOString() ?? null,
        fulfilment: order.fulfilment,
        createdAt: order.createdAt.toISOString(),
        customer: {
          name: order.customer.name,
          phone: maskPhone(order.customer.phone),
          email: order.customer.email,
        },
        items: order.items.map((item) => ({ ...publicOrderItem(item, { rows: order.payments, paidIds }), onTheWay: isOnTheWay(order, item), states: goodsParts(order, item), stateLabel: partsText(goodsParts(order, item), CUSTOMER_STATE_LABEL) })),
        refundPayoutOn: refund.refundPayoutOn,
        refundPaid: refund.refundPaid,
        batch: batchSummary(order.batch),
        delivery: publicDelivery(order.delivery),
        /** Хүргэлт бүрийн явц: сонгосон, жолоочид өгсөн, гарт очсон. */
        deliveries: order.delivery ? await customerTrips(order.id) : [],
        timeline: customerTimeline(order),
        canChooseFulfilment: orderCanChooseFulfilment(order),
        /** Авах аргаа сонгосон, жолоочид өгөөгүй бараатай: сонголтоо сольж болно. */
        canRechoose: order.status === 'ARRIVED' && order.items.some((item) => canRechoose(item, out)),
        /** Дэлгүүрийн дансанд QPay-ээр төлөх дүн. Лизингийн захиалгад карго, хураамж нь. */
        shopDue: shopShareOf({ ...order, storageFee, cargoFee, dueAmount })?.amount ?? 0,
        nextAction: customerNextActionOf({
          code: order.code,
          status: order.status,
          isLeasing: order.isLeasing,
          items: order.items,
          totals: computeTotals({
            subtotal,
            storageFee,
            cargoFee,
            leasingFee: order.leasingFee,
            paidAmount,
            refundedAmount,
            writtenOffAmount: order.writtenOffAmount,
          }),
          payPlan: leasing.payPlan,
          canChooseFulfilment: orderCanChooseFulfilment(order),
          batchEtaFrom: order.batch?.etaFrom,
          batchEtaTo: order.batch?.etaTo,
          readyStock: isReadyStockOrder(order),
          ordered: isOrdered(order),
          onTheWay: order.items.some((item) => isOnTheWay(order, item)),
        }),
      },
    });
  }),
);

/**
 * POST /api/orders/:code/payment-claim — "мөнгө шилжүүлсэн" гэж мэдэгдэх.
 *
 * Энэ нь төлбөр орсны БАТАЛГАА БИШ. Зөвхөн админд "эхэнд шалгаарай" гэж
 * дохио өгч, автомат цуцлалтаас хамгаална. Мөнгө нь дэвтэрт бүртгэгдэх үед л
 * тоологдоно. Хүчээр дарахаас сэргийлж IP-ээр хязгаарлав.
 */
publicOrdersRouter.post(
  '/:code/payment-claim',
  requireCustomer,
  customerRateLimit(20, 10 * 60 * 1000),
  validate({ params: z.object({ code: z.string().min(3).max(20) }) }),
  asyncHandler(async () => {
    throw conflict('Хэрэглэгчийн төлбөрийг зөвхөн QPay-ээр авна. QPay төлбөрөө шалгана уу.');
  }),
);

/**
 * PATCH /api/orders/:code/pay-method — төлөөгүй үед QPay ↔ лизинг солино.
 * Лизингийн QPay болон шууд QPay нь тусдаа merchant.
 */
publicOrdersRouter.patch(
  '/:code/pay-method',
  requireCustomer,
  customerRateLimit(30, 10 * 60 * 1000),
  validate({
    params: z.object({ code: z.string().min(3).max(20) }),
    body: z.object({ leasing: z.boolean() }),
  }),
  asyncHandler(async (req, res) => {
    const code = param(req, 'code').toUpperCase();
    const leasing = (req.body as { leasing: boolean }).leasing;
    const order = await prisma.order.findFirst({
      where: { code, deletedAt: null, customerId: req.auth!.sub },
    });
    if (!order) throw notFound('Захиалга олдсонгүй.');
    if (order.status === 'CANCELLED') {
      throw conflict('Цуцлагдсан захиалга дээр төлбөрийн хэлбэр солих боломжгүй.');
    }
    if (isOrdered(order)) {
      throw conflict('Захиалсан барааны төлбөрийн хэлбэрийг солих боломжгүй.');
    }
    if (order.payeeKind === 'LEASING' && !order.isLeasing) {
      throw conflict('Лизингийн бэлэн барааны захиалгыг лизингээр төлөх боломжгүй.');
    }
    if (order.debtClosedAt) {
      throw conflict('Хаалттай өр дээр төлбөрийн хэлбэр солих боломжгүй.');
    }
    if (order.paidAmount - order.refundedAmount > 0) {
      throw conflict('Төлбөр орсон тул төлбөрийн хэлбэр солих боломжгүй.');
    }

    const settings = await getSettingsCached();
    const flag = leasingFlagOf(
      order.subtotal,
      leasing,
      leasingTiersOf(settings),
    );
    const gaps = leasingPayGapsOf(settings);
    if (order.isLeasing === flag.isLeasing) {
      res.json({
        data: {
          ...serializeLeasing(order, gaps),
          dueAmount: order.dueAmount,
          subtotal: order.subtotal,
        },
      });
      return;
    }

    const closed = await closeInvoicesToSwitch(order.id);

    const totals = await lockedTransaction(async (tx) => {
      await lockOrder(tx, order.id);
      await assertCancelStillSafe(tx, order.id, closed, { doing: 'Сольж', again: 'Дахин оролдоно уу.' });
      await tx.order.update({
        where: { id: order.id },
        data: {
          isLeasing: flag.isLeasing,
          leasingFee: flag.leasingFee,
          payeeKind: flag.isLeasing ? 'LEASING' : 'SHOP',
          leasingOperatorAdminId: await snapshotLeasingOperatorAdminId(tx, flag.isLeasing),
          qpayInvoiceId: null,
          qpayInvoiceAt: null,
        },
      });
      return recalcOrderTotals(tx, order.id);
    });

    await audit({
      actor: `customer:${order.customerId}`,
      action: 'PAY_METHOD',
      entity: 'Order',
      entityId: order.id,
      after: { code: order.code, isLeasing: flag.isLeasing, leasingFee: totals.leasingFee },
    });

    const updated = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    res.json({
      data: {
        ...serializeLeasing(updated, gaps),
        dueAmount: updated.dueAmount,
        subtotal: updated.subtotal,
      },
    });
  }),
);

/** POST /api/orders/:code/fulfilment — нэг захиалгын ирсэн барааг мөр бүрээр авах хэлбэрээ сонгоно. */
publicOrdersRouter.post(
  '/:code/fulfilment',
  requireCustomer,
  validate({ params: z.object({ code: z.string().min(3).max(20) }), body: howToGetBody }),
  asyncHandler(async (req, res) => {
    const [chosen] = await chooseFulfilment(req.auth!.sub, req.body as HowToGet, param(req, 'code').toUpperCase());
    res.json({ data: chosen });
  }),
);

function maskPhone(phone: string | null): string | null {
  if (!phone) return null;
  return phone.length <= 4 ? phone : `${phone.slice(0, 4)}****`;
}
