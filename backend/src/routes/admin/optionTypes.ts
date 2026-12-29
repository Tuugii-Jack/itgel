import { Router } from 'express';
import { z } from 'zod';
import { actorOf } from '../../middleware/auth.js';
import { asyncHandler, param, validate } from '../../middleware/validate.js';
import { addOptionType, listOptionTypes, removeOptionType } from '../../modules/catalog/optionTypes.js';

/** Барааны төрлийн бэлэн жагсаалт: уншихыг ADMIN, OWNER; өөрчлөхийг зөвхөн ADMIN. */
export const adminOptionTypesRouter = Router();

adminOptionTypesRouter.get('/', asyncHandler(async (_req, res) => { res.json({ data: await listOptionTypes() }); }));

adminOptionTypesRouter.post(
  '/',
  validate({ body: z.object({ name: z.string().trim().min(1).max(40) }) }),
  asyncHandler(async (req, res) => {
    const { row, created } = await addOptionType((req.body as { name: string }).name, actorOf(req), req.auth?.role);
    res.status(created ? 201 : 200).json({ data: row });
  }),
);

/** Байгаа барааны төрөл өөрчлөгдөхгүй. */
adminOptionTypesRouter.delete(
  '/:id',
  validate({ params: z.object({ id: z.string().min(1) }) }),
  asyncHandler(async (req, res) => {
    const id = param(req, 'id');
    await removeOptionType(id, actorOf(req), req.auth?.role);
    res.json({ data: { id } });
  }),
);
