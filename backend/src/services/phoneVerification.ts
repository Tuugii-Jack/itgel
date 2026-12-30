import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import type { Customer, PhoneVerification, Prisma } from '@prisma/client';
import { prisma } from '../prisma.js';
import { AppError, badRequest, tooManyRequests } from '../lib/errors.js';
import { normalizePhone } from '../lib/code.js';
import { applyPhoneChange, assertPhoneFree } from './phoneChange.js';
import { attachVerifiedPhone, lockPhone, normalizeLoginPhone, PHONE_OTP_LOGIN } from './phoneOtp.js';
import { createVerifySession, readVerifiedPhone, readVerifySession } from './verifySession.js';

export type VerificationPurpose = 'LOGIN' | 'CHANGE_PHONE';

/** Мессеж илгээхэд үүрэн оператор хэрэглэгчээс авах төлбөр, ₮. */
export const OPERATOR_FEE = 150;
/** Эхлүүлэх нь эзэнд нь юу ч илгээдэггүй: нэг хүн өөр хүний дугаарыг түгжихгүйн тулд IP-тэй хамт тоолно. */
const PHONE_IP_HOUR_LIMIT = 10;
const PHONE_HOUR_LIMIT = 60;
const IP_HOUR_LIMIT = 60;
/**
 * verify.mn нэг IP-ээс минутад 600 үүсгэх хүсэлт хэтэрвэл 10 минут хаадаг: тэгвэл хэн ч нэвтэрч чадахгүй.
 * Нэг эхлэлт хамгийн ихдээ 4 хүсэлт явуулна.
 */
const TOTAL_MINUTE_LIMIT = 100;
const MAX_CONFLICTS = 3;
const SESSION_MS = 5 * 60_000;
/**
 * Мессежээ илгээгээд хуудсандаа хожуу буцсан хүн. Мессеж өөрөө хугацаандаа ирснийг verify.mn шалгана,
 * дугаарыг баталснаас хойш 10 минут л өгдөг.
 */
const FINISH_WITHIN_MS = 12 * 60_000;
/** Нэвтрүүлсэн ч хариу нь хүрээгүй хүн мессежээ дахин илгээж 150₮ төлөхгүй: ижил хөтөчид ижил хариу. */
const REPEAT_WITHIN_MS = 2 * 60_000;
export const PHONE_VERIFICATION_KEEP_MS = 7 * 24 * 60 * 60_000;

