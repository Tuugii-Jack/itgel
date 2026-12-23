import { normalizePhone, PHONE_RE } from '../lib/code.js';
import { fetchErrorMessage, fetchJson } from '../lib/smsHttp.js';
import type { SmsDeliveryReport, SmsMessage, SmsProvider, SmsSendResult } from './sms.js';

/** verify.mn — https://verify.mn/docs. Мессеж зөвхөн бэлэн загвараар явна, чөлөөт бичвэр авдаггүй. */
export const VERIFY_BASE_URL = 'https://api.verify.mn';
/** Notify мессежийн үнэ, ₮. */
export const VERIFY_SMS_PRICE = 70;

/** Нэг мессежид бүх оролдлогод зарцуулах хугацаа: 8 дугаар 4-өөр зэрэг явахад вэбийн 15 секундэд багтана. */
const SEND_BUDGET_MS = 6_000;
const TRY_TIMEOUT_MS = 3_000;
const RETRY_PAUSES_MS = [0, 400, 1_200];

/** Дансны төвшний саад: засах хүртэл дараагийн мессеж бүр мөн унана. «Өнөөдрийн ажил»-д харагдана. */
const BLOCKED: Record<string, string> = {
  NOT_CONFIGURED: 'verify.mn-ийн түлхүүр (VERIFY_API_KEY) тохируулаагүй байна.',
  UNAUTHORIZED: 'verify.mn-ийн түлхүүр буруу эсвэл хүчингүй болсон.',
  INSUFFICIENT_BALANCE: 'verify.mn-ийн үлдэгдэл дууссан. Дансаа цэнэглэнэ үү.',
  SCOPE_NOT_ALLOWED: 'verify.mn-ийн төсөлд Notify үйлчилгээ унтраалттай байна. Төслийн хуудаснаас асаана уу.',
  RESTRICTED: 'verify.mn төслийг хязгаарласан байна. Шалтгааныг төслийн хуудаснаас харна уу.',
  IP_NOT_ALLOWED: 'verify.mn-ийн төсөл IP хаягаар хязгаарлагдсан, манай серверийн хаяг жагсаалтад алга.',
  SERVICE_DISABLED: 'verify.mn-ийн Notify үйлчилгээ одоогоор ажиллахгүй байна.',
  BRAND_PENDING: 'verify.mn-д брэнд хянагдаж байна. Батлагдах хүртэл зөвхөн өөрийн бүртгэлтэй утас руу явна.',
  BRAND_NOT_SET: 'verify.mn-ийн төсөлд SMS-ийн нэр тохируулаагүй байна.',
  ACCOUNT_FROZEN: 'verify.mn-ийн данс түр хаалттай байна.',
  HTTP_401: 'verify.mn түлхүүрийг хүлээж авсангүй.',
  HTTP_402: 'verify.mn-ийн төлбөр дутуу байна.',
  HTTP_403: 'verify.mn хүсэлтийг зөвшөөрсөнгүй.',
  HTTP_423: 'verify.mn-ийн данс түр хаалттай байна.',
};
export const VERIFY_BLOCKED_CODES = Object.keys(BLOCKED);
/** `Notify` — бидний илгээх SMS. `Verify` — хэрэглэгч өөрөө илгээж нэвтрэх session. */
export const verifyErrorText = (code: string, service: 'Notify' | 'Verify'): string =>
  (BLOCKED[code] ?? OTHER[code] ?? code).replace('Notify', service);
export const isVerifyBlocked = (code: string | null | undefined): boolean => Boolean(code && code in BLOCKED);

const OTHER: Record<string, string> = {
  VALIDATION_FAILED: 'verify.mn мессежийн дугаар эсвэл өгөгдлийг хүлээж авсангүй.',
  IDEMPOTENCY_CONFLICT: 'Энэ түлхүүрээр өөр мессеж аль хэдийн илгээсэн байна.',
  RATE_LIMITED: 'verify.mn-ийн хязгаарт хүрсэн. Илгээгээгүй үлдээлээ, дараа үргэлжлүүлнэ үү.',
  QUEUE_UNAVAILABLE: 'verify.mn мессежийг түр хүлээж авахгүй байна. Илгээгээгүй үлдээлээ.',
  TEMPLATE_REQUIRED: 'Загваргүй мессежийг verify.mn-ээр илгээхгүй.',
  EXPIRED: 'Хугацаа нь дууссан тул илгээгээгүй. Зарлага буцсан.',
};

function describe(status: number, body: Record<string, unknown>): { code: string; error: string } {
  const named = typeof body.code === 'string' ? body.code : '';
  const code = named in BLOCKED || named in OTHER ? named : `HTTP_${status}`;
  return { code, error: BLOCKED[code] ?? OTHER[code] ?? `verify.mn алдаа ${status}${named ? ` (${named})` : ''}.` };
}

const failed = (code: string, error = OTHER[code] ?? code): SmsSendResult => ({ accepted: false, status: 'failed', code, error });

