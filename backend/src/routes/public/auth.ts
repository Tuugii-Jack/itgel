import { Router } from 'express';
import { z } from 'zod';
import { audit } from '../../lib/audit.js';
import { normalizePhone, PHONE_RE } from '../../lib/code.js';
import { signCustomerToken } from '../../lib/jwt.js';
import { asyncHandler, validate } from '../../middleware/validate.js';
import { consumePhoneOtp, issuePhoneOtp } from '../../services/phoneOtp.js';
import { openWorkspaceSession, revokeWorkspaceSessions } from '../../services/workspaceAuth.js';
import { setSessionCookies } from '../../lib/sessionCookies.js';
import { resolveAuth } from '../../middleware/auth.js';

export const publicAuthRouter = Router();

function publicCustomer(c: {
  id: string;
  email: string | null;
  phone: string | null;
  name: string | null;
  emailVerifiedAt: Date | null;
}) {
  return {
    id: c.id,
    email: c.email,
    phone: c.phone,
    name: c.name?.trim() || null,
    emailVerified: Boolean(c.emailVerifiedAt),
  };
}

const phoneRequired = z
  .string()
  .trim()
  .transform(normalizePhone)
  .refine((v) => PHONE_RE.test(v), 'Утасны дугаар буруу байна (8 орон).');

/** POST /api/auth/otp — утас руу 6 оронтой код. Хэрэглэгч кодыг баталгаажуулсны дараа үүснэ. */
publicAuthRouter.post(
  '/otp',
  validate({
    body: z.object({
      phone: phoneRequired,
      name: z.string().trim().min(1).max(80).optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const body = req.body as { phone: string; name?: string };
    const otp = await issuePhoneOtp({
      phone: body.phone,
      name: body.name,
      ip: req.ip,
    });
    res.json({ data: otp });
  }),
);

/** POST /api/auth/verify — код шалгаад нэвтрүүлнэ / бүртгэнэ. Токеныг зөвхөн HttpOnly cookie-оор өгнө. */
publicAuthRouter.post(
  '/verify',
  validate({
    body: z.object({
      phone: phoneRequired,
      code: z.string().regex(/^\d{6}$/, 'Код 6 оронтой байна.'),
      name: z.string().trim().min(1).max(80).optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const body = req.body as { phone: string; code: string; name?: string };
    const customer = await consumePhoneOtp(body.phone, body.code, body.name);
    const token = signCustomerToken({
      sub: customer.id,
      email: customer.email,
      phone: customer.phone,
      tv: customer.tokenVersion,
    });
    const workspace = customer.phone ? await openWorkspaceSession(customer.phone) : null;
    setSessionCookies(req, res, { customer: token, admin: workspace?.token ?? null });
    await audit({
      actor: `customer:${customer.id}`,
      action: 'AUTH_PHONE_LOGIN',
      entity: 'Customer',
      entityId: customer.id,
      after: { workspace: Boolean(workspace) },
    });
    res.json({
      data: {
        customer: publicCustomer(customer),
        workspace: workspace ? { user: workspace.user } : null,
      },
    });
  }),
);

publicAuthRouter.post(
  '/logout',
  asyncHandler(async (req, res) => {
    const customer = await resolveAuth(req, 'customer');
    const admin = await resolveAuth(req, 'admin');
    if (admin) {
      await revokeWorkspaceSessions(admin.sub, `admin:${admin.sub}`);
    }
    setSessionCookies(req, res, { customer: null, admin: null });
    if (customer) {
      await audit({
        actor: `customer:${customer.sub}`,
        action: 'AUTH_LOGOUT',
        entity: 'Customer',
        entityId: customer.sub,
      });
    } else if (admin) {
      await audit({
        actor: `admin:${admin.sub}`,
        action: 'AUTH_LOGOUT',
        entity: 'AdminUser',
        entityId: admin.sub,
      });
    }
    res.json({ data: { ok: true } });
  }),
);
