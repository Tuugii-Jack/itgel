import type { Order } from '@prisma/client';
import { goodsLabel } from '../../lib/orderWords.js';
import { prisma } from '../../prisma.js';
import { mailTemplates, sendMail } from '../../services/mail.js';

/** Захиалга баталгаажсан тухай и-мэйл. `notifyPayment` асаалттай үед. */
export async function notifyOrderConfirmed(order: Order): Promise<boolean> {
  const customer = await prisma.customer.findUnique({ where: { id: order.customerId } });
  if (!customer?.email || !customer.notifyPayment) return false;

  const items = await prisma.orderItem.findMany({ where: { orderId: order.id }, orderBy: { id: 'asc' }, select: { nameSnapshot: true, cancelledAt: true } });
  const template = mailTemplates.orderConfirmed(goodsLabel(items), customer.name);
  const sent = await sendMail({
    to: customer.email,
    subject: template.subject,
    text: template.text,
    html: template.html,
  });
  if (!sent.ok) {
    console.warn(`[mail] ${order.code} баталгаажилт илгээгдсэнгүй: ${sent.code}`);
    return false;
  }
  return true;
}
