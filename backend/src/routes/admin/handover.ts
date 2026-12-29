import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../prisma.js';
import { conflict, notFound } from '../../lib/errors.js';
import { ORDER_STATUS_LABEL } from '../../lib/orderStatus.js';
import { parsePickupLookup } from '../../lib/pickupQr.js';
import { isLeasingResale } from '../../lib/inventoryOwner.js';
import { leasingFeeHold, leasingHoldsGoods, leasingView, SHOP_STAFF_ORDER_WHERE } from '../../lib/leasing.js';
import { itemPickableAtStore } from '../../lib/itemFulfilment.js';
import { handedQtyOf, pickableQtyOf } from '../../lib/itemQty.js';
import { readActorIdempotencyKey } from '../../lib/actorIdempotency.js';
import { actorOf } from '../../middleware/auth.js';
import { asyncHandler, param, query, validate } from '../../middleware/validate.js';
import { handOverItems, HANDOVER_MONEY_SELECT } from '../../services/orders.js';
import { isProductPaid, shopDueAmount } from '../../services/money.js';
import { handoverHistory } from '../../services/handoverHistory.js';
import { todayCashbox } from '../../services/cashbox.js';
import { COUNTER_METHODS, payAndHandOver, type CounterMethod } from '../../modules/orders/counterPayment.js';
import type { HandOverLine } from '../../modules/orders/handover.js';
import { adminOrderItem, LINE_PRODUCT, publicOrderItem } from '../../services/serialize.js';
import { syncOrderCargoFee, syncOrdersCargoFees } from '../../services/cargoFee.js';
import { syncOrderStorageFee, syncOrdersStorageFees } from '../../services/storageFee.js';
import { adminOrderDetail } from '../../modules/orders/adminDetail.js';
import { currentLeasingPayGaps } from '../../services/settings.js';

export const adminHandoverRouter = Router();

const lookupQuery = z.object({ code: z.string().trim().min(3).max(80) });

/** `q` — нэр, утас, и-мэйл. `code` — уншуулсан QR: тэр захиалгын эзний бүх бараа. `id` — сонгосон хүн. */
const customerQuery = z
  .object({ q: z.string().trim().min(2).max(120).optional(), code: z.string().trim().min(3).max(200).optional(), id: z.string().trim().min(1).max(60).optional() })
  .refine((v) => [v.q, v.code, v.id].filter(Boolean).length === 1, 'Нэр, утас эсвэл QR-ийн нэгийг өгнө үү.');

/** Уншуулсан QR-ийн эзэн. Хуучин QR, баримт, холбоос дахь код ч мөн адил. */
async function ownerOfCode(raw: string): Promise<string> {
  const order = await prisma.order.findFirst({ where: { code: parsePickupLookup(raw) ?? raw.toUpperCase(), deletedAt: null } });
  if (!order) throw notFound('Энэ QR-аар бараа олдсонгүй. Нэр, утсаар нь хайна уу.');
  if (leasingFeeHold(order)) throw conflict('Лизингийн шимтгэл төлөгдөөгүй. Захиалга хараахан үүсээгүй.');
  return order.customerId;
}

const payMethod = z.enum(['CASH', 'CARD', 'BANK_TRANSFER']);

/** GET /handover/history?year=&month= — өгсөн бараа, бэлэн/карт. */
adminHandoverRouter.get(
  '/history',
  validate({
    query: z.object({
      year: z.coerce.number().int().min(2000).max(2100),
      month: z.coerce.number().int().min(1).max(12),
    }),
  }),
  asyncHandler(async (req, res) => {
    const q = query<{ year: number; month: number }>(req);
    res.json({ data: await handoverHistory(q.year, q.month) });
  }),
);

