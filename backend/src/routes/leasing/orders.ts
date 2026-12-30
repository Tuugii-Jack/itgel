import { orderTitle, TITLE_ITEMS } from '../../lib/orderWords.js';
import { orderTitles } from '../../modules/orders/titles.js';
import { Router } from 'express';
import { OrderStatus, type Prisma } from '@prisma/client';
import { z } from 'zod';
import { priceInput } from '../../lib/inputs.js';
import { prisma } from '../../prisma.js';
import { audit } from '../../lib/audit.js';
import { readCheckoutIdempotencyKey } from '../../lib/checkoutIdempotency.js';
import { AppError, badRequest, conflict, notFound } from '../../lib/errors.js';
import { profitOf, leasingPayeeSums, moneyText } from '../../lib/money.js';
import { serializeLeasing, leasingGoodsWhere, buildLeasingPayPlan, LEASING_STAFF_ORDER_WHERE, LEASING_INSTALLMENT_WHERE, SMS_TEMPLATE_MAX } from '../../lib/leasing.js';
import {
  assertCanMutateScopedLeasingOrder,
  leasingVisibleOrderWhere,
  ownLeasingResaleItems,
  scopedLeasingListMoney,
  type LeasingAuth,
} from '../../lib/leasingAccess.js';
import { isOwnerRole } from '../../lib/adminRoles.js';
import { actorOf } from '../../middleware/auth.js';
import { asyncHandler, param, query, validate } from '../../middleware/validate.js';
import { adminPaymentsRouter } from '../admin/payments.js';
import { adminOrderQpayRouter } from '../admin/orderQpay.js';
import { assertLeasingOrderAccess, assertLeasingOrderMutation, resolveReadyTransferOwner } from '../../modules/leasing/guards.js';
import {
  assertSendSmsText,
  filledScheduleSms,
  payReminderPreview,
  reminderTemplateOf,
} from '../../modules/leasing/orderSms.js';
import { adminOrderDetail } from '../../modules/orders/adminDetail.js';
import {
  computeTotals,
  confirmThreshold,
  fullyPaid,
  loadOrderTotals,
  PAYMENT_STATE_LABEL,
  paymentState,
} from '../../services/money.js';
import { orderParts, partsText, TRANSIT_ROUND } from '../../modules/orders/state.js';
import { assertManualStatus, assertMayPlace, buildTimeline, changeOrderStatus, revertOrderStatus, startCancelRun } from '../../services/orders.js';
import { batchSummary, LINE_PRODUCT } from '../../services/serialize.js';
import { syncOrderStorageFee } from '../../services/storageFee.js';
import { getSettingsCached, leasingPayGapsOf } from '../../services/settings.js';
import { dispatchSms, EARLIER_SMS_OPEN } from '../../services/smsDispatch.js';
import { mapConcurrent } from '../../lib/mapConcurrent.js';
import { env } from '../../env.js';
import { smsPreviewToken, smsSegmentOf } from '../../lib/smsCompose.js';
import {
  executeReadyTransfer,
  loadTransferPreview,
  serializeTransferPreview,
  transferAvailability,
} from '../../modules/leasing/readyTransfer.js';
import { attachItgelToItems } from '../../services/itgelSettlement.js';
import { selectionsOf } from '../../lib/options.js';

export const leasingOrdersRouter = Router();

leasingOrdersRouter.use(
  '/:id/payments',
  asyncHandler(async (req, _res, next) => {
    await assertLeasingOrderAccess(param(req, 'id'), req.auth!);
    next();
  }),
  adminPaymentsRouter,
);
leasingOrdersRouter.use(
  '/:id/qpay',
  asyncHandler(async (req, _res, next) => {
    await assertLeasingOrderAccess(param(req, 'id'), req.auth!);
    next();
  }),
  adminOrderQpayRouter,
);

const orderStatus = z.enum([
  'NEW',
  'CONFIRMED',
  'IN_BATCH',
  'IN_TRANSIT',
  'ARRIVED',
  'HANDED_OVER',
  'CANCELLED',
]);

function leasingLedgerAmounts(
  order: {
    paidAmount: number;
    refundedAmount: number;
    payments?: Array<{ kind: string; payeeKind: string | null; amount: number; correctsId: string | null }>;
  },
): { paidAmount: number; refundedAmount: number } {
  if (!order.payments || order.payments.length === 0) {
    return { paidAmount: order.paidAmount, refundedAmount: order.refundedAmount };
  }
  const sums = leasingPayeeSums(order.payments);
  return { paidAmount: sums.paid, refundedAmount: sums.refunded };
}

