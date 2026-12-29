import { orderTitle, TITLE_ITEMS } from '../lib/orderWords.js';
import { REAL_PAYMENT } from '../lib/realPayment.js';
import type { PaymentMethod, Prisma } from '@prisma/client';
import { addDays, startOfUbDay, ubDateString } from '../lib/date.js';
import { forbidden } from '../lib/errors.js';
import { prisma } from '../prisma.js';

const METHODS = ['CARD', 'CASH', 'BANK_TRANSFER', 'QPAY'] as const satisfies PaymentMethod[];
type Sum = { count: number; amount: number; refundCount: number; refundAmount: number };
const none = (): Sum => ({ count: 0, amount: 0, refundCount: 0, refundAmount: 0 });
const AUTO = 'Автоматаар';

/**
 * «Өнөөдрийн касс»: төлбөрийн дэвтрийн өнөөдрийн мөрүүдийг арга, бүртгэсэн хүнээр нь нийлүүлсэн харагдац. Өөрөө мөнгө бүртгэдэггүй тул
 * тайланд давхардахгүй. Зөвхөн дэлгүүрийн мөнгө: лизингийн данс руу орсон нь энд гарахгүй.
 */
export async function todayCashbox(role: string | undefined, actor: string, now = new Date()) {
  // OWNER бүгдийг харна, гэхдээ төлбөр бүртгэхгүй (`assertMayCollect`).
  if (role !== 'ADMIN' && role !== 'OWNER' && role !== 'STAFF') throw forbidden('Өнөөдрийн кассыг ADMIN, OWNER, STAFF харна.');
  const from = startOfUbDay(now), own = role === 'STAFF';
  const where = {
    createdAt: { gte: from, lt: addDays(from, 1) },
    OR: [{ payeeKind: 'SHOP' }, { payeeKind: null, order: { isLeasing: false, payeeKind: 'SHOP' } }],
    ...(own && { actor }),
  } satisfies Prisma.PaymentWhereInput;
  const [groups, rows] = await Promise.all([
    prisma.payment.groupBy({ by: ['actor', 'method', 'kind'], where: { ...where, ...REAL_PAYMENT }, _count: { _all: true }, _sum: { amount: true } }),
    // QPay-ийн мөр олон, захиалга дээрээ байгаа: энд гараар бүртгэснийг л жагсаана. Буруу бүртгэснийг тэмдэглээд харуулна, дүнд орохгүй.
    prisma.payment.findMany({ where: { ...where, correctsId: null, method: { not: 'QPAY' } }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], take: 200, select: { id: true, kind: true, method: true, amount: true, actor: true, createdAt: true, correction: { select: { id: true } }, order: { select: { id: true, code: true, createdAt: true, items: TITLE_ITEMS, customer: { select: { name: true, phone: true } } } } } }),
  ]);
  const ids = [...new Set([...groups, ...rows].map((row) => row.actor))].filter((name) => name.startsWith('admin:')).map((name) => name.slice(6));
  const names = new Map((ids.length ? await prisma.adminUser.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : []).map((admin) => [`admin:${admin.id}`, admin.name]));
  const by = (name: string) => names.get(name) ?? AUTO;

  const total = new Map<PaymentMethod, Sum>(METHODS.map((method) => [method, none()])), people = new Map<string, Map<PaymentMethod, Sum>>();
  const add = (into: Map<PaymentMethod, Sum>, row: (typeof groups)[number]) => {
    const sum = into.get(row.method) ?? none(), amount = row._sum.amount ?? 0;
    if (row.kind === 'PAYMENT') { sum.count += row._count._all; sum.amount += amount; }
    else { sum.refundCount += row._count._all; sum.refundAmount += amount; }
    into.set(row.method, sum);
  };
  for (const row of groups) {
    add(total, row);
    const person = people.get(by(row.actor)) ?? new Map<PaymentMethod, Sum>();
    people.set(by(row.actor), person);
    add(person, row);
  }
  const list = (sums: Map<PaymentMethod, Sum>) => [...sums].map(([method, sum]) => ({ method, ...sum }));
  return {
    date: ubDateString(now), own, methods: list(total),
    people: own ? [] : [...people].map(([name, sums]) => ({ name, methods: list(sums) })).sort((a, b) => Number(a.name === AUTO) - Number(b.name === AUTO) || a.name.localeCompare(b.name, 'mn')),
    rows: rows.map((row) => ({ id: row.id, at: row.createdAt.toISOString(), kind: row.kind, method: row.method, amount: row.amount, corrected: row.correction !== null, by: by(row.actor), orderId: row.order.id, orderCode: row.order.code, title: orderTitle(row.order), name: row.order.customer.name?.trim() || row.order.customer.phone })),
  };
}
