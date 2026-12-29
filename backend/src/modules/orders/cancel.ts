/**
 * Захиалга цуцлах нийтлэг дараалал. CANCELLED болгодог зам бүр үүгээр дамжина.
 *
 *  1. Нээлттэй бүх нэхэмжлэлийг (ердийн, карго, өмнөх) QPay-ээс шалгана.
 *     Төлөгдсөн бол төлбөрийг бүртгээд цуцлахгүй.
 *  2. Нэхэмжлэлийг QPay дээр цуцална.
 *  3. Дахин шалгана — энэ хооронд төлөгдсөн бол бүртгээд цуцлахгүй.
 *  4. Захиалгыг цуцална (түгжээн дотор мөнгө нэмэгдээгүйг дахин нягтална).
 *
 * QPay-ийн дуудлага бүр DB transaction, мөрийн түгжээний ГАДНА явна.
 */
import type { Order, Prisma } from '@prisma/client';
import { prisma } from '../../prisma.js';
import { AppError, conflict } from '../../lib/errors.js';
import {
  applyQpayPayment,
  cancelQpayInvoice,
  checkQpayInvoice,
  isQpayReady,
  markQpayInvoicesCancelled,
  QPAY_TIMEOUT_MS,
  qpayErrorCodeOf,
  qpayAccountForOrder,
  rememberQpayInvoice,
  type QpayAccountKind,
} from '../../services/qpay.js';
import { invoicesOf } from '../../integrations/qpay/combined.js';
import { isCancelDeferred, startCancelRun, type CancelMode, type CancelRun } from './cancelRun.js';
import { applyOrderStatus, assertOrderCancellable, type StatusChangeOptions } from './lifecycle.js';

type Tx = Prisma.TransactionClient;

/** Нэг захиалгын нэхэмжлэлийг зэрэг шалгах тоо. */
const PARALLEL = 5;

/** Нэг дуудлага QPAY_TIMEOUT_MS-ээс, мөн нийт хуваарилсан хугацааны үлдэгдлээс хэтрэхгүй. */
const callLimit = (run: CancelRun) => ({
  deadlineMs: Math.min(QPAY_TIMEOUT_MS, Math.max(1_000, run.until - Date.now())),
});

export interface ClosedInvoices {
  /** Шалгаж байх хооронд шинээр мөнгө бүртгэгдсэн. */
  paid: boolean;
  /** QPay "төлөгдсөн" гэж цуцлаагүй атлаа төлбөрийг нь харуулахгүй байна. */
  disputed: boolean;
  /** QPay хариу өгөөгүй тул хаагдсан нь батлагдаагүй. */
  unresolved: string[];
  closed: string[];
  /** Энэ удаа харсан бүх нэхэмжлэл — цуцлах мөчид шинэ QR гарсныг ялгана. */
  known: string[];
  paymentCount: number;
}

const ORDER_PAYMENTS = (orderId: string) => ({ orderId, kind: 'PAYMENT' as const });

/** Данс бүхэлдээ ажиллахгүй юу, эсвэл зөвхөн энэ нэхэмжлэл дээр алдаа гарсан уу. */
function isAccountDown(error: unknown): boolean {
  const status = error instanceof AppError ? (error.details as { qpayStatus?: number } | undefined)?.qpayStatus : undefined;
  if (status === undefined) return true;
  return status >= 500 || status === 401 || status === 429;
}

async function inBatches<T>(rows: T[], work: (row: T) => Promise<void>): Promise<void> {
  for (let i = 0; i < rows.length; i += PARALLEL) await Promise.all(rows.slice(i, i + PARALLEL).map(work));
}

