import { Router } from 'express';

export const publicTimeRouter = Router();

/**
 * GET /api/time — серверийн цаг. Эхлэх цагтай бараатай хуудас л асууна: утасны цаг буруу байж болно, кэшлэгдсэн хуудас хэзээ
 * гарснаа мэдэхгүй. Сан уншихгүй, кэшлэгдэхгүй.
 */
publicTimeRouter.get('/', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ data: { now: new Date().toISOString() } });
});
