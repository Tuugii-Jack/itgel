import { Router } from 'express';
import { z } from 'zod';
import { MAX_INT } from '../../lib/inputs.js';
import { prisma } from '../../prisma.js';
import { audit } from '../../lib/audit.js';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { actorOf } from '../../middleware/auth.js';
import { profitOf } from '../../lib/money.js';
import { goodsParts, isOrdered, partsText, TRANSIT_ROUND } from '../../modules/orders/state.js';
import { syncTransitOfRounds } from '../../modules/orders/transit.js';
import { asyncHandler, validate } from '../../middleware/validate.js';
import { computeTotals, paymentState } from '../../services/money.js';
import {
  attachOrdersForRound,
  lockRoundsWithOrders,
  detachOrdersForRound,
  resyncArrivalsForBatch,
} from '../../services/batches.js';
import { finalizeRoundClose, startCancelRun } from '../../services/orders.js';
import { adminRound } from '../../services/serialize.js';
import { replaceRoundOptionPrices } from '../../lib/optionPrices.js';
import { lockRounds } from '../../lib/orderLock.js';
import { keepSoldStock, replaceRoundSkuStocks, skuStockSum, syncRoundAvailable } from '../../lib/skuStock.js';
import { selectionsOf, sizeColorFromSelections, tallyVariants } from '../../lib/options.js';
import { diffUbDays } from '../../lib/date.js';
import { SHOP_STAFF_ORDER_WHERE } from '../../lib/leasing.js';
import { productStatus, roundFields } from '../../modules/catalog/productFields.js';
import { lockedTransaction } from '../../lib/retryDeadlock.js';
import { roundNotStarted } from '../../lib/roundShop.js';
import { assertMayDelay, assertStartAt, MAX_START_ROUNDS, startRounds } from '../../modules/catalog/roundStart.js';

/**
 * Барааны тойрог — үнэ, хаах огноо, үлдэгдэл, төлөв нь энд байна.
 * Загварын нэр, зураг, хэмжээг `/admin/products` дээрээс засна.
 */
export const adminRoundsRouter = Router();

const idParams = z.object({ id: z.string().min(1) });

const roundInclude = {
  product: {
    include: {
      category: true,
      variants: { orderBy: { sortOrder: 'asc' as const } },
      sizeChart: { orderBy: { sortOrder: 'asc' as const } },
    },
  },
  optionPrices: true,
  skuStocks: true,
};

adminRoundsRouter.get(
  '/:id',
  validate({ params: idParams }),
  asyncHandler(async (req, res) => {
    const round = await prisma.productRound.findUnique({
      where: { id: req.params.id },
      include: roundInclude,
    });
    if (!round || round.ownerKind === 'LEASING') throw notFound('Тойрог олдсонгүй.');
    res.json({ data: adminRound(round) });
  }),
);

/**
 * GET /:id/orders — энэ гаргалтыг хэн хэн авсан бэ.
 *
 * Урьдчилсан захиалгын дэлгүүрт хамгийн хэрэгтэй харагдац: нийлүүлэгч рүү
 * юу захиалахаа мэдэхийн тулд хэмжээ/өнгөөр нь задалж өгнө.
 * Цуцлагдсан мөр, цуцлагдсан захиалгыг тоонд оруулахгүй — тэднийг
 * жагсаалтад үзүүлэх боловч тэмдэглэсэн байна.
 */
