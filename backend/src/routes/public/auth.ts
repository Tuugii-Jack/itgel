import { Router } from 'express';
import { z } from 'zod';
import { audit } from '../../lib/audit.js';
import { normalizePhone, PHONE_RE } from '../../lib/code.js';
import { signCustomerToken } from '../../lib/jwt.js';
import { asyncHandler, validate } from '../../middleware/validate.js';
import { consumePhoneOtp, issuePhoneOtp } from '../../services/phoneOtp.js';
import { openWorkspaceSession } from '../../services/workspaceAuth.js';
import { forbidden } from '../../lib/errors.js';
import { codeFallbackEnabled, requireCodeLogin, requireVerifyLogin, verifyLoginEnabled } from '../../lib/phoneAuthMode.js';
import { ipRateLimit } from '../../lib/rateLimit.js';
import {
  clearPhoneVerifyCookie,
  cookieMutationAllowed,
  readPhoneVerifyCookie,
  setPhoneVerifyCookie,
  setSessionCookies,
} from '../../lib/sessionCookies.js';
import { resolveAuth } from '../../middleware/auth.js';
import { finishPhoneLogin, newBrowserSecret, OPERATOR_FEE, startPhoneVerification } from '../../services/phoneVerification.js';
import { readStaffDevice, setStaffDevice } from '../../lib/staffDevice.js';
import { endStaffSession, requestStaffOtp, verifyStaffOtp } from '../../services/staffLogin.js';

export const publicAuthRouter = Router();

/** Төлөв асуух нь хөтчийн ажил; энд зөвхөн дуусгана. */
const finishLimit = ipRateLimit(120, 60_000);
const staffLimit = ipRateLimit(60, 60 * 60_000);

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

/** GET /api/auth/methods — вэбийн нэвтрэх хэсэг нээгдэхэд аль дэлгэцийг харуулахаа асууна. */
publicAuthRouter.get('/methods', (_req, res) => {
  // Мессежийн төлбөрийг илгээхээс ӨМНӨ харуулна: verify.mn-ийн нөхцөл.
  res.json({ data: { customer: verifyLoginEnabled() ? 'verify' : 'code', codeFallback: codeFallbackEnabled(), operatorFee: OPERATOR_FEE } });
});

/** POST /api/auth/otp — утас руу 6 оронтой код. Хэрэглэгч кодыг баталгаажуулсны дараа үүснэ. */
publicAuthRouter.post(
  '/otp',
  requireCodeLogin,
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
  requireCodeLogin,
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
    // Мессежээр нэвтрэх горимд ажилтан зөвхөн /auth/staff-аар нэвтэрнэ.
    const workspace = customer.phone && !verifyLoginEnabled() ? await openWorkspaceSession(customer.phone) : null;
    // Нэг хөтчид дэлгүүр, админ зэрэг нэвтэрсэн байж болно: ажилтны cookie-г арилгахгүй.
    setSessionCookies(req, res, { customer: token, admin: workspace?.token });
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

/**
 * POST /api/auth/phone/start — хэрэглэгч 144773 руу илгээх бичвэр. Хөтөч төлөвийг verify.mn-ээс
 * (`GET /sessions/{sessionId}`) өөрөө асууж, баталгаажмагц /finish дуудна.
 */
publicAuthRouter.post(
  '/phone/start',
  requireVerifyLogin,
  validate({ body: z.object({ phone: phoneRequired }) }),
  asyncHandler(async (req, res) => {
    const secret = readPhoneVerifyCookie(req) ?? newBrowserSecret();
    const data = await startPhoneVerification({
      phone: (req.body as { phone: string }).phone,
      purpose: 'LOGIN',
      browserSecret: secret,
      ip: req.ip,
    });
    setPhoneVerifyCookie(req, res, secret);
    res.json({ data });
  }),
);

/** POST /api/auth/phone/finish — сервер мессежийг өөрөө шалгаад нэвтрүүлнэ. Админы сесс хэзээ ч нээхгүй. */
publicAuthRouter.post(
  '/phone/finish',
  requireVerifyLogin,
  validate({ body: z.object({ id: z.string().min(1).max(64) }) }),
  finishLimit,
  asyncHandler(async (req, res) => {
    if (!cookieMutationAllowed(req, true)) throw forbidden();
    const result = await finishPhoneLogin((req.body as { id: string }).id, readPhoneVerifyCookie(req));
    if (result.status !== 'VERIFIED') {
      res.json({ data: { status: result.status } });
      return;
    }
    const { customer } = result;
    setSessionCookies(req, res, {
      customer: signCustomerToken({ sub: customer.id, email: customer.email, phone: customer.phone, tv: customer.tokenVersion }),
    });
    await audit({
      actor: `customer:${customer.id}`,
      action: 'AUTH_PHONE_LOGIN',
      entity: 'Customer',
      entityId: customer.id,
      after: { workspace: false, method: 'verify' },
    });
    res.json({ data: { status: 'VERIFIED', customer: publicCustomer(customer), workspace: null } });
  }),
);

/** POST /api/auth/staff/otp — дугаар ажилтных эсэхээс үл хамааран хариу ижил. */
publicAuthRouter.post(
  '/staff/otp',
  requireVerifyLogin,
  staffLimit,
  validate({ body: z.object({ phone: phoneRequired }) }),
  asyncHandler(async (req, res) => {
    res.json({ data: requestStaffOtp((req.body as { phone: string }).phone, req.ip, readStaffDevice(req)) });
  }),
);

/** POST /api/auth/staff/verify — зөвхөн админы сесс нээнэ. */
publicAuthRouter.post(
  '/staff/verify',
  requireVerifyLogin,
  staffLimit,
  validate({ body: z.object({ phone: phoneRequired, code: z.string().regex(/^\d{6}$/, 'Код 6 оронтой байна.') }) }),
  asyncHandler(async (req, res) => {
    const { phone, code } = req.body as { phone: string; code: string };
    const session = await verifyStaffOtp(phone, code, readStaffDevice(req));
    setSessionCookies(req, res, { admin: session.token });
    setStaffDevice(req, res, { id: session.user.id, tokenVersion: session.tokenVersion });
    res.json({ data: { workspace: { user: session.user } } });
  }),
);

/**
 * POST /api/auth/logout — дэлгүүр `scope: 'customer'` илгээж зөвхөн хэрэглэгчийг гаргана; ажилтан /admin/auth/logout-аар гарна.
 * `scope`-гүй бол шинэчлэлээс өмнө нээсэн хуудас: ажилтны «Гарах» чимээгүй болохгүйн тулд хоёуланг гаргана.
 */
publicAuthRouter.post(
  '/logout',
  validate({ body: z.object({ scope: z.literal('customer').optional() }).optional() }),
  asyncHandler(async (req, res) => {
    const customer = await resolveAuth(req, 'customer');
    const everyone = (req.body as { scope?: 'customer' } | undefined)?.scope !== 'customer';
    const admin = everyone ? await resolveAuth(req, 'admin') : null;
    if (admin) {
      await endStaffSession(req, res, admin);
    }
    setSessionCookies(req, res, { customer: null, ...(everyone ? { admin: null } : {}) });
    clearPhoneVerifyCookie(req, res);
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