function overlayLeasingMoney(
  auth: LeasingAuth,
  order: {
    isLeasing?: boolean | null;
    payeeKind?: string | null;
    subtotal: number;
    paidAmount: number;
    refundedAmount: number;
    dueAmount: number;
    items: Array<{
      id?: string;
      cancelledAt: Date | string | null;
      qty: number;
      unitPrice: number;
      costPriceSnapshot?: number;
      round?: { ownerKind?: string | null; ownerAdminId?: string | null } | null;
    }>;
    payments?: Array<{ kind: string; payeeKind: string | null; amount: number; correctsId: string | null }>;
  },
) {
  const liveItems = order.items.filter((item) => item.cancelledAt === null);
  const ledger = leasingLedgerAmounts(order);
  return scopedLeasingListMoney(auth, order, order.items, {
    itemCount: liveItems.reduce((sum, item) => sum + item.qty, 0),
    subtotal: order.subtotal,
    paidAmount: ledger.paidAmount,
    refundedAmount: ledger.refundedAmount,
    dueAmount: order.dueAmount,
    profit: profitOf(liveItems),
  });
}

function filterLeasingDetailItems<T extends { id: string }>(
  auth: LeasingAuth,
  mixed: boolean,
  items: T[],
  rawItems: Array<{ id: string; cancelledAt?: Date | string | null; round?: { ownerKind?: string | null; ownerAdminId?: string | null } | null }>,
): T[] {
  if (!mixed || isOwnerRole(auth.role)) return items;
  const ownIds = new Set(
    ownLeasingResaleItems(rawItems, auth.sub, { includeCancelled: true }).map((item) => item.id),
  );
  return items.filter((item) => ownIds.has(item.id));
}

const leasingOrderDetailInclude = {
  customer: true,
  items: { orderBy: { id: 'asc' }, include: { product: LINE_PRODUCT, round: true } },
  payments: { select: { kind: true, payeeKind: true, amount: true, correctsId: true } },
  batch: true,
  delivery: true,
} as const;

async function scopedLeasingOrderResponse(auth: LeasingAuth, orderId: string) {
  const order = await prisma.order.findUniqueOrThrow({
    where: { id: orderId },
    include: leasingOrderDetailInclude,
  });
  const gaps = leasingPayGapsOf(await getSettingsCached());
  const detail = adminOrderDetail(order, gaps);
  const scoped = overlayLeasingMoney(auth, order);
  const items = filterLeasingDetailItems(
    auth,
    scoped.mixedOwnership,
    await attachItgelToItems(detail.items, order.id),
    order.items,
  );
  const totals = computeTotals({
    ...order,
    subtotal: scoped.subtotal,
    paidAmount: scoped.paidAmount,
    refundedAmount: scoped.refundedAmount,
  });
  const state = paymentState({ ...totals, dueAmount: scoped.dueAmount });
  return {
    ...detail,
    timeline: buildTimeline(order),
    items,
    mixedOwnership: scoped.mixedOwnership,
    attributedMoney: scoped.attributedMoney,
    subtotal: scoped.subtotal,
    paidAmount: scoped.paidAmount,
    refundedAmount: scoped.refundedAmount,
    dueAmount: scoped.dueAmount,
    unallocatedPaid: scoped.unallocatedPaid,
    unallocatedRefunded: scoped.unallocatedRefunded,
    profit: scoped.profit,
    netPaid: scoped.paidAmount - scoped.refundedAmount,
    total: totals.total,
    paymentState: state,
    paymentStateLabel: PAYMENT_STATE_LABEL[state],
  };
}

