import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import type { Customer, PhoneVerification, Prisma } from '@prisma/client';
import { prisma } from '../prisma.js';
import { AppError, badRequest, conflict, tooManyRequests } from '../lib/errors.js';
import { normalizePhone } from '../lib/code.js';
import { applyPhoneChange, assertPhoneFree } from './phoneChange.js';
import { attachVerifiedPhone, lockPhone, normalizeLoginPhone, PHONE_OTP_LOGIN } from './phoneOtp.js';
import { createVerifySession, readVerifiedPhone, readVerifySession } from './verifySession.js';

export type VerificationPurpose = 'LOGIN' | 'CHANGE_PHONE';

/** Мессеж илгээхэд үүрэн оператор хэрэглэгчээс авах төлбөр, ₮. */
const OPERATOR_FEE = 150;
const PHONE_HOUR_LIMIT = 10;
const IP_HOUR_LIMIT = 60;
/**
 * verify.mn нэг IP-ээс минутад 600 үүсгэх хүсэлт хэтэрвэл 10 минут хаадаг: тэгвэл хэн ч нэвтэрч чадахгүй.
 * Нэг эхлэлт хамгийн ихдээ 4 хүсэлт явуулна.
 */
const TOTAL_MINUTE_LIMIT = 100;
const MAX_CONFLICTS = 3;
const SESSION_MS = 5 * 60_000;
/** Сүүлийн секундэд ирсэн мессежтэй хүнийг буцаахгүй. Мессеж өөрөө хугацаандаа ирснийг verify.mn шалгана. */
const FINISH_GRACE_MS = 2 * 60_000;
export const PHONE_VERIFICATION_KEEP_MS = 7 * 24 * 60 * 60_000;

/** Мессежид бичихэд андуурагддаг 0/O, 1/I-гүй. */
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const WORDS: Record<VerificationPurpose, string> = { LOGIN: 'NEVTREH', CHANGE_PHONE: 'DUGAAR' };
/** Юунд зориулснаа бичвэр нь өөрөө хэлнэ: өөр хүний хүсэлтээр мэдэлгүй батлахаас сэргийлнэ. */
const newText = (purpose: VerificationPurpose): string =>
  `ITGEL ${WORDS[purpose]} ${Array.from({ length: 6 }, () => LETTERS[randomInt(LETTERS.length)]).join('')}`;

const hash = (secret: string): string => createHash('sha256').update(secret).digest('hex');
export const newBrowserSecret = (): string => randomBytes(32).toString('base64url');
const sameBrowser = (row: PhoneVerification, secret: string): boolean =>
  timingSafeEqual(Buffer.from(row.browserHash), Buffer.from(hash(secret)));

const unavailable = () => new AppError(503, 'VERIFY_UNAVAILABLE', 'Түр боломжгүй байна. Дараа дахин оролдоно уу.');
const unknownAttempt = () => badRequest('Баталгаажуулалт олдсонгүй. Дахин эхлүүлнэ үү.');

