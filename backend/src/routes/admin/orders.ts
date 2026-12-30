import { Router } from 'express';
import { OrderStatus, type Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../prisma.js';
import { normalizePhone, PHONE_RE } from '../../lib/code.js';
import { orderTitle, TITLE_ITEMS } from '../../lib/orderWords.js';
import { mapConcurrent } from '../../lib/mapConcurrent.js';
import { hashActorPayload, readActorIdempotencyKey } from '../../lib/actorIdempotency.js';
import { canonicalCheckoutPayload, isUniqueConstraintError, readCheckoutIdempotencyKey } from '../../lib/checkoutIdempotency.js';
import { AppError, badRequest, conflict, notFound } from '../../lib/errors.js';
import { profitOf, moneyText } from '../../lib/money.js';
import { actorOf } from '../../middleware/auth.js';
import { asyncHandler, param, query, validate } from '../../middleware/validate.js';
import { adminOrderDetail } from '../../modules/orders/adminDetail.js';
import { completionOf, LAST_PAYMENT, missingOf, ORDER_STAGES, stageWhere } from '../../modules/orders/completion.js';
import { orderEditInfo, previewOrderEdit, saveOrderEdit, swapInfo } from '../../modules/orders/edit.js';
import { listPeople, PEOPLE_SUBS, PEOPLE_TABS, peopleOrderIds, personOrders } from '../../modules/orders/people.js';
import { COUNTER_METHODS } from '../../modules/orders/counterPayment.js';
import { assertMayRecord, referenceOf } from '../../modules/orders/manualPayment.js';
import { MAX_INT } from '../../lib/inputs.js';
import { createOrder, createOrderOnce } from '../../services/createOrder.js';
import { adminPaymentsRouter } from './payments.js';
import { adminOrderQpayRouter } from './orderQpay.js';
import { serializeLeasing, SHOP_STAFF_ORDER_WHERE } from '../../lib/leasing.js';
import { DELETED_RETENTION_MS, hasMoneyTrail, moneyTrailCount } from '../../lib/orderRetention.js';
import {
  computeTotals,
  fullyPaid,
  loadOrderTotals,
  paymentState,
  confirmThreshold,
} from '../../services/money.js';
import { orderParts, partsText, stateWhere, TRANSIT_ROUND } from '../../modules/orders/state.js';
import { assertManualStatus, assertMayPlace, changeOrderStatus, revertOrderStatus, startCancelRun } from '../../services/orders.js';
import {
  batchSummary,
  ADMIN_ITEMS,
} from '../../services/serialize.js';
import { syncOrderStorageFee } from '../../services/storageFee.js';
import { listOrdersByProduct, ordersByProductDates, productRowsOf, ROUND_STATES, type RoundState } from '../../services/ordersByProduct.js';
import { PRODUCT_TABS, productDates, productDays, type ProductTab } from '../../modules/orders/byProductDays.js';
import { getSettingsCached, leasingPayGapsOf } from '../../services/settings.js';
import { attachItgelToItems } from '../../services/itgelSettlement.js';
import { resolveAdminOrderCustomer } from '../../services/adminOrderCustomer.js';

export const adminOrdersRouter = Router();

// /api/admin/orders/:id/payments — төлбөр, буцаалт, мөр цуцлах
adminOrdersRouter.use('/:id/payments', adminPaymentsRouter);
// /api/admin/orders/:id/qpay — QPay шалгах, цуцлах, жагсаах
adminOrdersRouter.use('/:id/qpay', adminOrderQpayRouter);

const orderStatus = z.enum([
  'NEW',
  'CONFIRMED',
  'IN_BATCH',
  'IN_TRANSIT',
  'ARRIVED',
  'HANDED_OVER',
  'CANCELLED',
]);

const listQuery = z.object({
  status: orderStatus.optional(),
  q: z.string().trim().min(1).max(60).optional(),
  batch: z.string().min(1).optional(),
  fulfilment: z.enum(['PICKUP', 'DELIVERY']).optional(),
  /** Идэвхтэй, Дууссан, Цуцлагдсан. Заагаагүй бол бүгд: өмнөх холбоосууд хэвээр. */
  stage: z.enum(ORDER_STAGES).optional(),
  /** Хэрэглэгч "шилжүүлсэн" гэж мэдэгдсэн, гэвч мөнгө нь ороогүй захиалгууд. */
  claimed: z.coerce.boolean().optional(),
  /** Soft-deleted («Устсан») захиалгууд — 10 хоног, мөнгөний ул мөртэй бол үүрд хадгална. */
  deleted: z.coerce.boolean().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

adminOrdersRouter.get(
  '/',
  validate({ query: listQuery }),
  asyncHandler(async (req, res) => {
    const q = query<z.infer<typeof listQuery>>(req);

    const where: Prisma.OrderWhereInput = {
      deletedAt: q.deleted ? { not: null } : null,
      ...SHOP_STAFF_ORDER_WHERE,
      AND: [...stageWhere(q.stage), ...(q.status ? [stateWhere(q.status)] : [])],
      ...(q.batch ? { batchId: q.batch } : {}),
      ...(q.fulfilment ? { fulfilment: q.fulfilment } : {}),
      ...(q.claimed ? { paymentClaimedAt: { not: null }, dueAmount: { gt: 0 } } : {}),
      ...(q.q
        ? {
            OR: [
              { code: { contains: q.q, mode: 'insensitive' } },
              { customer: { phone: { contains: q.q } } },
              { customer: { name: { contains: q.q, mode: 'insensitive' } } },
              { customer: { email: { contains: q.q.toLowerCase(), mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const [total, orders, settings] = await Promise.all([
      prisma.order.count({ where }),
      prisma.order.findMany({
        where,
        orderBy: q.deleted ? { deletedAt: 'desc' } : q.stage === 'done' ? [{ handedOverAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }] : { createdAt: 'desc' },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        include: {
          customer: { select: { id: true, name: true, phone: true, email: true } },
          items: {
            orderBy: { id: 'asc' },
            select: { nameSnapshot: true, qty: true, unitPrice: true, costPriceSnapshot: true, cancelledAt: true, arrivedQty: true, arrivedAt: true, handedOverQty: true, handedOverAt: true, fulfilment: true, round: TRANSIT_ROUND },
          },
          batch: true,
          delivery: { select: { courierName: true } },
          payments: LAST_PAYMENT,
          ...moneyTrailCount,
        },
      }),
      getSettingsCached(),
    ]);
    const gaps = leasingPayGapsOf(settings);

    // Агуулахын хураамж — жагсаалт дээр sync хийхгүй (N+1 удаашрал).
    // Cron + захиалга/хүлээлгэн өгөх нээхэд шинэчлэгдэнэ.

    const now = Date.now();

    res.json({
      data: orders.map((order) => {
        // Мөнгөний ул мөртэй захиалга устахгүй тул хугацаа харуулахгүй.
        const purgeAt = order.deletedAt && !hasMoneyTrail(order)
          ? new Date(order.deletedAt.getTime() + DELETED_RETENTION_MS)
          : null;
        const daysLeft = purgeAt
          ? Math.max(0, Math.ceil((purgeAt.getTime() - now) / (24 * 60 * 60 * 1000)))
          : null;
        const states = orderParts(order);
        return {
          id: order.id,
          code: order.code,
          title: orderTitle(order),
          status: order.status,
          statusLabel: partsText(states),
          states,
          customer: {
            id: order.customer.id,
            name: order.customer.name?.trim() || null,
            phone: order.customer.phone,
            email: order.customer.email,
          },
          itemCount: order.items
            .filter((i) => i.cancelledAt === null)
            .reduce((sum, i) => sum + i.qty, 0),
          subtotal: order.subtotal,
          deliveryFee: order.deliveryFee,
          storageFee: order.storageFee,
          cargoFee: order.cargoFee,
          paidAmount: order.paidAmount,
          refundedAmount: order.refundedAmount,
          dueAmount: order.dueAmount,
          paymentState: paymentState(computeTotals(order)),
          ...serializeLeasing(order, gaps),
          paymentClaimedAt: order.paymentClaimedAt?.toISOString() ?? null,
          profit: profitOf(order.items.filter((i) => i.cancelledAt === null)),
          fulfilment: order.fulfilment,
          completion: completionOf(order),
          batch: batchSummary(order.batch),
          createdAt: order.createdAt.toISOString(),
          deletedAt: order.deletedAt?.toISOString() ?? null,
          purgeAt: purgeAt?.toISOString() ?? null,
          daysLeft,
        };
      }),
      meta: { total, page: q.page, pageSize: q.pageSize, pages: Math.ceil(total / q.pageSize) },
    });
  }),
);

const peopleQuery = z.object({
  tab: z.enum(PEOPLE_TABS).default('ordered'),
  sub: z.enum(PEOPLE_SUBS).optional(),
  /** Нэр, утас, бараа. Дотоод код бичвэл бас олно. */
  q: z.string().trim().min(1).max(60).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(30),
});

/** GET /orders/people — «Захиалга»: нэг хүн нэг мөр, Захиалсан / Ирсэн / Олгосон. `/:id`-ээс өмнө. */
adminOrdersRouter.get(
  '/people',
  validate({ query: peopleQuery }),
  asyncHandler(async (req, res) => {
    res.json(await listPeople(query<z.infer<typeof peopleQuery>>(req)));
  }),
);

/** GET /orders/people/:id — хүний бүх бараа, үлдэгдэл. Түүх зөвхөн ADMIN, OWNER-т. */
adminOrdersRouter.get(
  '/people/:id',
  validate({ params: z.object({ id: z.string().min(1).max(60) }) }),
  asyncHandler(async (req, res) => {
    res.json({ data: await personOrders(param(req, 'id'), req.auth?.role) });
  }),
);

const exportQuery = z.object({
  status: orderStatus.optional(),
  q: z.string().trim().min(1).max(60).optional(),
  batch: z.string().min(1).optional(),
  fulfilment: z.enum(['PICKUP', 'DELIVERY']).optional(),
  /** Идэвхтэй, Дууссан, Цуцлагдсан. Заагаагүй бол бүгд: өмнөх холбоосууд хэвээр. */
  stage: z.enum(ORDER_STAGES).optional(),
  claimed: z.coerce.boolean().optional(),
  deleted: z.coerce.boolean().optional(),
  /** «Захиалга» хуудасны цэс, дэд шүүлт: дэлгэц дээрх хүмүүсийн тэр төлөвийн захиалгууд. */
  tab: z.enum(PEOPLE_TABS).optional(),
  sub: z.enum(PEOPLE_SUBS).optional(),
  /** Сонгосон захиалгын id — таслалаар (шүүлтээс илүү чухал). */
  ids: z.string().trim().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(500),
});

/**
 * GET /orders/export — Excel/хэвлэхэд зориулсан дэлгэрэнгүй жагсаалт
 * (мөр бүрийн selections, хэмжээ, өнгө гэх мэт).
 * `/:id`-ээс өмнө бүртгэнэ.
 */
adminOrdersRouter.get(
  '/export',
  validate({ query: exportQuery }),
  asyncHandler(async (req, res) => {
    const q = query<z.infer<typeof exportQuery>>(req);
    const ids = q.ids
      ? [...new Set(q.ids.split(',').map((s) => s.trim()).filter(Boolean))].slice(0, 500)
      : q.tab ? await peopleOrderIds({ tab: q.tab, sub: q.sub, q: q.q }, q.limit) : null;

    const where: Prisma.OrderWhereInput = ids
      ? { id: { in: ids }, ...SHOP_STAFF_ORDER_WHERE }
      : {
          deletedAt: q.deleted ? { not: null } : null,
          ...SHOP_STAFF_ORDER_WHERE,
          AND: [...stageWhere(q.stage), ...(q.status ? [stateWhere(q.status)] : [])],
          ...(q.batch ? { batchId: q.batch } : {}),
          ...(q.fulfilment ? { fulfilment: q.fulfilment } : {}),
          ...(q.claimed ? { paymentClaimedAt: { not: null }, dueAmount: { gt: 0 } } : {}),
          ...(q.q
            ? {
                OR: [
                  { code: { contains: q.q, mode: 'insensitive' } },
                  { customer: { phone: { contains: q.q } } },
                  { customer: { name: { contains: q.q, mode: 'insensitive' } } },
                  { customer: { email: { contains: q.q.toLowerCase(), mode: 'insensitive' } } },
                ],
              }
            : {}),
        };

    const orders = await prisma.order.findMany({
      where,
      orderBy: q.deleted && !ids ? { deletedAt: 'desc' } : { createdAt: 'desc' },
      take: q.limit,
      include: {
        customer: true,
        items: ADMIN_ITEMS,
        batch: true,
        delivery: true,
      },
    });

    const byId = new Map(orders.map((o) => [o.id, o]));
    const sorted = ids
      ? ids.map((id) => byId.get(id)).filter((o): o is (typeof orders)[number] => Boolean(o))
      : orders;

    const gaps = leasingPayGapsOf(await getSettingsCached());
    res.json({
      data: sorted.map((order) => adminOrderDetail(order, gaps)),
      meta: { total: sorted.length, limit: q.limit },
    });
  }),
);

const byDate = {
  year: z.coerce.number().int().min(2020).max(2100).optional(),
  month: z.coerce.number().int().min(1).max(12).optional(),
  /** Олон өдөр — «1,5,14». */
  days: z.string().trim().regex(/^(\d{1,2})(,\d{1,2}){0,30}$/, 'Өдөр буруу байна.').optional(),
};
function wholeDate(body: { year?: number; month?: number; days?: string; day?: number }, ctx: z.RefinementCtx): void {
  const hasDays = body.days !== undefined || body.day !== undefined;
  if ((body.month !== undefined || hasDays) && body.year === undefined) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Он сонгоно уу.', path: ['year'] });
  if (hasDays && body.month === undefined) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Сар сонгоно уу.', path: ['month'] });
}
const dayNumbers = (days: string | undefined): number[] => [...new Set((days ?? '').split(',').map((s) => Number(s.trim())))].filter((n) => Number.isInteger(n) && n >= 1 && n <= 31);

/** GET /orders/by-product/days — «Захиалга авч байгаа», «Хаагдсан» табын өдрийн хаалттай мөрүүд. `good` бол тэр нэг гаргалт, аль ч табынх нь. */
adminOrdersRouter.get(
  '/by-product/days',
  validate({ query: z.object({ tab: z.enum(PRODUCT_TABS), q: z.string().trim().max(80).optional(), before: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), good: z.string().min(1).max(64).optional(), ...byDate }).superRefine(wholeDate) }),
  asyncHandler(async (req, res) => {
    const { days, ...q } = query<{ tab: ProductTab; q?: string; before?: string; good?: string; year?: number; month?: number; days?: string }>(req);
    res.json({ data: await productDays({ ...q, days: dayNumbers(days) }) });
  }),
);

/** GET /orders/by-product/goods?ids= — нээсэн өдрийн, сонгосон бараанууд. Нэг хүсэлтэд 100 хүртэл. */
adminOrdersRouter.get(
  '/by-product/goods',
  validate({ query: z.object({ ids: z.string().min(1).max(12_000) }) }),
  asyncHandler(async (req, res) => {
    const { ids } = query<{ ids: string }>(req);
    res.json({ data: await productRowsOf([...new Set(ids.split(',').map((id) => id.trim()).filter(Boolean))].slice(0, 100)) });
  }),
);

/** Өмнөх хуудасны жагсаалт: одоогийн дэлгэц `/days`, `/goods`-ийг ашиглана. */
const byProductQuery = z.object({
  closed: z.enum(['all', 'open', 'closed']).default('all'),
  /** Захиалга авч байгаа, Замд гараагүй, Замд. Заагаагүй бол бүгд. */
  state: z.enum(ROUND_STATES).optional(),
  ...byDate,
  /** Нэг өдөр — хуучин клиент. */
  day: z.coerce.number().int().min(1).max(31).optional(),
  q: z.string().trim().min(1).max(80).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
}).superRefine(wholeDate);

/**
 * GET /orders/by-product — захиалгыг бараа/гаргалтаар. `/:id`-ээс өмнө.
 */
adminOrdersRouter.get(
  '/by-product',
  validate({ query: byProductQuery }),
  asyncHandler(async (req, res) => {
    const q = query<z.infer<typeof byProductQuery>>(req);
    const days = q.days ? dayNumbers(q.days) : q.day ? [q.day] : [];
    const result = await listOrdersByProduct({
      closed: q.closed,
      state: q.state,
      year: q.year,
      month: q.month,
      days,
      q: q.q,
      page: q.page,
      pageSize: q.pageSize,
    });
    res.json({
      data: result.rows,
      meta: {
        total: result.total,
        page: result.page,
        pageSize: result.pageSize,
        pages: Math.ceil(result.total / result.pageSize),
        counts: result.counts,
      },
    });
  }),
);

/** GET /orders/by-product/dates — огнооны сонголт. `tab`-гүй бол өмнөх хуудасных. */
adminOrdersRouter.get(
  '/by-product/dates',
  validate({ query: z.object({ tab: z.enum(PRODUCT_TABS).optional(), closed: z.enum(['all', 'open', 'closed']).default('all'), state: z.enum(ROUND_STATES).optional() }) }),
  asyncHandler(async (req, res) => {
    const q = query<{ tab?: ProductTab; closed: 'all' | 'open' | 'closed'; state?: RoundState }>(req);
    res.json({ data: q.tab ? await productDates(q.tab) : await ordersByProductDates(q.closed, q.state) });
  }),
);

const emailSchema = z
  .string()
  .trim()
  .email('И-мэйл буруу байна.')
  .max(120)
  .transform((v) => v.toLowerCase());

const phoneSchema = z
  .string()
  .trim()
  .transform(normalizePhone)
  .refine((v) => PHONE_RE.test(v), 'Утасны дугаар буруу байна (8 орон).');

const createOrderBody = z
  .object({
    customerId: z.string().min(1).optional(),
    email: emailSchema.optional(),
    phone: phoneSchema.optional(),
    name: z.string().trim().min(1).max(80).optional(),
    note: z.string().trim().max(500).optional(),
    status: z.enum(['NEW', 'CONFIRMED']).default('NEW'),
    markPaid: z.boolean().default(false),
    /** «Одоо төлсөн»: зөвхөн ADMIN. Бүтэн төлсөн бол захиалга шууд «Захиалсан». */
    payment: z.object({
      method: z.enum(COUNTER_METHODS),
      amount: z.number().int().min(1).max(MAX_INT, 'Дүн хэт их байна.'),
      reference: z.string().trim().max(120).optional(),
      due: z.number().int().min(1).max(MAX_INT),
    }).optional(),
    items: z
      .array(
        z.object({
          productId: z.string().min(1),
          qty: z.coerce.number().int().min(1).max(50),
          selections: z
            .record(z.string().trim().min(1).max(40), z.string().trim().min(1).max(40))
            .optional(),
          size: z.string().trim().max(40).optional(),
          color: z.string().trim().max(40).optional(),
        }),
      )
      .min(1)
      .max(30),
  })
  .superRefine((body, ctx) => {
    if (body.payment && body.status !== 'NEW') {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Одоо төлсөн захиалга бүтэн төлөгдвөл өөрөө «Захиалсан» болно.', path: ['status'] });
    }
    if (!body.customerId && !body.email && !body.phone) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Хэрэглэгч сонгох эсвэл утас/и-мэйл оруулна уу.',
        path: ['phone'],
      });
    }
  });

/** Зэрэг дарахад шинэ хэрэглэгчийг түрүүлсэн нь бүртгэсэн байж болно: дахин хайхад олдоно. */
const resolveOnce = (body: z.infer<typeof createOrderBody>) =>
  resolveAdminOrderCustomer(body).catch((error: unknown) => {
    if (isUniqueConstraintError(error)) return resolveAdminOrderCustomer(body);
    throw error;
  });

/** POST /orders — админ гараар захиалга оруулах. */
adminOrdersRouter.post(
  '/',
  validate({ body: createOrderBody }),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof createOrderBody>;
    if (body.markPaid) throw conflict('Төлбөрийг QPay-ээр авна. Захиалга үүсгэхдээ гараар орлого бүртгэхгүй.');
    const actor = actorOf(req);
    if (body.payment) assertMayRecord(req.auth?.role);
    if (body.status === 'CONFIRMED') assertMayPlace(req.auth?.role ?? '');
    const pay = body.payment && { ...body.payment, reference: referenceOf(body.payment.method, body.payment.reference) };

    // Түлхүүргүй бол хуучин нээлттэй хуудас: өмнөхөөрөө.
    const key = readCheckoutIdempotencyKey(req.headers['idempotency-key']);
    const { customerId: pickedId, email, phone, status } = body;
    const once = key
      ? { actorId: req.auth!.sub, key, payloadHash: hashActorPayload([canonicalCheckoutPayload(body), pickedId ?? null, email ?? null, phone ?? null, status, ...(pay ? [pay] : [])]) }
      : undefined;

    const order = await createOrderOnce(once, async () => {
      if (pay && !once) throw badRequest('Хуудсаа дахин ачаалаад захиалгаа оруулна уу.');
      return createOrder({
      pay,
      customerId: pickedId ?? await resolveOnce(body),
      items: body.items,
      note: body.note,
      actor,
      allowClosed: true,
      status: body.status,
      markPaid: body.status === 'CONFIRMED' ? body.markPaid : false,
      customerName: body.name,
      once,
      });
    }, status, actor);

    const full = await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
      include: {
        customer: true,
        items: ADMIN_ITEMS,
        batch: true,
        delivery: true,
      },
    });

    res.status(201).json({
      data: adminOrderDetail(full, leasingPayGapsOf(await getSettingsCached())),
    });
  }),
);

adminOrdersRouter.get(
  '/:id',
  validate({ params: z.object({ id: z.string().min(1) }) }),
  asyncHandler(async (req, res) => {
    const orderId = param(req, 'id');
    await syncOrderStorageFee(orderId);
    res.json({ data: await openOrder(orderId, req.auth?.role) });
  }),
);

/** Захиалгын хуудас: дүн, мөр, засаж болох эсэх, засварын түүх. */
async function openOrder(orderId: string, role: string | undefined) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      customer: true,
      items: ADMIN_ITEMS,
      batch: true,
      delivery: true,
      payments: LAST_PAYMENT,
    },
  });
  if (!order) throw notFound('Захиалга олдсонгүй.');
  const detail = adminOrderDetail(order, leasingPayGapsOf(await getSettingsCached()));
  const [items, edits] = await Promise.all([attachItgelToItems(detail.items, order.id), orderEditInfo(order.id, role)]);
  const completion = completionOf(order);
  return { ...detail, items, ...edits, completion: completion && { ...completion, missing: missingOf(order) } };
}

