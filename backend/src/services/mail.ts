import { moneyText } from '../lib/money.js';
import { assertOutsideRetry } from '../lib/retryDeadlock.js';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import nodemailer from 'nodemailer';
import { env, isProd } from '../env.js';
import {
  EMAIL_LOGO_CID,
  EMAIL_LOGO_FALLBACK_URL,
  escapeHtml,
  officialEmailHtml,
  otpCodeHtml,
  SHOP_URL,
} from './mailLayout.js';

const smtpReady = Boolean(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS);

const transporter = smtpReady
  ? nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465,
      auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
      // Анхдагч нь 2–10 минут. Хүсэлт и-мэйлийг хүлээдэг тул богиносгов.
      dnsTimeout: 5_000,
      connectionTimeout: 5_000,
      greetingTimeout: 5_000,
      socketTimeout: 8_000,
    })
  : null;

function fromHeader(): string {
  const raw = env.SMTP_FROM ?? env.SMTP_USER ?? 'noreply@itgelshop.mn';
  const address = raw.match(/<([^>]+)>/)?.[1]?.trim() ?? raw.trim();
  return `"Итгэл" <${address}>`;
}

function logoBuffer(): Buffer | null {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.join(process.cwd(), 'assets/email-logo.png'),
    path.join(here, '../../assets/email-logo.png'),
    path.join(here, '../../../assets/email-logo.png'),
  ];
  for (const file of candidates) {
    if (existsSync(file)) return readFileSync(file);
  }
  return null;
}

const attachedLogo = logoBuffer();
const logoSrc = attachedLogo ? `cid:${EMAIL_LOGO_CID}` : EMAIL_LOGO_FALLBACK_URL;

export interface MailContent {
  subject: string;
  text: string;
  html: string;
}

export interface SendMailResult {
  ok: boolean;
  /** Хэрэглэгчид шууд харуулж болох шалтгаан. */
  error?: string;
  /** Логт бичих код: «EAUTH 535». */
  code?: string;
}

const MAIL_DOWN = 'И-мэйл илгээх үйлчилгээ түр ажиллахгүй байна. Дараа дахин оролдоно уу.';
const MAIL_REFUSED = 'Энэ и-мэйл хаяг руу илгээж чадсангүй. Хаягаа шалгаад дахин оролдоно уу.';

/**
 * Илгээлтийн алдаа. SMTP серверийн бичвэрт хаяг, холбоос, заримдаа нэвтрэх нэр байдаг тул хэрэглэгчид ч, логт ч гаргахгүй.
 */
export function mailFailure(e: unknown): { error: string; code: string } {
  const { code, responseCode, command } = (e ?? {}) as { code?: unknown; responseCode?: unknown; command?: unknown };
  const name = typeof code === 'string' && /^[A-Z][A-Z0-9_]{1,30}$/.test(code) ? code : 'UNKNOWN';
  const status = typeof responseCode === 'number' && Number.isInteger(responseCode) ? ` ${responseCode}` : '';
  const refused = name === 'EENVELOPE' && command === 'RCPT TO' && status.startsWith(' 5');
  return { error: refused ? MAIL_REFUSED : MAIL_DOWN, code: name + status };
}

/**
 * И-мэйл илгээнэ. SMTP тохируулаагүй бол development-д зөвхөн console.
 * production-д алдаа буцаана.
 */
export async function sendMail(opts: {
  to: string;
  subject: string;
  text: string;
  html?: string;
}): Promise<SendMailResult> {
  if (!transporter) {
    if (isProd) return { ok: false, error: MAIL_DOWN, code: 'NOT_CONFIGURED' };
    console.info(`[mail] SMTP тохируулаагүй: ${opts.subject}`);
    return { ok: true };
  }

  assertOutsideRetry('И-мэйл');
  try {
    await transporter.sendMail({
      from: fromHeader(),
      to: opts.to,
      subject: opts.subject,
      text: opts.text,
      html:
        opts.html ??
        officialEmailHtml({
          preheader: opts.subject,
          heading: opts.subject,
          bodyHtml: `<p style="margin:0;white-space:pre-wrap">${escapeHtml(opts.text)}</p>`,
          logoSrc,
        }),
      attachments: attachedLogo
        ? [
            {
              filename: 'itgel-logo.png',
              content: attachedLogo,
              cid: EMAIL_LOGO_CID,
              contentDisposition: 'inline',
              contentType: 'image/png',
            },
          ]
        : undefined,
    });
    return { ok: true };
  } catch (e) {
    const failure = mailFailure(e);
    console.error(`[mail] илгээгдсэнгүй: ${failure.code}`);
    return { ok: false, ...failure };
  }
}

function letter(
  heading: string,
  paragraphs: string[],
  extra?: { html?: string; text?: string; insertHtmlAfter?: number },
): MailContent {
  const pHtml = paragraphs.map(
    (p) => `<p style="margin:0 0 14px">${escapeHtml(p)}</p>`,
  );
  const insertAt = extra?.insertHtmlAfter ?? pHtml.length;
  if (extra?.html) pHtml.splice(insertAt, 0, extra.html);
  const textParts = extra?.text
    ? [
        ...paragraphs.slice(0, extra.insertHtmlAfter ?? paragraphs.length),
        extra.text,
        ...paragraphs.slice(extra.insertHtmlAfter ?? paragraphs.length),
      ]
    : paragraphs;
  const text = `${textParts.join('\n\n')}\n\nХүндэтгэсэн,\nИтгэл\n${SHOP_URL}`;
  return {
    subject: `Итгэл — ${heading}`,
    text,
    html: officialEmailHtml({
      preheader: `${heading}. ${paragraphs[0] ?? ''}`,
      heading,
      bodyHtml: pHtml.join('\n'),
      logoSrc,
    }),
  };
}

export const mailTemplates = {
  verify: (code: string) =>
    letter(
      'И-мэйл хаяг баталгаажуулах',
      [
        'Хүндэт харилцагч танаа,',
        'Таны и-мэйл хаягийг баталгаажуулах нэг удаагийн кодыг доор илгээлээ. Энэ кодыг өөр хүнтэй хуваалцахгүй байхыг хүсье.',
        'Хэрэв та энэ хүсэлтийг илгээгээгүй бол захидлыг үл хэрэгсэнэ үү.',
      ],
      {
        html: otpCodeHtml(code),
        text: `Нэг удаагийн код: ${code}\nКод 10 минутын дотор хүчинтэй.`,
        insertHtmlAfter: 2,
      },
    ),
  /** Захиалсан боллоо: төлбөр бүтэн орсон, эсвэл ADMIN дутуу төлбөртэй оруулсан (`due`). */
  orderPlaced: (goods: string, name?: string | null, due = 0) => {
    const greet = name?.trim() ? `Хүндэт ${name.trim()},` : 'Хүндэт харилцагч танаа,';
    return letter(due > 0 ? `Захиалга бүртгэгдлээ: ${goods}` : `Төлбөр орлоо: ${goods}`, [
      greet,
      due > 0 ? `Таны «${goods}» захиалгыг бүртгэлээ. Төлөх үлдэгдэл ${moneyText(due)}. Бараагаа авахаас өмнө төлнө үү.` : `Таны «${goods}» захиалгын төлбөр орлоо. Баярлалаа.`,
      'Бараа ирэхэд танд мэдэгдэх болно. Барааныхаа явцыг itgelshop.mn сайтын «Миний захиалга» хэсгээс харна.',
    ]);
  },
};