/** Хязгаарыг шалгаад мөрийг ӨМНӨ нь бүртгэнэ: зэрэг ирсэн хүсэлтүүд хязгаарыг давж гарахгүй. */
async function reserve(data: Pick<PhoneVerification, 'phone' | 'purpose' | 'customerId' | 'browserHash' | 'ip'>) {
  const now = new Date();
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('phone-verification'))`;
    const since = (ms: number) => ({ createdAt: { gte: new Date(now.getTime() - ms) } });
    const HOUR = 60 * 60_000;
    if ((await tx.phoneVerification.count({ where: { phone: data.phone, ...since(HOUR) } })) >= PHONE_HOUR_LIMIT) {
      throw tooManyRequests('Энэ дугаараар хэт олон удаа оролдлоо. 1 цагийн дараа дахин оролдоно уу.', { retryAfterSec: 3600 });
    }
    if (data.ip && (await tx.phoneVerification.count({ where: { ip: data.ip, ...since(HOUR) } })) >= IP_HOUR_LIMIT) {
      throw tooManyRequests('Хэт олон удаа оролдлоо. Дараа дахин оролдоно уу.', { retryAfterSec: 3600 });
    }
    if ((await tx.phoneVerification.count({ where: since(60_000) })) >= TOTAL_MINUTE_LIMIT) {
      throw tooManyRequests('Одоо олон хүн нэвтэрч байна. 1 минутын дараа дахин оролдоно уу.', { retryAfterSec: 60 });
    }
    return tx.phoneVerification.create({ data: { ...data, expiresAt: new Date(now.getTime() + SESSION_MS) } });
  });
}

export async function startPhoneVerification(input: {
  phone: string;
  purpose: VerificationPurpose;
  browserSecret: string;
  ip?: string;
  customer?: Customer;
}) {
  const phone = normalizeLoginPhone(input.phone);
  if (input.customer) await assertPhoneFree(input.customer, phone);
  const row = await reserve({
    phone,
    purpose: input.purpose,
    customerId: input.customer?.id ?? null,
    browserHash: hash(input.browserSecret),
    ip: input.ip?.trim() || null,
  });

  let conflicts = 0;
  let noReplies = 0;
  for (;;) {
    const result = await createVerifySession(phone, newText(input.purpose));
    if (result.ok) {
      const { session } = result;
      await prisma.phoneVerification.update({
        where: { id: row.id },
        data: { sessionId: session.sessionId, expiresAt: session.expiresAt },
      });
      return {
        id: row.id,
        sessionId: session.sessionId,
        phone,
        shortcode: session.shortcode,
        text: session.text,
        smsUri: session.smsUri,
        expiresAt: session.expiresAt.toISOString(),
        operatorFee: OPERATOR_FEE,
      };
    }
    if (result.reason === 'conflict' && ++conflicts < MAX_CONFLICTS) continue;
    if (result.reason === 'noReply' && ++noReplies < 2) continue;
    console.error(`[verify] session үүссэнгүй: ${result.code}`);
    await prisma.phoneVerification.update({ where: { id: row.id }, data: { errorCode: result.code } });
    // verify.mn бүх дугаарын угтварыг дэмждэггүй.
    if (result.code === 'HTTP_400') throw badRequest('Энэ дугаарыг мессежээр батлах боломжгүй байна.');
    throw unavailable();
  }
}

/** Мессеж ирсэн эсэхийг сервер өөрөө шалгана. Клиентээс ирсэн дугаар, төлөвт итгэхгүй. */
async function confirmed(row: PhoneVerification): Promise<'VERIFIED' | 'PENDING' | 'EXPIRED'> {
  if (row.expiresAt.getTime() + FINISH_GRACE_MS < Date.now()) return 'EXPIRED';
  const status = await readVerifySession(row.sessionId!);
  if (status === null) throw unavailable();
  if (status !== 'VERIFIED') return status;
  const sender = await readVerifiedPhone(row.sessionId!);
  if (sender === null) throw unavailable();
  if (typeof sender === 'string') return sender;
  if (normalizePhone(sender.phone) !== row.phone) {
    console.error('[verify] баталгаажсан дугаар эхлүүлсэн дугаартай таарсангүй.');
    throw unknownAttempt();
  }
  return 'VERIFIED';
}

async function find(id: string, purpose: VerificationPurpose, browserSecret: string | undefined, customerId: string | null) {
  const row = await prisma.phoneVerification.findUnique({ where: { id } });
  // Өөр хөтөч, өөр зорилго, өөр хэрэглэгчид аль нь таараагүйг хэлэхгүй.
  if (!row?.sessionId || !browserSecret || row.purpose !== purpose || row.customerId !== customerId || !sameBrowser(row, browserSecret)) {
    throw unknownAttempt();
  }
  if (row.usedAt) throw conflict('Энэ баталгаажуулалтыг аль хэдийн ашигласан байна.');
  return row;
}

/** Нэвтрүүлэхтэй ИЖИЛ transaction-д: зэрэг ирсэн олон хүсэлтээс яг нэг нь амжилттай. */
async function claim(tx: Prisma.TransactionClient, id: string) {
  const claimed = await tx.phoneVerification.updateMany({ where: { id, usedAt: null }, data: { usedAt: new Date() } });
  if (claimed.count !== 1) throw conflict('Энэ баталгаажуулалтыг аль хэдийн ашигласан байна.');
}

export async function finishPhoneLogin(
  id: string,
  browserSecret: string | undefined,
): Promise<{ status: 'PENDING' | 'EXPIRED' } | { status: 'VERIFIED'; customer: Customer }> {
  const row = await find(id, 'LOGIN', browserSecret, null);
  const status = await confirmed(row);
  if (status !== 'VERIFIED') return { status };
  const customer = await prisma.$transaction(async (tx) => {
    await claim(tx, row.id);
    // Нэг шинэ дугаараар хоёр хөтчөөс зэрэг нэвтрэхэд хоёр бүртгэл үүсгэхгүй.
    await lockPhone(tx, row.phone, PHONE_OTP_LOGIN);
    return attachVerifiedPhone(tx, row.phone, null, new Date());
  });
  return { status, customer };
}

export async function finishPhoneChange(
  id: string,
  browserSecret: string | undefined,
  customer: Customer,
): Promise<{ status: 'PENDING' | 'EXPIRED' } | { status: 'VERIFIED'; customer: Customer }> {
  const row = await find(id, 'CHANGE_PHONE', browserSecret, customer.id);
  const status = await confirmed(row);
  if (status !== 'VERIFIED') return { status };
  return { status, customer: await applyPhoneChange(customer, row.phone, (tx) => claim(tx, row.id)) };
}

export async function purgePhoneVerifications(now = new Date()): Promise<{ deleted: number }> {
  const { count } = await prisma.phoneVerification.deleteMany({
    where: { createdAt: { lt: new Date(now.getTime() - PHONE_VERIFICATION_KEEP_MS) } },
  });
  return { deleted: count };
}
