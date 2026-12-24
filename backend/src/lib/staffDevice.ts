import type { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../env.js';
import { cookieHeader, parseCookies } from './sessionCookies.js';

/**
 * «Танил төхөөрөмж»: ажилтан энэ хөтчөөр урьд нь нэвтэрсэн. Нэвтрэх эрх БИШ — зөвхөн код хүсэх
 * хязгаарыг тусад нь тоолуулна: дугаарыг нь мэддэг хүн олон код хүсэж ажилтныг түгжиж чадахгүй.
 * Нэг компьютерээр хэд хэдэн ажилтан нэвтэрдэг тул сүүлийн тавыг санана.
 */
export const STAFF_DEVICE_COOKIE = 'itgel_d';
const MAX_STAFF = 5;
const MAX_AGE_SEC = 90 * 24 * 60 * 60;
/** Сессийн токеноос ялгана: нэгийг нь нөгөөгийн оронд хэрэглэж болохгүй. */
const AUDIENCE = 'staff-device';

type Admin = { id: string; tokenVersion: number };
/** [ажилтан, tokenVersion, нэвтэрсэн секунд] — сүүлийнх нь эхэндээ. Хугацаа нь ажилтан бүрд тусдаа. */
type Seen = [id: string, tokenVersion: number, at: number];
const nowSec = (): number => Math.floor(Date.now() / 1000);

function seenStaff(token: string | undefined): Seen[] {
  if (!token) return [];
  try {
    const { staff } = jwt.verify(token, env.JWT_SECRET, { audience: AUDIENCE }) as { staff?: Seen[] };
    return (staff ?? []).filter(([, , at]) => at > nowSec() - MAX_AGE_SEC);
  } catch {
    return [];
  }
}

export function setStaffDevice(req: Request, res: Response, admin: Admin): void {
  const others = seenStaff(readStaffDevice(req)).filter(([id]) => id !== admin.id);
  const staff: Seen[] = [[admin.id, admin.tokenVersion, nowSec()] as Seen, ...others].slice(0, MAX_STAFF);
  const token = jwt.sign({ staff }, env.JWT_SECRET, { audience: AUDIENCE, expiresIn: MAX_AGE_SEC });
  res.append('Set-Cookie', cookieHeader(STAFF_DEVICE_COOKIE, token, req, MAX_AGE_SEC));
}

export const readStaffDevice = (req: Request): string | undefined => parseCookies(req.headers.cookie)[STAFF_DEVICE_COOKIE];

export const isStaffDevice = (token: string | undefined, admin: Admin): boolean =>
  seenStaff(token).some(([id, tokenVersion]) => id === admin.id && tokenVersion === admin.tokenVersion);
