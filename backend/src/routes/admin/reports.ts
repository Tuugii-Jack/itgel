import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../prisma.js';
import { addUbMonths, startOfUbMonth, ubMonthKey } from '../../lib/date.js';
import { loadHandoverPieceEvents } from '../../lib/handoverEvents.js';
import { loadReturnsAfterHandover } from '../../services/salesReturns.js';
import { SHOP_SALES_ORDER_WHERE } from '../../lib/inventoryOwner.js';
import { SHOP_STAFF_ORDER_WHERE } from '../../lib/leasing.js';
import { stateWhere } from '../../modules/orders/state.js';
import { deliveriesToPrepare } from '../../modules/deliveries/withCourier.js';
import { asyncHandler, query, validate } from '../../middleware/validate.js';

export const adminReportsRouter = Router();

const PERIOD_MONTHS = { '3m': 3, '6m': 6, '1y': 12 } as const;

/** Шинэчлэлийн үед нээлттэй үлдсэн хуучин хуудас энэ тоог уншдаг, байхгүй бол унана. Дараагийн release-д хасна. */
const OLD_PAGE = { returnedQty: 0 } as const;

function parseProductIds(raw?: string): Set<string> {
  if (!raw?.trim()) return new Set();
  return new Set(
    raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 200),
  );
}

function periodFrom(period: keyof typeof PERIOD_MONTHS): Date {
  return startOfUbMonth(addUbMonths(new Date(), -(PERIOD_MONTHS[period] - 1)));
}

const revenueQuery = z.object({
  period: z.enum(['3m', '6m', '1y']).default('6m'),
  productIds: z.string().optional(),
});

/**
 * GET /reports/revenue — сарын борлуулалт (зарах үнэ), буцаалт.
 */
adminReportsRouter.get(
  '/revenue',
  validate({ query: revenueQuery }),
  asyncHandler(async (req, res) => {
    const { period, productIds } = query<z.infer<typeof revenueQuery>>(req);
    const months = PERIOD_MONTHS[period];
    const from = periodFrom(period);
    const ids = parseProductIds(productIds);

    const to = new Date();
    const [events, returns] = await Promise.all([
      loadHandoverPieceEvents({ from, to }),
      loadReturnsAfterHandover({ from, to }),
    ]);
    const soldItems = events.length + returns.length
      ? await prisma.orderItem.findMany({
          where: {
            id: { in: [...new Set([...events, ...returns].map((event) => event.itemId))] },
            ...(ids.size > 0 ? { productId: { in: [...ids] } } : {}),
            order: SHOP_SALES_ORDER_WHERE,
          },
          select: { id: true, qty: true, unitPrice: true, orderId: true },
        })
      : [];
    const soldById = new Map(soldItems.map((item) => [item.id, item]));

    const buckets = new Map<
      string,
      { sold: number; returned: number; soldQty: number; orders: Set<string> }
    >();
    for (let i = 0; i < months; i++) {
      buckets.set(ubMonthKey(addUbMonths(from, i)), {
        sold: 0,
        returned: 0,
        soldQty: 0,
        orders: new Set(),
      });
    }

    for (const event of events) {
      const item = soldById.get(event.itemId);
      if (!item) continue;
      const bucket = buckets.get(ubMonthKey(event.at));
      if (!bucket) continue;
      bucket.sold += item.unitPrice * event.qty;
      bucket.soldQty += event.qty;
      bucket.orders.add(item.orderId);
    }
    for (const row of returns) {
      if (!soldById.has(row.itemId)) continue;
      const bucket = buckets.get(ubMonthKey(row.at));
      if (bucket) bucket.returned += row.amount;
    }

    const series = [...buckets.entries()].map(([month, value]) => ({
      month,
      sold: value.sold,
      returned: value.returned,
      net: value.sold - value.returned,
      orders: value.orders.size,
      soldQty: value.soldQty,
      ...OLD_PAGE,
    }));

    const sold = series.reduce((sum, s) => sum + s.sold, 0);
    const returned = series.reduce((sum, s) => sum + s.returned, 0);
    const orders = new Set([...buckets.values()].flatMap((bucket) => [...bucket.orders])).size;

    res.json({
      data: {
        period,
        series,
        totals: {
          sold,
          returned,
          net: sold - returned,
          orders,
          soldQty: series.reduce((sum, s) => sum + s.soldQty, 0),
          ...OLD_PAGE,
        },
      },
    });
  }),
);

