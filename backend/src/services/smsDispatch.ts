import type { Prisma, SmsDispatch } from '@prisma/client';
import { lockedTransaction } from '../lib/retryDeadlock.js';
import { sqlTime } from '../lib/sqlTime.js';
import { prisma } from '../prisma.js';
import {
  OPEN_SMS_STATUSES,
  smsPhoneOf,
  smsProviderOf,
  type SmsChannel,
  type SmsLifecycleStatus,
  type SmsMessage,
  type SmsProvider,
  type SmsSendResult,
  type SmsTemplate,
} from './sms.js';

export type SmsPurpose =
  | 'otp_login'
  | 'otp_change'
  | 'arrival'
  | 'leasing_custom'
  | 'leasing_schedule'
  | 'leasing_pay';

export type SmsRelatedType = 'phone_otp' | 'order' | 'customer' | 'batch' | 'custom';

const OPEN: SmsLifecycleStatus[] = OPEN_SMS_STATUSES;
const SKIP_WITHOUT_RESEND: SmsLifecycleStatus[] = ['queued', 'pending', 'sent', 'unknown'];
/** Дахин шалгах шаардлагагүй төлөв. */
const FINAL: SmsLifecycleStatus[] = ['delivered', 'sent'];

/** Өөр процесс яг одоо илгээж байж болох хугацаа. */
export const IN_FLIGHT_MS = 2 * 60_000;
/** Үүнээс хуучин хариугүй мессежийг дахин асуухгүй: verify.mn түлхүүрийг хэдий хүртэл санахаа заагаагүй. */
const REPLAY_WINDOW_MS = 24 * 60 * 60_000;

/**
 * verify.mn-д ижил түлхүүрээр үргэлжлүүлж болох мессеж: хязгаарт хүрч илгээгдээгүй, эсвэл хариу нь ирээгүй.
 * Аль хэдийн явсан байсан ч давхар SMS үүсэхгүй.
 */
export function canContinueSms(
  row: Pick<SmsDispatch, 'provider' | 'status' | 'providerMessageId' | 'createdAt' | 'updatedAt'>,
  now = Date.now(),
): boolean {
  if (row.provider !== 'verify') return false;
  if (row.status === 'unsent') return true;
  if (row.providerMessageId || now - row.createdAt.getTime() > REPLAY_WINDOW_MS) return false;
  return row.status === 'unknown' || (row.status === 'pending' && now - row.updatedAt.getTime() > IN_FLIGHT_MS);
}

export type DispatchSmsInput = {
  channel: SmsChannel;
  purpose: SmsPurpose;
  phone: string;
  text: string;
  /** verify.mn-ийн загвар. Бусад үйлчилгээ `text`-ийг явуулна. */
  template?: SmsTemplate;
  relatedType?: SmsRelatedType;
  relatedId?: string;
  /** Шинэ оролдлого. Хуучин pending-ийг дахин илгээхгүй. */
  resend?: boolean;
  provider?: SmsProvider;
  /** Preview token биш — нэг баталгаажуулалтын давхар илгээлтийг хориглоно. */
  confirmKey?: string;
};

export type DispatchSmsResult = {
  dispatch: SmsDispatch;
  send: SmsSendResult;
  skipped?: boolean;
  /** Энэ удаагийнх биш, өмнөх мессеж саад болсон: `send` нь тэр өмнөхийнх, шинэ SMS яваагүй. */
  blockedByEarlier?: boolean;
};

/** Шинэ сануулга яваагүйг ажилтанд хэлэх шалтгаан. */
export const EARLIER_SMS_OPEN = 'Өмнөх SMS хүргэгдсэн эсэх тодорхойгүй тул дахин илгээсэнгүй. Залгаж сануулна уу.';

export async function findLatestDispatch(relatedType: string, relatedId: string, purpose: SmsPurpose) {
  return prisma.smsDispatch.findFirst({
    where: { relatedType, relatedId, purpose },
    orderBy: { createdAt: 'desc' },
  });
}