adminRoundsRouter.get(
  '/:id/orders',
  validate({ params: idParams }),
  asyncHandler(async (req, res) => {
    const round = await prisma.productRound.findUnique({
      where: { id: req.params.id },
      include: { product: { select: { id: true, name: true } } },
    });
    if (!round || round.ownerKind === 'LEASING') throw notFound('Тойрог олдсонгүй.');

    const items = await prisma.orderItem.findMany({
      where: { roundId: round.id, order: { deletedAt: null, ...SHOP_STAFF_ORDER_WHERE } },
      include: { round: TRANSIT_ROUND, order: { include: { customer: true, items: { select: { cancelledAt: true, round: TRANSIT_ROUND } } } } },
      orderBy: { order: { createdAt: 'desc' } },
    });

    const rows = items.map((item) => {
      const cancelled = item.cancelledAt !== null || item.order.status === 'CANCELLED';
      const selections = (() => {
        const fromJson = selectionsOf(item.selections);
        if (Object.keys(fromJson).length > 0) return fromJson;
        const legacy: Record<string, string> = {};
        if (item.size) legacy['Хэмжээ'] = item.size;
        if (item.color) legacy['Өнгө'] = item.color;
        return legacy;
      })();
      const { size, color } = sizeColorFromSelections(selections);
      return {
        orderId: item.order.id,
        code: item.order.code,
        status: item.order.status,
        statusLabel: partsText(goodsParts(item.order, item)),
        ordered: isOrdered(item.order),
        paymentState: paymentState(computeTotals(item.order)),
        dueAmount: item.order.dueAmount,
        paymentClaimedAt: item.order.paymentClaimedAt?.toISOString() ?? null,
        createdAt: item.order.createdAt.toISOString(),
        customer: {
          id: item.order.customer.id,
          name: item.order.customer.name,
          phone: item.order.customer.phone,
          email: item.order.customer.email,
        },
        selections,
        size: size ?? item.size,
        color: color ?? item.color,
        qty: item.qty,
        unitPrice: item.unitPrice,
        total: item.unitPrice * item.qty,
        cancelled,
        cancelReason: item.cancelReason,
      };
    });

    // Нийлүүлэгч рүү захиалах тоо нь зөвхөн захиалсан бараа. Төлөөгүйг тусдаа.
    const live = rows.filter((r) => !r.cancelled && r.ordered);
    const tallied = tallyVariants(live);
    const now = new Date();
    const closed =
      round.status === 'CLOSED' || (round.closeAt !== null && round.closeAt <= now);

    const byStatus: Record<string, number> = {};
    for (const row of live) byStatus[row.status] = (byStatus[row.status] ?? 0) + 1;

    const liveItems = items.filter(
      (i) => i.cancelledAt === null && isOrdered(i.order),
    );

    res.json({
      data: {
        round: {
          id: round.id,
          roundNo: round.roundNo,
          productId: round.product.id,
          name: round.product.name,
          sellPrice: round.sellPrice,
          costPrice: round.costPrice,
          status: round.status,
          closeAt: round.closeAt?.toISOString() ?? null,
          createdAt: round.createdAt.toISOString(),
          closed,
          daysOpen:
            round.closeAt !== null
              ? Math.max(0, diffUbDays(round.closeAt, round.createdAt))
              : null,
          daysSinceClose:
            closed && round.closeAt ? Math.max(0, diffUbDays(now, round.closeAt)) : null,
        },
        summary: {
          customerCount: new Set(live.map((r) => r.customer.id)).size,
          orderCount: new Set(live.map((r) => r.orderId)).size,
          qty: live.reduce((sum, r) => sum + r.qty, 0),
          revenue: live.reduce((sum, r) => sum + r.total, 0),
          profit: profitOf(liveItems),
          unpaidCount: live.filter((r) => r.dueAmount > 0).length,
          unpaidQty: rows.reduce((sum, r) => sum + (r.cancelled || r.ordered ? 0 : r.qty), 0),
          cancelledCount: rows.filter((r) => r.cancelled).length,
          byStatus,
          byVariant: tallied.byVariant,
          byKind: tallied.byKind,
        },
        orders: rows,
      },
    });
  }),
);

const patchBody = z
  .object({
    costPrice: roundFields.costPrice.optional(),
    sellPrice: roundFields.sellPrice.optional(),
    stock: z.coerce.number().int().min(0).max(MAX_INT, 'Үлдэгдэл хэт их байна.').optional(),
    closeAt: roundFields.closeAt,
    startAt: roundFields.startAt,
    showBeforeStart: roundFields.showBeforeStart,
    leadMinDays: roundFields.leadMinDays,
    leadMaxDays: roundFields.leadMaxDays,
    status: productStatus.optional(),
    note: roundFields.note.nullable(),
    /** null = багцаас салгах; string = IN_TRANSIT багцад холбох. */
    batchId: z.string().min(1).nullable().optional(),
    optionPrices: roundFields.optionPrices,
    skuStocks: roundFields.skuStocks,
    /** Маягт нээхэд харсан үлдэгдэл: энэ хооронд зарагдсан тоог буцааж нэмэхгүй. */
    seen: z.object({ stock: z.number().int().min(0), skuStocks: roundFields.skuStocks }).optional(),
  })
  .partial();