const productsQuery = z.object({
  period: z.enum(['3m', '6m', '1y']).default('6m'),
  productIds: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(300).default(200),
});

/** GET /reports/products — бараа бүрийн олгосон дүн, олгосны дараа буцаасан дүн. Буцаалт мөнгөөр бүртгэгддэг тул ширхэггүй. */
adminReportsRouter.get(
  '/products',
  validate({ query: productsQuery }),
  asyncHandler(async (req, res) => {
    const { period, productIds, limit } = query<z.infer<typeof productsQuery>>(req);
    const from = periodFrom(period);
    const ids = parseProductIds(productIds);

    const to = new Date();
    const [events, returns] = await Promise.all([
      loadHandoverPieceEvents({ from, to }),
      loadReturnsAfterHandover({ from, to }),
    ]);
    const soldItems = events.length + returns.length
      ? await prisma.orderItem.findMany({
          where: {
            id: { in: [...new Set([...events, ...returns].map((event) => event.itemId))] },
            ...(ids.size > 0 ? { productId: { in: [...ids] } } : {}),
            order: SHOP_SALES_ORDER_WHERE,
          },
          select: {
            id: true,
            productId: true,
            qty: true,
            unitPrice: true,
            nameSnapshot: true,
            product: { select: { id: true, name: true, category: { select: { name: true } } } },
          },
        })
      : [];
    const soldById = new Map(soldItems.map((item) => [item.id, item]));

    const rows = new Map<
      string,
      {
        productId: string;
        name: string;
        category: string | null;
        soldQty: number;
        soldAmount: number;
        returnedAmount: number;
        sellPrice: number;
      }
    >();

    const ensure = (item: {
      productId: string;
      nameSnapshot: string;
      unitPrice: number;
      product: { id: string; name: string; category: { name: string } | null } | null;
    }) => {
      const row = rows.get(item.productId) ?? {
        productId: item.productId,
        name: item.product?.name ?? item.nameSnapshot,
        category: item.product?.category?.name ?? null,
        soldQty: 0,
        soldAmount: 0,
        returnedAmount: 0,
        sellPrice: item.unitPrice,
      };
      row.sellPrice = item.unitPrice;
      rows.set(item.productId, row);
      return row;
    };

    for (const event of events) {
      const item = soldById.get(event.itemId);
      if (!item) continue;
      const row = ensure(item);
      row.soldQty += event.qty;
      row.soldAmount += item.unitPrice * event.qty;
    }
    for (const back of returns) {
      const item = soldById.get(back.itemId);
      if (item) ensure(item).returnedAmount += back.amount;
    }

    const data = [...rows.values()]
      .map((row) => ({
        ...row,
        ...OLD_PAGE,
        netQty: row.soldQty,
        netAmount: row.soldAmount - row.returnedAmount,
      }))
      .sort((a, b) => b.soldAmount - a.soldAmount || b.returnedAmount - a.returnedAmount)
      .slice(0, limit);

    res.json({ data, meta: { period, total: rows.size } });
  }),
);

/** Хяналтын самбарын товч үзүүлэлт. */
adminReportsRouter.get(
  '/summary',
  asyncHandler(async (_req, res) => {
    const [newOrders, inTransit, arrived, pendingDeliveries, activeProducts, paymentClaims] =
      await Promise.all([
        prisma.order.count({ where: { deletedAt: null, ...SHOP_STAFF_ORDER_WHERE, AND: stateWhere('NEW') } }),
        prisma.order.count({ where: { deletedAt: null, ...SHOP_STAFF_ORDER_WHERE, AND: stateWhere('IN_TRANSIT') } }),
        prisma.order.count({ where: { deletedAt: null, ...SHOP_STAFF_ORDER_WHERE, AND: stateWhere('ARRIVED') } }),
        // Хүргэлт хуудасны «Бэлдэх»-тэй ижил тоо.
        deliveriesToPrepare(prisma).then((ids) => ids.length),
        prisma.productRound.count({
          where: {
            deletedAt: null,
            status: 'ACTIVE',
            ownerKind: 'SHOP',
            product: { deletedAt: null },
          },
        }),
        prisma.order.count({
          where: {
            deletedAt: null,
            status: { not: 'CANCELLED' },
            ...SHOP_STAFF_ORDER_WHERE,
            paymentClaimedAt: { not: null },
            dueAmount: { gt: 0 },
          },
        }),
      ]);

    res.json({
      data: { newOrders, inTransit, arrived, pendingDeliveries, activeProducts, paymentClaims },
    });
  }),
);