/** Дугаар солих мессеж нэвтрэхээс ялгаатай: өөр хүний хүсэлтээр мэдэлгүй батлахаас сэргийлнэ. */
const PREFIX: Record<VerificationPurpose, string> = { LOGIN: 'itgelshop', CHANGE_PHONE: 'itgelshop dugaar' };
/** verify.mn том, жижиг үсэг, илүү зайг ялгадаг. Тоо үргэлж 6 орон: 0-ээр эхэлж болно. */
export const messageText = (purpose: VerificationPurpose, code: number): string => `${PREFIX[purpose]} ${String(code).padStart(6, '0')}`;
const newText = (purpose: VerificationPurpose): string => messageText(purpose, randomInt(1_000_000));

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
    const samePhone = { phone: data.phone, ...since(HOUR) };
    if (
      (await tx.phoneVerification.count({ where: samePhone })) >= PHONE_HOUR_LIMIT ||
      (data.ip && (await tx.phoneVerification.count({ where: { ...samePhone, ip: data.ip } })) >= PHONE_IP_HOUR_LIMIT)
    ) {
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
  if (row.createdAt.getTime() + FINISH_WITHIN_MS < Date.now()) return 'EXPIRED';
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

class AlreadyUsed extends AppError {
  constructor() { super(409, 'CONFLICT', 'Энэ баталгаажуулалтыг аль хэдийн ашигласан байна.'); }
}

async function find(id: string, purpose: VerificationPurpose, browserSecret: string | undefined) {
  const row = await prisma.phoneVerification.findUnique({ where: { id } });
  // Өөр хөтөч, өөр зорилгод аль нь таараагүйг хэлэхгүй.
  if (!row?.sessionId || !browserSecret || row.purpose !== purpose || !sameBrowser(row, browserSecret)) throw unknownAttempt();
  return row;
}

/** Нэвтрүүлэхтэй ИЖИЛ transaction-д: баталгаа яг нэг удаа ашиглагдана. */
async function claim(tx: Prisma.TransactionClient, id: string) {
  const claimed = await tx.phoneVerification.updateMany({ where: { id, usedAt: null }, data: { usedAt: new Date() } });
  if (claimed.count !== 1) throw new AlreadyUsed();
}

/** Энэ баталгаагаар саяхан нэвтэрсэн хүн. Шинэ бүртгэл үүсгэхгүй, юу ч өөрчлөхгүй. */
async function justFinished(id: string): Promise<Customer | null> {
  const row = await prisma.phoneVerification.findUnique({ where: { id }, include: { customer: true } });
  return row?.usedAt && Date.now() - row.usedAt.getTime() <= REPEAT_WITHIN_MS ? row.customer : null;
}

type Finished = { status: 'PENDING' | 'EXPIRED' } | { status: 'VERIFIED'; customer: Customer };

async function finish(row: PhoneVerification, apply: () => Promise<Customer>): Promise<Finished> {
  if (!row.usedAt) {
    const status = await confirmed(row);
    if (status !== 'VERIFIED') return { status };
    try {
      return { status, customer: await apply() };
    } catch (error) {
      if (!(error instanceof AlreadyUsed)) throw error;
    }
  }
  const customer = await justFinished(row.id);
  if (!customer) throw new AlreadyUsed();
  return { status: 'VERIFIED', customer };
}

export async function finishPhoneLogin(id: string, browserSecret: string | undefined): Promise<Finished> {
  const row = await find(id, 'LOGIN', browserSecret);
  return finish(row, () => prisma.$transaction(async (tx) => {
    await claim(tx, row.id);
    // Нэг шинэ дугаараар хоёр хөтчөөс зэрэг нэвтрэхэд хоёр бүртгэл үүсгэхгүй.
    await lockPhone(tx, row.phone, PHONE_OTP_LOGIN);
    const customer = await attachVerifiedPhone(tx, row.phone, null, new Date());
    await tx.phoneVerification.update({ where: { id: row.id }, data: { customerId: customer.id } });
    return customer;
  }));
}

export async function finishPhoneChange(id: string, browserSecret: string | undefined, customer: Customer): Promise<Finished> {
  const row = await find(id, 'CHANGE_PHONE', browserSecret);
  if (row.customerId !== customer.id) throw unknownAttempt();
  return finish(row, () => applyPhoneChange(customer, row.phone, (tx) => claim(tx, row.id)));
}

/**
 * Дугаар солиход бүх хуучин сесс хаагддаг. Хариу нь хүрээгүй хөтөч шинэ cookie-гүй үлддэг тул
 * эхлүүлсэн хөтчийн нууцаар нь таньж өгнө. Саяхан дуусаагүй бол null.
 */
export async function repeatPhoneChange(id: string, browserSecret: string | undefined): Promise<Customer | null> {
  const row = await find(id, 'CHANGE_PHONE', browserSecret).catch(() => null);
  return row ? justFinished(row.id) : null;
}

/** Бүх төхөөрөмжөөс гарсан хүний саяхны баталгааг давтуулахгүй. */
export async function forgetFinished(customerId: string): Promise<void> {
  await prisma.phoneVerification.updateMany({
    where: { customerId, usedAt: { gte: new Date(Date.now() - REPEAT_WITHIN_MS) } },
    data: { usedAt: new Date(0) },
  });
}

export async function purgePhoneVerifications(now = new Date()): Promise<{ deleted: number }> {
  const { count } = await prisma.phoneVerification.deleteMany({
    where: { createdAt: { lt: new Date(now.getTime() - PHONE_VERIFICATION_KEEP_MS) } },
  });
  return { deleted: count };
}
