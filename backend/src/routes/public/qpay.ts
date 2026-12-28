import type { Prisma } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../prisma.js';
import { audit } from '../../lib/audit.js';
import { conflict, notFound } from '../../lib/errors.js';
import { lockOrder } from '../../lib/orderLock.js';
import { closeOrderInvoices } from '../../modules/orders/cancel.js';
import { invoicesOf, OPEN_COMBINED } from '../../integrations/qpay/combined.js';
import { assertCartPayable } from '../../modules/orders/cart.js';
import { ORDER_EDIT } from '../../modules/orders/edit.js';
import { qpayDescription } from '../../lib/orderWords.js';
import { customerRateLimit } from '../../lib/rateLimit.js';
import { requireCustomer } from '../../middleware/auth.js';
import { asyncHandler, param, validate } from '../../middleware/validate.js';
import {
  applyQpayPayment,
  cancelQpayInvoice,
  checkQpayInvoice,
  closeReplacedInvoices,
  createQpayInvoice,
  getQpayPayment,
  findOrderByQpayInvoice,
  isQpayReady,
  leasingQpayPublicStatus,
  markQpayInvoicesCancelled,
  qpayAccountForOrder,
  qpayPublicStatus,
  rememberQpayInvoice,
  type QpayAccountKind,
  type QpayInvoice,
} from '../../services/qpay.js';
import { reconcileUncertainSettlementInvoice } from '../../services/itgelSettlementPay.js';
import { flagUnrecordedQpay } from '../../services/paymentAlertKinds.js';
import { buildLeasingPayPlan, leasingView, resolveInvoiceAmount } from '../../lib/leasing.js';
import { currentLeasingPayGaps } from '../../services/settings.js';
import { shopDueAmount, unpaidCargoFee } from '../../services/money.js';

export const publicQpayRouter = Router();

/** Хуучин QR-ыг хаах нь шинийг үүсгэхийг удаашруулахгүй. Хаагдаагүй бол захиалга цуцлахад шалгагдана. */
const REPLACED_CANCEL_MS = 4_000;

/**
 * Callback-ийг `/:code/...`-аас ӨМНӨ бүртгэнэ — эс бөгөөс code="qpay" гэж тайлбарлагдана.
 */
publicQpayRouter.get(
  '/qpay/callback',
  asyncHandler(async (req, res) => {
    await qpayCallbackHandler({
      query: req.query as Record<string, unknown>,
      body: req.body,
      res,
      kind: 'shop',
    });
  }),
);

publicQpayRouter.post(
  '/qpay/callback',
  asyncHandler(async (req, res) => {
    await qpayCallbackHandler({
      query: req.query as Record<string, unknown>,
      body: req.body,
      res,
      kind: 'shop',
    });
  }),
);

publicQpayRouter.get(
  '/leasing-qpay/callback',
  asyncHandler(async (req, res) => {
    await qpayCallbackHandler({
      query: req.query as Record<string, unknown>,
      body: req.body,
      res,
      kind: 'leasing',
    });
  }),
);

publicQpayRouter.post(
  '/leasing-qpay/callback',
  asyncHandler(async (req, res) => {
    await qpayCallbackHandler({
      query: req.query as Record<string, unknown>,
      body: req.body,
      res,
      kind: 'leasing',
    });
  }),
);

/** Сервер хоорондын цагийн зөрүүд 5 секундийн зай. */
const editedSince = async (tx: Prisma.TransactionClient, orderId: string, since: Date) =>
  (await tx.auditLog.count({ where: { entity: 'Order', entityId: orderId, action: ORDER_EDIT, createdAt: { gte: new Date(since.getTime() - 5_000) } } })) > 0;

function serializeInvoice(input: {
  invoiceId: string;
  qrText: string;
  qrImage: string | null;
  shortUrl: string | null;
  urls: QpayInvoice["urls"];
  amount: number;
  createdAt: Date | null;
}) {
  return {
    invoiceId: input.invoiceId,
    qrText: input.qrText,
    qrImage: input.qrImage,
    shortUrl: input.shortUrl,
    urls: input.urls,
    amount: input.amount,
    createdAt: input.createdAt?.toISOString() ?? null,
  };
}

/**
 * POST /api/orders/:code/qpay/invoice — QPay нэхэмжлэл үүсгэх / дахин авах.
 * Credential байхгүй бол 409 QPAY_NOT_READY.
 */
