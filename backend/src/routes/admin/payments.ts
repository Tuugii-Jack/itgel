import { Router } from 'express';
import { z } from 'zod';
import { MAX_INT } from '../../lib/inputs.js';
import { prisma } from '../../prisma.js';
import { readCheckoutIdempotencyKey } from '../../lib/checkoutIdempotency.js';
import { forbidden, notFound } from '../../lib/errors.js';
import { leasingPayeeSums } from '../../lib/money.js';
import { isOwnerRole } from '../../lib/adminRoles.js';
import {
  isMixedLeasingResale,
  leasingResaleMoneyShare,
} from '../../lib/leasingAccess.js';
import { actorOf } from '../../middleware/auth.js';
import { asyncHandler, param, validate } from '../../middleware/validate.js';
import { assertLeasingOrderMoneyWrite } from '../../modules/leasing/guards.js';
import { loadOrderTotals, PAYMENT_STATE_LABEL, paymentState } from '../../services/money.js';
import { cancelOrderItem, listPayments, recordManualRefund, serializePayment } from '../../services/payments.js';
import { manualBankRecipients } from '../../services/manualBankPayment.js';
import { recordManualPayment } from '../../modules/orders/manualPayment.js';
import { correctPayment, isManualPayment, previewCorrection } from '../../modules/orders/paymentCorrection.js';
import { readActorIdempotencyKey } from '../../lib/actorIdempotency.js';

/**
 * Төлбөрийн дэвтэр — /api/admin/orders/:id дээр залгагдана.
 * Мөнгө орсныг бүртгэх, буцаалт хийх, захиалгын мөр цуцлах.
 */
export const adminPaymentsRouter = Router({ mergeParams: true });

const idParams = z.object({ id: z.string().min(1) });

const methodEnum = z.enum(['BANK_TRANSFER', 'CASH', 'CARD', 'QPAY', 'OTHER']);

async function loadLiveOrder(orderId: string, opts: { includeDeleted?: boolean } = {}) {
  const order = await prisma.order.findFirst({
    where: { id: orderId, ...(opts.includeDeleted ? {} : { deletedAt: null }) },
    select: { id: true, isLeasing: true, payeeKind: true, status: true, debtClosedAt: true, deletedAt: true },
  });
  if (!order) throw notFound('Захиалга олдсонгүй.');
  return order;
}

