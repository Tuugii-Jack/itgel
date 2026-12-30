import cron, { type ScheduledTask } from 'node-cron';
import { env } from '../env.js';
import { prisma } from '../prisma.js';
import { returnToCart } from '../modules/orders/cartLines.js';
import { audit } from '../lib/audit.js';
import { sweepAll } from '../lib/rateLimit.js';
import { addDays, startOfUbDay, ubDateString, UB_TZ } from '../lib/date.js';
import {
  changeOrderStatus,
  finalizeRoundClose,
  isCancelDeferred,
  retryDeferredRoundCancels,
  startCancelRun,
} from '../services/orders.js';
import { confirmPaidOrders } from '../modules/orders/autoConfirm.js';
import { closeCancelledOrderInvoices } from '../modules/orders/cancel.js';
import { getSettings } from '../services/settings.js';
import { releaseFinishedSettlementLocks } from '../services/itgelSettlementPay.js';
import { reconcileCombined } from '../integrations/qpay/combined.js';
import { syncAllCargoFees } from '../services/cargoFee.js';
import { syncAllStorageFees } from '../services/storageFee.js';
import { DELETED_RETENTION_MS, MONEY_TRAIL_WHERE } from '../lib/orderRetention.js';
import { unpaidAutoDeleteWhere } from '../lib/unpaidCancel.js';
import { pollSmsDeliveries } from '../services/smsDeliveryJob.js';

export { closeCancelledOrderInvoices, confirmPaidOrders };

const tasks: ScheduledTask[] = [];

/**
 * 1. Захиалга хаах — `closeAt` хүрсэн тойргийг CLOSED болгоно.
 * `autoCloseOnDeadline` унтраалттай бол зөвхөн төлвийг солино.
 *
 * Төлөвийг ХАМГИЙН СҮҮЛД солино: дундаа тасарвал тойрог ACTIVE үлдэж, дараагийн удаа үргэлжилнэ.
 * Хугацаа нь дууссан тул тэр хооронд захиалга авахгүй, дэлгүүрт хаалттай харагдана.
 */
export async function closeExpiredProducts(
  now = new Date(),
  opts: { budgetMs?: number; finalize?: typeof finalizeRoundClose } = {},
): Promise<number> {
  const expired = await prisma.productRound.findMany({
    where: { deletedAt: null, status: 'ACTIVE', closeAt: { not: null, lte: now } },
    select: { id: true, roundNo: true, product: { select: { name: true } } },
    orderBy: { closeAt: 'asc' },
  });
  if (expired.length === 0) return 0;

  const settings = await getSettings();
  const finalize = opts.finalize ?? finalizeRoundClose;
  const run = startCancelRun(opts.budgetMs);
  const closed: typeof expired = [];
  for (const round of expired) {
    try {
      // Төлөгдөөгүйг цуцална. Төлсөн нь ачааны багцад орох хүртлээ «Захиалсан» хэвээр.
      if (settings.autoCloseOnDeadline) await finalize(round.id, 'system', run);
      const claimed = await prisma.productRound.updateMany({
        where: { id: round.id, status: 'ACTIVE' },
        data: { status: 'CLOSED' },
      });
      if (claimed.count === 1) closed.push(round);
    } catch (error) {
      console.error(`[cron] ${round.id} тойргийг хааж дуусгасангүй, дараа үргэлжлүүлнэ:`, error);
    }
  }
  if (closed.length === 0) return 0;

  await audit({
    actor: 'system',
    action: 'AUTO_CLOSE',
    entity: 'ProductRound',
    entityId: closed.map((r) => r.id).join(','),
    after: {
      count: closed.length,
      rounds: closed.map((r) => `${r.product.name} #${r.roundNo}`),
      finalized: settings.autoCloseOnDeadline,
    },
  });

  console.info(`[cron] ${closed.length} тойргийн захиалга хаагдлаа.`);
  return closed.length;
}

let lastCloseAt = 0;

/**
 * Админ барааны жагсаалт нээхэд хугацаа дууссан тойргийг хариунаас ӨМНӨ хаана — үлдэгдэл, төлөв
 * хөдөлдөг тул арын ажил болгохгүй. 30 секунд тутамд нэг удаа, QPay-г 5 секундээс удаан хүлээхгүй.
 * Зочны хүсэлт дээр ажиллуулахгүй: цаг тутмын cron хийнэ.
 */
