import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../prisma.js';
import { conflict, notFound } from '../../lib/errors.js';
import { actorOf } from '../../middleware/auth.js';
import { asyncHandler, param, validate } from '../../middleware/validate.js';
import { OPEN_COMBINED } from '../../integrations/qpay/combined.js';
import { assertLeasingOrderMoneyWrite } from '../../modules/leasing/guards.js';
import {
  applyQpayPayment,
  cancelStoredQpayInvoice,
  checkQpayInvoice,
  isQpayReady,
  listInvoicePayments,
  leasingQpayPublicStatus,
  qpayAccountForOrder,
  qpayPublicStatus,
  reverseQpayPayment,
} from '../../services/qpay.js';

/**
 * Захиалга дээрх QPay — /api/admin/orders/:id/qpay
 * Нэхэмжлэл шалгах, цуцлах, тухайн invoice-ийн төлбөрийн жагсаалт.
 */
export const adminOrderQpayRouter = Router({ mergeParams: true });

const idParams = z.object({ id: z.string().min(1) });

async function loadOrder(orderId: string) {
  const order = await prisma.order.findFirst({
    where: { id: orderId, deletedAt: null },
    select: {
      id: true,
      code: true,
      dueAmount: true,
      paidAmount: true,
      qpayInvoiceId: true,
      qpayInvoiceAt: true,
      isLeasing: true,
      payeeKind: true,
    },
  });
  if (!order) throw notFound('Захиалга олдсонгүй.');
  return order;
}

/** Энэ захиалгыг агуулсан, төлөгдөж болох нийтийн QR. Нэг захиалгад нэгээс илүү байхгүй: шинэ нь хуучныг хаадаг. */
async function openCombined(orderId: string) {
  const row = await prisma.qpayInvoice.findFirst({
    where: { ...OPEN_COMBINED, shares: { some: { orderId } } }, orderBy: { createdAt: 'desc' },
    include: { shares: { select: { orderId: true, amount: true, order: { select: { code: true } } } } },
  });
  return row && { invoiceId: row.id, invoiceAt: row.createdAt.toISOString(), amount: row.amount, share: row.shares.find((share) => share.orderId === orderId)!.amount, orderCodes: row.shares.map((share) => share.order.code) };
}

async function loadOrderForQpayWrite(
  orderId: string,
  auth: { sub: string; role?: string },
) {
  await assertLeasingOrderMoneyWrite(orderId, auth);
  return loadOrder(orderId);
}

adminOrderQpayRouter.get(
  '/',
  validate({ params: idParams }),
  asyncHandler(async (req, res) => {
    const order = await loadOrder(param(req, 'id'));
    const kind = qpayAccountForOrder(order);
    const status = kind === 'leasing' ? leasingQpayPublicStatus() : qpayPublicStatus();
    res.json({
      data: {
        ...status,
        invoiceId: order.qpayInvoiceId,
        invoiceAt: order.qpayInvoiceAt?.toISOString() ?? null,
        dueAmount: order.dueAmount,
        paidAmount: order.paidAmount,
        orderCode: order.code,
        account: kind,
        combined: await openCombined(order.id),
      },
    });
  }),
);

/** Нэг удаа payment/check хийж, төлсөн бол дэвтэрт бичнэ. Poll хийхгүй. */
adminOrderQpayRouter.post(
  '/check',
  validate({ params: idParams }),
  asyncHandler(async (req, res) => {
    const order = await loadOrderForQpayWrite(param(req, 'id'), {
      sub: req.auth?.sub ?? '',
      role: req.auth?.role,
    });
    // Захиалгын өөрийнх нь QR байхгүй бол түүнийг агуулсан нийтийнхийг шалгана.
    const combined = order.qpayInvoiceId ? null : await openCombined(order.id), invoiceId = order.qpayInvoiceId ?? combined?.invoiceId;
    if (!invoiceId) throw conflict('QPay нэхэмжлэл алга.');
    const kind = combined ? 'shop' : qpayAccountForOrder(order);
    if (!isQpayReady(kind)) throw conflict('QPay одоогоор идэвхжээгүй.', { code: 'QPAY_NOT_READY' });

    const check = await checkQpayInvoice(invoiceId, kind);
    let recorded = false;
    if (check.paid && check.paidAmount > 0) {
      recorded = await applyQpayPayment(
        order.id,
        invoiceId,
        check.paidAmount,
        check.paymentIds[0],
        actorOf(req),
      );
    }

    res.json({
      data: {
        ...check,
        recorded,
        invoiceId,
      },
    });
  }),
);

adminOrderQpayRouter.get(
  '/payments',
  validate({ params: idParams }),
  asyncHandler(async (req, res) => {
    const order = await loadOrder(param(req, 'id'));
    if (!order.qpayInvoiceId) {
      res.json({ data: { count: 0, rows: [] } });
      return;
    }
    const kind = qpayAccountForOrder(order);
    if (!isQpayReady(kind)) throw conflict('QPay одоогоор идэвхжээгүй.', { code: 'QPAY_NOT_READY' });

    res.json({ data: await listInvoicePayments(order.qpayInvoiceId, kind) });
  }),
);

adminOrderQpayRouter.delete(
  '/invoice',
  validate({ params: idParams }),
  asyncHandler(async (req, res) => {
    const order = await loadOrderForQpayWrite(param(req, 'id'), {
      sub: req.auth?.sub ?? '',
      role: req.auth?.role,
    });
    const result = await cancelStoredQpayInvoice(order.id, actorOf(req));
    res.json({ data: result });
  }),
);

const paymentParams = idParams.extend({ paymentId: z.string().trim().min(1).max(80) });

adminOrderQpayRouter.post(
  '/payments/:paymentId/cancel',
  validate({ params: paymentParams }),
  asyncHandler(async (req, res) => {
    const order = await loadOrderForQpayWrite(param(req, 'id'), {
      sub: req.auth?.sub ?? '',
      role: req.auth?.role,
    });
    const result = await reverseQpayPayment({
      paymentId: param(req, 'paymentId'),
      mode: 'cancel',
      actor: actorOf(req),
      kind: qpayAccountForOrder(order),
      expectedOrderId: order.id,
    });
    res.json({ data: result });
  }),
);

adminOrderQpayRouter.post(
  '/payments/:paymentId/refund',
  validate({ params: paymentParams }),
  asyncHandler(async (req, res) => {
    const order = await loadOrderForQpayWrite(param(req, 'id'), {
      sub: req.auth?.sub ?? '',
      role: req.auth?.role,
    });
    const result = await reverseQpayPayment({
      paymentId: param(req, 'paymentId'),
      mode: 'refund',
      actor: actorOf(req),
      kind: qpayAccountForOrder(order),
      expectedOrderId: order.id,
    });
    res.json({ data: result });
  }),
);
