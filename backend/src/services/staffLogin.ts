import { prisma } from '../prisma.js';
import { AppError, unauthorized } from '../lib/errors.js';
import { runInBackground } from '../lib/background.js';
import { consumeOtpWithStore } from '../lib/otpClaim.js';
import { issuePhoneOtp, normalizeLoginPhone, phoneOtpStore } from './phoneOtp.js';
import { openWorkspaceSession, peekWorkspace, type WorkspaceSession } from './workspaceAuth.js';

export const PHONE_OTP_STAFF = 'STAFF_LOGIN';

/**
 * Код зөвхөн идэвхтэй ажилтны дугаарт явна. Хариу дугаараас огт хамаарахгүй: шалгалт, илгээлт
 * хариуны ард явдаг тул үгээр ч, хугацаагаар ч ажилтны дугаарыг таах боломжгүй.
 */
export function requestStaffOtp(phoneRaw: string, ip?: string) {
  const phone = normalizeLoginPhone(phoneRaw);
  runInBackground('staff-otp', async () => {
    if (!(await peekWorkspace(phone))) return;
    try {
      await issuePhoneOtp({ phone, ip, purpose: PHONE_OTP_STAFF });
    } catch (error) {
      // Хязгаар, SMS-ийн алдаа: дугаар логт гарахгүй.
      console.error(`[staff-otp] код явсангүй: ${error instanceof AppError ? error.code : 'INTERNAL'}`);
    }
  });
  return { phone, expiresInSec: 300, resendAfterSec: 60 };
}

export async function verifyStaffOtp(phoneRaw: string, code: string): Promise<WorkspaceSession> {
  const phone = normalizeLoginPhone(phoneRaw);
  const result = await consumeOtpWithStore(phoneOtpStore(prisma, phone, PHONE_OTP_STAFF), phone, code, new Date());
  const session = result === 'ok' ? await openWorkspaceSession(phone) : null;
  // «Код олдсонгүй», «код буруу» хоёрыг ялгавал ажилтны дугаар мөн эсэх мэдэгдэнэ.
  if (!session) throw unauthorized('Код буруу эсвэл хугацаа нь дууссан байна.');
  return session;
}