function statusOf(value: unknown): SmsSendResult['status'] {
  if (value === 'QUEUED') return 'queued';
  // Оператор хүлээж авсан. Утсанд хүрснийг хэн ч мэдээлдэггүй тул «хүргэгдсэн» биш.
  if (value === 'SENT') return 'sent';
  if (value === 'FAILED') return 'failed';
  return 'unknown';
}

const failReason = (body: Record<string, unknown>): string =>
  body.reason === 'EXPIRED' ? OTHER.EXPIRED! : 'Үүрэн оператор мессежийг хүлээж аваагүй.';

export class VerifySmsProvider implements SmsProvider {
  readonly name = 'verify';
  readonly tracksDelivery = true;
  /** Ижил Idempotency-Key давхар SMS үүсгэхгүй тул хариу ирээгүй мессежийг дахин асууж болно. */
  readonly replaySafe = true;

  constructor(
    private readonly apiKey: string,
    private readonly baseUrl = VERIFY_BASE_URL,
  ) {}

  async send(message: SmsMessage): Promise<SmsSendResult> {
    const { template, idempotencyKey } = message;
    if (!template || !idempotencyKey) return failed('TEMPLATE_REQUIRED');
    const phone = normalizePhone(message.phone);
    if (!PHONE_RE.test(phone)) return failed('VALIDATION_FAILED', 'Утасны дугаар буруу.');

    // Давталт бүрд түлхүүр, бие яг ижил байх ёстой: өөр бол 422 буцна.
    const init: RequestInit = {
      method: 'POST',
      headers: {
        authorization: `Bearer ${this.apiKey}`,
        'content-type': 'application/json',
        'idempotency-key': idempotencyKey,
      },
      body: JSON.stringify({ phone, type: template.type, data: template.data }),
    };
    const deadline = Date.now() + SEND_BUDGET_MS;
    let result: SmsSendResult = { accepted: false, status: 'unknown' };
    let maybeAccepted = false;
    for (const pause of RETRY_PAUSES_MS) {
      const left = deadline - Date.now() - pause;
      if (left < 500) break;
      if (pause) await new Promise((resolve) => setTimeout(resolve, pause));
      const attempt = await this.post(init, Math.min(TRY_TIMEOUT_MS, left));
      result = attempt.result;
      if (!attempt.retry) return result;
      maybeAccepted ||= result.status === 'unknown';
    }
    // Өмнөх оролдлого хүлээн авагдсан байж болох тул «илгээгээгүй» гэж хэлж болохгүй.
    return maybeAccepted ? { ...result, status: 'unknown' } : result;
  }

  private async post(init: RequestInit, timeoutMs: number): Promise<{ result: SmsSendResult; retry: boolean }> {
    let status: number;
    let body: Record<string, unknown>;
    try {
      const reply = await fetchJson(`${this.baseUrl}/notify`, init, timeoutMs);
      status = reply.res.status;
      body = reply.body;
    } catch (error) {
      return { result: { accepted: false, status: 'unknown', code: 'NO_RESPONSE', error: fetchErrorMessage(error) }, retry: true };
    }

    if (status >= 200 && status < 300) {
      const id = typeof body.requestId === 'string' ? body.requestId : undefined;
      if (!id) return { result: { accepted: false, status: 'unknown', error: 'verify.mn requestId алга.' }, retry: false };
      const state = statusOf(body.status);
      if (state === 'failed') return { result: { accepted: false, status: 'failed', id, error: failReason(body) }, retry: false };
      return { result: { accepted: true, status: state, id }, retry: false };
    }
    // 429-ийн code хаана хаагдсанаас хамаарч өөр ирдэг тул HTTP төлөвөөр нь танина.
    if (status === 429) return { result: { ...failed('RATE_LIMITED'), status: 'unsent' }, retry: true };
    if (status === 503 && body.code === 'QUEUE_UNAVAILABLE') {
      return { result: { ...failed('QUEUE_UNAVAILABLE'), status: 'unsent' }, retry: true };
    }
    const { code, error } = describe(status, body);
    if (status >= 500 || (status === 409 && body.code === 'IDEMPOTENCY_IN_PROGRESS')) {
      return { result: { accepted: false, status: 'unknown', code, error }, retry: true };
    }
    return { result: failed(code, error), retry: false };
  }

  async delivery(messageId: string, timeoutMs = SEND_BUDGET_MS): Promise<SmsDeliveryReport> {
    try {
      const { res, body } = await fetchJson(
        `${this.baseUrl}/notify/${encodeURIComponent(messageId)}`,
        { headers: { authorization: `Bearer ${this.apiKey}` } },
        timeoutMs,
      );
      if (!res.ok) return { status: 'unknown', error: describe(res.status, body).error };
      const status = statusOf(body.status);
      return status === 'failed' ? { status, error: failReason(body) } : { status };
    } catch (error) {
      return { status: 'unknown', error: fetchErrorMessage(error) };
    }
  }
}