const editBody = z.object({
  /** `edit.version`: ажилтны дэлгэц дээрх захиалга. */
  version: z.string().min(1).max(64),
  lines: z.array(z.object({
    itemId: z.string().min(1).optional(),
    productId: z.string().min(1).optional(),
    selections: z.record(z.string().trim().min(1).max(40), z.string().trim().min(1).max(40)).optional(),
    qty: z.coerce.number().int().min(1).max(200),
  })).min(1).max(30),
});

/** POST /orders/:id/edit/preview — хадгалахад юу болохыг харуулна. Юу ч бичихгүй. Зөвхөн ADMIN. */
adminOrdersRouter.post(
  '/:id/edit/preview',
  validate({ params: z.object({ id: z.string().min(1) }), body: editBody }),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof editBody>;
    res.json({ data: await previewOrderEdit({ ...body, orderId: param(req, 'id'), role: req.auth?.role }, actorOf(req)) });
  }),
);

const saveEditBody = editBody.extend({
  reason: z.string().trim().max(300).optional(),
  expected: z.object({ total: z.number().int(), dueAmount: z.number().int() }),
});

/** POST /orders/:id/edit — урьдчилж харсан засварыг хадгална. `Idempotency-Key` заавал. Зөвхөн ADMIN. */
adminOrdersRouter.post(
  '/:id/edit',
  validate({ params: z.object({ id: z.string().min(1) }), body: saveEditBody }),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof saveEditBody>;
    const orderId = param(req, 'id');
    await saveOrderEdit({ ...body, orderId, role: req.auth?.role, actorId: req.auth!.sub, key: readActorIdempotencyKey(req.headers['idempotency-key']) });
    res.json({ data: await openOrder(orderId, req.auth?.role) });
  }),
);

