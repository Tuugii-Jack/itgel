import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { audit } from '../../lib/audit.js';
import { conflict, notFound } from '../../lib/errors.js';
import { leasingFeeHold } from '../../lib/leasing.js';
import { lockOrders } from '../../lib/orderLock.js';
import { goodsLabel, qpayDescription } from '../../lib/orderWords.js';
import { lockedTransaction } from '../../lib/retryDeadlock.js';
import { prisma } from '../../prisma.js';
import {
  applyQpayPayment, cancelQpayInvoice, checkQpayInvoice, closeReplacedInvoices, createQpayInvoice, isQpayReady, qpayPublicStatus, racedInvoices, type QpayInvoice,
} from '../../services/qpay.js';
import { COMBINED } from '../../integrations/qpay/combined.js';
import { shopShareOf } from '../../services/money.js';
import { syncOrdersStorageFees } from '../../services/storageFee.js';
import { assertCartPayable } from './cart.js';

/** Нэг QR-т багтах захиалга. */
export const MAX_COMBINED = 50;
const REPLACED_CANCEL_MS = 4_000;
const ORDER = { items: { orderBy: { id: 'asc' }, select: { nameSnapshot: true, cancelledAt: true } }, customer: { select: { name: true, phone: true } } } satisfies Prisma.OrderInclude;
type Row = Prisma.OrderGetPayload<{ include: typeof ORDER }>;
type Share = { orderId: string; code: string; name: string; amount: number; purpose: 'ORDER' | 'CARGO' };

/** Захиалга бүрийн дэлгүүрийн дансанд төлөх хэсэг. Дүнг зөвхөн энд, сангаас бодно. */
function sharesOf(orders: Row[]): Share[] {
  return orders.map((order) => {
    const name = goodsLabel(order.items), share = shopShareOf(order);
    if (!share || leasingFeeHold(order)) throw conflict(`«${name}» лизингийн дансанд төлөгдөнө. Тусад нь төлнө үү.`, { code: 'OTHER_ACCOUNT', orderCode: order.code });
    if (order.status === 'CANCELLED') throw conflict(`«${name}» захиалга цуцлагдсан байна.`, { code: 'ORDER_CHANGED', orderCode: order.code });
    if (share.amount <= 0) throw conflict(`«${name}» төлөгдсөн байна. Хуудсаа шинэчилнэ үү.`, { code: 'ORDER_CHANGED', orderCode: order.code });
    return { orderId: order.id, code: order.code, name, ...share };
  });
}
const same = (a: Share[], b: Share[]) => a.length === b.length && a.every((row) => b.some((other) => other.orderId === row.orderId && other.amount === row.amount && other.purpose === row.purpose));

export type CombinedView = { invoiceId: string; amount: number; createdAt: string | null; shares: { code: string; name: string; amount: number }[] };

/**
 * Хэд хэдэн захиалгын дэлгүүрийн дансны төлбөрийг нэг QR-аар. Зөвхөн нэвтэрсэн хүний өөрийнх. Дараалал: хуучин QR-уудыг хаана → шинийг
 * үүсгэнэ → захиалгуудын түгжээн дотор дүн хэвээр эсэхийг шалгаж бүртгэнэ. Энэ хооронд өөр цонх QR гаргасан бол сүүлийнх нь үлдэнэ.
 */