/** Захиалгын төлбөрийн түүх ба одоогийн байдал. */
adminPaymentsRouter.get(
  '/',
  validate({ params: idParams }),
  asyncHandler(async (req, res) => {
    const orderId = param(req, 'id');
    const { syncOrderStorageFee } = await import('../../services/storageFee.js');
    await syncOrderStorageFee(orderId);
    // Устгасан захиалгад хоцорч орсон мөнгийг харах боломжтой байна (зөвхөн унших).
    const order = await loadLiveOrder(orderId, { includeDeleted: true });
    const [payments, totals] = await Promise.all([
      listPayments(orderId),
      loadOrderTotals(orderId),
    ]);
    let scopedTotals = totals;
    let scopedPayments = payments;
    let maxRefundable = Math.max(0, totals.netPaid);
    let mixedOwnership = false;
    let attributedMoney = false;
    let unallocatedPaid = 0;
    let unallocatedRefunded = 0;
    const leasingPortal = req.baseUrl.startsWith('/api/leasing/');
    if (leasingPortal || req.auth?.role === 'LEASING') {
      const items = await prisma.orderItem.findMany({
        where: { orderId },
        select: {
          qty: true,
          unitPrice: true,
          cancelledAt: true,
          round: { select: { ownerKind: true, ownerAdminId: true } },
        },
      });
      const leasingSums = leasingPayeeSums(
        payments.map((payment) => ({
          kind: payment.kind,
          payeeKind: payment.payeeKind ?? null,
          amount: payment.amount,
          correctsId: payment.correctsId,
        })),
      );
      maxRefundable = Math.max(0, leasingSums.paid - leasingSums.refunded);
      if (req.auth?.role === 'LEASING' && isMixedLeasingResale(order, items)) {
        mixedOwnership = true;
        attributedMoney = true;
        const share = leasingResaleMoneyShare({
          ownerAdminId: req.auth.sub,
          items,
          paidAmount: leasingSums.paid,
          refundedAmount: leasingSums.refunded,
          dueAmount: totals.dueAmount,
        });
        scopedTotals = {
          ...totals,
          subtotal: share.ownSubtotal,
          paidAmount: share.paidAmount,
          refundedAmount: share.refundedAmount,
          netPaid: share.paidAmount - share.refundedAmount,
          dueAmount: share.dueAmount,
          total: share.ownSubtotal + totals.storageFee + totals.cargoFee + totals.leasingFee,
        };
        unallocatedPaid = share.unallocatedPaid;
        unallocatedRefunded = share.unallocatedRefunded;
        scopedPayments = [];
      }
    }
    const state = paymentState(scopedTotals);
    const corrected = new Set(payments.map((payment) => payment.correctsId));
    const mayRecord = req.auth?.role === 'ADMIN' && !leasingPortal;
    const staffIdOf = (actor: string) => /^(?:admin|correction):(.+)$/.exec(actor)?.[1];
    const staffIds = leasingPortal ? [] : [...new Set(payments.flatMap((payment) => staffIdOf(payment.actor) ?? []))];
    const names = new Map((staffIds.length ? await prisma.adminUser.findMany({ where: { id: { in: staffIds } }, select: { id: true, name: true } }) : []).map((admin) => [admin.id, admin.name]));

    res.json({
      data: {
        payments: scopedPayments.map((payment) => ({
          ...serializePayment(payment),
          by: names.get(staffIdOf(payment.actor) ?? '') ?? null,
          corrected: corrected.has(payment.id),
          correctable: mayRecord && isManualPayment(payment) && !corrected.has(payment.id) && !order.deletedAt && !order.debtClosedAt,
        })),
        totals: {
          subtotal: scopedTotals.subtotal,
          deliveryFee: scopedTotals.deliveryFee,
          storageFee: scopedTotals.storageFee,
          cargoFee: scopedTotals.cargoFee,
          leasingFee: scopedTotals.leasingFee,
          total: scopedTotals.total,
          paidAmount: scopedTotals.paidAmount,
          refundedAmount: scopedTotals.refundedAmount,
          netPaid: scopedTotals.netPaid,
          dueAmount: scopedTotals.dueAmount,
          writtenOffAmount: scopedTotals.writtenOffAmount,
          unallocatedPaid,
          unallocatedRefunded,
        },
        paymentState: state,
        paymentStateLabel: PAYMENT_STATE_LABEL[state],
        maxRefundable: mixedOwnership && !isOwnerRole(req.auth?.role) ? 0 : maxRefundable,
        manualPayment: {
          allowed: mayRecord && order.status !== 'CANCELLED' && !order.deletedAt && !order.debtClosedAt,
          recipients: mayRecord ? manualBankRecipients({ ...order, ...totals }) : [],
          referenceRequired: true,
        },
        mixedOwnership,
        attributedMoney,
      },
    });
  }),
);