publicQpayRouter.post(
  '/:code/qpay/invoice',
  requireCustomer,
  customerRateLimit(40, 10 * 60 * 1000),
  validate({
    params: z.object({ code: z.string().min(3).max(20) }),
    body: z
      .object({
        amount: z.coerce.number().int().min(1).optional(),
        purpose: z.enum(['ORDER', 'CARGO']).optional(),
      })
      .optional(),
  }),
  asyncHandler(async (req, res) => {
    const startedAt = new Date();
    const code = param(req, 'code').toUpperCase();
    const order = await prisma.order.findFirst({
      where: { code, deletedAt: null, customerId: req.auth!.sub },
      select: {
        id: true,
        code: true,
        status: true,
        dueAmount: true,
        subtotal: true,
        paidAmount: true,
        refundedAmount: true,
        storageFee: true,
        cargoFee: true,
        isLeasing: true,
        payeeKind: true,
        debtClosedAt: true,
        leasingFee: true,
        shopPaidAmount: true,
        customerId: true,
        qpayInvoiceId: true,
        qpayInvoiceAt: true,
        qpayCargoInvoiceId: true,
        customer: { select: { name: true, phone: true } },
        items: { orderBy: { id: 'asc' }, select: { nameSnapshot: true, cancelledAt: true } },
      },
    });
    if (!order) throw notFound('Захиалга олдсонгүй.');
    if (order.status === 'CANCELLED') {
      throw conflict('Цуцлагдсан захиалга дээр QPay үүсгэх боломжгүй.');
    }
    if (order.debtClosedAt) {
      throw conflict('Хаалттай өр дээр QPay үүсгэх боломжгүй.');
    }
    if (order.dueAmount <= 0) {
      throw conflict('Энэ захиалгын төлбөр аль хэдийн бүрэн орсон байна.');
    }

    const purpose =
      (req.body as { purpose?: 'ORDER' | 'CARGO' } | undefined)?.purpose ??
      (order.isLeasing && leasingView(order).nextPayKind === 'BALANCE' ? 'CARGO' : 'ORDER');
    const leasing = leasingView(order);
    const requested = (req.body as { amount?: number } | undefined)?.amount;
    const plan = buildLeasingPayPlan({
      ...order,
      payGaps: await currentLeasingPayGaps(),
    });

    let amount: number;
    let kind: QpayAccountKind;
    let resolvedKind = leasing.nextPayKind;
    if (purpose === 'CARGO') {
      if (!order.isLeasing) {
        throw conflict('Карго нэхэмжлэл зөвхөн лизингийн захиалгад тусдаа үүснэ.');
      }
      amount = unpaidCargoFee(order) || shopDueAmount(order);
      if (amount <= 0) throw conflict('Карго төлбөр аль хэдийн орсон байна.');
      kind = 'shop';
      resolvedKind = 'BALANCE';
    } else {
      kind = qpayAccountForOrder(order);
      const resolved = resolveInvoiceAmount(leasing, requested, plan?.nextAmount);
      if (resolved.kind === 'BALANCE' && order.isLeasing) {
        amount = shopDueAmount(order);
        kind = 'shop';
        resolvedKind = 'BALANCE';
      } else {
        amount = resolved.amount;
        resolvedKind = resolved.kind;
      }
    }

    if (!isQpayReady(kind)) {
      throw conflict(
        kind === 'leasing'
          ? 'Лизингийн QPay одоогоор идэвхжээгүй.'
          : 'QPay одоогоор идэвхжээгүй. Дансаар шилжүүлэх сонголтыг ашиглана уу.',
        {
          code: 'QPAY_NOT_READY',
          ...(kind === 'leasing' ? leasingQpayPublicStatus() : qpayPublicStatus()),
        },
      );
    }

    await assertCartPayable(order.id);

    if (amount <= 0) {
      if (order.isLeasing && leasing.nextPayKind === 'PRINCIPAL') {
        throw conflict('Төлөх дүнгээ сонгоно уу.');
      }
      throw conflict('Энэ захиалгын төлбөр аль хэдийн бүрэн орсон байна.');
    }

    const invoicePurpose = kind === 'shop' && order.isLeasing && resolvedKind === 'BALANCE' ? 'CARGO' : 'ORDER';

    const replacedId = invoicePurpose === 'CARGO' ? order.qpayCargoInvoiceId : order.qpayInvoiceId;
    if (replacedId) await rememberQpayInvoice(order.id, replacedId, kind, prisma, { purpose: invoicePurpose });
    await closeReplacedInvoices([{ orderId: order.id, purpose: invoicePurpose }], { deadlineMs: REPLACED_CANCEL_MS });

    // Лизингийн мөнгө лизингийн дансанд ордог тул нэрээр нь ялгана.
    const title =
      invoicePurpose === 'CARGO'
        ? 'Итгэл карго'
        : resolvedKind === 'FEE'
          ? 'Лизинг шимтгэл'
          : resolvedKind === 'PRINCIPAL'
            ? 'Лизинг үндсэн'
            : 'Итгэл';

    const invoice = await createQpayInvoice(
      {
        orderCode: order.code,
        amount,
        description: qpayDescription(title, order.customer, order.items),
      },
      kind,
    );

    /** Энэ хооронд өөр цонх мөн QR гаргасан. */
    let raced = false;
    const state = await prisma.$transaction(async (tx) => {
      await lockOrder(tx, order.id);
      // Бүртгэлийг заавал үлдээнэ — мөнгө орвол аль захиалгынх болох нь мэдэгдэнэ.
      await rememberQpayInvoice(order.id, invoice.invoiceId, kind, tx, {
        purpose: invoicePurpose,
        amount: invoice.amount,
      });
      const current = await tx.order.findFirst({
        where: { id: order.id, deletedAt: null, status: { not: 'CANCELLED' } },
        select: { qpayInvoiceId: true, qpayCargoInvoiceId: true, isLeasing: true, payeeKind: true, paidAmount: true, refundedAmount: true, dueAmount: true, subtotal: true },
      });
      if (!current) return 'GONE' as const;
      // Энэ QR нь өмнөх хэлбэр, данс, үлдэгдлээр үүссэн: хооронд нь өөрчлөгдсөн бол захиалгад холбохгүй.
      if (current.isLeasing !== order.isLeasing || current.payeeKind !== order.payeeKind) return 'PAY_METHOD_CHANGED' as const;
      if (current.paidAmount - current.refundedAmount !== order.paidAmount - order.refundedAmount) return 'QPAY_PAYMENT_RECORDED' as const;
      // Ажилтан захиалгыг яг энэ хооронд зассан: хуучин дүнтэй QR төлүүлэхгүй. Карго, хураамж өөрөө шинэчлэгдсэнийг засвар гэж үзэхгүй.
      if (current.subtotal !== order.subtotal || (current.dueAmount !== order.dueAmount && (await editedSince(tx, order.id, startedAt)))) return 'ORDER_CHANGED' as const;
      const active = invoicePurpose === 'CARGO' ? current.qpayCargoInvoiceId : current.qpayInvoiceId;
      // Энэ хооронд гарсан нийтийн QR ч захиалгын мөнгийг хоёр дахин авна.
      raced = Boolean(active && active !== replacedId) || (await tx.qpayInvoice.count({ where: { ...OPEN_COMBINED, shares: { some: { orderId: order.id } } } })) > 0;
      await tx.order.update({
        where: { id: order.id },
        data:
          invoicePurpose === 'CARGO'
            ? { qpayCargoInvoiceId: invoice.invoiceId }
            : {
                qpayInvoiceId: invoice.invoiceId,
                qpayInvoiceAt: new Date(),
              },
      });
      return 'LIVE' as const;
    });
    if (state === 'GONE') {
      // QR үүсэж байх хооронд захиалга цуцлагдсан. Хаагдахгүй бол cron дахин хаана.
      await closeOrderInvoices(order.id, { mode: 'auto', whenPaid: 'continue' });
      throw conflict('Захиалга цуцлагдсан тул QPay үүсгэсэнгүй.');
    }
    if (state !== 'LIVE') {
      const closed = await cancelQpayInvoice(invoice.invoiceId, { silent: true, kind, deadlineMs: REPLACED_CANCEL_MS });
      if (closed) await markQpayInvoicesCancelled(order.id, [invoice.invoiceId]);
      throw conflict(
        state === 'PAY_METHOD_CHANGED'
          ? 'Төлбөрийн хэлбэр энэ хооронд солигдсон. Захиалгаа шинэчлээд дахин төлнө үү.'
          : state === 'ORDER_CHANGED'
            ? 'Захиалгын дүн энэ хооронд өөрчлөгдсөн. Захиалгаа шинэчлээд дахин төлнө үү.'
            : 'Энэ хооронд төлбөр орсон байна. Захиалгаа шинэчлээд үлдэгдлээ шалгана уу.',
        { code: state },
      );
    }
    // Сүүлд гарсан QR л үлдэнэ: хоёулаа нээлттэй бол хоёр төлөгдөнө.
    if (raced) await closeReplacedInvoices([{ orderId: order.id, purpose: invoicePurpose }], { deadlineMs: REPLACED_CANCEL_MS, keep: invoice.invoiceId });

    await audit({
      actor: `customer:${order.customerId}`,
      action: 'QPAY_INVOICE',
      entity: 'Order',
      entityId: order.id,
      after: {
        code: order.code,
        invoiceId: invoice.invoiceId,
        amount: invoice.amount,
        purpose: invoicePurpose,
        account: kind,
      },
    });

    res.status(201).json({
      data: {
        ...serializeInvoice({
          ...invoice,
          createdAt: new Date(),
        }),
        purpose: invoicePurpose,
      },
    });
  }),
);