async function loadInvoices(orderId: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      id: true, status: true, isLeasing: true, payeeKind: true, qpayInvoiceId: true, qpayCargoInvoiceId: true,
    },
  });
  if (!order) return { status: null, known: [] as string[], open: [] as { id: string; account: QpayAccountKind }[] };
  // Захиалгыг агуулсан нийтийн QR ч мөн: төлөгдвөл энэ захиалгад ч мөнгө орно.
  const own = await prisma.qpayInvoice.findMany({ where: invoicesOf(orderId), select: { id: true, account: true, cancelledAt: true } });
  const rows = own.map((row) => ({ ...row, account: row.account as QpayAccountKind }));
  const known = new Set(rows.map((row) => row.id));
  // Нэхэмжлэлийн бүртгэлгүй хуучин захиалга — эзнийг нь хадгалаад адилхан шалгана.
  if (order.qpayInvoiceId && !known.has(order.qpayInvoiceId)) {
    const account = qpayAccountForOrder(order);
    await rememberQpayInvoice(order.id, order.qpayInvoiceId, account);
    rows.push({ id: order.qpayInvoiceId, account, cancelledAt: null });
    known.add(order.qpayInvoiceId);
  }
  if (order.qpayCargoInvoiceId && !known.has(order.qpayCargoInvoiceId)) {
    await rememberQpayInvoice(order.id, order.qpayCargoInvoiceId, 'shop', prisma, { purpose: 'CARGO' });
    rows.push({ id: order.qpayCargoInvoiceId, account: 'shop', cancelledAt: null });
    known.add(order.qpayCargoInvoiceId);
  }
  return { status: order.status, known: [...known], open: rows.filter((row) => !row.cancelledAt) };
}

/**
 * Захиалгын нээлттэй нэхэмжлэлүүдийг шалгаж, төлөгдөөгүйг нь QPay дээр цуцална.
 * `whenPaid: 'stop'` — мөнгө олдвол үлдсэн QR-ыг хөндөхгүй (захиалга үргэлжилнэ).
 */
export async function closeOrderInvoices(
  orderId: string,
  opts: { mode: CancelMode; run?: CancelRun; whenPaid?: 'stop' | 'continue' },
): Promise<ClosedInvoices> {
  const run = opts.run ?? startCancelRun();
  const paymentCount = await prisma.payment.count({ where: ORDER_PAYMENTS(orderId) });
  const { open, known } = await loadInvoices(orderId);
  const result: ClosedInvoices = { paid: false, disputed: false, unresolved: [], closed: [], known, paymentCount };
  if (open.length === 0) return result;
  if (Date.now() >= run.until) {
    throw conflict('QPay шалгах хугацаа хүрэлцсэнгүй. Энэ захиалгыг дахин сонгож цуцална уу.', { code: 'CANCEL_TIME_BUDGET' });
  }

  const unresolved = new Set<string>();
  const settled = new Set<string>();
  const fail = (invoice: { id: string; account: QpayAccountKind }, error: unknown) => {
    unresolved.add(invoice.id);
    if (isAccountDown(error)) run.down.add(invoice.account);
  };
  const check = async (invoice: { id: string; account: QpayAccountKind }) => {
    if (run.down.has(invoice.account) || !isQpayReady(invoice.account)) {
      unresolved.add(invoice.id);
      return;
    }
    let found: Awaited<ReturnType<typeof checkQpayInvoice>>;
    try {
      found = await checkQpayInvoice(invoice.id, invoice.account, callLimit(run));
    } catch (error) {
      return fail(invoice, error);
    }
    if (!found.paid || found.paidAmount <= 0) return;
    settled.add(invoice.id);
    try {
      const recorded = await applyQpayPayment(
        orderId, invoice.id, found.paidAmount, found.paymentIds[0],
        invoice.account === 'leasing' ? 'system:leasing-qpay' : 'system:qpay',
        { cancelling: true },
      );
      if (recorded) result.paid = true;
    } catch (error) {
      // Зөвхөн энэ захиалга бүртгэгдсэнгүй: QPay данс ажиллаж байгаа тул бусдыг үргэлжлүүлнэ.
      unresolved.add(invoice.id);
      console.error(`[qpay] ${orderId} төлөгдсөн нэхэмжлэл бүртгэгдсэнгүй:`, error);
    }
  };
  const finish = async () => {
    result.unresolved = [...unresolved];
    // Callback зэрэг ирж бүртгэсэн бол applyQpayPayment false буцаадаг — тоогоор нь мэднэ.
    if (!result.paid) result.paid = (await prisma.payment.count({ where: ORDER_PAYMENTS(orderId) })) !== paymentCount;
    return result;
  };

  // 1. Шалгах.
  await inBatches(open, check);
  if (result.paid && opts.whenPaid !== 'continue') return finish();
  if (unresolved.size > 0 && opts.mode === 'auto') return finish();

  // 2. QPay дээр цуцлах.
  const target = open.filter((row) => !settled.has(row.id) && !unresolved.has(row.id));
  const cancelled = new Set<string>();
  const saidPaid = new Set<string>();
  await inBatches(target, async (invoice) => {
    if (run.down.has(invoice.account)) return void unresolved.add(invoice.id);
    try {
      await cancelQpayInvoice(invoice.id, { kind: invoice.account, ...callLimit(run) });
      cancelled.add(invoice.id);
    } catch (error) {
      if (qpayErrorCodeOf(error) === 'INVOICE_PAID') saidPaid.add(invoice.id);
      fail(invoice, error);
    }
  });

  // 3. Дахин шалгах. Цуцалж чадаагүй (INVOICE_PAID г.м.) нэхэмжлэл энд илэрнэ.
  await inBatches(target.filter((row) => !run.down.has(row.account)), async (invoice) => {
    const hadFailed = unresolved.delete(invoice.id);
    await check(invoice);
    if (hadFailed && !settled.has(invoice.id)) unresolved.add(invoice.id);
  });
  for (const id of saidPaid) {
    if (settled.has(id)) continue;
    // Төлбөр нь өмнө бүртгэгдсэн (жишээ нь буцаагдсан) бол асуудалгүй. Бүртгэлгүй бол мөнгө алга болохоос сэргийлнэ.
    // Нийтийн QR-ын мөнгө өөр захиалгад нь орсон байж болно.
    if ((await prisma.payment.count({ where: { kind: 'PAYMENT', qpayInvoiceId: id } })) > 0) unresolved.delete(id);
    else result.disputed = true;
  }

  result.closed = [...cancelled].filter((id) => !unresolved.has(id));
  await markQpayInvoicesCancelled(orderId, result.closed);
  return finish();
}