export async function closeExpiredIfDue(): Promise<void> {
  const now = Date.now();
  if (now - lastCloseAt < 30_000) return;
  lastCloseAt = now;
  await closeExpiredProducts(new Date(), { budgetMs: 5_000 })
    .catch((error: unknown) => console.error('[cron] closeExpiredProducts:', error));
}

/**
 * Хуучин автомат SMS — унтарсан. Бараа ирснийг админ багцаас товчоор илгээнэ.
 */
export async function sendArrivalNotifications(): Promise<number> {
  return 0;
}

/**
 * 4. Мөнгө ороогүй захиалгыг цуцалж soft-delete хийнэ.
 *
 * `unpaidCancelHours` нь 0 бол огт ажиллахгүй.
 * Зөвхөн NEW, огт мөнгө ороогүй (paidAmount 0, төлбөрийн мөр байхгүй)
 * захиалгад хамаарна. QPay / шилжүүлэг / бэлэн — ямар ч орлого орсон бол үлдэнэ.
 * «Шилжүүлсэн» гэж мэдэгдсэн нь мөнгө биш тул хамгаалахгүй.
 * Устгасны дараа «Устсан захиалга»-д 10 хоног үлдэнэ. QR үүсгэсэн бол тэнд үүрд үлдэнэ.
 *
 * QPay-ээс заавал асууна: төлөгдсөн бол бүртгээд үлдээнэ, хариу өгөхгүй бол
 * алгасаж дараагийн удаа оролдоно. Нэг удаад `limit` захиалга, `budgetMs` хугацаа.
 */
export async function cancelUnpaidOrders(
  now = new Date(),
  opts: { limit?: number; budgetMs?: number } = {},
): Promise<number> {
  const limit = opts.limit ?? 100;
  const run = startCancelRun(opts.budgetMs ?? 25_000);
  const retried = await retryDeferredRoundCancels(run);
  const settings = await getSettings();
  if (settings.unpaidCancelHours <= 0) return retried;

  const cutoff = new Date(now.getTime() - settings.unpaidCancelHours * 60 * 60 * 1000);

  const expired = await prisma.order.findMany({
    where: unpaidAutoDeleteWhere(cutoff),
    select: { id: true, code: true, subtotal: true },
    orderBy: { createdAt: 'asc' },
    take: 200,
  });

  let cancelled = 0;
  let deferred = 0;
  for (const order of expired) {
    if (cancelled >= limit) break;
    try {
      await changeOrderStatus(order.id, 'CANCELLED', {
        actor: 'system',
        reason: `Төлбөр ${settings.unpaidCancelHours} цагийн дотор ороогүй.`,
        now,
        cancelMode: 'auto',
        cancelRun: run,
        whenCancelled: (tx) => returnToCart(tx, order.id),
      });
      await prisma.order.update({
        where: { id: order.id },
        data: { deletedAt: now },
      });
      await audit({
        actor: 'system',
        action: 'SOFT_DELETE',
        entity: 'Order',
        entityId: order.id,
        after: { reason: 'unpaid_timeout', hours: settings.unpaidCancelHours },
      });
      cancelled += 1;
    } catch (error) {
      if (isCancelDeferred(error)) deferred += 1;
      else console.error(`[cron] ${order.code} цуцлаж чадсангүй:`, error);
    }
  }
  if (deferred > 0) console.warn(`[cron] ${deferred} захиалгын цуцлалт QPay-ээс болж дараагийн удаа хойшиллоо.`);

  if (cancelled > 0) {
    console.info(`[cron] ${cancelled} төлөгдөөгүй захиалга устгагдлаа (10 хоног хадгална).`);
  }
  return cancelled + retried;
}

const expiredDeletion = (now: Date) => ({ deletedAt: { not: null, lte: new Date(now.getTime() - DELETED_RETENTION_MS) } });
const purgeableWhere = (now: Date) => ({ ...expiredDeletion(now), NOT: MONEY_TRAIL_WHERE });

