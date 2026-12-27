import { createHash } from 'node:crypto';
import { Router } from 'express';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../prisma.js';
import { audit } from '../../lib/audit.js';
import { endOfUbDay, parseUbDay, startOfUbDay } from '../../lib/date.js';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { areaOf } from '../../lib/locations.js';
import { byDistrict, byHand, overdueWhere, readAreas } from '../../modules/deliveries/couriers.js';
import { selectionImage } from '../../lib/combos.js';
import { itemSelections, selectionsOf } from '../../lib/options.js';
import { LINE_PRODUCT } from '../../services/serialize.js';
import { pickableQtyOf, handedQtyOf } from '../../lib/itemQty.js';
import { actorOf } from '../../middleware/auth.js';
import { asyncHandler, query, validate } from '../../middleware/validate.js';
import { deliveryHistory } from '../../services/deliveryHistory.js';
import { handOverItems } from '../../services/orders.js';
import { shopDueAmount } from '../../services/money.js';

export const adminDeliveriesRouter = Router();

const deliveryInclude = {
  order: {
    select: {
      id: true,
      code: true,
      status: true,
      dueAmount: true,
      cargoFee: true,
      note: true,
      customer: { select: { name: true, phone: true } },
      items: {
        where: { cancelledAt: null },
        select: {
          nameSnapshot: true,
          qty: true,
          selections: true,
          size: true,
          color: true,
          fulfilment: true,
          product: { select: { images: true, combos: true, ...LINE_PRODUCT.include } },
        },
      },
    },
  },
} as const;

type DeliveryWithOrder = Prisma.DeliveryGetPayload<{ include: typeof deliveryInclude }>;

function slipItems(d: DeliveryWithOrder) {
  const chosen = d.order.items.filter((item) => item.fulfilment === 'DELIVERY');
  if (chosen.length > 0) return chosen;
  const anyChosen = d.order.items.some((item) => item.fulfilment != null);
  return anyChosen ? chosen : d.order.items;
}

function serializeDelivery(d: DeliveryWithOrder) {
  return {
    id: d.id,
    scheduledDay: d.scheduledDay.toISOString(),
    district: d.district,
    khoroo: d.khoroo,
    addressText: d.addressText,
    courierId: d.courierId,
    courierName: d.courierName,
    /** Дүүргийн хүргэгч солигдоход дагахгүй: гараар сонгосон, эсвэл өмнө нэрийг нь бичсэн. */
    courierManual: d.courierManual || (d.courierId === null && Boolean(d.courierName)),
    status: d.status,
    overdue: d.status !== 'DELIVERED' && d.scheduledDay < startOfUbDay(new Date()),
    order: {
      id: d.order.id,
      code: d.order.code,
      status: d.order.status,
      dueAmount: d.order.dueAmount,
      cargoFee: d.order.cargoFee,
      note: d.order.note,
      customer: { name: d.order.customer.name, phone: d.order.customer.phone },
      items: slipItems(d).map((item) => ({
        name: item.nameSnapshot,
        qty: item.qty,
        selections: selectionsOf(item.selections),
        size: item.size,
        color: item.color,
        image: selectionImage(item.product, itemSelections(item)),
      })),
    },
  };
}

const listQuery = z.object({
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  days: z.string().optional(),
  status: z.enum(['PENDING', 'ASSIGNED', 'DELIVERED']).optional(),
  district: z.string().trim().min(1).max(60).optional(),
  /** Сонгосон өдрүүд дээр өмнөх өдрүүдийн хүргэгдээгүйг нэмнэ. Хоёуланд нь тохирсон хүргэлт нэг л удаа ирнэ. */
  overdue: z.literal('1').optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(500).default(200),
});

function parseDayList(q: { day?: string; days?: string }): string[] {
  const raw = q.days
    ? q.days.split(',')
    : q.day
      ? [q.day]
      : [];
  return [...new Set(raw.map((s) => s.trim()).filter((s) => /^\d{4}-\d{2}-\d{2}$/.test(s)))].slice(
    0,
    62,
  );
}