/** Нэхэмжлэлийг хаагаад, цуцалж болох эсэхийг шийднэ. Цуцалж болохгүй бол 409. */
export async function prepareOrderCancel(
  orderId: string,
  opts: { mode: CancelMode; run?: CancelRun },
): Promise<ClosedInvoices> {
  const closed = await closeOrderInvoices(orderId, opts);
  if (closed.paid) {
    throw conflict(
      'Энэ захиалгад QPay төлбөр орсон байна. Төлбөрийг бүртгэлээ, захиалга цуцлагдаагүй. ' +
        'Цуцлах бол мөнгийг буцаах эсэхээ шийдээд дахин цуцална уу.',
      { code: 'CANCEL_ORDER_PAID' },
    );
  }
  if (opts.mode === 'manual' && closed.disputed) {
    throw conflict(
      'QPay энэ нэхэмжлэлийг төлөгдсөн гэж байна, гэхдээ төлбөр нь хараахан ирээгүй. Хэдэн минутын дараа дахин оролдоно уу.',
      { code: 'CANCEL_QPAY_PAID' },
    );
  }
  if (opts.mode === 'auto' && closed.unresolved.length > 0) {
    throw conflict('QPay хариу өгөөгүй тул автомат цуцлалтыг хойшлууллаа.', { code: 'CANCEL_QPAY_UNAVAILABLE' });
  }
  return closed;
}

/**
 * Төлбөрийн хэлбэр солихын өмнө нээлттэй бүх QR-ыг хаана. Нэг нь ч хаагдаагүй бол солихгүй:
 * өөр дансны QR-аар орсон мөнгийг солигдсон захиалгад бүртгэх боломжгүй.
 */
export async function closeInvoicesToSwitch(orderId: string): Promise<ClosedInvoices> {
  const closed = await closeOrderInvoices(orderId, { mode: 'auto' });
  if (closed.paid) {
    throw conflict('Таны төлбөр орсон байна. Төлбөрийн хэлбэр солигдоогүй, захиалгаа шалгана уу.', { code: 'QPAY_PAYMENT_RECORDED' });
  }
  if (closed.disputed || closed.unresolved.length > 0) {
    throw conflict('Өмнөх QR-ыг QPay дээр хааж чадсангүй. Хэдэн минутын дараа дахин оролдоно уу.', { code: 'QPAY_OLD_INVOICE_OPEN' });
  }
  return closed;
}

