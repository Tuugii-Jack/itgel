import { addUbMonths, startOfUbMonth, ubMonthKey } from '../lib/date.js';
import { sqlTime } from '../lib/sqlTime.js';
import { prisma } from '../prisma.js';
import { VERIFY_SMS_PRICE } from './verifyMn.js';

/**
 * verify.mn-ээр явсан SMS-ийн тоо, ойролцоо зардал. Дүрэм нь https://verify.mn/docs/send-status: хүлээн авахад 70₮ (НӨАТ-гүй)
 * хасагдана, FAILED болбол буцаан орно. Үлдэгдэл уншдаг API байхгүй тул үлдэгдлийн тоо хаана ч гаргахгүй.
 */
export type SmsTally = { sent: number; spent: number; failed: number; unknown: number };

type UsageRow = { month: string; login: boolean; outcome: keyof Omit<SmsTally, 'spent'>; count: number };

const tallyOf = (rows: UsageRow[]): SmsTally => {
  const sum = (outcome: UsageRow['outcome']) => rows.filter((row) => row.outcome === outcome).reduce((total, row) => total + row.count, 0);
  const sent = sum('sent');
  return { sent, spent: sent * VERIFY_SMS_PRICE, failed: sum('failed'), unknown: sum('unknown') };
};

/** Энэ сар, өнгөрсөн сар, UB цагаар. Мөнгө хүлээн авах үед хасагддаг тул `acceptedAt`-аар. */
export async function verifySmsUsage(now = new Date()) {
  const current = startOfUbMonth(now), previous = addUbMonths(current, -1);
  const months = [ubMonthKey(current), ubMonthKey(previous)] as const;
  const rows = await prisma.$queryRaw<UsageRow[]>`
    SELECT CASE WHEN at >= ${sqlTime(current)} THEN ${months[0]} ELSE ${months[1]} END AS month, login, outcome, count(*)::int AS count
    FROM (
      SELECT COALESCE("acceptedAt", "createdAt") AS at, purpose LIKE 'otp%' AS login,
        CASE
          WHEN status IN ('failed', 'unsent') THEN 'failed'
          WHEN status = 'unknown' OR (status = 'pending' AND "acceptedAt" IS NULL) THEN 'unknown'
          ELSE 'sent'
        END AS outcome
      FROM "SmsDispatch" WHERE provider = 'verify'
    ) s
    WHERE at >= ${sqlTime(previous)} AND at < ${sqlTime(addUbMonths(current, 1))}
    GROUP BY 1, 2, 3
  `;
  return {
    priceEach: VERIFY_SMS_PRICE,
    lowBalance: await isVerifyBalanceOut(),
    months: months.map((month) => {
      const own = rows.filter((row) => row.month === month);
      return { month, total: tallyOf(own), login: tallyOf(own.filter((row) => row.login)), arrival: tallyOf(own.filter((row) => !row.login)) };
    }),
  };
}

/**
 * Хамгийн сүүлийн SMS үлдэгдэл хүрэлцээгүйгээс унасан эсэх. Дараагийн хүлээн авсан SMS-ээр арилна. Өмнө явсан мессежийн
 * төлөв хожим шинэчлэгдсэн нь цэнэглэсэн гэсэн үг биш тул хүлээн авсан цагаар нь харьцуулна.
 */
export async function isVerifyBalanceOut(): Promise<boolean> {
  const [refused, accepted] = await Promise.all([
    prisma.smsDispatch.findFirst({ where: { provider: 'verify', errorCode: 'INSUFFICIENT_BALANCE' }, orderBy: { updatedAt: 'desc' }, select: { updatedAt: true } }),
    prisma.smsDispatch.findFirst({ where: { provider: 'verify', acceptedAt: { not: null } }, orderBy: { acceptedAt: 'desc' }, select: { acceptedAt: true } }),
  ]);
  return Boolean(refused && (!accepted || refused.updatedAt > accepted.acceptedAt!));
}