/** GET /handover/lookup?code= — QR эсвэл кодоор хайна. */
adminHandoverRouter.get(
  '/lookup',
  validate({ query: lookupQuery }),
  asyncHandler(async (req, res) => {
    const { code: raw } = query<z.infer<typeof lookupQuery>>(req);
    const code = parsePickupLookup(raw) ?? raw.trim().toUpperCase();

    const order = await prisma.order.findFirst({
      where: { code: code.toUpperCase(), deletedAt: null },
      include: {
        customer: true,
        items: { orderBy: { id: 'asc' }, include: { product: LINE_PRODUCT } },
        batch: true,
        delivery: true,
      },
    });
    if (!order) throw notFound('Ийм кодтой захиалга олдсонгүй.');
    if (leasingFeeHold(order)) {
      throw conflict('Лизингийн шимтгэл төлөгдөөгүй. Захиалга хараахан үүсээгүй.');
    }

    await syncOrderStorageFee(order.id);
    await syncOrderCargoFee(prisma, order.id);
    // Зөвхөн мөнгөний багана шинэчлэгдсэн байж болно — бүтэн include дахин татахгүй.
    const money = await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
      select: HANDOVER_MONEY_SELECT,
    });
    const fresh = { ...order, ...money };

    const pickable = fresh.items.filter(itemPickableAtStore);
    const deliveryHeld = fresh.items.filter(
      (i) => !i.cancelledAt && pickableQtyOf(i) > 0 && i.fulfilment === 'DELIVERY',
    );
    const leasingHeld = leasingHoldsGoods(fresh);
    const leasingUnpaid = isLeasingResale(fresh) && !isProductPaid(fresh);
    const gaps = await currentLeasingPayGaps();

    res.json({
      data: {
        ...adminOrderDetail(fresh, gaps),
        canHandOver:
          pickable.length > 0 && fresh.status !== 'CANCELLED' && !leasingHeld && !leasingUnpaid && shopDueAmount(fresh) <= 0,
        blockReason:
          fresh.status === 'CANCELLED'
            ? 'Захиалга цуцлагдсан.'
            : fresh.status === 'HANDED_OVER'
              ? 'Энэ захиалгыг аль хэдийн хүлээлгэн өгсөн байна.'
              : leasingHeld
                ? 'Лизингийн үндсэн төлбөр дутуу. Лизингийн дансанд төлнө, дэлгүүрийн кассанд бүү ав.'
                : leasingUnpaid
                  ? 'Лизингийн бэлэн барааны төлбөр дутуу. Лизингийн QPay-ээр төлнө.'
                  : shopDueAmount(fresh) > 0
                    ? pickable.length > 0 && !leasingHeld
                      ? 'Үлдэгдлээ QPay-ээр, эсвэл дэлгүүрт карт, бэлнээр төлсний дараа бараагаа авна.'
                      : 'Итгэлийн QPay-ээр үлдэгдлээ төлсний дараа бараагаа авна.'
                  : pickable.length === 0
                    ? deliveryHeld.length > 0
                      ? 'Эдгээр бараа хүргэлтээр авахаар сонгогдсон.'
                      : 'Авах боломжтой (ирсэн) бараа алга.'
                    : null,
        pickableItemIds: pickable.map((i) => i.id),
        pickableItems: pickable.map((i) => ({
          itemId: i.id,
          pickableQty: pickableQtyOf(i),
          expectedHandedQty: handedQtyOf(i),
        })),
        recipientProof: 'paper_signature',
        lookupOnly: true,
      },
    });
  }),
);

/**
 * GET /handover/customer?q= | code= | id= — хэрэглэгч + бүх мөр.
 */