/** Түгжээн дотор: шалгаснаас хойш мөнгө ороогүй, шинэ QR гараагүй байх ёстой. */
export async function assertCancelStillSafe(
  tx: Tx,
  orderId: string,
  closed: ClosedInvoices,
  words = { doing: 'Цуцалж', again: 'Дахин цуцална уу.' },
): Promise<void> {
  const [payments, fresh] = await Promise.all([
    tx.payment.count({ where: ORDER_PAYMENTS(orderId) }),
    tx.qpayInvoice.count({
      where: { ...invoicesOf(orderId), cancelledAt: null, id: { notIn: closed.known } },
    }),
  ]);
  if (payments !== closed.paymentCount) {
    throw conflict(`${words.doing} байх хооронд төлбөр орсон байна. Захиалгыг дахин нээж шалгана уу.`, { code: 'CANCEL_ORDER_PAID' });
  }
  if (fresh > 0) {
    throw conflict(`${words.doing} байх хооронд шинэ QR үүссэн байна. ${words.again}`, { code: 'CANCEL_NEW_INVOICE' });
  }
}

export async function cancelOrder(orderId: string, options: StatusChangeOptions): Promise<Order> {
  const mode = options.cancelMode ?? 'manual';
  // Цуцлах боломжгүй захиалгын QR-ыг дэмий хаахгүйн тулд эхэлж шалгана.
  await assertOrderCancellable(prisma, orderId);
  const closed = await prepareOrderCancel(orderId, { mode, run: options.cancelRun });
  return applyOrderStatus(orderId, 'CANCELLED', options, async (tx, order) => {
    if (mode === 'auto' && (order.status !== 'NEW' || closed.paymentCount > 0)) {
      throw conflict('Захиалгын төлөв өөрчлөгдсөн тул автоматаар цуцлахгүй.', { code: 'CANCEL_STATE_CHANGED' });
    }
    await assertCancelStillSafe(tx, orderId, closed);
  });
}

/**
 * Цуцлагдсан захиалгын QPay дээр хаагдаагүй үлдсэн нэхэмжлэлийг дахин цуцална
 * (админ цуцлах үед QPay ажиллаагүй, эсвэл энэ боломжоос өмнө цуцлагдсан).
 * Төлөгдсөн нь илэрвэл төлбөрийг бүртгэнэ.
 */
export async function closeCancelledOrderInvoices(
  opts: { limit?: number; budgetMs?: number } = {},
): Promise<number> {
  const run = startCancelRun(opts.budgetMs ?? 15_000);
  const rows = await prisma.qpayInvoice.findMany({
    where: {
      cancelledAt: null,
      purpose: { in: ['ORDER', 'CARGO'] },
      order: { is: { status: 'CANCELLED' } },
      payments: { none: { kind: 'PAYMENT' } },
    },
    select: { orderId: true },
    distinct: ['orderId'],
    // Шинэ нь эхэнд — саяхны QR-ыг төлөх магадлал илүү.
    orderBy: { createdAt: 'desc' },
    take: opts.limit ?? 100,
  });
  let closed = 0;
  for (const { orderId } of rows) {
    if (!orderId || Date.now() >= run.until || run.down.size === 2) break;
    const order = await prisma.order.findUnique({ where: { id: orderId }, select: { status: true } });
    if (order?.status !== 'CANCELLED') continue;
    try {
      closed += (await closeOrderInvoices(orderId, { mode: 'auto', run, whenPaid: 'continue' })).closed.length;
    } catch (error) {
      if (!isCancelDeferred(error)) console.error('[cron] цуцлагдсан захиалгын нэхэмжлэл хаахад алдаа:', error);
    }
  }
  if (closed > 0) console.info(`[cron] цуцлагдсан захиалгын ${closed} QPay нэхэмжлэл хаагдлаа.`);
  return closed;
}