const listQuery = z.object({
  q: z.string().trim().min(1).max(60).optional(),
  deleted: z.coerce.boolean().optional(),
  goods: z
    .enum([
      'all',
      'arrived',
      'not_arrived',
      'arrived_unpaid',
      'arrived_paid',
      'pay_due_today',
      'pay_overdue',
      'resale',
    ])
    .optional()
    .default('arrived_unpaid'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

leasingOrdersRouter.get(
  '/summary',
  asyncHandler(async (req, res) => {
    const scoped = leasingVisibleOrderWhere(req.auth!);
    const where: Prisma.OrderWhereInput = { AND: [scoped, { deletedAt: null }] };
    const arrived = leasingGoodsWhere('arrived') as Prisma.OrderWhereInput;
    const notArrived = leasingGoodsWhere('not_arrived') as Prisma.OrderWhereInput;
    const gaps = leasingPayGapsOf(await getSettingsCached());
    const [total, notArrivedCount, arrivedUnpaid, arrivedPaid, resaleCount, open] = await Promise.all([
      prisma.order.count({ where }),
      prisma.order.count({ where: { ...where, ...notArrived } }),
      prisma.order.count({
        where: { ...where, ...arrived, dueAmount: { gt: 0 } },
      }),
      prisma.order.count({
        where: { ...where, ...arrived, dueAmount: { lte: 0 } },
      }),
      prisma.order.count({
        where: { AND: [scoped, { deletedAt: null, payeeKind: 'LEASING', isLeasing: false }] },
      }),
      prisma.order.findMany({
        where: {
          AND: [scoped, LEASING_INSTALLMENT_WHERE, { deletedAt: null, status: { not: 'CANCELLED' }, dueAmount: { gt: 0 }, debtClosedAt: null }],
        },
        select: {
          createdAt: true,
          subtotal: true,
          leasingFee: true,
          paidAmount: true,
          refundedAmount: true,
          isLeasing: true,
        },
      }),
    ]);
    let payDueToday = 0;
    let payOverdue = 0;
    for (const order of open) {
      const plan = buildLeasingPayPlan({ ...order, payGaps: gaps });
      if (plan?.dueToday) payDueToday += 1;
      if (plan?.overdue) payOverdue += 1;
    }
    res.json({
      data: {
        total,
        notArrived: notArrivedCount,
        arrivedUnpaid,
        arrivedPaid,
        payDueToday,
        payOverdue,
        resaleCount,
      },
    });
  }),
);

leasingOrdersRouter.get(
  '/',
  validate({ query: listQuery }),
  asyncHandler(async (req, res) => {
    const q = query<z.infer<typeof listQuery>>(req);
    const gaps = leasingPayGapsOf(await getSettingsCached());
    const scheduleFilter = q.goods === 'pay_due_today' || q.goods === 'pay_overdue';

    const where: Prisma.OrderWhereInput = {
      AND: [
        leasingVisibleOrderWhere(req.auth!),
        q.goods === 'resale' ? { payeeKind: 'LEASING', isLeasing: false } : LEASING_STAFF_ORDER_WHERE,
        { deletedAt: q.deleted ? { not: null } : null },
        q.goods === 'resale'
          ? {}
          : scheduleFilter
            ? { status: { not: 'CANCELLED' }, dueAmount: { gt: 0 }, debtClosedAt: null }
            : (leasingGoodsWhere(
                q.goods as 'all' | 'arrived' | 'not_arrived' | 'arrived_unpaid' | 'arrived_paid',
              ) as Prisma.OrderWhereInput),
        q.q
          ? {
              OR: [
                { code: { contains: q.q, mode: 'insensitive' } },
                { customer: { phone: { contains: q.q } } },
                { customer: { name: { contains: q.q, mode: 'insensitive' } } },
                { customer: { email: { contains: q.q.toLowerCase(), mode: 'insensitive' } } },
              ],
            }
          : {},
      ],
    };

    const include = {
      customer: { select: { id: true, name: true, phone: true, email: true } },
      items: {
        select: {
          id: true,
          qty: true,
          unitPrice: true,
          costPriceSnapshot: true,
          cancelledAt: true,
          arrivedQty: true, arrivedAt: true, handedOverQty: true, handedOverAt: true,
          round: { select: { ownerKind: true, ownerAdminId: true, ...TRANSIT_ROUND.select } },
        },
      },
      payments: { select: { kind: true, payeeKind: true, amount: true, correctsId: true } },
      batch: true,
    } as const;

    const orderBy = q.deleted ? ({ deletedAt: 'desc' } as const) : ({ createdAt: 'desc' } as const);
    let orders: Awaited<ReturnType<typeof prisma.order.findMany<{ include: typeof include }>>>;
    let total: number;
    if (scheduleFilter) {
      const candidates = await prisma.order.findMany({
        where,
        orderBy,
        select: {
          id: true,
          createdAt: true,
          subtotal: true,
          leasingFee: true,
          paidAmount: true,
          refundedAmount: true,
          isLeasing: true,
        },
      });
      const matchedIds = candidates
        .filter((order) => {
          const plan = buildLeasingPayPlan({ ...order, payGaps: gaps });
          return q.goods === 'pay_due_today' ? Boolean(plan?.dueToday) : Boolean(plan?.overdue);
        })
        .map((order) => order.id);
      total = matchedIds.length;
      const pageIds = matchedIds.slice((q.page - 1) * q.pageSize, q.page * q.pageSize);
      const pageRows = pageIds.length
        ? await prisma.order.findMany({ where: { id: { in: pageIds } }, include })
        : [];
      const byId = new Map(pageRows.map((row) => [row.id, row]));
      orders = pageIds
        .map((id) => byId.get(id))
        .filter((row): row is (typeof pageRows)[number] => Boolean(row));
    } else {
      [orders, total] = await Promise.all([
        prisma.order.findMany({
          where,
          orderBy,
          include,
          skip: (q.page - 1) * q.pageSize,
          take: q.pageSize,
        }),
        prisma.order.count({ where }),
      ]);
    }

    const titles = await orderTitles(orders.map((order) => order.id));
    res.json({
      data: orders.map((order) => {
        const scoped = overlayLeasingMoney(req.auth!, order);
        const totals = computeTotals({
          ...order,
          subtotal: scoped.subtotal,
          paidAmount: scoped.paidAmount,
          refundedAmount: scoped.refundedAmount,
        });
        const state = paymentState({ ...totals, dueAmount: scoped.dueAmount });
        return {
        id: order.id,
        code: order.code,
        title: titles.get(order.id) ?? 'Захиалга',
        status: order.status,
        statusLabel: partsText(orderParts(order)),
        customer: {
          id: order.customer.id,
            name: order.customer.name?.trim() || null,
          phone: order.customer.phone,
          email: order.customer.email,
        },
        itemCount: scoped.itemCount,
        subtotal: scoped.subtotal,
        deliveryFee: order.deliveryFee,
        storageFee: order.storageFee,
        cargoFee: order.cargoFee,
        paidAmount: scoped.paidAmount,
        refundedAmount: scoped.refundedAmount,
        dueAmount: scoped.dueAmount,
        unallocatedPaid: scoped.unallocatedPaid,
        unallocatedRefunded: scoped.unallocatedRefunded,
        attributedMoney: scoped.attributedMoney,
        paymentState: state,
        payeeKind: (order as { payeeKind?: string }).payeeKind,
        isResale: order.payeeKind === 'LEASING' && !order.isLeasing,
        mixedOwnership: scoped.mixedOwnership,
        ...serializeLeasing(order, gaps),
        paymentClaimedAt: order.paymentClaimedAt?.toISOString() ?? null,
        profit: scoped.profit,
        fulfilment: order.fulfilment,
        batch: batchSummary(order.batch),
        createdAt: order.createdAt.toISOString(),
        deletedAt: order.deletedAt?.toISOString() ?? null,
      };
      }),
      meta: { total, page: q.page, pageSize: q.pageSize, pages: Math.ceil(total / q.pageSize) },
    });
  }),
);

leasingOrdersRouter.get(
  '/:id',
  validate({ params: z.object({ id: z.string().min(1) }) }),
  asyncHandler(async (req, res) => {
    const orderId = param(req, 'id');
    await assertLeasingOrderAccess(orderId, req.auth!);
    await syncOrderStorageFee(orderId);

    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: {
        customer: true,
        items: {
          include: {
            product: LINE_PRODUCT,
            round: true,
          },
        },
        payments: { select: { kind: true, payeeKind: true, amount: true, correctsId: true } },
        batch: true,
        delivery: true,
      },
    });
    if (!order) throw notFound('Захиалга олдсонгүй.');
    const gaps = leasingPayGapsOf(await getSettingsCached());
    const detail = adminOrderDetail(order, gaps);
    const scoped = overlayLeasingMoney(req.auth!, order);
    let items = await attachItgelToItems(detail.items, order.id);
    items = filterLeasingDetailItems(req.auth!, scoped.mixedOwnership, items, order.items);
    const totals = computeTotals({
      ...order,
      subtotal: scoped.subtotal,
      paidAmount: scoped.paidAmount,
      refundedAmount: scoped.refundedAmount,
    });
    const state = paymentState({ ...totals, dueAmount: scoped.dueAmount });
    res.json({
      data: {
        ...detail,
        timeline: buildTimeline(order),
        items,
        mixedOwnership: scoped.mixedOwnership,
        attributedMoney: scoped.attributedMoney,
        subtotal: scoped.subtotal,
        paidAmount: scoped.paidAmount,
        refundedAmount: scoped.refundedAmount,
        dueAmount: scoped.dueAmount,
        unallocatedPaid: scoped.unallocatedPaid,
        unallocatedRefunded: scoped.unallocatedRefunded,
        profit: scoped.profit,
        netPaid: scoped.paidAmount - scoped.refundedAmount,
        total: totals.total,
        paymentState: state,
        paymentStateLabel: PAYMENT_STATE_LABEL[state],
      },
    });
  }),
);

leasingOrdersRouter.patch(
  '/:id/status',
  validate({
    params: z.object({ id: z.string().min(1) }),
    body: z.object({
      status: orderStatus,
      reason: z.string().trim().max(300).optional(),
      force: z.boolean().optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const { status, reason, force } = req.body as {
      status: z.infer<typeof orderStatus>;
      reason?: string;
      force?: boolean;
    };
    const orderId = param(req, 'id');
    await assertLeasingOrderMutation(orderId, req.auth!);
    assertManualStatus(status);
    if (force) assertMayPlace(req.auth?.role ?? '');

    if (status === 'CONFIRMED' && !force) {
      const totals = await loadOrderTotals(orderId);
      if (!fullyPaid(totals)) {
        const need = confirmThreshold(totals);
        throw conflict(
          `Лизингийн шимтгэл ороогүй байна. ${moneyText(need)}-с ${moneyText(totals.netPaid)} орсон. Төлбөрийг эхлээд бүртгэнэ үү.`,
          {
            subtotal: totals.subtotal,
            leasingFee: totals.leasingFee,
            netPaid: totals.netPaid,
            missing: need - totals.netPaid,
          },
        );
      }
    }

    await changeOrderStatus(orderId, status, { actor: actorOf(req), reason, requirePayment: !force });
    res.json({ data: await scopedLeasingOrderResponse(req.auth!, orderId) });
  }),
);

leasingOrdersRouter.post(
  '/:id/status/revert',
  validate({
    params: z.object({ id: z.string().min(1) }),
    body: z.object({ reason: z.string().trim().max(300).optional(), from: z.nativeEnum(OrderStatus).optional() }).optional(),
  }),
  asyncHandler(async (req, res) => {
    const orderId = param(req, 'id');
    await assertLeasingOrderMutation(orderId, req.auth!);
    const { reason, from } = (req.body ?? {}) as { reason?: string; from?: OrderStatus };

    await revertOrderStatus(orderId, { actor: actorOf(req), reason, from, role: req.auth?.role ?? '' });
    res.json({ data: await scopedLeasingOrderResponse(req.auth!, orderId) });
  }),
);

leasingOrdersRouter.post(
  '/bulk-status',
  validate({
    body: z.object({
      ids: z.array(z.string().min(1)).min(1).max(200),
      status: orderStatus,
      reason: z.string().trim().max(300).optional(),
      force: z.boolean().optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const { ids, status, reason, force } = req.body as {
      ids: string[];
      status: z.infer<typeof orderStatus>;
      reason?: string;
      force?: boolean;
    };
    const actor = actorOf(req);
    assertManualStatus(status);
    if (force) assertMayPlace(req.auth?.role ?? '');

    const orders = await prisma.order.findMany({
      where: { id: { in: ids }, AND: [leasingVisibleOrderWhere(req.auth!)] },
      select: {
        id: true,
        code: true,
        subtotal: true,
        deliveryFee: true,
        paidAmount: true,
        refundedAmount: true,
        leasingFee: true,
        shopPaidAmount: true,
        isLeasing: true,
        payeeKind: true,
        createdAt: true,
        customer: { select: { name: true } },
        items: {
          orderBy: { id: 'asc' },
          select: { nameSnapshot: true, cancelledAt: true, round: { select: { ownerKind: true, ownerAdminId: true } } },
        },
      },
    });
    const byId = new Map(orders.map((o) => [o.id, o]));

    const succeeded: string[] = [];
    const failed: { id: string; code?: string; name?: string | null; title?: string; message: string }[] = [];

    const cancelRun = startCancelRun();
    // Цуцлалт бүр QPay-гээс асуудаг тул 4-өөр зэрэг явуулж, вэбийн хүлээх хугацаанд багтаана.
    await mapConcurrent(ids, status === 'CANCELLED' ? 4 : 1, async (id) => {
      const order = byId.get(id);
      if (!order) {
        failed.push({ id, message: 'Захиалга олдсонгүй.' });
        return;
      }
      try {
        assertCanMutateScopedLeasingOrder(order, order.items, req.auth!);
        if (status === 'CONFIRMED' && !force) {
          const totals = computeTotals(order);
          if (!fullyPaid(totals)) {
            throw conflict(`Төлбөр дутуу: ${moneyText(confirmThreshold(totals) - totals.netPaid)} ороогүй байна.`);
          }
        }
        await changeOrderStatus(id, status, { actor, reason, requirePayment: !force, cancelRun });
        succeeded.push(id);
      } catch (error) {
        failed.push({
          id,
          code: order.code,
          name: order.customer.name,
          title: orderTitle(order),
          message: error instanceof AppError ? error.message : 'Тодорхойгүй алдаа.',
        });
      }
    });

    res.json({
      data: {
        requested: ids.length,
        succeeded: succeeded.length,
        failed,
        status,
      },
    });
  }),
);

type ScheduleSmsKind = 'due_today' | 'overdue' | 'arrived_unpaid';

const scheduleSmsBody = z.object({
  kind: z.enum(['due_today', 'overdue', 'arrived_unpaid']),
  orderIds: z.array(z.string().min(1).max(80)).min(1).max(500),
  template: z.string().max(SMS_TEMPLATE_MAX).optional(),
  overrides: z
    .array(
      z.object({
        orderId: z.string().min(1).max(80),
        text: z.string().min(1).max(400),
      }),
    )
    .max(500)
    .optional(),
});

async function scheduleSmsDraft(
  auth: LeasingAuth,
  body: {
    kind: ScheduleSmsKind;
    orderIds: string[];
    template?: string;
    overrides?: { orderId: string; text: string }[];
  },
) {
  const ids = [...new Set(body.orderIds)];
  const settings = await getSettingsCached();
  const gaps = leasingPayGapsOf(settings);
  const template = reminderTemplateOf(body.kind, body.template, settings);
  const where: Prisma.OrderWhereInput =
    body.kind === 'arrived_unpaid'
      ? {
          AND: [
            leasingVisibleOrderWhere(auth),
            LEASING_INSTALLMENT_WHERE,
            {
              deletedAt: null,
              debtClosedAt: null,
              id: { in: ids },
              ...(leasingGoodsWhere('arrived_unpaid') as Prisma.OrderWhereInput),
            },
          ],
        }
      : {
          AND: [
            leasingVisibleOrderWhere(auth),
            LEASING_INSTALLMENT_WHERE,
            {
              deletedAt: null,
              debtClosedAt: null,
              id: { in: ids },
              status: { not: 'CANCELLED' },
              dueAmount: { gt: 0 },
            },
          ],
        };
  const orders = await prisma.order.findMany({
    where,
    select: {
      id: true,
      code: true,
      createdAt: true,
      subtotal: true,
      leasingFee: true,
      paidAmount: true,
      refundedAmount: true,
      dueAmount: true,
      isLeasing: true,
      items: TITLE_ITEMS,
      customer: { select: { name: true, phone: true } },
    },
  });
  const overrideById = new Map((body.overrides ?? []).map((row) => [row.orderId, row.text] as const));
  const recipients: {
    orderId: string;
    code: string;
    name: string | null;
    title: string;
    phone: string;
    text: string;
    chars: number;
    segments: number;
  }[] = [];
  const skipped: { orderId: string; code: string; name: string | null; title: string; reason: string }[] = [];
  const failed: { orderId: string; code: string; name: string | null; title: string; error: string }[] = [];
  for (const order of orders) {
    const who = { orderId: order.id, code: order.code, name: order.customer.name, title: orderTitle(order) };
    const filled = filledScheduleSms({
      kind: body.kind,
      name: order.customer.name,
      dueAmount: order.dueAmount,
      plan: buildLeasingPayPlan({ ...order, payGaps: gaps }),
      template,
      override: overrideById.get(order.id),
    });
    if (filled.error) {
      failed.push({ ...who, error: filled.error });
      continue;
    }
    if (!filled.text) {
      skipped.push({ ...who, reason: 'Мессеж хоосон' });
      continue;
    }
    if (!order.customer.phone) {
      skipped.push({ ...who, reason: 'Утас алга' });
      continue;
    }
    const seg = smsSegmentOf(filled.text);
    recipients.push({
      ...who,
      phone: order.customer.phone,
      text: filled.text,
      chars: seg.chars,
      segments: seg.segments,
    });
  }
  return {
    sender: env.SMS_FROM ?? null,
    channel: 'leasing' as const,
    recipients,
    skipped,
    failed,
    previewToken: smsPreviewToken(recipients.map((row) => ({ id: row.orderId, text: row.text })), {
      channel: 'leasing',
      relatedType: 'order',
    }),
  };
}

/**
 * POST /orders/sms-reminders/preview — илгээхээс өмнө эцсийн мессеж.
 */
leasingOrdersRouter.post(
  '/sms-reminders/preview',
  validate({ body: scheduleSmsBody }),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof scheduleSmsBody>;
    res.json({ data: await scheduleSmsDraft(req.auth!, body) });
  }),
);

/**
 * POST /orders/sms-reminders — өнөөдөр төлөгдөөгүй, хуваарь хоцорсон, ирсэн·төлөөгүй бүгдэд.
 * `/:id`-ээс өмнө бүртгэнэ. Загварыг чимээгүй хадгалахгүй.
 */
leasingOrdersRouter.post(
  '/sms-reminders',
  validate({
    body: scheduleSmsBody.extend({
      previewToken: z.string().min(8).max(128),
      sendKey: z.string().trim().min(8).max(128),
    }),
  }),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof scheduleSmsBody> & { previewToken: string; sendKey: string };
    const draft = await scheduleSmsDraft(req.auth!, body);
    if (body.previewToken !== draft.previewToken) {
      throw conflict('Preview-ийн дараа хүлээн авагч эсвэл мессеж өөрчлөгдсөн. Дахин шалгана уу.');
    }
    const sent: string[] = [];
    const skipped = draft.skipped.length;
    const failed = [...draft.failed];
    let pending = 0;
    let delivered = 0;
    let unknown = 0;

    const results = await mapConcurrent(draft.recipients, 4, async (row) => {
      const { send, blockedByEarlier } = await dispatchSms({
        channel: 'leasing',
        purpose: 'leasing_schedule',
        phone: row.phone,
        text: row.text,
        relatedType: 'order',
        relatedId: row.orderId,
        confirmKey: body.sendKey,
      });
      // Явуулаагүйг «илгээсэн» гэж тоолохгүй.
      return blockedByEarlier ? { ...send, accepted: false, error: EARLIER_SMS_OPEN } : send;
    });
    for (const [index, result] of results.entries()) {
      const row = draft.recipients[index]!;
      if (result.status === 'rejected') {
        failed.push({ orderId: row.orderId, code: row.code, name: row.name, title: row.title, error: 'SMS-ийн хариуг баталгаажуулж чадсангүй. Илгээлтийн төлөвийг шалгана уу.' });
        continue;
      }
      const send = result.value;
      if (!send.accepted) {
        failed.push({ orderId: row.orderId, code: row.code, name: row.name, title: row.title, error: send.error ?? 'SMS илгээгдсэнгүй.' });
        continue;
      }
      sent.push(row.orderId);
      if (send.status === 'delivered') delivered += 1;
      else if (send.status === 'unknown') unknown += 1;
      else pending += 1;
    }

    await audit({
      actor: actorOf(req),
      action: 'LEASING_SCHEDULE_SMS',
      entity: 'Order',
      entityId: body.kind,
      after: {
        kind: body.kind,
        requested: body.orderIds.length,
        sent: sent.length,
        skipped,
        failed: failed.length,
        pending,
        delivered,
        unknown,
      },
    });

    res.json({ data: { sent: sent.length, skipped, pending, delivered, failed, unknown } });
  }),
);

/**
 * GET /orders/:id/sms — явуулах сануулгын урьдчилсан харагдац.
 */
leasingOrdersRouter.get(
  '/:id/sms',
  validate({ params: z.object({ id: z.string().min(1) }) }),
  asyncHandler(async (req, res) => {
    const preview = await payReminderPreview(param(req, 'id'), req.auth!);
    const seg = smsSegmentOf(preview.text);
    res.json({
      data: {
        sender: env.SMS_FROM ?? null,
        channel: 'leasing',
        text: preview.text,
        phone: preview.order.customer.phone,
        name: preview.order.customer.name,
        amount: preview.amount,
        chars: seg.chars,
        segments: seg.segments,
        previewToken: smsPreviewToken([{ id: preview.order.id, text: preview.text }], {
          channel: 'leasing',
          relatedType: 'order',
        }),
      },
    });
  }),
);

leasingOrdersRouter.post(
  '/:id/sms/preview',
  validate({
    params: z.object({ id: z.string().min(1) }),
    body: z.object({ text: z.string().min(1).max(400).optional() }),
  }),
  asyncHandler(async (req, res) => {
    const preview = await payReminderPreview(param(req, 'id'), req.auth!);
    const text = (req.body as { text?: string }).text != null
      ? assertSendSmsText((req.body as { text?: string }).text!)
      : preview.text;
    const seg = smsSegmentOf(text);
    res.json({
      data: {
        sender: env.SMS_FROM ?? null,
        channel: 'leasing',
        text,
        phone: preview.order.customer.phone,
        name: preview.order.customer.name,
        amount: preview.amount,
        chars: seg.chars,
        segments: seg.segments,
        previewToken: smsPreviewToken([{ id: preview.order.id, text }], {
          channel: 'leasing',
          relatedType: 'order',
        }),
      },
    });
  }),
);

/**
 * POST /orders/:id/sms — төлбөрийн сануулга. Автомат биш.
 */
leasingOrdersRouter.post(
  '/:id/sms',
  validate({
    params: z.object({ id: z.string().min(1) }),
    body: z.object({
      kind: z.enum(['pay_reminder']).default('pay_reminder'),
      text: z.string().min(1).max(400).optional(),
      previewToken: z.string().min(8).max(128),
      sendKey: z.string().trim().min(8).max(128),
    }),
  }),
  asyncHandler(async (req, res) => {
    const body = req.body as { kind?: 'pay_reminder'; text?: string; previewToken: string; sendKey: string };
    const preview = await payReminderPreview(param(req, 'id'), req.auth!);
    const text = body.text != null ? assertSendSmsText(body.text) : preview.text;
    const expected = smsPreviewToken([{ id: preview.order.id, text }], {
      channel: 'leasing',
      relatedType: 'order',
    });
    if (body.previewToken !== expected) {
      throw conflict('Preview-ийн дараа мессеж өөрчлөгдсөн. Дахин шалгана уу.');
    }
    const { send, blockedByEarlier } = await dispatchSms({
      channel: 'leasing',
      purpose: 'leasing_pay',
      phone: preview.order.customer.phone!,
      text,
      relatedType: 'order',
      relatedId: preview.order.id,
      confirmKey: body.sendKey,
    });
    if (blockedByEarlier) throw conflict(EARLIER_SMS_OPEN);
    if (!send.accepted) throw badRequest(send.error ?? 'SMS илгээгдсэнгүй.');

    await audit({
      actor: actorOf(req),
      action: 'LEASING_PAY_SMS',
      entity: 'Order',
      entityId: preview.order.id,
      after: {
        kind: 'pay_reminder',
        amount: preview.amount,
        customized: body.text != null,
        smsId: send.id ?? null,
        smsStatus: send.status,
      },
    });

    res.json({
      data: {
        ok: true,
        amount: preview.amount,
        smsStatus: send.status,
      },
    });
  }),
);

const transferBody = z.object({
  reason: z.string().trim().min(3).max(300),
  lines: z
    .array(
      z.object({
        orderItemId: z.string().min(1),
        qty: z.coerce.number().int().min(1).max(1000),
        resaleUnitPrice: priceInput('Дахин борлуулах үнэ', 100_000_000),
      }),
    )
    .min(1)
    .max(50),
});

leasingOrdersRouter.get(
  '/:id/ready-transfer',
  validate({ params: z.object({ id: z.string().min(1) }) }),
  asyncHandler(async (req, res) => {
    const orderId = param(req, 'id');
    await assertLeasingOrderAccess(orderId, req.auth!);
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: {
        items: { include: { round: { select: { ownerKind: true, ownerAdminId: true } } } },
        payments: { select: { kind: true, payeeKind: true, amount: true, correctsId: true } },
        readyTransfers: { orderBy: { createdAt: 'desc' }, take: 20 },
      },
    });
    if (!order) throw notFound('Захиалга олдсонгүй.');
    const scoped = overlayLeasingMoney(req.auth!, order);
    const visibleItems = filterLeasingDetailItems(
      req.auth!,
      scoped.mixedOwnership,
      order.items,
      order.items,
    );
    res.json({
      data: {
        isLeasing: order.isLeasing,
        mixedOwnership: scoped.mixedOwnership,
        attributedMoney: scoped.attributedMoney,
        netPaid: scoped.paidAmount - scoped.refundedAmount,
        dueAmount: scoped.dueAmount,
        unallocatedPaid: scoped.unallocatedPaid,
        unallocatedRefunded: scoped.unallocatedRefunded,
        writtenOffAmount: order.writtenOffAmount,
        debtClosedAt: order.debtClosedAt?.toISOString() ?? null,
        items: visibleItems.map((item) => {
          const avail = transferAvailability(item);
          return {
            id: item.id,
            name: item.nameSnapshot,
            qty: item.qty,
            availableQty: avail.availableQty,
            eligible: avail.ok,
            reason: avail.reason ?? null,
            unitPrice: item.unitPrice,
            selections: selectionsOf(item.selections),
            cancelled: item.cancelledAt !== null,
            handedOver: item.handedOverAt !== null,
            transferred: item.transferredAt !== null,
          };
        }),
        transfers: order.readyTransfers.map((row) => ({
          id: row.id,
          reason: row.reason,
          paidKeptAmount: row.paidKeptAmount,
          dueClosedAmount: row.dueClosedAmount,
          wroteOffDebt: row.wroteOffDebt,
          remainingActiveQty: row.remainingActiveQty,
          createdAt: row.createdAt.toISOString(),
        })),
      },
    });
  }),
);