const swapBody = z.object({
  version: z.string().min(1).max(64),
  swap: z.object({
    itemId: z.string().min(1),
    roundId: z.string().min(1).optional(),
    selections: z.record(z.string().trim().min(1).max(40), z.string().trim().min(1).max(40)),
    qty: z.number().int().min(1).max(10_000),
    reason: z.enum(['WRONG', 'REQUEST']),
    arrival: z.enum(['HERE', 'LATER']),
    price: z.enum(['ORIGINAL', 'NEW']).optional(),
    old: z.enum(['READY', 'NOTE']).optional(),
  }),
});

/** GET /orders/:id/swap/:itemId — «Солих» цонхны мэдээлэл. Зөвхөн ADMIN. */
adminOrdersRouter.get(
  '/:id/swap/:itemId',
  validate({ params: z.object({ id: z.string().min(1), itemId: z.string().min(1) }) }),
  asyncHandler(async (req, res) => {
    res.json({ data: await swapInfo(param(req, 'id'), param(req, 'itemId'), req.auth?.role) });
  }),
);

/** POST /orders/:id/swap/preview — юу болохыг харуулна, юу ч бичихгүй. Зөвхөн ADMIN. */
adminOrdersRouter.post(
  '/:id/swap/preview',
  validate({ params: z.object({ id: z.string().min(1) }), body: swapBody }),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof swapBody>;
    res.json({ data: await previewOrderEdit({ ...body, lines: [], orderId: param(req, 'id'), role: req.auth?.role }, actorOf(req)) });
  }),
);

