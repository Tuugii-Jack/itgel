import type { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../env.js';
import { cookieHeader, parseCookies } from './sessionCookies.js';

/**
 * «Танил төхөөрөмж»: ажилтан энэ хөтчөөр урьд нь нэвтэрсэн. Нэвтрэх эрх БИШ — зөвхөн код хүсэх
 * хязгаарыг тусад нь тоолуулна: дугаарыг нь мэддэг хүн олон код хүсэж ажилтныг түгжиж чадахгүй.
 */
export const STAFF_DEVICE_COOKIE = 'itgel_d';
const MAX_AGE_SEC = 90 * 24 * 60 * 60;
/** Сессийн токеноос ялгана: нэгийг нь нөгөөгийн оронд хэрэглэж болохгүй. */
const AUDIENCE = 'staff-device';

type Admin = { id: string; tokenVersion: number };

export function setStaffDevice(req: Request, res: Response, admin: Admin): void {
  const token = jwt.sign({ tv: admin.tokenVersion }, env.JWT_SECRET, { subject: admin.id, audience: AUDIENCE, expiresIn: MAX_AGE_SEC });
  res.append('Set-Cookie', cookieHeader(STAFF_DEVICE_COOKIE, token, req, MAX_AGE_SEC));
}

export const readStaffDevice = (req: Request): string | undefined => parseCookies(req.headers.cookie)[STAFF_DEVICE_COOKIE];

export function isStaffDevice(token: string | undefined, admin: Admin): boolean {
  if (!token) return false;
  try {
    const claims = jwt.verify(token, env.JWT_SECRET, { audience: AUDIENCE }) as jwt.JwtPayload;
    return claims.sub === admin.id && claims.tv === admin.tokenVersion;
  } catch {
    return false;
  }
}