leasingOrdersRouter.post(
  '/:id/ready-transfer/preview',
  validate({ params: z.object({ id: z.string().min(1) }), body: transferBody }),
  asyncHandler(async (req, res) => {
    const orderId = param(req, 'id');
    await assertLeasingOrderMutation(orderId, req.auth!);
    const body = req.body as z.infer<typeof transferBody>;
    const preview = await loadTransferPreview(orderId, body.lines);
    res.json({ data: { ...serializeTransferPreview(preview), reason: body.reason } });
  }),
);

leasingOrdersRouter.post(
  '/:id/ready-transfer',
  validate({ params: z.object({ id: z.string().min(1) }), body: transferBody }),
  asyncHandler(async (req, res) => {
    const orderId = param(req, 'id');
    await assertLeasingOrderMutation(orderId, req.auth!);
    const body = req.body as z.infer<typeof transferBody>;
    const ownerAdminId = await resolveReadyTransferOwner(orderId);
    // Түлхүүргүй бол шинэчлэлээс өмнө нээсэн хуудас: өмнөхөөрөө.
    const key = readCheckoutIdempotencyKey(req.headers['idempotency-key']);
    const result = await executeReadyTransfer({
      orderId,
      ownerAdminId,
      reason: body.reason,
      lines: body.lines,
      actor: actorOf(req),
      once: key ? { actorId: req.auth!.sub, key } : undefined,
    });
    res.status(201).json({
      data: {
        transferId: result.transferId,
        destRoundIds: result.destRoundIds,
        preview: serializeTransferPreview(result.preview),
        order: await scopedLeasingOrderResponse(req.auth!, orderId),
      },
    });
  }),
);
