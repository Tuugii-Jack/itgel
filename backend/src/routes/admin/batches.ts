import { orderTitle, TITLE_ITEMS } from '../../lib/orderWords.js';
import { previewWrongColour, saveWrongColour, wrongColourCandidates } from '../../modules/batches/wrongColour.js';
import { readActorIdempotencyKey } from '../../lib/actorIdempotency.js';
import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { dateInput } from '../../lib/inputs.js';
import { prisma } from '../../prisma.js';
import { audit } from '../../lib/audit.js';
import { badRequest, gone, notFound } from '../../lib/errors.js';
import { actorOf } from '../../middleware/auth.js';
import { asyncHandler, param, query, validate } from '../../middleware/validate.js';
import { sendBatchArrivalSms, previewBatchArrivalSms } from '../../modules/batches/arrivalSms.js';
import { loadBatchDetail } from '../../modules/batches/detail.js';
import { listBatches } from '../../modules/batches/list.js';
import { shipRounds, undoShipment, type ShipInput } from '../../modules/batches/ship.js';
import { resyncArrivalsForBatch } from '../../services/batches.js';
import { confirmBatchArrivalAdds, previewBatchArrivalAdds, registerBatchArrivals } from '../../services/batchArrival.js';
import { adminNames } from '../../services/adminNames.js';
import { batchSummary } from '../../services/serialize.js';
import { editCargoPrices, lockRoundOrders } from '../../services/cargoPrices.js';
import { closeStaleInvoices } from '../../integrations/qpay/ledger.js';
import { lockedTransaction } from '../../lib/retryDeadlock.js';

export const adminBatchesRouter = Router();

const idParams = z.object({ id: z.string().min(1) });

