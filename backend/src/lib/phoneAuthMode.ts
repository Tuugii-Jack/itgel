import type { RequestHandler } from 'express';
import { env } from '../env.js';
import { notFound } from './errors.js';

/**
 * code   — одоогийн урсгал: хэрэглэгч, ажилтан хоёулаа /auth/otp, /auth/verify-ээр кодоор нэвтэрнэ.
 * verify — хэрэглэгч өөрөө мессеж явуулж нэвтэрнэ, ажилтан тусдаа /auth/staff-аар.
 */
export const verifyLoginEnabled = (): boolean => env.PHONE_AUTH_MODE === 'verify';
/** verify үед кодоор нэвтрэх нөөц зам нээлттэй эсэх. */
export const codeFallbackEnabled = (): boolean => verifyLoginEnabled() && env.PHONE_CODE_FALLBACK === 'on';

const closed = 'Энэ нэвтрэх арга одоогоор идэвхгүй байна.';

export const requireVerifyLogin: RequestHandler = (_req, _res, next) =>
  next(verifyLoginEnabled() ? undefined : notFound(closed));

export const requireCodeLogin: RequestHandler = (_req, _res, next) =>
  next(!verifyLoginEnabled() || codeFallbackEnabled() ? undefined : notFound(closed));