adminRoundsRouter.patch(
  '/:id',
  validate({ params: idParams, body: patchBody }),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof patchBody>;

    const before = await prisma.productRound.findFirst({
      where: { id: req.params.id, deletedAt: null },
      include: roundInclude,
    });
    if (!before) throw notFound('Тойрог олдсонгүй.');

    const leadMinDays = body.leadMinDays ?? before.leadMinDays;
    const leadMaxDays = body.leadMaxDays ?? before.leadMaxDays;
    if (leadMinDays > leadMaxDays) throw badRequest('leadMinDays нь leadMaxDays-с их байж болохгүй.');

    // Хугацаа нь өнгөрсөн тойргийг дахин нээхээс сэргийлнэ.
    //
    // Нээвэл ирэх огноо нь ч өнгөрсөн болж, cron дараагийн ажиллагаандаа
    // дахин хаана. Хамгийн муу нь — тэр хооронд захиалга орж ирвэл хэрэглэгчид
    // өнгөрсөн огноо амлагдана. Зөв үйлдэл нь шинэ гаргалт үүсгэх.
    // Огноогоо хамт сунгаж байгаа бол зөвшөөрнө.
    const nextStatus = body.status ?? before.status;
    const nextCloseAt = body.closeAt === undefined ? before.closeAt : body.closeAt;
    // Бэлэн бараа болговол эхлэх цаг нь хамт арилна. Хаах цагийг нь урагшлуулахад ч эхлэх цаг өмнө нь үлдэнэ.
    const startAt = nextCloseAt === null && !body.startAt ? null : body.startAt;
    if (startAt?.getTime() !== before.startAt?.getTime()) assertStartAt(startAt, nextCloseAt);
    if (startAt === undefined && nextCloseAt !== null && before.startAt && nextCloseAt <= before.startAt) throw badRequest('Хаагдах цаг эхлэх цагаас хойш байх ёстой.');
    if (nextStatus === 'ACTIVE' && nextCloseAt !== null && nextCloseAt <= new Date()) {
      throw conflict(
        'Хаагдах хугацаа нь өнгөрсөн тойргийг дахин нээх боломжгүй. ' +
          'Шинэ огноо тавих, эсвэл «Дахин гаргах»-аар шинэ гаргалт үүсгэнэ үү.',
        { closeAt: nextCloseAt.toISOString() },
      );
    }

    let batchId: string | null | undefined = body.batchId;
    if (batchId) {
      const batch = await prisma.batch.findFirst({
        where: { id: batchId, deletedAt: null, stage: 'IN_TRANSIT' },
      });
      if (!batch) throw badRequest('Багц олдсонгүй, эсвэл захиалга авах шатнаас гарсан.');
    }

    if (before.closeAt === null && batchId) {
      throw badRequest('Бэлэн барааг багцад холбох боломжгүй — зөвхөн урьдчилсан.');
    }

    const after = await lockedTransaction(async (tx) => {
      // Багц солигдвол захиалгууд нь дагана: тэднийг гаргалтаас өмнө түгжинэ.
      if (batchId !== undefined) await lockRoundsWithOrders(tx, [before.id]);
      // Түгжсэний дараа уншина: энэ хооронд өөр админ багцыг нь сольсон байж болно.
      const { batchId: oldBatchId } = await tx.productRound.findUniqueOrThrow({ where: { id: before.id }, select: { batchId: true } });
      let { stock, skuStocks } = body;
      if (body.seen) {
        await lockRounds(tx, [before.id]);
        const current = await tx.productRound.findUniqueOrThrow({ where: { id: before.id }, select: { stock: true, skuStocks: true } });
        ({ stock, skuStocks } = keepSoldStock(current, { stock, skuStocks }, body.seen));
      }
      if (startAt && roundNotStarted({ startAt })) {
        await lockRounds(tx, [before.id]);
        await assertMayDelay(tx, before.id);
      }
      const updated = await tx.productRound.update({
        where: { id: before.id },
        data: {
          costPrice: body.costPrice,
          sellPrice: body.sellPrice,
          stock: skuStockSum(skuStocks) ?? stock,
          closeAt: body.closeAt === undefined ? undefined : body.closeAt,
          startAt,
          showBeforeStart: body.showBeforeStart,
          leadMinDays: body.leadMinDays,
          leadMaxDays: body.leadMaxDays,
          status: body.status,
          note: body.note,
          ...(batchId !== undefined ? { batchId } : {}),
        },
        include: roundInclude,
      });

      await replaceRoundOptionPrices(tx, updated.id, body.optionPrices);
      await replaceRoundSkuStocks(tx, updated.id, skuStocks);
      // Сонголтгүй бэлэн бараа `skuStocks: []`-тэй ирдэг: зарагдах тоо (`available`) нь ч шинэ үлдэгдлээ дагана.
      if (stock != null && (skuStocks === undefined || (skuStocks.length === 0 && updated.closeAt === null))) {
        await syncRoundAvailable(tx, updated.id, stock);
      }

      if (batchId !== undefined) {
        // Эхлээд хуучин багцаас нь: эс бөгөөс захиалга нь тэндээ үлдэж, барааг нь хассан ч «Замд» хэвээр харагдана.
        if (oldBatchId && oldBatchId !== batchId) await detachOrdersForRound(tx, updated.id, oldBatchId);
        if (batchId) await attachOrdersForRound(tx, updated.id, batchId);
        await syncTransitOfRounds(tx, [updated.id], { actor: actorOf(req), reason: batchId ? 'Бараа ачааны багцад орсон' : 'Бараа ачааны багцаас гарсан' });
      }

      if (batchId) {
        await resyncArrivalsForBatch(tx, { id: batchId });
      }

      return tx.productRound.findUniqueOrThrow({
        where: { id: updated.id },
        include: roundInclude,
      });
    });

    await audit({
      actor: actorOf(req),
      action: 'UPDATE',
      entity: 'ProductRound',
      entityId: after.id,
      before: adminRound(before),
      after: adminRound(after),
    });

    // Хаагдах үед төлөгдөөгүйг цуцална. Төлсөн нь ачааны багцад орох хүртлээ «Захиалсан» хэвээр.
    if (before.status !== 'CLOSED' && after.status === 'CLOSED') {
      await finalizeRoundClose(after.id, actorOf(req));
    }

    res.json({ data: adminRound(after) });
  }),
);

