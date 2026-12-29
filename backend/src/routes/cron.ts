import { Router, type Request, type Response } from 'express';
import { env, isProd } from '../env.js';
import { unauthorized } from '../lib/errors.js';
import { asyncHandler } from '../middleware/validate.js';
import { pollSmsDeliveries } from '../services/smsDeliveryJob.js';
import {
  accrueStorageFees,
  cancelUnpaidOrders,
  closeCancelledOrderInvoices,
  closeExpiredProducts,
  confirmPaidOrders,
  reportStaleOrders,
  runPurge,
} from '../cron/index.js';
import { runJobs, type Job, type JobsReport } from '../cron/jobs.js';
import { purgePhoneVerifications } from '../services/phoneVerification.js';
import { reconcileCombined } from '../integrations/qpay/combined.js';
import { releaseFinishedSettlementLocks } from '../services/itgelSettlementPay.js';

export const cronRouter = Router();

function assertCron(req: { headers: { authorization?: string } }) {
  const expected = env.CRON_SECRET;
  if (!expected) {
    if (isProd) throw unauthorized('CRON_SECRET тохиргоо дутуу.');
    return;
  }
  const header = req.headers.authorization ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (token !== expected) throw unauthorized('Cron эрхгүй.');
}

/** GET/POST /api/cron/sms-delivery — Vercel Cron. Хүргэлт шалгана, SMS дахин илгээхгүй. */
cronRouter.get(
  '/sms-delivery',
  asyncHandler(async (req, res) => {
    assertCron(req);
    const result = await pollSmsDeliveries();
    res.json({ data: result });
  }),
);

cronRouter.post(
  '/sms-delivery',
  asyncHandler(async (req, res) => {
    assertCron(req);
    const result = await pollSmsDeliveries();
    res.json({ data: result });
  }),
);

/** Бүх ажлыг гүйцэтгэсний дараа хариулна: аль нэг нь унасан бол 500 — Vercel-ийн логт улаан харагдана. */
async function respond(req: Request, res: Response, jobs: Job[], extra?: (report: JobsReport) => object) {
  assertCron(req);
  const report = await runJobs(jobs);
  res.status(report.ok ? 200 : 500).json({ data: { ...report, ...extra?.(report) } });
}

const resultOf = (report: JobsReport, name: string) => report.jobs.find((job) => job.name === name)?.result ?? null;

/**
 * GET/POST /api/cron/unpaid-cancel — цаг тутам (`vercel.json`-д өдөрт нэг удаагийн 24 бүртгэл).
 * Хугацаа дууссан тойрог хаах → төлөөгүй захиалга цуцлах → төлсөн ч баталгаажаагүйг гүйцээх → нээлттэй үлдсэн QR хаах →
 * дууссан төлбөрт түгжээтэй үлдсэн Итгэлийн тооцоог чөлөөлөх.
 * Мөнгө, үлдэгдэлтэй тул зочны хүсэлтийн араас биш, зөвхөн эндээс ажиллана.
 */
const unpaidCancel = asyncHandler((req, res) => respond(req, res, [
  { name: 'close-rounds', run: () => closeExpiredProducts() },
  { name: 'unpaid-cancel', run: () => cancelUnpaidOrders() },
  { name: 'confirm-paid', run: () => confirmPaidOrders() },
  { name: 'close-invoices', run: () => closeCancelledOrderInvoices() },
  { name: 'combined-qr', run: () => reconcileCombined() },
  { name: 'release-settlements', run: () => releaseFinishedSettlementLocks() },
], (report) => ({
  cancelled: resultOf(report, 'unpaid-cancel'),
  confirmed: resultOf(report, 'confirm-paid'),
  invoicesClosed: resultOf(report, 'close-invoices'),
})));

/**
 * GET/POST /api/cron/daily — өдөрт нэг удаа, шөнийн нөөц хуулбарын дараа.
 * Ажил бүр давтан дуудахад аюулгүй: хураамж хоногоор бодогдоно, тайлан өдөрт нэг бичигдэнэ.
 */
const daily = asyncHandler((req, res) => respond(req, res, [
  { name: 'storage-fees', run: async () => ({ updated: await accrueStorageFees() }) },
  { name: 'stale-orders', run: async () => ({ count: (await reportStaleOrders()).length }) },
  { name: 'purge-deleted-orders', run: () => runPurge() },
  { name: 'purge-phone-verifications', run: () => purgePhoneVerifications() },
]));

cronRouter.get('/unpaid-cancel', unpaidCancel);
cronRouter.post('/unpaid-cancel', unpaidCancel);
cronRouter.get('/daily', daily);
cronRouter.post('/daily', daily);
