import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({
  path: path.join(path.dirname(fileURLToPath(import.meta.url)), '../.env'),
});

/** Хоосон string → undefined (Vercel дээр optional env хоосон байж болно). */
const emptyToUndef = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);

/** Түлхүүр зөвхөн баримтын хаяг руу явна: буруу тавигдсан хаяг нэвтрэлтийг зогсоох, түлхүүрийг алдах ёсгүй. */
function localVerifyUrl(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const url = new URL(value);
  if (['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return value.replace(/\/+$/, '');
  if (url.href !== 'https://api.verify.mn/') {
    console.warn(`[env] VERIFY_API_URL (${url.host}${url.pathname}) зөвхөн локал тестэд хэрэглэгдэнэ. Үл тоож, https://api.verify.mn-ээр явна.`);
  }
  return undefined;
}

const schema = z.object({
  PORT: z.coerce.number().int().positive().default(4000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  CORS_ORIGIN: z.string().default('*'),

  DATABASE_URL: z.string().min(1),

  JWT_SECRET: z.string().min(8),
  JWT_CUSTOMER_TTL: z.string().default('30d'),
  /** `ADMIN_MAX_AGE_SEC` (sessionCookies.ts), вэбийн `sessionMarker.ts`-тэй ижил: staffWeek.isolated.test.ts тулгана. */
  JWT_ADMIN_TTL: z.string().default('7d'),

  SMS_PROVIDER: z
    .enum(['console', 'http', 'callpro'])
    .default(process.env.NODE_ENV === 'production' ? 'callpro' : 'console'),
  SMS_API_URL: z.preprocess(emptyToUndef, z.string().optional()),
  SMS_API_KEY: z.preprocess(emptyToUndef, z.string().optional()),
  /** CallPro special number (from), ж: 72xxxxxx. Зөвхөн лизинг админ. */
  SMS_FROM: z.preprocess(emptyToUndef, z.string().optional()),
  SMS_SENDER: z.string().default('itgel'),

  /**
   * Дэлгүүрийн OTP + шоп админы SMS (бараа ирсэн).
   * Лизингийн SMS_API_KEY / SMS_FROM-г бүү дахин ашигла — тусдаа CallPro API.
   */
  SHOP_SMS_PROVIDER: z.preprocess(
    emptyToUndef,
    z.enum(['console', 'http', 'callpro']).optional(),
  ),
  SHOP_SMS_API_URL: z.preprocess(emptyToUndef, z.string().optional()),
  SHOP_SMS_API_KEY: z.preprocess(emptyToUndef, z.string().optional()),
  SHOP_SMS_FROM: z.preprocess(emptyToUndef, z.string().optional()),

  /** Нэвтрэх код, «бараа ирлээ»-г тусад нь өөр үйлчилгээгээр явуулна. Өгөөгүй бол SHOP_SMS_PROVIDER. */
  SHOP_OTP_SMS_PROVIDER: z.preprocess(emptyToUndef, z.enum(['callpro', 'verify', 'console']).optional()),
  SHOP_ARRIVAL_SMS_PROVIDER: z.preprocess(emptyToUndef, z.enum(['callpro', 'verify', 'console']).optional()),
  VERIFY_API_KEY: z.preprocess(emptyToUndef, z.string().optional()),
  /** Хэрэглэгчийн нэвтрэлт: код илгээх, эсвэл хэрэглэгч өөрөө мессеж явуулах (verify.mn Session). */
  PHONE_AUTH_MODE: z.preprocess(emptyToUndef, z.enum(['code', 'verify']).default('code')),
  /** verify үед кодоор нэвтрэх нөөц зам. Өдрийн бага хязгаартай. */
  PHONE_CODE_FALLBACK: z.preprocess(emptyToUndef, z.enum(['off', 'on']).default('off')),
  /** Зөвхөн локал тестийн сервер өөр хаяг өгнө. */
  VERIFY_API_URL: z.preprocess(emptyToUndef, z.string().url().optional()).transform(localVerifyUrl),

  /** Gmail SMTP — холбоо барих и-мэйл баталгаажуулах, захиалгын мэдэгдэл. */
  SMTP_HOST: z.preprocess(emptyToUndef, z.string().optional()),
  SMTP_PORT: z.coerce.number().int().positive().default(465),
  SMTP_USER: z.preprocess(emptyToUndef, z.string().optional()),
  SMTP_PASS: z.preprocess(emptyToUndef, z.string().optional()),
  SMTP_FROM: z.preprocess(emptyToUndef, z.string().optional()),

  // --- Supabase ---
  SUPABASE_URL: z.preprocess(emptyToUndef, z.string().url().optional()),
  SUPABASE_PUBLISHABLE_KEY: z.preprocess(emptyToUndef, z.string().optional()),
  SUPABASE_SECRET_KEY: z.preprocess(emptyToUndef, z.string().optional()),
  SUPABASE_STORAGE_BUCKET: z.string().default('product-images'),

  /** auto — тохируулсан нь ажиллана (R2 → supabase → mock). Тодорхой заавал болно. */
  STORAGE_PROVIDER: z.enum(['auto', 'r2', 'supabase', 'mock']).default('auto'),

  R2_ENDPOINT: z.preprocess(emptyToUndef, z.string().optional()),
  R2_REGION: z.string().default('us-east-1'),
  R2_BUCKET: z.preprocess(emptyToUndef, z.string().optional()),
  R2_ACCESS_KEY_ID: z.preprocess(emptyToUndef, z.string().optional()),
  R2_SECRET_ACCESS_KEY: z.preprocess(emptyToUndef, z.string().optional()),
  R2_PUBLIC_BASE_URL: z.preprocess(emptyToUndef, z.string().optional()),
  R2_FORCE_PATH_STYLE: z
    .string()
    .default('true')
    .transform((v) => v === 'true'),

  CRON_ENABLED: z
    .string()
    .default('true')
    .transform((v) => v === 'true'),
  /**
   * Устгаад 10 хоносон, мөнгөний ул мөргүй захиалгын цэвэрлэгээ. `preview` юу ч устгахгүй, зөвхөн тоолно.
   * Production-д `delete` болгохын өмнө audit-ын PURGE_PREVIEW-г үзнэ.
   */
  PURGE_DELETED_ORDERS: z.preprocess(emptyToUndef, z.enum(['preview', 'delete']).default('preview')),
  /** Vercel cron (`/api/cron/*`) — Authorization: Bearer. Production-д заавал. */
  CRON_SECRET: z.preprocess(emptyToUndef, z.string().min(8).optional()),

  ADMIN_EMAIL: z.string().email().default('admin@itgel.mn'),
  ADMIN_PASSWORD: z.string().default('admin123'),

  /**
   * QPay (merchant.qpay.mn v2).
   * QPAY_ENABLED=true + username/password/invoice_code бөглөгдсөн үед идэвхжинэ.
   * Одоогоор код байхгүй бол хоосон үлдээнэ — UI дээр «Удахгүй» харагдана.
   */
  QPAY_ENABLED: z
    .string()
    .default('false')
    .transform((v) => v === 'true' || v === '1'),
  QPAY_BASE_URL: z.preprocess(
    emptyToUndef,
    z.string().url().default('https://merchant.qpay.mn/v2'),
  ),
  QPAY_USERNAME: z.preprocess(emptyToUndef, z.string().optional()),
  QPAY_PASSWORD: z.preprocess(emptyToUndef, z.string().optional()),
  /** QPay-ээс олгосон invoice_code (жишээ: ITGEL_INVOICE). */
  QPAY_INVOICE_CODE: z.preprocess(emptyToUndef, z.string().optional()),
  /**
   * Callback URL — QPay төлбөр орсон үед дуудна.
   * Жишээ: https://api.itgelshop.mn/api/orders/qpay/callback
   */
  QPAY_CALLBACK_URL: z.preprocess(emptyToUndef, z.string().url().optional()),

  /**
   * Лизингийн QPay — дэлгүүрийн QPay-аас ТУСДАА merchant account.
   * LEASING_QPAY_ENABLED=true + client_id/secret/invoice_code бөглөгдсөн үед идэвхжинэ.
   */
  LEASING_QPAY_ENABLED: z
    .string()
    .default('false')
    .transform((v) => v === 'true' || v === '1'),
  LEASING_QPAY_BASE_URL: z.preprocess(emptyToUndef, z.string().url().optional()),
  LEASING_QPAY_CLIENT_ID: z.preprocess(emptyToUndef, z.string().optional()),
  LEASING_QPAY_CLIENT_SECRET: z.preprocess(emptyToUndef, z.string().optional()),
  LEASING_QPAY_INVOICE_CODE: z.preprocess(emptyToUndef, z.string().optional()),
  /**
   * Жишээ: https://api.itgelshop.mn/api/orders/leasing-qpay/callback
   */
  LEASING_QPAY_CALLBACK_URL: z.preprocess(emptyToUndef, z.string().url().optional()),
});

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
  throw new Error(`Тохиргооны алдаа (.env):\n${issues}`);
}

export const env = parsed.data;
export const isProd = env.NODE_ENV === 'production';