adminHandoverRouter.get(
  '/customer',
  validate({ query: customerQuery }),
  asyncHandler(async (req, res) => {
    const { q = '', code, id } = query<z.infer<typeof customerQuery>>(req);
    const personId = code ? await ownerOfCode(code) : id;

    const customers = await prisma.customer.findMany({
      where: personId ? { id: personId } : {
        OR: [
          { phone: { contains: q } },
          { name: { contains: q, mode: 'insensitive' } },
          { email: { contains: q, mode: 'insensitive' } },
        ],
      },
      take: 10,
      orderBy: { updatedAt: 'desc' },
      include: {
        orders: {
          where: { deletedAt: null, status: { not: 'CANCELLED' }, ...SHOP_STAFF_ORDER_WHERE },
          orderBy: { createdAt: 'desc' },
          include: {
            items: { orderBy: { id: 'asc' }, include: { product: LINE_PRODUCT } },
          },
        },
      },
    });

    if (customers.length === 0) throw notFound('Хэрэглэгч олдсонгүй.');

    const orderIds = [
      ...new Set(customers.flatMap((c) => c.orders.map((o) => o.id))),
    ];
    await syncOrdersStorageFees(orderIds);
    await syncOrdersCargoFees(orderIds);

    const refreshed = await prisma.customer.findMany({
      where: { id: { in: customers.map((c) => c.id) } },
      include: {
        orders: {
          where: {
            deletedAt: null,
            status: { notIn: ['CANCELLED'] },
            ...SHOP_STAFF_ORDER_WHERE,
          },
          orderBy: { createdAt: 'desc' },
          include: {
            items: { orderBy: { id: 'asc' }, include: { product: LINE_PRODUCT } },
          },
        },
      },
    });

    res.json({
      data: refreshed.map((customer) => {
        const orderDues = customer.orders.map((order) => {
          const view = leasingView(order);
          return {
            orderId: order.id,
            code: order.code,
            status: order.status,
            statusLabel: ORDER_STATUS_LABEL[order.status],
            subtotal: order.subtotal,
            deliveryFee: order.deliveryFee,
            storageFee: order.storageFee,
            cargoFee: order.cargoFee,
            paidAmount: order.paidAmount,
            dueAmount: order.dueAmount,
            isLeasing: view.isLeasing,
            shopDueAmount: shopDueAmount(order),
            leasingDueAmount: view.feeDue + view.principalDue,
          };
        });

        const lines = customer.orders.flatMap((order) => {
          const view = leasingView(order);
          const shopDue = shopDueAmount(order);
          const leasingDue = view.feeDue + view.principalDue;
          const leasingHeld = leasingHoldsGoods(order);
          return order.items.map((item) => {
            const pub = publicOrderItem(item);
            return {
              ...adminOrderItem(item),
              orderId: order.id,
              orderCode: order.code,
              orderStatus: order.status,
              orderStatusLabel: ORDER_STATUS_LABEL[order.status],
              dueAmount: order.dueAmount,
              shopDueAmount: shopDue,
              leasingDueAmount: leasingDue,
              isLeasing: view.isLeasing,
              storageFee: order.storageFee,
              deliveryFee: order.deliveryFee,
              paidAmount: order.paidAmount,
              subtotal: order.subtotal,
              canPick:
                pickableQtyOf(item) > 0 &&
                pub.fulfilment !== 'DELIVERY' &&
                !leasingHeld && shopDue <= 0,
            };
          });
        });

        const active = lines.filter((l) => !l.cancelled);
        const waiting = active.filter((l) => l.itemStatus === 'waiting').length;
        const arrived = active.filter((l) => l.itemStatus === 'arrived').length;
        const handedOver = active.filter((l) => l.itemStatus === 'handed_over').length;
        const dueAmount = orderDues.reduce((sum, o) => sum + o.shopDueAmount, 0);
        const leasingDueAmount = orderDues.reduce((sum, o) => sum + o.leasingDueAmount, 0);

        return {
          id: customer.id,
          name: customer.name,
          phone: customer.phone,
          email: customer.email,
          totals: {
            items: active.length,
            waiting,
            arrived,
            handedOver,
            dueAmount,
            shopDueAmount: dueAmount,
            leasingDueAmount,
          },
          orders: orderDues,
          items: lines,
        };
      }),
    });
  }),
);

/**
 * POST /handover/partial — сонгосон мөрүүдийг хүлээлгэн өгнө.
 * Дэлгүүрийн үлдэгдэл (карго/агуулах) > 0 бол collectedAmount бүрэн байх ёстой.
 * Лизингийн үлдэгдлийг энд авч бүртгэхгүй.
 */