/**
 * GET /api/orders/:code/qpay/status — зөвхөн манай дэвтэр (QPay-г poll хийхгүй).
 */
publicQpayRouter.get(
  '/:code/qpay/status',
  requireCustomer,
  customerRateLimit(60, 10 * 60 * 1000),
  validate({ params: z.object({ code: z.string().min(3).max(20) }) }),
  asyncHandler(async (req, res) => {
    const code = param(req, 'code').toUpperCase();
    const order = await prisma.order.findFirst({
      where: { code, deletedAt: null, customerId: req.auth!.sub },
      select: {
        dueAmount: true,
        qpayInvoiceId: true,
        paidAmount: true,
      },
    });
    if (!order) throw notFound('Захиалга олдсонгүй.');

    res.json({
      data: {
        paid: order.dueAmount <= 0,
        paidAmount: order.paidAmount,
        invoiceId: order.qpayInvoiceId,
      },
    });
  }),
);

/**
 * POST /api/orders/:code/qpay/verify — callback-ийн дараа гараар нэг удаа payment/check.
 */
publicQpayRouter.post(
  '/:code/qpay/verify',
  requireCustomer,
  customerRateLimit(12, 10 * 60 * 1000),
  validate({ params: z.object({ code: z.string().min(3).max(20) }) }),
  asyncHandler(async (req, res) => {
    const code = param(req, 'code').toUpperCase();
    const order = await prisma.order.findFirst({
      where: { code, deletedAt: null, customerId: req.auth!.sub },
      select: {
        id: true,
        dueAmount: true,
        qpayInvoiceId: true,
        qpayCargoInvoiceId: true,
        paidAmount: true,
        isLeasing: true,
        payeeKind: true,
      },
    });
    if (!order) throw notFound('Захиалга олдсонгүй.');

    const invoices: { id: string; kind: QpayAccountKind }[] = [];
    if (order.qpayInvoiceId && isQpayReady(qpayAccountForOrder(order))) {
      invoices.push({ id: order.qpayInvoiceId, kind: qpayAccountForOrder(order) });
    }
    if (order.qpayCargoInvoiceId && isQpayReady('shop')) {
      invoices.push({ id: order.qpayCargoInvoiceId, kind: 'shop' });
    }
    // Солигдсон ч QPay дээр хаагдаагүй QR-аар төлсөн байж болно.
    const replaced = await prisma.qpayInvoice.findMany({
      where: {
        ...invoicesOf(order.id), cancelledAt: null,
        id: { notIn: invoices.map((row) => row.id) }, payments: { none: { kind: 'PAYMENT' } },
      },
      orderBy: { createdAt: 'desc' },
      take: 3,
    });
    for (const row of replaced) {
      const account = row.account as QpayAccountKind;
      if (isQpayReady(account)) invoices.push({ id: row.id, kind: account });
    }

    // Зэрэг асууна: дараалуулбал хоёр дуудлага вэбийн хүлээх хугацаанаас хэтэрч болно.
    const checks = await Promise.all(invoices.map((row) => checkQpayInvoice(row.id, row.kind)));
    for (const [index, row] of invoices.entries()) {
      const check = checks[index]!;
      if (check.paid && check.paidAmount > 0) {
        await applyQpayPayment(
          order.id,
          row.id,
          check.paidAmount,
          check.paymentIds[0],
          row.kind === 'leasing' ? 'system:leasing-qpay' : 'system:qpay',
        );
      }
    }

    const fresh = await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
      select: { dueAmount: true, paidAmount: true },
    });

    res.json({
      data: {
        paid: fresh.dueAmount <= 0,
        paidAmount: fresh.paidAmount,
        invoiceId: order.qpayInvoiceId,
      },
    });
  }),
);