/** Өдөрт нэг удаа бүртгэнэ: cron давхар дуудагдсан ч бүртгэл давхардахгүй. */
async function auditOncePerDay(action: string, now: Date, after: Record<string, unknown>): Promise<void> {
  const day = ubDateString(now);
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`daily:${action}:${day}`}))`;
    if (await tx.auditLog.count({ where: { action, entity: 'Order', entityId: day } })) return;
    await audit({ actor: 'system', action, entity: 'Order', entityId: day, after }, tx);
  });
}

/**
 * Өдөр тутмын цэвэрлэгээ. `preview` (анхдагч) нь ЮУ Ч УСТГАХГҮЙ: хэдэн захиалга устахыг тоолж, кодыг нь
 * audit-д бичнэ. Хүн үзээд Vercel-д `PURGE_DELETED_ORDERS=delete` тавьсны дараа л устгана.
 */
export async function runPurge(mode = env.PURGE_DELETED_ORDERS, now = new Date()) {
  if (mode === 'delete') return { mode, deleted: await purgeDeletedOrders(now) };
  const [wouldDelete, kept, rows] = await Promise.all([
    prisma.order.count({ where: purgeableWhere(now) }),
    prisma.order.count({ where: { ...expiredDeletion(now), ...MONEY_TRAIL_WHERE } }),
    prisma.order.findMany({
      where: purgeableWhere(now), select: { code: true }, orderBy: { deletedAt: 'asc' }, take: 200,
    }),
  ]);
  await auditOncePerDay('PURGE_PREVIEW', now, { wouldDelete, kept, codes: rows.map((row) => row.code) });
  console.info(`[cron] цэвэрлэгээ (тоолох горим): ${wouldDelete} захиалга устах байсан, ${kept} үлдэнэ.`);
  return { mode, wouldDelete, kept };
}

/**
 * Soft-deleted захиалгыг 10 хоногийн дараа бүрмөсөн устгана (OrderItem, Delivery дагалдана).
 * Төлбөр, QPay нэхэмжлэл, мөнгөний анхааруулгатай захиалга үүрд үлдэнэ; сан ч RESTRICT-ээр хамгаална.
 */
export async function purgeDeletedOrders(now = new Date()): Promise<number> {
  const stale = await prisma.order.findMany({
    where: purgeableWhere(now),
    select: { id: true, code: true },
    orderBy: { deletedAt: 'asc' },
    take: 200,
  });
  if (stale.length === 0) return 0;

  let purged = 0;
  for (const order of stale) {
    try {
      await prisma.order.delete({ where: { id: order.id } });
      await audit({
        actor: 'system',
        action: 'HARD_DELETE',
        entity: 'Order',
        entityId: order.id,
        after: { code: order.code, reason: 'retention_expired' },
      });
      purged += 1;
    } catch (error) {
      console.error(`[cron] ${order.code} бүрмөсөн устгаж чадсангүй:`, error);
    }
  }

  if (purged > 0) {
    console.info(`[cron] ${purged} устсан захиалга бүрмөсөн устлаа.`);
  }
  return purged;
}

export interface StaleOrderReport {
  code: string;
  customerPhone: string | null;
  arrivedAt: string | null;
  daysWaiting: number;
  dueAmount: number;
}

/**
 * 3. Үлдэгдэл сануулга — ирснээс хойш 2+ хоног хүлээлгэн өгөөгүй захиалгууд.
 */
export async function reportStaleOrders(now = new Date()): Promise<StaleOrderReport[]> {
  const cutoff = startOfUbDay(addDays(now, -2));

  const stale = await prisma.order.findMany({
    where: { deletedAt: null, status: 'ARRIVED', arrivedAt: { lte: cutoff } },
    include: { customer: true },
    orderBy: { arrivedAt: 'asc' },
  });

  const report: StaleOrderReport[] = stale.map((order) => ({
    code: order.code,
    customerPhone: order.customer.phone,
    arrivedAt: order.arrivedAt?.toISOString() ?? null,
    daysWaiting: order.arrivedAt
      ? Math.floor((now.getTime() - order.arrivedAt.getTime()) / (24 * 60 * 60 * 1000))
      : 0,
    dueAmount: order.dueAmount,
  }));

  if (report.length > 0) {
    // Хэрэглэгчийн утсыг бүртгэлд хуулахгүй — кодоор нь олно.
    await auditOncePerDay('STALE_ORDERS_REPORT', now, {
      count: report.length,
      orders: report.map(({ customerPhone: _phone, ...row }) => row),
    });
    console.warn(`[cron] ${report.length} захиалга 2+ хоног хүлээлгэн өгөөгүй байна.`);
  }

  return report;
}

/**
 * Агуулахын хадгалалтын хураамж — ирснээс хойш үнэгүй хоногоос хэтэрсэн бараанд. Дараа нь зөрсөн карго, дүнг засна.
 * Өдөр тутам ажиллана; захиалга нээхэд ч sync хийнэ.
 */
export async function accrueStorageFees(now = new Date()): Promise<number> {
  const updated = await syncAllStorageFees(now);
  const cargo = await syncAllCargoFees();
  if (cargo > 0) {
    await audit({ actor: 'system', action: 'CARGO_FEE_SYNCED', entity: 'Order', entityId: ubDateString(now), after: { updated: cargo } });
    console.info(`[cron] ${cargo} захиалгын карго шинэчлэгдлээ.`);
  }
  if (updated > 0) {
    await audit({
      actor: 'system',
      action: 'STORAGE_FEE_ACCRUED',
      entity: 'Order',
      entityId: ubDateString(now),
      after: { updated },
    });
    console.info(`[cron] ${updated} захиалгын агуулахын хураамж шинэчлэгдлээ.`);
  }
  return updated;
}

/**
 * Удаан ажилладаг процессын (локал) хуваарь. Vercel дээр энэ АЖИЛЛАХГҮЙ — тэнд `vercel.json`-ы cron
 * `/api/cron/*`-ыг дуудна. Шинэ ажил нэмбэл хоёуланд нь нэмнэ.
 */
