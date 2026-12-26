import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../prisma.js';
import { audit } from '../../lib/audit.js';
import { badRequest, tooManyRequests } from '../../lib/errors.js';
import { actorOf } from '../../middleware/auth.js';
import { asyncHandler, validate } from '../../middleware/validate.js';
import { verifySmsUsage } from '../../services/smsCosts.js';
import { pollSmsDeliveries, SMS_DELIVERY_BUDGET_MS } from '../../services/smsDeliveryJob.js';
import { getSettings, invalidateSettingsCache } from '../../services/settings.js';
import { ipLimiters, RateLimiter } from '../../lib/rateLimit.js';

export const adminSettingsRouter = Router();

const smsDeliveryCheckLimiter = new RateLimiter(6, 10 * 60 * 1000);
ipLimiters.push(smsDeliveryCheckLimiter);

adminSettingsRouter.get(
  '/',
  asyncHandler(async (_req, res) => {
    res.json({ data: await getSettings() });
  }),
);

const patchBody = z.object({
  storeName: z.string().trim().min(1).max(80).optional(),
  phone: z.string().trim().max(40).optional(),
  address: z.string().trim().max(300).optional(),
  workHours: z.string().trim().max(120).optional(),
  facebookUrl: z.string().trim().max(300).optional(),
  defaultLeadMinDays: z.coerce.number().int().min(0).max(365).optional(),
  defaultLeadMaxDays: z.coerce.number().int().min(0).max(365).optional(),
  smsOnArrival: z.boolean().optional(),
  autoCloseOnDeadline: z.boolean().optional(),
  deliveryFees: z.record(z.string().min(1).max(60), z.coerce.number().int().min(0).max(1_000_000)).optional(),
  deliveryDailyLimit: z.coerce.number().int().min(1).max(1000).optional(),
  // Төлбөр хүлээн авах данс — хоосон мөр зөвшөөрнө (данс түр хураахад).
  bankName: z.string().trim().max(60).optional(),
  bankAccountNumber: z.string().trim().max(40).optional(),
  bankAccountName: z.string().trim().max(80).optional(),
  paymentNote: z.string().trim().max(300).optional(),
  unpaidCancelHours: z.coerce.number().int().min(0).max(720).optional(),
  storageFreeDays: z.coerce.number().int().min(0).max(365).optional(),
  storageFeePerDay: z.coerce.number().int().min(0).max(1_000_000).optional(),
  leasingSettlementAdminId: z.union([z.string().trim().max(40), z.null()]).optional(),
});

adminSettingsRouter.patch(
  '/',
  validate({ body: patchBody }),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof patchBody>;
    const before = await getSettings();

    const min = body.defaultLeadMinDays ?? before.defaultLeadMinDays;
    const max = body.defaultLeadMaxDays ?? before.defaultLeadMaxDays;
    if (min > max) throw badRequest('defaultLeadMinDays нь defaultLeadMaxDays-с их байж болохгүй.');

    let leasingSettlementAdminId = body.leasingSettlementAdminId;
    if (leasingSettlementAdminId !== undefined) {
      leasingSettlementAdminId = leasingSettlementAdminId?.trim() || null;
      if (leasingSettlementAdminId) {
        const admin = await prisma.adminUser.findUnique({
          where: { id: leasingSettlementAdminId },
          select: { id: true, role: true, isActive: true },
        });
        if (!admin || admin.role !== 'LEASING') {
          throw badRequest('Итгэлд төлөх хариуцагч нь лизингийн админ байх ёстой.');
        }
        if (!admin.isActive && leasingSettlementAdminId !== before.leasingSettlementAdminId) {
          throw badRequest('Шинэ захиалгад идэвхгүй лизингийн админ оноохгүй.');
        }
      }
    }

    // Хүргэлтийн төлбөрийг дэлгүүр авдаггүй — зөвхөн дүүргийн нэрийг хадгална.
    const data = {
      ...body,
      ...(leasingSettlementAdminId !== undefined ? { leasingSettlementAdminId } : {}),
      ...(body.deliveryFees
        ? {
            deliveryFees: Object.fromEntries(
              Object.keys(body.deliveryFees).map((district) => [district, 0]),
            ),
          }
        : {}),
    };

    const after = await prisma.setting.update({ where: { id: 1 }, data });
    invalidateSettingsCache();

    await audit({
      actor: actorOf(req),
      action: 'UPDATE',
      entity: 'Setting',
      entityId: '1',
      before,
      after,
    });

    res.json({ data: after });
  }),
);

/** Сүүлийн өөрчлөлтүүд — audit log. */
adminSettingsRouter.get(
  '/audit',
  validate({
    query: z.object({
      entity: z.string().min(1).max(40).optional(),
      entityId: z.string().min(1).max(60).optional(),
      limit: z.coerce.number().int().min(1).max(200).default(50),
    }),
  }),
  asyncHandler(async (req, res) => {
    const q = (req as unknown as { validatedQuery: { entity?: string; entityId?: string; limit: number } })
      .validatedQuery;

    const logs = await prisma.auditLog.findMany({
      where: { ...(q.entity ? { entity: q.entity } : {}), ...(q.entityId ? { entityId: q.entityId } : {}) },
      orderBy: { createdAt: 'desc' },
      take: q.limit,
    });

    res.json({ data: logs });
  }),
);

/** GET /admin/settings/sms-usage — энэ, өнгөрсөн сард verify.mn-ээр явсан SMS, ойролцоо зардал. */
adminSettingsRouter.get(
  '/sms-usage',
  asyncHandler(async (_req, res) => {
    res.json({ data: await verifySmsUsage() });
  }),
);

/**
 * POST /admin/settings/sms-delivery-check
 * Зөвхөн хүргэлтийн GET. SMS дахин илгээхгүй. Өдөр тутмын cron-ийг бодит хугацааны хяналт гэж үзэхгүй.
 */
adminSettingsRouter.post(
  '/sms-delivery-check',
  asyncHandler(async (req, res) => {
    const hit = smsDeliveryCheckLimiter.hit(actorOf(req));
    if (!hit.allowed) {
      throw tooManyRequests(
        `Хүргэлт шалгах хязгаарт хүрлээ. ${hit.retryAfterSec} секундын дараа дахин оролдоно уу.`,
      );
    }
    const result = await pollSmsDeliveries(new Date(), SMS_DELIVERY_BUDGET_MS, { includeScheduled: true });
    await audit({
      actor: actorOf(req),
      action: 'SMS_DELIVERY_CHECK',
      entity: 'SmsDispatch',
      entityId: 'poll',
      after: result,
    });
    res.json({ data: result });
  }),
);