/**
 * GET|POST /api/orders/qpay/callback — QPay callback.
 * Зөвхөн callback ирсний дараа POST /v2/payment/check дуудна.
 */
function pickId(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

async function qpayCallbackHandler(req: {
  query: Record<string, unknown>;
  body: unknown;
  res: { status: (n: number) => { send: (b: string) => void; json: (b: unknown) => void } };
  kind: QpayAccountKind;
}): Promise<void> {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const invoiceId =
    pickId(body.invoice_id) ||
    pickId(req.query.invoice_id) ||
    null;
  const paymentId =
    pickId(body.payment_id) ||
    pickId(body.qpay_payment_id) ||
    pickId(req.query.payment_id) ||
    pickId(req.query.qpay_payment_id) ||
    null;

  let resolvedInvoiceId = invoiceId;
  if (!resolvedInvoiceId && paymentId && isQpayReady(req.kind)) {
    try {
      const payment = await getQpayPayment(paymentId, req.kind);
      resolvedInvoiceId = payment.invoiceId;
    } catch (e) {
      console.error(`[qpay:${req.kind}] callback payment lookup failed`, e);
      req.res.status(503).send('RETRY');
      return;
    }
  }

  if (!resolvedInvoiceId) {
    req.res.status(200).send('SUCCESS');
    return;
  }

  if (!isQpayReady(req.kind)) {
    req.res.status(503).send('RETRY');
    return;
  }

  let order = await findOrderByQpayInvoice(resolvedInvoiceId);
  if (!order) {
    await reconcileUncertainSettlementInvoice(resolvedInvoiceId);
    order = await findOrderByQpayInvoice(resolvedInvoiceId);
  }

  if (!order) {
    // Захиалгын invoice хадгалагдахаас өмнөх callback, эсвэл тооцооны timeout.
    // QPay дахин оролдоно. Тооцооны мөнгө lookup/resume/cancel дээр бүртгэгдэнэ.
    // Үнэхээр төлөгдсөн бол эзэн нь олдтол хүнд харагдана.
    try {
      const check = await checkQpayInvoice(resolvedInvoiceId, req.kind);
      if (check.paid && check.paidAmount > 0) {
        await flagUnrecordedQpay({
          orderId: null, invoiceId: resolvedInvoiceId, amount: check.paidAmount, reference: check.paymentIds[0] ?? paymentId,
          reason: 'Манайд бүртгэлгүй QPay нэхэмжлэл төлөгдсөн. QPay-ийн хуулгаас эзнийг нь шалгана уу.',
          actor: req.kind === 'leasing' ? 'system:leasing-qpay' : 'system:qpay',
        });
      }
    } catch (e) {
      console.error(`[qpay:${req.kind}] эзэнгүй нэхэмжлэл шалгагдсангүй`, e);
    }
    req.res.status(503).send('RETRY');
    return;
  }
  // Мэдэгдэл аль хаягаар ирсэн нь хамаагүй: мөнгийг нэхэмжлэл үүсгэсэн данснаас нь QPay-ээс өөрсдөө шалгана.
  const account = order.qpayAccount;
  {
    try {
      const check = await checkQpayInvoice(resolvedInvoiceId, account);
      if (check.paid && check.paidAmount > 0) {
        await applyQpayPayment(
          order.id,
          resolvedInvoiceId,
          check.paidAmount,
          check.paymentIds[0] ?? paymentId ?? undefined,
          account === 'leasing' ? 'system:leasing-qpay' : 'system:qpay',
        );
      }
    } catch (e) {
      console.error(`[qpay:${account}] callback verify failed`, e);
      req.res.status(503).send('RETRY');
      return;
    }
  }

  req.res.status(200).send('SUCCESS');
}