/** POST /start — олон урьдчилсан захиалгыг нэг дор эхлүүлэх (`startAt: null`), эсвэл эхлэх цагийг нь тавих. */
adminRoundsRouter.post(
  '/start',
  validate({ body: z.object({ ids: z.array(z.string().min(1)).min(1).max(MAX_START_ROUNDS), startAt: roundFields.startAt.unwrap(), showBeforeStart: roundFields.showBeforeStart }) }),
  asyncHandler(async (req, res) => {
    const { ids, ...input } = req.body as { ids: string[]; startAt: Date | null; showBeforeStart?: boolean };
    res.json({ data: await startRounds(ids, input, actorOf(req)) });
  }),
);

adminRoundsRouter.post(
  '/bulk-status',
  validate({
    body: z.object({
      ids: z.array(z.string().min(1)).min(1).max(200),
      status: productStatus,
    }),
  }),
  asyncHandler(async (req, res) => {
    const { ids, status } = req.body as { ids: string[]; status: z.infer<typeof productStatus> };

    // Нэг нэгээр засахтай ижил дүрэм — хугацаа нь өнгөрснийг дахин нээхгүй.
    const result = await prisma.productRound.updateMany({
      where: {
        id: { in: ids },
        deletedAt: null,
        ownerKind: 'SHOP',
        ...(status === 'ACTIVE'
          ? { OR: [{ closeAt: null }, { closeAt: { gt: new Date() } }] }
          : {}),
      },
      data: { status },
    });

    const skipped = ids.length - result.count;

    if (status === 'CLOSED') {
      const closed = await prisma.productRound.findMany({
        where: { id: { in: ids }, deletedAt: null, status: 'CLOSED' },
        select: { id: true },
      });
      const actor = actorOf(req);
      const run = startCancelRun();
      for (const round of closed) {
        await finalizeRoundClose(round.id, actor, run);
      }
    }

    await audit({
      actor: actorOf(req),
      action: 'BULK_STATUS',
      entity: 'ProductRound',
      entityId: ids.join(','),
      after: { status, count: result.count, skipped },
    });

    res.json({ data: { updated: result.count, status, skipped } });
  }),
);

/**
 * Тойргийг устгах. Захиалгатай тойргийг устгахгүй — түүх тасарна.
 * Оронд нь төлвийг нь ARCHIVED болгож нуух хэрэгтэй.
 */
adminRoundsRouter.delete(
  '/:id',
  validate({ params: idParams }),
  asyncHandler(async (req, res) => {
    const round = await prisma.productRound.findFirst({
      where: { id: req.params.id, deletedAt: null },
      include: { _count: { select: { orderItems: true } } },
    });
    if (!round || round.ownerKind === 'LEASING') throw notFound('Тойрог олдсонгүй.');

    if (round._count.orderItems > 0) {
      throw conflict(
        `Энэ тойрогт ${round._count.orderItems} захиалгын мөр холбогдсон тул устгах боломжгүй. ` +
          'Оронд нь төлвийг «Архивласан» болгоно уу.',
        { orderItems: round._count.orderItems },
      );
    }

    await prisma.productRound.update({
      where: { id: round.id },
      data: { deletedAt: new Date(), status: 'ARCHIVED' },
    });

    await audit({
      actor: actorOf(req),
      action: 'DELETE',
      entity: 'ProductRound',
      entityId: round.id,
      before: { roundNo: round.roundNo, productId: round.productId },
    });

    res.json({ data: { id: round.id } });
  }),
);
