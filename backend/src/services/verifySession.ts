import { env } from '../env.js';
import { fetchErrorMessage, fetchJson } from '../lib/smsHttp.js';
import { VERIFY_BASE_URL } from './verifyMn.js';

/** verify.mn Session — хэрэглэгч заасан бичвэрийг 144773 руу өөрөө илгээж дугаараа батална. */
const TIMEOUT_MS = 3_000;

export type VerifySession = { sessionId: string; shortcode: string; text: string; smsUri: string; expiresAt: Date };
export type CreateResult =
  | { ok: true; session: VerifySession }
  /** conflict: ижил бичвэртэй нээлттэй session. noReply: үүссэн эсэх тодорхойгүй. Хоёуланд ШИНЭ бичвэр хэрэгтэй. */
  | { ok: false; reason: 'conflict' | 'noReply' | 'refused'; code: string };

async function call(path: string, init: RequestInit & { keyed: boolean }) {
  const { keyed, ...rest } = init;
  return fetchJson(`${env.VERIFY_API_URL ?? VERIFY_BASE_URL}${path}`, {
    ...rest,
    headers: {
      ...(rest.body ? { 'content-type': 'application/json' } : {}),
      ...(keyed ? { authorization: `Bearer ${env.VERIFY_API_KEY}` } : {}),
    },
  }, TIMEOUT_MS);
}

export async function createVerifySession(phone: string, text: string): Promise<CreateResult> {
  if (!env.VERIFY_API_KEY) return { ok: false, reason: 'refused', code: 'NOT_CONFIGURED' };
  let status: number;
  let body: Record<string, unknown>;
  try {
    const reply = await call('/sessions', { method: 'POST', keyed: true, body: JSON.stringify({ phone, text }) });
    status = reply.res.status;
    body = reply.body;
  } catch (error) {
    return { ok: false, reason: 'noReply', code: fetchErrorMessage(error).includes('timeout') ? 'TIMEOUT' : 'NO_RESPONSE' };
  }
  if (status === 201 || status === 200) {
    const expiresAt = new Date(String(body.expiresAt));
    const { sessionId, shortcode, smsUri } = body;
    if (typeof sessionId === 'string' && typeof shortcode === 'string' && typeof smsUri === 'string' && !Number.isNaN(expiresAt.getTime())) {
      return { ok: true, session: { sessionId, shortcode, smsUri, text, expiresAt } };
    }
    return { ok: false, reason: 'refused', code: 'BAD_RESPONSE' };
  }
  // 409 нь хоёр шалтгаантай: зөвхөн Conflict дээр шинэ бичвэр тусална.
  if (status === 409 && body.code === 'Conflict') return { ok: false, reason: 'conflict', code: 'Conflict' };
  if (status >= 500) return { ok: false, reason: 'noReply', code: `HTTP_${status}` };
  const named = typeof body.code === 'string' && /^[A-Z_]+$/.test(body.code) ? body.code : `HTTP_${status}`;
  return { ok: false, reason: 'refused', code: status === 429 ? 'RATE_LIMITED' : named };
}

/** null — үйлчилгээ хариу өгсөнгүй. */
export async function readVerifySession(sessionId: string): Promise<'PENDING' | 'VERIFIED' | 'EXPIRED' | null> {
  try {
    const { res, body } = await call(`/sessions/${encodeURIComponent(sessionId)}`, { keyed: false });
    if (res.status === 404) return 'EXPIRED';
    const status = body.sessionStatus;
    return res.ok && (status === 'PENDING' || status === 'VERIFIED' || status === 'EXPIRED') ? status : null;
  } catch {
    return null;
  }
}

/** Мессеж үнэхээр ямар дугаараас ирснийг манай түлхүүрээр асууна. Баталгаажснаас хойш 10 минут л өгдөг. */
export async function readVerifiedPhone(sessionId: string): Promise<{ phone: string } | 'PENDING' | 'EXPIRED' | null> {
  try {
    const { res, body } = await call(`/sessions/${encodeURIComponent(sessionId)}/phone`, { keyed: true });
    if (res.status === 409) return 'PENDING';
    if (res.status === 404) return 'EXPIRED';
    return res.ok && typeof body.phone === 'string' ? { phone: body.phone } : null;
  } catch {
    return null;
  }
}