export function startCron(): void {
  const options = { timezone: UB_TZ };

  // 10 минут тутам — хаагдах цаг хүрсэн тойрог
  tasks.push(
    cron.schedule('*/10 * * * *', () => void closeExpiredProducts().catch(console.error), options),
  );

  // Өдөрт нэг — 09:00
  tasks.push(cron.schedule('0 9 * * *', () => void reportStaleOrders().catch(console.error), options));

  // Цаг тутам — төлөгдөөгүй захиалгыг цуцлах (тохиргоо асаалттай үед л), төлснийг баталгаажуулах, хаагдаагүй QR-ыг дахин хаах.
  tasks.push(
    cron.schedule(
      '15 * * * *',
      () => void cancelUnpaidOrders().then(() => confirmPaidOrders()).then(() => closeCancelledOrderInvoices()).then(() => reconcileCombined()).then(() => releaseFinishedSettlementLocks()).catch(console.error),
      options,
    ),
  );

  // 15 минут тутам — агуулахын хадгалалтын хураамж (request path дээр sync хийхгүй)
  tasks.push(
    cron.schedule('*/15 * * * *', () => void accrueStorageFees().catch(console.error), options),
  );

  // Өдөрт нэг — 03:00: 10 хоног өнгөрсөн soft-delete захиалгын цэвэрлэгээ (анхдагч нь зөвхөн тоолно).
  tasks.push(
    cron.schedule('0 3 * * *', () => void runPurge().catch(console.error), options),
  );

  // Өдөрт нэг — CallPro хүргэлтийн тайлан. SMS дахин илгээхгүй.
  // Vercel Hobby cron (`0 0 * * *`) production-д ажиллана; энэ нь зөвхөн удаан ажилладаг process-д.
  tasks.push(
    cron.schedule('5 0 * * *', () => void pollSmsDeliveries().catch(console.error), options),
  );
  tasks.push(
    cron.schedule(
      '*/15 * * * *',
      () => sweepAll(),
      options,
    ),
  );

  console.info(`[cron] ${tasks.length} ажил эхэллээ (${UB_TZ}).`);
}

export function stopCron(): void {
  for (const task of tasks) task.stop();
  tasks.length = 0;
}
