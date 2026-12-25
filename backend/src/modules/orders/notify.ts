import type { Order } from '@prisma/client';
import { arrivalSmsEligibility, type ArrivalSmsItem } from '../../lib/arrivalSms.js';
import { prisma } from '../../prisma.js';
import { mailTemplates, sendMail } from '../../services/mail.js';
import { assertSmsText } from '../../lib/smsCompose.js';
import { smsTemplates } from '../../services/sms.js';
import { dispatchSms, hasOpenDispatch } from '../../services/smsDispatch.js';

/** Захиалга баталгаажсан тухай и-мэйл. `notifyPayment` асаалттай үед. */
export async function notifyOrderConfirmed(order: Order): Promise<boolean> {
  const customer = await prisma.customer.findUnique({ where: { id: order.customerId } });
  if (!customer?.email || !customer.notifyPayment) return false;

  const template = mailTemplates.orderConfirmed(order.code, customer.name);
  const sent = await sendMail({
    to: customer.email,
    subject: template.subject,
    text: template.text,
    html: template.html,
  });
  if (!sent.ok) {
    console.warn(`[mail] ${order.code} баталгаажилт илгээгдсэнгүй: ${sent.error}`);
    return false;
  }
  return true;
}

/** Захиалга ирснийг мэдэгдэх SMS. Админ товчоор л илгээнэ. Хүлээн авсан үед arrivalNotifiedAt тавина. */
export async function notifyArrival(
  order: Order & { items?: ArrivalSmsItem[]; customer?: { phone: string | null } },
  opts: { resend?: boolean; text?: string; confirmKey?: string } = {},
): Promise<{
  ok: boolean;
  skipped?: boolean;
  error?: string;
  status?: string;
  code?: string;
  /** Энэ дуудлагаар (эсвэл ижил `confirmKey`-гийн давталтаар) мөнгө хасагдсан SMS. Өмнөх илгээлтийнх бол `false`. */
  charged?: boolean;
}> {
  if (order.status === 'CANCELLED' || order.deletedAt) {
    return { ok: false, error: 'Цуцлагдсан эсвэл устгасан захиалга.' };
  }

  const items =
    order.items ??
    (await prisma.orderItem.findMany({
      where: { orderId: order.id },
      select: {
        cancelledAt: true,
        arrivedAt: true,
        arrivedQty: true,
        qty: true,
        handedOverAt: true,
        handedOverQty: true,
      },
    }));
  const eligible = arrivalSmsEligibility({
    deletedAt: order.deletedAt,
    status: order.status,
    items,
  });
  if (!eligible.ok) return { ok: false, error: eligible.reason };

  if (order.arrivalNotifiedAt && !opts.resend) return { ok: true, skipped: true };
  if (!opts.resend && (await hasOpenDispatch('order', order.id, 'arrival'))) {
    return { ok: true, skipped: true };
  }

  const customer = order.customer ?? await prisma.customer.findUnique({ where: { id: order.customerId }, select: { phone: true } });
  if (!customer?.phone) return { ok: false, error: 'Утасны дугаар алга.' };

  const text = opts.text ? assertSmsText(opts.text) : smsTemplates.arrived(order.code);
  const { send, blockedByEarlier } = await dispatchSms({
    channel: 'shop',
    purpose: 'arrival',
    phone: customer.phone,
    text,
    template: { type: 'order.ready', data: { orderId: order.code } },
    relatedType: 'order',
    relatedId: order.id,
    resend: opts.resend,
    confirmKey: opts.confirmKey,
  });

  if (!send.accepted) {
    console.warn(`[sms] ${order.code} мэдэгдэл илгээгдсэнгүй: ${send.error}`);
    return { ok: false, error: send.error ?? 'SMS илгээгдсэнгүй.', status: send.status, code: send.code };
  }

  await prisma.order.update({
    where: { id: order.id },
    data: { arrivalNotifiedAt: new Date() },
  });
  return { ok: true, status: send.status, charged: !blockedByEarlier };
}