const saveSwapBody = swapBody.extend({
  note: z.string().trim().max(300).optional(),
  expected: z.object({ total: z.number().int(), dueAmount: z.number().int(), waiting: z.number().int().min(0) }),
});

/** POST /orders/:id/swap — барааг солино. `Idempotency-Key` заавал. Зөвхөн ADMIN. */
adminOrdersRouter.post(
  '/:id/swap',
  validate({ params: z.object({ id: z.string().min(1) }), body: saveSwapBody }),
  asyncHandler(async (req, res) => {
    const { note, ...body } = req.body as z.infer<typeof saveSwapBody>;
    const orderId = param(req, 'id');
    await saveOrderEdit({ ...body, reason: note, lines: [], orderId, role: req.auth?.role, actorId: req.auth!.sub, key: readActorIdempotencyKey(req.headers['idempotency-key']) });
    res.json({ data: await openOrder(orderId, req.auth?.role) });
  }),
);

adminOrdersRouter.patch(
  '/:id/status',
  validate({
    params: z.object({ id: z.string().min(1) }),
    body: z.object({
      status: orderStatus,
      reason: z.string().trim().max(300).optional(),
      /** Бүтэн төлөгдөөгүй захиалгыг «Захиалсан»-д оруулах. Зөвхөн ADMIN. */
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
    assertManualStatus(status);
    if (force) assertMayPlace(req.auth?.role ?? '');

    // Бүтэн төлөгдөөгүй захиалгыг зөвхөн ADMIN `force: true`-ээр оруулна.
    if (status === 'CONFIRMED' && !force) {
      const totals = await loadOrderTotals(orderId);
      if (!fullyPaid(totals)) {
        const need = confirmThreshold(totals);
        throw conflict(
          totals.leasingFee > 0
            ? `Лизингийн шимтгэл ороогүй байна. ${moneyText(need)}-с ${moneyText(totals.netPaid)} орсон. Төлбөрийг эхлээд бүртгэнэ үү.`
            : `Төлбөр бүрэн ороогүй байна. ${moneyText(totals.subtotal)}-с ${moneyText(totals.netPaid)} орсон. ` +
              'Төлбөрийг эхлээд бүртгэнэ үү.',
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

    const order = await prisma.order.findUniqueOrThrow({
      where: { id: orderId },
      include: {
        customer: true,
        items: ADMIN_ITEMS,
        batch: true,
        delivery: true,
      },
    });

    res.json({
      data: adminOrderDetail(order, leasingPayGapsOf(await getSettingsCached())),
    });
  }),
);

/**
 * POST /orders/:id/status/revert — төлвийг нэг алхам буцаана
 * (санамсаргүй урагшлуулсан эсвэл цуцалсныг сэргээх).
 */
adminOrdersRouter.post(
  '/:id/status/revert',
  validate({
    params: z.object({ id: z.string().min(1) }),
    body: z
      .object({
        reason: z.string().trim().max(300).optional(),
        /** Дэлгэц дээр харсан төлөв. */
        from: z.nativeEnum(OrderStatus).optional(),
      })
      .optional(),
  }),
  asyncHandler(async (req, res) => {
    const orderId = param(req, 'id');
    const { reason, from } = (req.body ?? {}) as { reason?: string; from?: OrderStatus };

    await revertOrderStatus(orderId, { actor: actorOf(req), reason, from, role: req.auth?.role ?? '' });

    const order = await prisma.order.findUniqueOrThrow({
      where: { id: orderId },
      include: {
        customer: true,
        items: ADMIN_ITEMS,
        batch: true,
        delivery: true,
      },
    });

    res.json({
      data: adminOrderDetail(order, leasingPayGapsOf(await getSettingsCached())),
    });
  }),
);

/**
 * POST /orders/bulk-status — олон захиалгын төлвийг нэг хүсэлтээр солино.
 *
 * Захиалга бүрийг тусад нь боловсруулж, амжилттай ба алдаатайг тусад нь
 * буцаана. Нэг захиалга дээрх алдаа бусдыг зогсоохгүй.
 */
adminOrdersRouter.post(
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

    // Код, төлбөрийн дүнг НЭГ асуулгаар урьдчилж татна — захиалга бүрд
    // тусдаа асуулга хийвэл олон захиалгад мэдэгдэхүйц удаашрална.
    const orders = await prisma.order.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        code: true,
        subtotal: true,
        deliveryFee: true,
        paidAmount: true,
        refundedAmount: true,
        leasingFee: true,
        shopPaidAmount: true,
        createdAt: true,
        items: TITLE_ITEMS,
        customer: { select: { name: true } },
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
