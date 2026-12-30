import { Router } from 'express';
import { z } from 'zod';
import { readActorIdempotencyKey } from '../../lib/actorIdempotency.js';
import { actorOf } from '../../middleware/auth.js';
import { asyncHandler, param, query, validate } from '../../middleware/validate.js';
import { previewPeopleSms, sendArrivalSms } from '../../modules/batches/arrivalSms.js';
import { shipRounds, undoShipment, type ShipInput } from '../../modules/batches/ship.js';
import { CARGO_STAGES, cargoDays, cargoGoodDetail, cargoGoods, type CargoStage } from '../../modules/cargo/goods.js';
import { cargoPeople, peopleOfArrivals } from '../../modules/cargo/people.js';
import { receiveGoods, undoArrival, type ReceiveInput, type UndoArrival } from '../../modules/cargo/receive.js';

/** «Ачаа»: Хэвлэх, Замд, Ирсэн, SMS. ADMIN, OWNER л орно (`routes/admin/index.ts`). */
export const adminCargoRouter = Router();

const idParams = z.object({ id: z.string().min(1) });
const stage = z.enum(CARGO_STAGES);
const picks = z.record(z.string().trim().min(1).max(40), z.string().trim().min(1).max(80));
const qty = z.number().int().min(0).max(1_000_000);

/** GET /cargo/days — өдрийн хаалттай мөрүүд. Хайхад таарсан бараатай өдрүүд л. */
adminCargoRouter.get(
  '/days',
  validate({ query: z.object({ stage, q: z.string().trim().max(80).optional(), before: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), /** «Ирсэн»-д нэг гаргалтын ирэлтүүд. */ good: z.string().min(1).max(64).optional() }) }),
  asyncHandler(async (req, res) => {
    const { stage: at, ...rest } = query<{ stage: CargoStage; q?: string; before?: string; good?: string }>(req);
    res.json({ data: await cargoDays(at, rest) });
  }),
);

/** GET /cargo/goods?ids= — нээсэн өдрийн, сонгосон бараанууд. */
adminCargoRouter.get(
  '/goods',
  validate({ query: z.object({ stage, ids: z.string().min(1).max(12_000) }) }),
  asyncHandler(async (req, res) => {
    const { stage: at, ids } = query<{ stage: CargoStage; ids: string }>(req);
    res.json({ data: await cargoGoods(at, [...new Set(ids.split(',').map((id) => id.trim()).filter(Boolean))].slice(0, 100)) });
  }),
);

/** GET /cargo/goods/:id — мөрийн «…». */
adminCargoRouter.get('/goods/:id', validate({ params: idParams }), asyncHandler(async (req, res) => { res.json({ data: await cargoGoodDetail(param(req, 'id')) }); }));

const shipBody = z.object({
  /** Хэвлэсэн, дэлгэцэд харагдсан тоо: зөрвөл юу ч өөрчлөхгүй. */
  rounds: z.array(z.object({ roundId: z.string().min(1), qty, variants: z.array(z.object({ selections: z.record(z.string().max(40), z.string().max(80)), qty })).max(300) })).min(1).max(500),
});
/** POST /cargo/ship — «Замд болгох». Нэр, ирэх өдөр асуухгүй: дотоод бичлэг өөрөө үүснэ. */
adminCargoRouter.post(
  '/ship',
  validate({ body: shipBody }),
  asyncHandler(async (req, res) => {
    const done = await shipRounds({ rounds: (req.body as ShipInput).rounds }, actorOf(req), { actorId: req.auth!.sub, key: readActorIdempotencyKey(req.headers['idempotency-key']) });
    res.status(201).json({ data: { shipmentId: done.shipmentId, goods: done.rounds, pieces: done.pieces } });
  }),
);
adminCargoRouter.post('/shipments/:id/undo', validate({ params: idParams }), asyncHandler(async (req, res) => {
  const { rounds, already } = await undoShipment(param(req, 'id'), actorOf(req));
  res.json({ data: { goods: rounds, already } });
}));

const receiveBody = z.object({
  lines: z.array(z.object({
    roundId: z.string().min(1), selections: picks.default({}), seen: qty, add: qty,
    cargoFee: z.number().int().min(0).max(10_000_000).nullable(),
  })).min(1).max(1000),
  zeroOk: z.boolean().optional(),
});
/** POST /cargo/receive — «Ирсэн болгох»: бүгд, эсвэл аль нь ч үгүй. `Idempotency-Key` заавал. */
adminCargoRouter.post(
  '/receive',
  validate({ body: receiveBody }),
  asyncHandler(async (req, res) => {
    res.status(201).json({ data: await receiveGoods(req.body as ReceiveInput, actorOf(req), { actorId: req.auth!.sub, key: readActorIdempotencyKey(req.headers['idempotency-key']) }) });
  }),
);
/** POST /cargo/arrivals/undo — тэр удаагийн бүх бараа, эсвэл нэг бараа нь (`roundId`). */
adminCargoRouter.post(
  '/arrivals/undo',
  validate({ body: z.object({ groupId: z.string().min(1).max(64), roundId: z.string().min(1).max(64).optional() }) }),
  asyncHandler(async (req, res) => { res.json({ data: await undoArrival(req.body as UndoArrival, actorOf(req)) }); }),
);

/** GET /cargo/people — ирсэн бараагаа аваагүй бүх хүн, нэг хүн нэг мөр. */
adminCargoRouter.get('/people', asyncHandler(async (_req, res) => { res.json({ data: await cargoPeople() }); }));
/** POST /cargo/people/of — сонгосон ирэлтүүдийн хүмүүс. */
adminCargoRouter.post('/people/of', validate({ body: z.object({ arrivals: z.array(z.string().min(1).max(120)).min(1).max(500) }) }), asyncHandler(async (req, res) => {
  res.json({ data: await peopleOfArrivals((req.body as { arrivals: string[] }).arrivals) });
}));

const customerIds = (max: number) => z.array(z.string().min(1)).min(1).max(max);
/** POST /cargo/sms/preview — хэдэн хүнд, хэдэн төгрөгөөр. Юу ч явуулахгүй. */
adminCargoRouter.post(
  '/sms/preview',
  validate({ body: z.object({ customerIds: customerIds(3000), resend: z.boolean().optional() }) }),
  asyncHandler(async (req, res) => {
    const body = req.body as { customerIds: string[]; resend?: boolean };
    res.json({ data: await previewPeopleSms(body.customerIds, { resend: body.resend, refresh: true }) });
  }),
);
/** POST /cargo/sms — баталсан хүмүүст. Дэлгэц цөөнөөр хувааж, нэг `sendKey`-ээр илгээнэ. */
adminCargoRouter.post(
  '/sms',
  validate({ body: z.object({ customerIds: customerIds(20), orderIds: z.array(z.string().min(1)).min(1).max(20), resend: z.boolean().optional(), previewToken: z.string().min(8).max(128), sendKey: z.string().trim().min(8).max(128) }) }),
  asyncHandler(async (req, res) => {
    const { customerIds: ids, ...body } = req.body as { customerIds: string[]; orderIds: string[]; resend?: boolean; previewToken: string; sendKey: string };
    res.json({ data: await sendArrivalSms({ ...body, audience: { customerIds: ids }, actor: actorOf(req) }) });
  }),
);
