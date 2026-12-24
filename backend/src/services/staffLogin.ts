import type { Request, Response } from 'express';
import { prisma } from '../prisma.js';
import { AppError, unauthorized } from '../lib/errors.js';
import { runInBackground } from '../lib/background.js';
import { consumeOtpWithStore } from '../lib/otpClaim.js';
import { isStaffDevice, readStaffDevice, setStaffDevice } from '../lib/staffDevice.js';
import { issuePhoneOtp, normalizeLoginPhone, PHONE_OTP_STAFF, PHONE_OTP_STAFF_DEVICE, phoneOtpStore } from './phoneOtp.js';
import { findActiveAdminByLoginPhone, openWorkspaceSession, revokeWorkspaceSessions, type WorkspaceSession } from './workspaceAuth.js';

/** Ийм дугаартай код хэзээ ч байхгүй: юу ч өөрчлөхгүй. */
const NO_CODE = 'none';

/** Танил хөтчийн код зөвхөн танил хөтчид ажиллана. */
const purposeFor = (admin: Parameters<typeof isStaffDevice>[1] | null, device?: string): string =>
  admin && isStaffDevice(device, admin) ? PHONE_OTP_STAFF_DEVICE : PHONE_OTP_STAFF;

/**
 * Код зөвхөн идэвхтэй ажилтны дугаарт явна. Хариу дугаараас огт хамаарахгүй: шалгалт, илгээлт
 * хариуны ард явдаг тул үгээр ч, хугацаагаар ч ажилтны дугаарыг таах боломжгүй.
 */
export function requestStaffOtp(phoneRaw: string, ip?: string, device?: string) {
  const phone = normalizeLoginPhone(phoneRaw);
  runInBackground('staff-otp', async () => {
    const admin = await findActiveAdminByLoginPhone(phone);
    if (!admin) return;
    try {
      await issuePhoneOtp({ phone, ip, purpose: purposeFor(admin, device) });
    } catch (error) {
      // Хязгаар, SMS-ийн алдаа: дугаар логт гарахгүй.
      console.error(`[staff-otp] код явсангүй: ${error instanceof AppError ? error.code : 'INTERNAL'}`);
    }
  });
  return { phone, expiresInSec: 300, resendAfterSec: 60 };
}

export async function verifyStaffOtp(phoneRaw: string, code: string, device?: string): Promise<WorkspaceSession> {
  const phone = normalizeLoginPhone(phoneRaw);
  const purpose = purposeFor(await findActiveAdminByLoginPhone(phone), device);
  const store = phoneOtpStore(prisma, phone, purpose);
  const now = new Date();
  let counted = false;
  const tryCountFailure: typeof store.tryCountFailure = (id, at) => {
    counted = true;
    return store.tryCountFailure(id, at);
  };
  const result = await consumeOtpWithStore({ ...store, tryCountFailure }, phone, code, now);
  // Код байхгүй, дууссан, түгжигдсэн үед ч буруу код тоолохтой ижил query: ажилтан биш дугаар хурдан хариулахгүй.
  if (result !== 'ok' && !counted) await store.tryCountFailure(NO_CODE, now);
  const session = result === 'ok' ? await openWorkspaceSession(phone) : null;
  // «Код олдсонгүй», «код буруу» хоёрыг ялгавал ажилтны дугаар мөн эсэх мэдэгдэнэ.
  if (!session) throw unauthorized('Код буруу эсвэл хугацаа нь дууссан байна.');
  return session;
}

/**
 * Ажилтан энэ хөтчөөс гарна. Бүх сесс хаагдаж, бусад төхөөрөмж танигдахаа болино; өөрөө гарч буй
 * энэ хөтөч танил хэвээр, эс тэгвэл гарах бүрд дахин түгжигдэх боломжтой болно.
 */
export async function endStaffSession(req: Request, res: Response, admin: { sub: string; tv: number }): Promise<void> {
  const familiar = isStaffDevice(readStaffDevice(req), { id: admin.sub, tokenVersion: admin.tv });
  const revoked = await revokeWorkspaceSessions(admin.sub, `admin:${admin.sub}`);
  if (familiar) setStaffDevice(req, res, revoked);
}