const listQuery = z.object({
  stage: z.enum(['IN_TRANSIT', 'AT_WAREHOUSE', 'DONE']).optional(),
  progress: z.enum(['in_transit', 'partial', 'complete', 'mismatch']).optional(),
  q: z.string().trim().max(80).optional(),
  from: dateInput.optional(),
  to: dateInput.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

adminBatchesRouter.get(
  '/',
  validate({ query: listQuery }),
  asyncHandler(async (req, res) => {
    const q = query<z.infer<typeof listQuery>>(req);
    res.json(await listBatches(q));
  }),
);

adminBatchesRouter.get(
  '/:id',
  validate({
    params: idParams,
    query: z.object({
      slim: z.enum(['1', 'true']).optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const q = query<{ slim?: string }>(req);
    res.json({ data: await loadBatchDetail(param(req, 'id'), { includeOrders: !q.slim }) });
  }),
);

/**
 * POST /batches/:id/arrival-sms — агуулахад орсон багцын захиалагчдад SMS.
 * orderId байвал нэг хүнд (дахин илгээж болно); байхгүй бол илгээгээгүй бүгдэд.
 */
adminBatchesRouter.post(
  '/:id/arrival-sms',
  validate({
    params: idParams,
    body: z.object({
      orderId: z.string().min(1).optional(),
      orderIds: z.array(z.string().min(1)).min(1).max(20).optional(),
      resend: z.boolean().optional(),
      previewToken: z.string().min(8).max(128),
      sendKey: z.string().trim().min(8).max(128),
      commonText: z.string().max(400).optional(),
      overrides: z
        .array(z.object({ orderId: z.string().min(1), text: z.string().max(400) }))
        .max(200)
        .optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const { orderId, orderIds, resend, previewToken, commonText, overrides, sendKey } = req.body as {
      orderId?: string;
      orderIds?: string[];
      resend?: boolean;
      previewToken?: string;
      commonText?: string;
      overrides?: { orderId: string; text: string }[];
      sendKey?: string;
    };
    res.json({
      data: await sendBatchArrivalSms({
        batchId: param(req, 'id'),
        orderId,
        orderIds,
        resend,
        actor: actorOf(req),
        previewToken,
        commonText,
        overrides,
        sendKey,
      }),
    });
  }),
);

adminBatchesRouter.get(
  '/:id/arrival-sms/preview',
  validate({ params: idParams }),
  asyncHandler(async (req, res) => {
    res.json({ data: await previewBatchArrivalSms(param(req, 'id'), { refresh: true }) });
  }),
);

adminBatchesRouter.post(
  '/:id/arrival-sms/preview',
  validate({
    params: idParams,
    body: z.object({
      commonText: z.string().max(400).optional(),
      overrides: z
        .array(z.object({ orderId: z.string().min(1), text: z.string().max(400) }))
        .max(200)
        .optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const body = req.body as {
      commonText?: string;
      overrides?: { orderId: string; text: string }[];
    };
    res.json({ data: await previewBatchArrivalSms(param(req, 'id'), body) });
  }),
);

adminBatchesRouter.get(
  '/:id/audit',
  validate({
    params: idParams,
    query: z.object({
      limit: z.coerce.number().int().min(1).max(100).default(50),
    }),
  }),
  asyncHandler(async (req, res) => {
    const limit = query<{ limit: number }>(req).limit;
    const logs = await prisma.auditLog.findMany({
      where: { entity: 'Batch', entityId: param(req, 'id') },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    // Түүхэнд кодоор хадгалсан захиалгыг хүн, бараагаар нь нэрлэнэ: дотоод код дэлгэцэд гарахгүй.
    const codeOf = (log: (typeof logs)[number]) => { const code = (log.after as { orderCode?: unknown } | null)?.orderCode; return typeof code === 'string' ? code : null; };
    const codes = [...new Set(logs.map(codeOf).filter((code): code is string => code !== null))];
    const orders = codes.length > 0 ? await prisma.order.findMany({ where: { code: { in: codes } }, select: { code: true, createdAt: true, items: TITLE_ITEMS, customer: { select: { name: true, phone: true } } } }) : [];
    const titles = new Map(orders.map((order) => [order.code, [order.customer.name?.trim() || order.customer.phone, orderTitle(order)].filter(Boolean).join(', ')]));
    const names = await adminNames(logs.map((log) => log.actor));
    res.json({
      data: logs.map((log) => ({
        id: log.id,
        by: names.get(log.actor) ?? null,
        title: titles.get(codeOf(log) ?? '') ?? null,
        actor: log.actor,
        action: log.action,
        entity: log.entity,
        entityId: log.entityId,
        before: log.before,
        after: log.after,
        createdAt: log.createdAt.toISOString(),
      })),
    });
  }),
);

const shipBody = z.object({
  /** Ажилтны дэлгэцэд харагдсан, хэвлэсэн тоо: зөрвөл юу ч өөрчлөхгүй. */
  rounds: z.array(z.object({
    roundId: z.string().min(1),
    qty: z.number().int().min(0).max(1_000_000),
    variants: z.array(z.object({ selections: z.record(z.string().max(40), z.string().max(80)), qty: z.number().int().min(0).max(1_000_000) })).max(300),
  })).min(1).max(200),
  batchId: z.string().min(1).optional(),
  name: z.string().trim().min(1).max(80).optional(),
  etaFrom: dateInput.nullable().optional(),
  etaTo: dateInput.nullable().optional(),
}).refine((body) => Boolean(body.batchId) !== Boolean(body.name), { message: 'Шинэ ачааны нэр, эсвэл байгаа ачаа хоёрын аль нэгийг сонгоно.' });

/** POST /batches/ship — «Замд болгох»: шинэ эсвэл байгаа ачаанд бараануудыг нэг дор. Бүгд, эсвэл аль нь ч үгүй. */
adminBatchesRouter.post(
  '/ship',
  validate({ body: shipBody }),
  asyncHandler(async (req, res) => {
    const key = readActorIdempotencyKey(req.headers['idempotency-key']);
    res.status(201).json({ data: await shipRounds(req.body as ShipInput, actorOf(req), { actorId: req.auth!.sub, key }) });
  }),
);

/** POST /batches/shipments/:id/undo — бараанууд «Замд гараагүй» руу буцна. Ирсэн гэж бүртгэгдсэн бол 409. */
adminBatchesRouter.post(
  '/shipments/:id/undo',
  validate({ params: idParams }),
  asyncHandler(async (req, res) => { res.json({ data: await undoShipment(param(req, 'id'), actorOf(req)) }); }),
);

adminBatchesRouter.patch(
  '/:id',
  validate({
    params: idParams,
    body: z.object({
      name: z.string().trim().min(1).max(80).optional(),
      cargoRef: z.string().trim().max(80).nullable().optional(),
      deadline: dateInput.nullable().optional(),
      weightKg: z.coerce.number().int().min(0).max(100000).nullable().optional(),
      etaFrom: dateInput.nullable().optional(),
      etaTo: dateInput.nullable().optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const body = req.body as {
      deadline?: Date | null;
      etaFrom?: Date | null;
      etaTo?: Date | null;
    };

    const before = await prisma.batch.findFirst({
      where: { id: req.params.id, deletedAt: null },
    });
    if (!before) throw notFound('Ачаа олдсонгүй.');

    const after = await lockedTransaction(async (tx) => {
      const updated = await tx.batch.update({ where: { id: before.id }, data: req.body });

      if (body.deadline !== undefined && body.deadline !== null) {
        await tx.productRound.updateMany({
          where: { batchId: before.id, deletedAt: null, closeAt: { not: null } },
          data: { closeAt: body.deadline },
        });
      }
      const etaChanged = body.etaFrom !== undefined || body.etaTo !== undefined;
      if (etaChanged || (body.deadline !== undefined && body.deadline !== null)) {
        await resyncArrivalsForBatch(tx, updated);
      }
      return updated;
    });

    await audit({
      actor: actorOf(req),
      action: 'UPDATE',
      entity: 'Batch',
      entityId: after.id,
      before,
      after,
    });

    res.json({ data: batchSummary(after) });
  }),
);

/**
 * POST /batches/:id/cargo-fees — бараа/сонголт бүрийн нэгж карго үнийг хадгална. Каргогоо төлөөгүй хүнд л үйлчилнэ (`editCargoPrices`):
 * хэдэн хүнийх өөрчлөгдсөн, хэдэнд нь хуучнаараа үлдсэнийг буцаана. Хуучин дүнтэй QR хаагдана.
 */
adminBatchesRouter.post(
  '/:id/cargo-fees',
  validate({
    params: idParams,
    body: z.object({
      items: z
        .array(
          z.object({
            roundId: z.string().min(1),
            cargoFee: z.coerce.number().int().min(0).max(10_000_000),
            /** Хуудас нээхэд харагдаж байсан үнэ. Энэ хооронд өөрчлөгдсөн бол дарж бичихгүй. */
            seen: z.number().int().min(0).optional(),
            variants: z
              .array(
                z.object({
                  selections: z.record(z.string().trim().min(1).max(40), z.string().trim().min(1).max(40)),
                  cargoFee: z.coerce.number().int().min(0).max(10_000_000),
                  seen: z.number().int().min(0).optional(),
                }),
              )
              .max(200)
              .optional(),
          }),
        )
        .min(1)
        .max(200),
    }),
  }),
  asyncHandler(async (req, res) => {
    const batchId = param(req, 'id');
    const { items } = req.body as {
      items: {
        roundId: string;
        cargoFee: number;
        seen?: number;
        variants?: { selections: Record<string, string>; cargoFee: number; seen?: number }[];
      }[];
    };
    const batch = await prisma.batch.findFirst({
      where: { id: batchId, deletedAt: null },
    });
    if (!batch) throw notFound('Ачаа олдсонгүй.');
    const roundIds = items.map((i) => i.roundId);
    const uniqueIds = [...new Set(roundIds)];
    const rounds = await prisma.productRound.findMany({
      where: { id: { in: uniqueIds }, batchId: batch.id, deletedAt: null },
      select: { id: true },
    });
    if (rounds.length !== uniqueIds.length) {
      throw badRequest('Зарим бараа энэ ачаанд алга.');
    }

    const result = await lockedTransaction(async (tx) => editCargoPrices(tx, items, await lockRoundOrders(tx, uniqueIds)));
    const qr = await closeStaleInvoices(result.orderIds);

    await audit({
      actor: actorOf(req),
      action: 'UPDATE_CARGO_FEES',
      entity: 'Batch',
      entityId: batch.id,
      after: { items, ordersUpdated: result.orderIds.length, changed: result.changed, kept: result.kept, qr },
    });

    res.json({ data: { saved: uniqueIds.length, ordersUpdated: result.orderIds.length, changed: result.changed, kept: result.kept, qrLeft: qr.left } });
  }),
);

/**
 * POST /batches/:id/arrivals/preview — FIFO хуваарилалтыг батлахаас өмнө харуулна.
 * SMS илгээхгүй, stock өөрчлөхгүй.
 */
adminBatchesRouter.post(
  '/:id/arrivals/preview',
  validate({
    params: idParams,
    body: z.object({
      lines: z
        .array(
          z.object({
            roundId: z.string().min(1),
            selections: z.record(z.string(), z.string()).default({}),
            addQty: z.coerce.number().int().min(0).max(100_000),
          }),
        )
        .min(1)
        .max(200),
    }),
  }),
  asyncHandler(async (req, res) => {
    const body = req.body as {
      lines: { roundId: string; selections: Record<string, string>; addQty: number }[];
    };
    res.json({ data: await previewBatchArrivalAdds(param(req, 'id'), body.lines) });
  }),
);

/**
 * POST /batches/:id/arrivals — ирсэн НИЙТ тоог тавина, эсвэл энэ удаагийн addQty-г батална.
 */
adminBatchesRouter.post(
  '/:id/arrivals',
  validate({
    params: idParams,
    body: z.object({
      reason: z.string().trim().max(300).optional(),
      expected: z
        .array(
          z.object({
            roundId: z.string().min(1),
            selections: z.record(z.string(), z.string()).default({}),
            arrivedQty: z.coerce.number().int().min(0).max(100_000),
          }),
        )
        .max(200)
        .optional(),
      /** Нийт тоог засах: дэлгэц дээр харсан тоо. */
      seen: z
        .array(
          z.object({
            roundId: z.string().min(1),
            selections: z.record(z.string(), z.string()).default({}),
            arrivedQty: z.coerce.number().int().min(0).max(100_000),
          }),
        )
        .max(200)
        .optional(),
      notes: z
        .array(
          z.object({
            roundId: z.string().min(1),
            selections: z.record(z.string(), z.string()).default({}),
            kind: z.enum(['DAMAGED', 'SHORT', 'EXCESS']),
            qty: z.coerce.number().int().min(1).max(100_000),
            note: z.string().trim().max(300).default(''),
          }),
        )
        .max(50)
        .optional(),
      lines: z
        .array(
          z.object({
            roundId: z.string().min(1),
            selections: z.record(z.string(), z.string()).default({}),
            arrivedQty: z.coerce.number().int().min(0).max(100_000).optional(),
            addQty: z.coerce.number().int().min(0).max(100_000).optional(),
          }),
        )
        .min(1)
        .max(200),
    }),
  }),
  asyncHandler(async (req, res) => {
    const body = req.body as {
      reason?: string;
      expected?: { roundId: string; selections: Record<string, string>; arrivedQty: number }[];
      seen?: { roundId: string; selections: Record<string, string>; arrivedQty: number }[];
      notes?: {
        roundId: string;
        selections: Record<string, string>;
        kind: 'DAMAGED' | 'SHORT' | 'EXCESS';
        qty: number;
        note: string;
      }[];
      lines: {
        roundId: string;
        selections: Record<string, string>;
        arrivedQty?: number;
        addQty?: number;
        qty?: number;
      }[];
    };
    const adds = body.lines.filter((l) => l.addQty != null);
    if (adds.length > 0 && !(body.expected && body.expected.length > 0)) {
      throw badRequest('Preview баталгаа алга. Эхлээд хуваарилалтыг шалгана уу.');
    }
    const result =
      adds.length > 0
        ? await confirmBatchArrivalAdds(
            param(req, 'id'),
            {
              lines: body.lines.map((l) => ({
                roundId: l.roundId,
                selections: l.selections,
                addQty: l.addQty ?? 0,
              })),
              expected: body.expected ?? [],
              notes: body.notes,
            },
            actorOf(req),
          )
        : await registerBatchArrivals(
            param(req, 'id'),
            body.lines.map((l) => ({
              roundId: l.roundId,
              selections: l.selections,
              arrivedQty: l.arrivedQty ?? l.qty ?? 0,
            })),
            actorOf(req),
            new Date(),
            { expected: body.expected, seen: body.seen, reason: body.reason, notes: body.notes },
          );
    res.json({
      data: {
        allocated: result.allocated,
        released: result.released,
        unused: result.unused,
        ordersArrived: result.ordersArrived.length,
        ordersReverted: result.ordersReverted.length,
      },
    });
  }),
);

const picks = z.record(z.string().trim().min(1).max(40), z.string().trim().min(1).max(40));
const wrongLine = z.object({ roundId: z.string().min(1), selections: picks });
const wrongPick = z.object({ orderId: z.string().min(1), itemId: z.string().min(1), version: z.string().min(1).max(64), qty: z.number().int().min(1).max(10_000), price: z.enum(['ORIGINAL', 'NEW']).optional() });

/** POST /batches/:id/wrong-colour/candidates — дутуу сонголтыг хүлээж байгаа захиалгууд. Юу ч бичихгүй. Зөвхөн ADMIN. */
adminBatchesRouter.post(
  '/:id/wrong-colour/candidates',
  validate({ params: idParams, body: wrongLine }),
  asyncHandler(async (req, res) => {
    res.json({ data: await wrongColourCandidates(param(req, 'id'), req.body as z.infer<typeof wrongLine>, req.auth?.role) });
  }),
);

const wrongPreview = wrongLine.extend({ to: picks, picks: z.array(wrongPick).min(1).max(100) });
/** POST /batches/:id/wrong-colour/preview — захиалга бүрд юу болохыг харуулна. Юу ч бичихгүй. Зөвхөн ADMIN. */
adminBatchesRouter.post(
  '/:id/wrong-colour/preview',
  validate({ params: idParams, body: wrongPreview }),
  asyncHandler(async (req, res) => {
    const { to, picks: rows, ...line } = req.body as z.infer<typeof wrongPreview>;
    res.json({ data: await previewWrongColour(param(req, 'id'), line, to, rows, req.auth?.role, actorOf(req)) });
  }),
);

const wrongSave = wrongLine.extend({
  to: picks, note: z.string().trim().max(300).optional(),
  picks: z.array(wrongPick.extend({ expected: z.object({ total: z.number().int(), dueAmount: z.number().int(), waiting: z.number().int().min(0) }) })).min(1).max(100),
});
/** POST /batches/:id/wrong-colour — сонгосон захиалгуудын барааг ирсэн өнгөөр солино. `Idempotency-Key` заавал. Зөвхөн ADMIN. */
adminBatchesRouter.post(
  '/:id/wrong-colour',
  validate({ params: idParams, body: wrongSave }),
  asyncHandler(async (req, res) => {
    const { to, picks: rows, note, ...line } = req.body as z.infer<typeof wrongSave>;
    res.json({ data: await saveWrongColour(param(req, 'id'), line, to, rows, { role: req.auth?.role, actorId: req.auth!.sub, key: readActorIdempotencyKey(req.headers['idempotency-key']), note }) });
  }),
);

/** «Ачаа» цэс гарснаар хаасан замууд. Шат буцаахад ирсэн тоо 0 болдог, гараар нэмж хасахад захиалга, бараа хоёр зөрдөг байсан. Хуучин нээлттэй хуудас ойлгомжтой хариу авна. */
const closed: RequestHandler = () => { throw gone('Энэ үйлдэл хаагдсан. Хуудсаа шинэчлээд «Ачаа» цэсээс хийнэ үү.'); };
adminBatchesRouter.post(['/', '/:id/advance', '/:id/stage/revert', '/:id/orders', '/:id/orders/:orderId/omit', '/:id/orders/:orderId/reinstate', '/:id/products'], closed);
adminBatchesRouter.delete('/:id/products/:roundId', closed);