export async function hasOpenDispatch(relatedType: string, relatedId: string, purpose: SmsPurpose) {
  const row = await findLatestDispatch(relatedType, relatedId, purpose);
  if (!row) return false;
  return OPEN.includes(row.status as SmsLifecycleStatus);
}

const skipped = (dispatch: SmsDispatch): DispatchSmsResult => ({
  dispatch,
  send: {
    accepted: Boolean(dispatch.acceptedAt || dispatch.providerMessageId),
    status: dispatch.status as SmsLifecycleStatus,
    id: dispatch.providerMessageId ?? undefined,
    error: dispatch.error ?? undefined,
  },
  skipped: true,
});

/** Илгээлтийг DB-д эхлээд бүртгээд дараа нь провайдер руу явуулна. Хүргэлт хүлээхгүй. */
export async function dispatchSms(input: DispatchSmsInput): Promise<DispatchSmsResult> {
  const phone = smsPhoneOf(input.phone);
  const provider = input.provider ?? smsProviderOf(input.channel, input.purpose);
  if (!phone) {
    const send: SmsSendResult = {
      accepted: false,
      status: 'failed',
      error: 'Утасны дугаар буруу.',
    };
    const dispatch = await prisma.smsDispatch.create({
      data: {
        channel: input.channel,
        purpose: input.purpose,
        provider: provider.name,
        phone: input.phone,
        status: 'failed',
        error: send.error,
        relatedType: input.relatedType,
        relatedId: input.relatedId,
        idempotencyKey: unusedKey(input, 'invalid-phone'),
        attempt: 1,
      },
    });
    return { dispatch, send };
  }

  const unfinished = await claimUnfinished(input, provider, phone);
  if (unfinished) return unfinished.mine ? sendClaimed(unfinished.row, input, provider) : skipped(unfinished.row);

  const confirmKey = input.confirmKey?.trim() || null;
  const confirmIdempotencyKey = confirmKey && `confirm:${input.purpose}:${confirmKey}:${input.relatedId ?? phone}`;
  if (input.relatedType && input.relatedId && !input.resend) {
    const existing = await prisma.smsDispatch.findFirst({
      where: {
        relatedType: input.relatedType,
        relatedId: input.relatedId,
        purpose: input.purpose,
        status: { in: SKIP_WITHOUT_RESEND },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (existing) {
      return { ...skipped(existing), blockedByEarlier: existing.idempotencyKey !== confirmIdempotencyKey };
    }
  }

  if (confirmIdempotencyKey) {
    const existingConfirm = await prisma.smsDispatch.findUnique({
      where: { idempotencyKey: confirmIdempotencyKey },
    });
    if (existingConfirm) {
      if (existingConfirm.status !== 'failed') {
        return skipped(existingConfirm);
      }
      const claimed = await prisma.$queryRaw<SmsDispatch[]>`
        UPDATE "SmsDispatch"
        SET status = 'pending',
            attempt = attempt + 1,
            "updatedAt" = ${sqlTime(new Date())}
        WHERE id = ${existingConfirm.id}
          AND status = 'failed'
        RETURNING *
      `;
      const row = claimed[0];
      if (!row) {
        const current = await prisma.smsDispatch.findUnique({ where: { id: existingConfirm.id } });
        const latest = current ?? existingConfirm;
        return skipped(latest);
      }
      return sendClaimed(row, input, provider);
    }
  }

  const attempt = await nextAttempt(input);
  const idempotencyKey = confirmIdempotencyKey || dispatchKey(input, attempt);

  let row: SmsDispatch;
  try {
    row = await prisma.smsDispatch.create({
      data: {
        channel: input.channel,
        purpose: input.purpose,
        provider: provider.name,
        phone,
        status: 'pending',
        relatedType: input.relatedType,
        relatedId: input.relatedId,
        idempotencyKey,
        attempt,
      },
    });
  } catch (error) {
    if (isUniqueConflict(error) && input.relatedType && input.relatedId) {
      const existing = await prisma.smsDispatch.findUnique({ where: { idempotencyKey } });
      if (existing) {
        return skipped(existing);
      }
    }
    throw error;
  }

  return finish(row, provider, await provider.send(messageOf(row, input)));
}

/** Түлхүүр нь оролдлого бүрд тогтмол: ижил оролдлогыг давтахад ижил, амжилтгүйн дараах шинэ оролдлогод өөр. */
type SmsBody = Pick<DispatchSmsInput, 'text' | 'template'>;
function messageOf(row: SmsDispatch, input: SmsBody): SmsMessage {
  return {
    phone: row.phone,
    text: input.text,
    template: input.template,
    idempotencyKey: `${row.id}-${row.attempt}`,
  };
}

/** Үйлчилгээ хүлээн авсантай нэг transaction-д хадгалах зүйл. */
type OnAccepted = (tx: Prisma.TransactionClient) => Promise<void>;

/** Аль хэдийн байсан мөрийг эзэмшсэн илгээлт. Тасарвал pending-д гацаахгүй. */
export async function sendClaimed(row: SmsDispatch, input: SmsBody, provider: SmsProvider, onAccepted?: OnAccepted): Promise<DispatchSmsResult> {
  let send: SmsSendResult;
  try {
    send = await provider.send(messageOf(row, input));
  } catch (error) {
    await prisma.smsDispatch.update({
      where: { id: row.id },
      data: { status: 'failed', error: error instanceof Error ? error.message : 'send failed' },
    });
    throw error;
  }
  if (!send.accepted || !onAccepted) return finish(row, provider, send);
  return lockedTransaction(async (tx) => {
    await onAccepted(tx);
    return finish(row, provider, send, tx);
  });
}

async function finish(row: SmsDispatch, provider: SmsProvider, send: SmsSendResult, db: Prisma.TransactionClient = prisma): Promise<DispatchSmsResult> {
  const dispatch = await db.smsDispatch.update({
    where: { id: row.id },
    data: {
      status: send.status,
      providerMessageId: send.id ?? row.providerMessageId,
      error: send.error ?? null,
      errorCode: send.code ?? null,
      acceptedAt: send.accepted ? new Date() : row.acceptedAt,
      deliveredAt: send.status === 'delivered' ? new Date() : row.deliveredAt,
      nextCheckAt:
        send.accepted && provider.tracksDelivery && send.id && !FINAL.includes(send.status) ? new Date() : null,
    },
  });
  return { dispatch, send };
}

async function claimUnfinished(
  input: DispatchSmsInput,
  provider: SmsProvider,
  phone: string,
): Promise<{ row: SmsDispatch; mine: boolean } | null> {
  if (!provider.replaySafe || !input.relatedType || !input.relatedId) return null;
  const last = await findLatestDispatch(input.relatedType, input.relatedId, input.purpose);
  // Дугаар солигдсон бол бие өөр болно: шинэ оролдлого.
  if (!last || last.phone !== phone || !canContinueSms(last)) return null;
  const claimed = await prisma.smsDispatch.updateMany({
    where: { id: last.id, status: last.status, updatedAt: last.updatedAt },
    data: { status: 'pending' },
  });
  return { row: last, mine: claimed.count === 1 };
}

async function nextAttempt(input: DispatchSmsInput): Promise<number> {
  if (!input.relatedType || !input.relatedId) return 1;
  const last = await prisma.smsDispatch.findFirst({
    where: {
      relatedType: input.relatedType,
      relatedId: input.relatedId,
      purpose: input.purpose,
    },
    orderBy: { attempt: 'desc' },
    select: { attempt: true },
  });
  return (last?.attempt ?? 0) + 1;
}

function dispatchKey(input: DispatchSmsInput, attempt: number): string {
  if (input.relatedType && input.relatedId) {
    return `${input.purpose}:${input.relatedType}:${input.relatedId}:a${attempt}`;
  }
  return unusedKey(input, String(attempt));
}

function unusedKey(input: DispatchSmsInput, extra: string): string {
  return `${input.purpose}:${input.channel}:${Date.now()}:${extra}:${Math.random().toString(36).slice(2, 10)}`;
}

function isUniqueConflict(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && 'code' in error && error.code === 'P2002');
}