export async function issueCombinedQr(customerId: string, codes: string[]): Promise<CombinedView & Pick<QpayInvoice, 'qrText' | 'qrImage' | 'shortUrl' | 'urls'>> {
  const wanted = [...new Set(codes.map((code) => code.toUpperCase()))];
  const load = (db: Pick<Prisma.TransactionClient, 'order'>) => db.order.findMany({ where: { code: { in: wanted }, customerId, deletedAt: null }, include: ORDER, orderBy: { id: 'asc' } });
  let orders = await load(prisma);
  // Өөр хүнийх, байхгүй код нэг нь ч холилдсон бол бүхэлдээ татгалзана.
  if (orders.length !== wanted.length) throw notFound('Захиалга олдсонгүй.');
  const ids = orders.map((order) => order.id);
  // Өчигдөр сонгоод өнөөдөр төлж байгаа: агуулахын хураамж нь өнөөдрийнх.
  if ((await syncOrdersStorageFees(ids)) > 0) orders = await load(prisma);
  const shares = sharesOf(orders);
  for (const id of ids) await assertCartPayable(id);
  if (!isQpayReady('shop')) throw conflict('QPay одоогоор идэвхжээгүй.', { code: 'QPAY_NOT_READY', ...qpayPublicStatus() });
  const tried = await closeReplacedInvoices(shares, { deadlineMs: REPLACED_CANCEL_MS });

  const amount = shares.reduce((sum, share) => sum + share.amount, 0);
  const invoice = await createQpayInvoice({ orderCode: `IT-${randomUUID().slice(0, 8)}`, amount, description: qpayDescription('Итгэл', orders[0]!.customer, orders.flatMap((order) => order.items)) }, 'shop');

  const { live, raced } = await lockedTransaction(async (tx) => {
    await lockOrders(tx, ids);
    const now = await load(tx);
    let current: Share[] = [];
    try { current = now.length === wanted.length ? sharesOf(now) : []; } catch { /* өөрчлөгдсөн: доор хаана */ }
    // Бүртгэлийг заавал үлдээнэ: энэ QR-аар мөнгө орвол аль захиалгынх, хэд болох нь мэдэгдэнэ.
    await tx.qpayInvoice.create({ data: { id: invoice.invoiceId, account: 'shop', purpose: COMBINED, amount: invoice.amount, shares: { create: shares.map(({ orderId, amount: part, purpose }) => ({ orderId, amount: part, purpose })) } } });
    if (!same(shares, current)) return { live: false, raced: [] };
    const others = await racedInvoices(tx, shares, invoice.invoiceId, tried);
    await audit({ actor: `customer:${customerId}`, action: 'QPAY_INVOICE', entity: 'Customer', entityId: customerId, after: { invoiceId: invoice.invoiceId, amount, purpose: COMBINED, account: 'shop', orders: shares.map(({ code, amount: part, purpose }) => ({ code, amount: part, purpose })) } }, tx);
    return { live: true, raced: others };
  });
  if (!live) {
    const closed = await cancelQpayInvoice(invoice.invoiceId, { silent: true, kind: 'shop', deadlineMs: REPLACED_CANCEL_MS });
    if (closed) await prisma.qpayInvoice.updateMany({ where: { id: invoice.invoiceId, cancelledAt: null }, data: { cancelledAt: new Date() } });
    throw conflict('Захиалгын дүн энэ хооронд өөрчлөгдсөн. Хуудсаа шинэчлээд дахин төлнө үү.', { code: 'ORDER_CHANGED' });
  }
  if (raced.length > 0) await closeReplacedInvoices(shares, { deadlineMs: REPLACED_CANCEL_MS, only: raced });
  return {
    invoiceId: invoice.invoiceId, amount: invoice.amount, createdAt: new Date().toISOString(), qrText: invoice.qrText, qrImage: invoice.qrImage, shortUrl: invoice.shortUrl, urls: invoice.urls,
    shares: shares.map(({ code, name, amount: part }) => ({ code, name, amount: part })),
  };
}

/** «Төлбөр шалгах»: QPay-ээс нэг удаа асууна. `open` — энэ QR-аар төлж болсоор байгаа; хаагдсан бол дэлгэц шинийг гаргана. */
export async function verifyCombinedQr(customerId: string, invoiceId: string): Promise<{ paid: boolean; paidAmount: number; open: boolean }> {
  const find = () => prisma.qpayInvoice.findFirst({ where: { id: invoiceId, purpose: COMBINED, shares: { some: { order: { customerId } } } }, include: { payments: { where: { kind: 'PAYMENT' }, select: { amount: true } } } });
  const seen = await find();
  if (!seen) throw notFound('Нэхэмжлэл олдсонгүй.');
  if (isQpayReady('shop')) {
    const check = await checkQpayInvoice(invoiceId, 'shop');
    if (check.paid && check.paidAmount > 0) await applyQpayPayment('', invoiceId, check.paidAmount, check.paymentIds[0], 'system:qpay');
  }
  const now = (await find())!, paidAmount = now.payments.reduce((sum, payment) => sum + payment.amount, 0);
  return { paid: paidAmount >= now.amount, paidAmount, open: !now.cancelledAt && paidAmount === 0 };
}
