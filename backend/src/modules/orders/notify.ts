import type { Order } from '@prisma/client';
import { goodsLabel } from '../../lib/orderWords.js';
import { prisma } from '../../prisma.js';
import { mailTemplates, sendMail } from '../../services/mail.js';
import { isProductPaid } from '../../services/money.js';

/** «Төлбөр орлоо» и-мэйл. ADMIN дутуу төлбөртэй оруулсан бол үлдэгдлийг нь хэлнэ. `notifyPayment` асаалттай үед. */
export async function notifyOrderPlaced(order: Order): Promise<boolean> {
  const customer = await prisma.customer.findUnique({ where: { id: order.customerId } });
  if (!customer?.email || !customer.notifyPayment) return false;

  const items = await prisma.orderItem.findMany({ where: { orderId: order.id }, orderBy: { id: 'asc' }, select: { nameSnapshot: true, cancelledAt: true } });
  const template = mailTemplates.orderPlaced(goodsLabel(items), customer.name, isProductPaid(order) ? 0 : order.dueAmount);
  const sent = await sendMail({
    to: customer.email,
    subject: template.subject,
    text: template.text,
    html: template.html,
  });
  if (!sent.ok) {
    console.warn(`[mail] ${order.code} захиалсан и-мэйл илгээгдсэнгүй: ${sent.code}`);
    return false;
  }
  return true;
}