adminDeliveriesRouter.get(
  '/',
  validate({ query: listQuery }),
  asyncHandler(async (req, res) => {
    const q = query<z.infer<typeof listQuery>>(req);
    const dayList = parseDayList(q);

    const dayWhere: Prisma.DeliveryWhereInput | undefined =
      dayList.length === 0
        ? undefined
        : dayList.length === 1
          ? {
              scheduledDay: {
                gte: startOfUbDay(parseUbDay(dayList[0]!)),
                lte: endOfUbDay(parseUbDay(dayList[0]!)),
              },
            }
          : {
              OR: dayList.map((d) => ({
                scheduledDay: {
                  gte: startOfUbDay(parseUbDay(d)),
                  lte: endOfUbDay(parseUbDay(d)),
                },
              })),
            };

    const where: Prisma.DeliveryWhereInput = {
      ...(dayWhere && q.overdue ? { OR: [dayWhere, overdueWhere()] } : dayWhere),
      ...(q.status ? { status: q.status } : {}),
      ...(q.district ? { district: q.district } : {}),
    };

    const [total, deliveries] = await Promise.all([
      prisma.delivery.count({ where }),
      prisma.delivery.findMany({
        where,
        orderBy: [{ scheduledDay: 'asc' }, { district: 'asc' }, { khoroo: 'asc' }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        include: deliveryInclude,
      }),
    ]);

    res.json({
      data: deliveries.map(serializeDelivery),
      meta: { total, page: q.page, pageSize: q.pageSize, pages: Math.ceil(total / q.pageSize) },
    });
  }),
);

/** GET /deliveries/history?year=&month= — өдрөөр хүргэлтийн түүх. */
adminDeliveriesRouter.get(
  '/history',
  validate({
    query: z.object({
      year: z.coerce.number().int().min(2000).max(2100),
      month: z.coerce.number().int().min(1).max(12),
    }),
  }),
  asyncHandler(async (req, res) => {
    const q = query<{ year: number; month: number }>(req);
    res.json({ data: await deliveryHistory(q.year, q.month) });
  }),
);

/** PATCH /deliveries/:id — жолооч, төлөв, хаяг. */
adminDeliveriesRouter.patch(
  '/:id',
  validate({
    params: z.object({ id: z.string().min(1) }),
    body: z.object({
      /** Бүртгэлтэй хүргэгч. `null` — дүүргийнх нь хүргэгчид буцаана. */
      courierId: z.string().min(1).nullable().optional(),
      /** Өмнөх хувилбарын хуудас нэрийг чөлөөтөөр бичдэг байсан. */
      courierName: z.unknown().optional(),
      status: z.enum(['PENDING', 'ASSIGNED', 'DELIVERED']).optional(),
      scheduledDay: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      district: z.string().trim().min(1).max(60).optional(),
      khoroo: z.string().trim().max(60).nullable().optional(),
      addressText: z.string().trim().max(300).nullable().optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const body = req.body as Record<string, unknown> & { status?: 'PENDING' | 'ASSIGNED' | 'DELIVERED' };

    const before = await prisma.delivery.findUnique({
      where: { id: req.params.id },
      include: { order: { include: { items: true } } },
    });
    if (!before) throw notFound('Хүргэлт олдсонгүй.');
    if (body.courierName !== undefined) throw badRequest('Хүргэгчийг бүртгэлтэй жагсаалтаас сонгоно. Хуудсаа дахин ачаална уу.');
    const courierId = body.courierId as string | null | undefined, district = body.district as string | undefined;
    if (body.status === 'DELIVERED' && shopDueAmount(before.order) > 0) throw conflict('Хүргэлтийг дуусгахын өмнө хэрэглэгч QPay төлбөрөө бүрэн төлнө.', { code: 'QPAY_REQUIRED' });

    const { after, unmarked } = await prisma.$transaction(async (tx) => {
      await readAreas(tx);
      const current = await tx.delivery.findUniqueOrThrow({ where: { id: before.id } });
      const moves = district !== undefined && areaOf(district) !== areaOf(current.district);
      // «Хүргэсэн»-г давхар дарахад ижил хүргэгчтэй хоёр дахь хүсэлт алдаа биш.
      const chosen = courierId !== undefined && !(current.status === 'DELIVERED' && courierId === current.courierId);
      if ((chosen || moves) && current.status === 'DELIVERED') throw conflict('Хүргэгдсэн хүргэлтийн хүргэгч, дүүргийг солихгүй.');
      const courier = chosen && courierId ? await byHand(tx, courierId) : (chosen && courierId === null) || moves ? await byDistrict(tx, district ?? current.district) : null;
      return {
        /** «Хүргэсэн» бүтэлгүйтвэл буцах төлөв. */
        unmarked: courier?.status ?? current.status,
        after: await tx.delivery.update({
          where: { id: before.id },
          data: {
            ...courier,
            ...(body.status && { status: body.status }),
            district,
            khoroo: body.khoroo as string | null | undefined,
            addressText: body.addressText as string | null | undefined,
            ...(body.scheduledDay
              ? { scheduledDay: startOfUbDay(parseUbDay(body.scheduledDay as string)) }
              : {}),
          },
        }),
      };
    });

    // Хүргэгдсэн гэж тэмдэглэвэл зөвхөн хүргэлтийн мөрийг өгсөнд тооцно.
    if (body.status === 'DELIVERED' && before.order.status !== 'CANCELLED' && before.order.status !== 'HANDED_OVER') {
      const actor = actorOf(req);
      const deliveryIds = before.order.items
        .filter((item) => !item.cancelledAt && pickableQtyOf(item) > 0 && item.fulfilment === 'DELIVERY')
        .map((item) => item.id);
      const anyItemFulfilment = before.order.items.some((item) => item.fulfilment != null);
      const legacyIds =
        !anyItemFulfilment && before.order.fulfilment === 'DELIVERY'
          ? before.order.items
              .filter((item) => !item.cancelledAt && pickableQtyOf(item) > 0)
              .map((item) => item.id)
          : [];
      const toHand = deliveryIds.length > 0 ? deliveryIds : legacyIds;
      const payNote = `Хүргэлтээр авсан${after.courierName ? ` — ${after.courierName}` : before.courierName ? ` — ${before.courierName}` : ''}`;
      try {
        if (toHand.length > 0) {
          const lines = toHand.map((itemId) => {
            const item = before.order.items.find((row) => row.id === itemId)!;
            return {
              itemId,
              qty: pickableQtyOf(item),
              expectedHandedQty: handedQtyOf(item),
            };
          });
          await handOverItems({
            lines,
            actor,
            note: payNote,
            // Нэг хүргэлтийн мөрийг захиалга дахин ашигладаг: үлдсэн бараа дараа өдөр хүргэгдэхэд түлхүүр нь өөр байна.
            idempotencyKey: `delivery-${before.id}-${createHash('sha256').update(JSON.stringify(lines)).digest('hex').slice(0, 16)}`,
            collection: {
              qpayOnly: true,
            },
          });
        } else {
          const shopDue = shopDueAmount(before.order);
          if (shopDue > 0) throw conflict('Хэрэглэгч QPay төлбөрөө бүрэн төлнө.');
        }
      } catch (error) {
        await prisma.delivery.update({
          where: { id: before.id },
          data: { status: unmarked },
        });
        throw error;
      }
    }

    await audit({
      actor: actorOf(req),
      action: 'UPDATE',
      entity: 'Delivery',
      entityId: after.id,
      before,
      after,
    });

    res.json({ data: after });
  }),
);