/** Мөнгө орсныг гараар бүртгэх: карт, бэлэн, данс. */
adminPaymentsRouter.post(
  '/',
  validate({
    params: idParams,
    body: z.object({
      amount: z.coerce.number().int().min(1).max(MAX_INT, 'Дүн хэт их байна.'),
      method: methodEnum.optional(),
      reference: z.string().trim().max(120).optional(),
      note: z.string().trim().max(300).optional(),
      payeeKind: z.enum(['SHOP', 'LEASING']).optional(),
      due: z.number().int().min(0).max(MAX_INT).optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const body = req.body as {
      amount: number;
      method?: z.infer<typeof methodEnum>;
      reference?: string;
      note?: string;
      payeeKind?: 'SHOP' | 'LEASING';
      due?: number;
    };

    const method = body.method ?? 'BANK_TRANSFER';
    if (req.auth?.role !== 'ADMIN' || !req.baseUrl.startsWith('/api/admin/') || method === 'QPAY' || method === 'OTHER') {
      throw forbidden('Гараар төлбөрийг зөвхөн үндсэн ADMIN бүртгэнэ. QPay төлбөрийг гараар нэмэхгүй.');
    }
    const { payment, totals, replayed } = await recordManualPayment({
      orderId: param(req, 'id'),
      amount: body.amount,
      method,
      reference: body.reference,
      note: body.note,
      payeeKind: body.payeeKind,
      due: body.due,
      key: readCheckoutIdempotencyKey(req.headers['idempotency-key']),
      role: req.auth.role,
      actorAdminId: req.auth.sub,
    });

    res.status(replayed ? 200 : 201).json({
      data: { payment: serializePayment(payment), totals, replayed },
    });
  }),
);

const correctionParams = idParams.extend({ paymentId: z.string().min(1) });
const assertShopPortal = (baseUrl: string) => {
  if (!baseUrl.startsWith('/api/admin/')) throw forbidden('Гараар төлбөрийг зөвхөн үндсэн ADMIN бүртгэнэ.');
};

/** «Буруу бүртгэсэн» дарахын өмнө: залруулбал үлдэгдэл, олгосон бараа, лизингийн тооцоо ямар болох. */
adminPaymentsRouter.get(
  '/:paymentId/correction',
  validate({ params: correctionParams }),
  asyncHandler(async (req, res) => {
    assertShopPortal(req.baseUrl);
    res.json({ data: await previewCorrection(param(req, 'id'), param(req, 'paymentId'), req.auth?.role) });
  }),
);

/** Гараар буруу бүртгэсэн төлбөрт эсрэг мөр нэмнэ. */
adminPaymentsRouter.post(
  '/:paymentId/correction',
  validate({
    params: correctionParams,
    body: z.object({
      reason: z.string().trim().min(1, 'Шалтгаанаа бичнэ үү.').max(300),
      seen: z.object({ dueAfter: z.number().int(), handedQty: z.number().int(), courierQty: z.number().int(), settled: z.boolean(), toCart: z.boolean().optional() }),
    }),
  }),
  asyncHandler(async (req, res) => {
    assertShopPortal(req.baseUrl);
    const body = req.body as { reason: string; seen: Parameters<typeof correctPayment>[0]['seen'] };
    const { payment, totals } = await correctPayment({
      orderId: param(req, 'id'), paymentId: param(req, 'paymentId'), ...body, role: req.auth?.role, actorAdminId: req.auth!.sub, key: readActorIdempotencyKey(req.headers['idempotency-key']),
    });
    res.status(201).json({ data: { payment: serializePayment(payment), totals } });
  }),
);

/** Буцаалт бүртгэх. Цэвэр орлогоос хэтэрвэл 409. */
adminPaymentsRouter.post(
  '/refunds',
  validate({
    params: idParams,
    body: z.object({
      amount: z.coerce.number().int().min(1).max(MAX_INT, 'Дүн хэт их байна.'),
      method: methodEnum.optional(),
      reference: z.string().trim().max(120).optional(),
      note: z.string().trim().max(300).optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const body = req.body as {
      amount: number;
      method?: z.infer<typeof methodEnum>;
      reference?: string;
      note?: string;
    };

    const order = await assertLeasingOrderMoneyWrite(param(req, 'id'), {
      sub: req.auth?.sub ?? '',
      role: req.auth?.role,
    });

    // Түлхүүргүй бол хуучин нээлттэй хуудас: өмнөхөөрөө.
    const key = readCheckoutIdempotencyKey(req.headers['idempotency-key']);
    const { payment, totals } = await recordManualRefund({
      orderId: order.id,
      amount: body.amount,
      method: body.method,
      reference: body.reference ?? null,
      note: body.note ?? null,
      actor: actorOf(req),
      payeeKind: order.isLeasing || order.payeeKind === 'LEASING' ? 'LEASING' : 'SHOP',
    }, req.auth?.role, key ? { actorId: req.auth!.sub, key } : undefined);

    res.status(201).json({
      data: { payment: serializePayment(payment), totals },
    });
  }),
);

/** Захиалгын нэг мөрийг цуцлах. */
adminPaymentsRouter.post(
  '/items/:itemId/cancel',
  validate({
    params: idParams.extend({ itemId: z.string().min(1) }),
    body: z
      .object({
        reason: z.string().trim().max(300).optional(),
        /** Мөрийн дүнг автоматаар буцаах эсэх. Анхдагчаар тийм. */
        refund: z.boolean().default(true),
      })
      .default({ refund: true }),
  }),
  asyncHandler(async (req, res) => {
    const body = req.body as { reason?: string; refund: boolean };
    const order =
      body.refund || req.auth?.role === 'LEASING'
        ? await assertLeasingOrderMoneyWrite(param(req, 'id'), {
            sub: req.auth?.sub ?? '',
            role: req.auth?.role,
          })
        : await loadLiveOrder(param(req, 'id'));

    const result = await cancelOrderItem({
      orderId: order.id,
      itemId: param(req, 'itemId'),
      reason: body.reason ?? null,
      refund: body.refund,
      actor: actorOf(req),
      role: req.auth?.role,
    });

    res.json({
      data: {
        totals: result.totals,
        refunded: result.refunded,
        orderCancelled: result.orderCancelled,
      },
    });
  }),
);