adminHandoverRouter.post(
  '/partial',
  validate({
    body: z.object({
      items: z
        .array(
          z.object({
            itemId: z.string().min(1),
            qty: z.coerce.number().int().min(1).max(10_000),
            expectedHandedQty: z.coerce.number().int().min(0).max(10_000),
          }),
        )
        .min(1)
        .max(200),
      collectedAmount: z.coerce.number().int().min(0).optional(),
      method: payMethod.optional(),
      note: z.string().trim().max(300).optional(),
      idempotencyKey: z.string().trim().min(8).max(128).optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const body = req.body as {
      items: { itemId: string; qty: number; expectedHandedQty: number }[];
      collectedAmount?: number;
      method?: 'CASH' | 'CARD' | 'BANK_TRANSFER';
      note?: string;
      idempotencyKey?: string;
    };
    const actor = actorOf(req);
    const idempotencyKey = readActorIdempotencyKey(req.headers['idempotency-key'], body.idempotencyKey);
    const itemIds = body.items.map((row) => row.itemId);

    const items = await prisma.orderItem.findMany({
      where: { id: { in: itemIds } },
      include: { order: true },
    });
    if (items.length !== itemIds.length) throw conflict('Зарим бараа олдсонгүй.');

    const uniqueOrderIds = [...new Set(items.map((i) => i.orderId))];
    await syncOrdersStorageFees(uniqueOrderIds);
    await syncOrdersCargoFees(uniqueOrderIds);

    const result = await handOverItems({
      lines: body.items,
      actor,
      note: body.note,
      idempotencyKey,
      collection: {
        qpayOnly: true,
        collectedAmount: body.collectedAmount,
        method: body.method,
      },
    });

    res.json({
      data: {
        itemCount: result.itemCount,
        pieceCount: result.pieceCount,
        orderIds: result.orderIds,
        completedOrderIds: result.completedOrderIds,
      },
    });
  }),
);

/** POST /handover/pay — дэлгүүрт карт, бэлэн, дансаар бүтэн үлдэгдлээ төлөөд барааг авна. Төлбөр, олголт нэг transaction. */
adminHandoverRouter.post(
  '/pay',
  validate({
    body: z.object({
      items: z.array(z.object({ itemId: z.string().min(1), qty: z.number().int().min(1).max(10_000), expectedHandedQty: z.number().int().min(0).max(10_000) })).min(1).max(200),
      method: z.enum(COUNTER_METHODS),
      /** Дэлгэц дээр харагдсан үлдэгдэл. Зөрвөл хадгалахгүй, шинэ дүнг буцаана. */
      dues: z.array(z.object({ orderId: z.string().min(1), amount: z.number().int().min(1) })).min(1).max(100),
      reference: z.string().trim().max(120).optional(),
      note: z.string().trim().max(300).optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const { items, dues, ...body } = req.body as { items: HandOverLine[]; method: CounterMethod; dues: { orderId: string; amount: number }[]; reference?: string; note?: string };
    const { paymentIds, ...result } = await payAndHandOver({
      ...body, lines: items, dues: Object.fromEntries(dues.map((row) => [row.orderId, row.amount])),
      role: req.auth?.role, actor: actorOf(req), key: readActorIdempotencyKey(req.headers['idempotency-key']),
    });
    res.json({ data: { ...result, payments: paymentIds.length } });
  }),
);

/** GET /handover/cashbox — «Өнөөдрийн касс». STAFF зөвхөн өөрийн бүртгэснийг, ADMIN, OWNER бүгдийг. */
adminHandoverRouter.get('/cashbox', asyncHandler(async (req, res) => {
  res.json({ data: await todayCashbox(req.auth?.role, actorOf(req)) });
}));

/** POST /handover/:orderId/complete — үлдэгдэл төлбөр авч хүлээлгэн өгнө. */
adminHandoverRouter.post(
  '/:orderId/complete',
  validate({
    params: z.object({ orderId: z.string().min(1) }),
    body: z
      .object({
        collectedAmount: z.coerce.number().int().min(0).optional(),
        method: payMethod.optional(),
        note: z.string().trim().max(300).optional(),
        idempotencyKey: z.string().trim().min(8).max(128).optional(),
      })
      .default({}),
  }),
  asyncHandler(async (req, res) => {
    const { collectedAmount, method, note, idempotencyKey: bodyKey } = req.body as {
      collectedAmount?: number;
      method?: 'CASH' | 'CARD' | 'BANK_TRANSFER';
      note?: string;
      idempotencyKey?: string;
    };
    const orderId = param(req, 'orderId');

    await syncOrderStorageFee(orderId);
    await syncOrderCargoFee(prisma, orderId);

    const order = await prisma.order.findFirst({
      where: { id: orderId, deletedAt: null },
      include: { delivery: true, items: true },
    });
    if (!order) throw notFound('Захиалга олдсонгүй.');

    const pickable = order.items.filter(itemPickableAtStore);
    if (pickable.length === 0) {
      throw conflict('Авах боломжтой (ирсэн) бараа алга.');
    }

    const actor = actorOf(req);
    const idempotencyKey = readActorIdempotencyKey(req.headers['idempotency-key'], bodyKey);

    // Бүх ирсэн ширхгийг өгнө; үлдсэн хүлээж буй мөр байвал захиалга ARRIVED үлдэнэ.
    await handOverItems({
      lines: pickable.map((i) => ({
        itemId: i.id,
        qty: pickableQtyOf(i),
        expectedHandedQty: handedQtyOf(i),
      })),
      actor,
      note,
      idempotencyKey,
      collection: {
        qpayOnly: true,
        collectedAmount,
        method,
        autoCollectDue: true,
      },
    });

    const updated = await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
      include: {
        customer: true,
        items: { orderBy: { id: 'asc' }, include: { product: LINE_PRODUCT } },
        batch: true,
        delivery: true,
      },
    });

    res.json({ data: adminOrderDetail(updated, await currentLeasingPayGaps()) });
  }),
);
