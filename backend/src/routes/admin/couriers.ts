import { Router } from 'express';
import { z } from 'zod';
import { actorOf } from '../../middleware/auth.js';
import { asyncHandler, param, validate } from '../../middleware/validate.js';
import { createCourier, listCouriers, previewAreas, setAreas, updateCourier } from '../../modules/deliveries/couriers.js';

/** Хүргэгчид. Харах нь STAFF, бичих нь хүргэлт засдагтай ижил эрх (`requireAdminWrites`). */
export const adminCouriersRouter = Router();

const idParams = z.object({ id: z.string().min(1) });
const name = z.string().trim().min(1, 'Нэрээ бичнэ үү.').max(60);
const phone = z.string().trim().transform((value) => value.replace(/[\s-]/g, '')).pipe(z.string().regex(/^[5-9]\d{7}$/, 'Утасны дугаар 8 оронтой байна.'));
const places = z.array(z.string().trim().min(1).max(60)).max(60);

adminCouriersRouter.get('/', asyncHandler(async (_req, res) => { res.json({ data: await listCouriers() }); }));

adminCouriersRouter.post(
  '/',
  validate({ body: z.object({ name, phone }) }),
  asyncHandler(async (req, res) => { res.status(201).json({ data: { id: (await createCourier(req.body, actorOf(req))).id } }); }),
);

/** `isActive: false` — `expected`: дэлгэцэнд харуулсан, шилжих хүргэлтийн тоо. */
adminCouriersRouter.patch(
  '/:id',
  validate({ params: idParams, body: z.object({ name: name.optional(), phone: phone.optional(), isActive: z.boolean().optional(), expected: z.number().int().min(0).optional() }) }),
  asyncHandler(async (req, res) => { res.json({ data: { id: (await updateCourier(param(req, 'id'), req.body, actorOf(req))).id } }); }),
);

/** Юу ч өөрчлөхгүй. `places` — хариуцах газрын шинэ жагсаалт, эсвэл `leaving` — идэвхгүй болговол. */
adminCouriersRouter.post(
  '/:id/preview',
  validate({ params: idParams, body: z.union([z.object({ places }), z.object({ leaving: z.literal(true) })]) }),
  asyncHandler(async (req, res) => { res.json({ data: await previewAreas(param(req, 'id'), req.body) }); }),
);

adminCouriersRouter.patch(
  '/:id/areas',
  validate({ params: idParams, body: z.object({ places, expected: z.number().int().min(0) }) }),
  asyncHandler(async (req, res) => {
    const body = req.body as { places: string[]; expected: number };
    await setAreas(param(req, 'id'), body.places, body.expected, actorOf(req));
    res.json({ data: { ok: true } });
  }),
);
