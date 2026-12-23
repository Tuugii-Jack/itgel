import { Router } from 'express';
import { z } from 'zod';
import { actorOf } from '../../middleware/auth.js';
import { asyncHandler, param, query, validate } from '../../middleware/validate.js';
import { listPaymentAlerts, resolvePaymentAlert } from '../../services/paymentAlerts.js';

/** «Шалгах төлбөр» — зөвхөн ADMIN, OWNER (`requireAdmin` index.ts-д). */
export const adminPaymentAlertsRouter = Router();

const listQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(30),
});

adminPaymentAlertsRouter.get(
  '/',
  validate({ query: listQuery }),
  asyncHandler(async (req, res) => {
    const { page, pageSize } = query<z.infer<typeof listQuery>>(req);
    const { total, rows } = await listPaymentAlerts({ page, pageSize, role: req.auth?.role });
    res.json({ data: rows, meta: { total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) } });
  }),
);

adminPaymentAlertsRouter.post(
  '/:id/resolve',
  validate({
    params: z.object({ id: z.string().min(1) }),
    body: z.object({
      action: z.enum(['RESTORE', 'REFUND', 'CLOSE']),
      note: z.string().trim().max(300).optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const body = req.body as { action: 'RESTORE' | 'REFUND' | 'CLOSE'; note?: string };
    res.json({
      data: await resolvePaymentAlert({ ...body, id: param(req, 'id'), actor: actorOf(req), role: req.auth?.role }),
    });
  }),
);
