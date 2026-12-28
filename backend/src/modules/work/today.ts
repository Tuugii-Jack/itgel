import { orderTitle, TITLE_ITEMS } from '../../lib/orderWords.js';
import { orderTitles } from '../orders/titles.js';
import { REAL_PAYMENT } from '../../lib/realPayment.js';
import { Prisma } from '@prisma/client';
import { prisma } from '../../prisma.js';
import { endOfUbDay, parseUbDay, startOfUbDay, ubDateString } from '../../lib/date.js';
import type { AdminRoleName } from '../../lib/adminRoles.js';
import { canAccessLeasing, canAccessStaff, canViewAllSettlements, canWriteShop, isOwnerRole } from '../../lib/adminRoles.js';
import { SHOP_STAFF_ORDER_WHERE } from '../../lib/leasing.js';
import { buildLeasingPayPlan } from '../../lib/leasing.js';
import { leasingVisibleOrderWhere, type LeasingAuth } from '../../lib/leasingAccess.js';
import { pickableQtyOf } from '../../lib/itemQty.js';
import { qtyByBatchIds } from '../batches/list.js';
import { daySummary } from '../../services/itgelSettlement.js';
import { currentLeasingPayGaps } from '../../services/settings.js';
import { alertLabel } from '../../services/paymentAlertKinds.js';
import { isVerifyBlocked, VERIFY_BLOCKED_CODES, verifyErrorText } from '../../services/verifyMn.js';

/** Мөрийг хүн, бараагаар нь нэрлэнэ: дотоод код гарахгүй. */
const ROW_ORDER = { id: true, createdAt: true, items: TITLE_ITEMS, customer: { select: { name: true, phone: true } } } as const;
const personName = (customer: { name: string | null; phone: string | null }) => customer.name?.trim() || customer.phone || 'Нэргүй';

export type TodayCardKey =
  | 'due_today'
  | 'collected_today'
  | 'unpaid_itgel'
  | 'arrived_unhanded'
  | 'short_cargo'
  | 'unlinked_batch'
  | 'money_exception'
  | 'sms_blocked'
  | 'sms_failed'
  | 'sms_unknown';

export type TodayCard = {
  key: TodayCardKey;
  label: string;
  count: number;
  amount: number | null;
  paidAmount?: number | null;
  remainingAmount?: number | null;
  href: string;
};

function smsChannelFor(portal: 'shop' | 'leasing'): 'shop' | 'leasing' {
  return portal;
}

function todayLeasingAuth(input: {
  role: AdminRoleName;
  actorId: string;
  ownerAdminId?: string | null;
}): LeasingAuth | null {
  if (!canAccessLeasing(input.role)) return null;
  if (input.role === 'OWNER' && input.ownerAdminId?.trim()) {
    return { sub: input.ownerAdminId.trim(), role: 'LEASING' };
  }
  return { sub: input.actorId, role: input.role };
}

/** ADMIN, OWNER шийдвэрлэх хуудас. Лизингийн самбар зөвхөн тооцооны зөрүүг харна. */
function opensPaymentAlerts(input: { role: AdminRoleName; portal: 'shop' | 'leasing' }): boolean {
  return input.portal === 'shop' && canViewAllSettlements(input.role);
}

function alertsHref(input: { role: AdminRoleName; portal: 'shop' | 'leasing' }): string {
  return opensPaymentAlerts(input) ? '/workspace/shop/payment-alerts' : '/workspace/shop/leasing-settlements?tab=exceptions';
}

function smsUncertainSql() {
  return Prisma.sql`(s.status = 'unknown' OR (s.status = 'pending' AND s.attempt > 1))`;
}

function leasingOrderVisibleSql(auth: LeasingAuth) {
  if (isOwnerRole(auth.role)) {
    return Prisma.sql`(
      (o."isLeasing" = true AND NOT (o.status = 'NEW' AND o."paidAmount" = 0))
      OR (o."payeeKind" = 'LEASING' AND o."isLeasing" = false)
    )`;
  }
  return Prisma.sql`(
    (
      o."isLeasing" = true
      AND NOT (o.status = 'NEW' AND o."paidAmount" = 0)
      AND o."leasingOperatorAdminId" = ${auth.sub}
    )
    OR (
      o."payeeKind" = 'LEASING'
      AND o."isLeasing" = false
      AND EXISTS (
        SELECT 1
        FROM "OrderItem" i
        JOIN "ProductRound" r ON r.id = i."roundId"
        WHERE i."orderId" = o.id
          AND i."cancelledAt" IS NULL
          AND r."ownerKind" = 'LEASING'
          AND r."ownerAdminId" = ${auth.sub}
      )
    )
  )`;
}

function leasingSmsStatusSql(status: 'failed' | 'unknown') {
  return status === 'failed' ? Prisma.sql`s.status = 'failed'` : smsUncertainSql();
}

async function countLeasingSms(auth: LeasingAuth, status: 'failed' | 'unknown'): Promise<number> {
  const rows = await prisma.$queryRaw<{ n: bigint }[]>`
    SELECT COUNT(*)::bigint AS n
    FROM "SmsDispatch" s
    INNER JOIN "Order" o ON o.id = s."relatedId" AND o."deletedAt" IS NULL
    WHERE s.channel = 'leasing'
      AND s."relatedType" = 'order'
      AND s.purpose NOT IN ('otp_login', 'otp_change')
      AND ${leasingSmsStatusSql(status)}
      AND ${leasingOrderVisibleSql(auth)}
  `;
  return Number(rows[0]?.n ?? 0);
}

async function listLeasingSms(
  auth: LeasingAuth,
  status: 'failed' | 'unknown',
  skip: number,
  take: number,
) {
  return prisma.$queryRaw<{
    id: string;
    purpose: string;
    status: string;
    relatedId: string | null;
    relatedType: string | null;
    createdAt: Date;
    error: string | null;
  }[]>`
    SELECT s.id, s.purpose, s.status, s."relatedId" AS "relatedId", s."relatedType" AS "relatedType",
           s."createdAt" AS "createdAt", s.error
    FROM "SmsDispatch" s
    INNER JOIN "Order" o ON o.id = s."relatedId" AND o."deletedAt" IS NULL
    WHERE s.channel = 'leasing'
      AND s."relatedType" = 'order'
      AND s.purpose NOT IN ('otp_login', 'otp_change')
      AND ${leasingSmsStatusSql(status)}
      AND ${leasingOrderVisibleSql(auth)}
    ORDER BY s."createdAt" DESC
    OFFSET ${skip} LIMIT ${take}
  `;
}

function shopSmsUnknownWhere(channel: 'shop' | 'leasing') {
  return {
    channel,
    purpose: { notIn: ['otp_login' as const, 'otp_change' as const] },
    OR: [
      { status: 'unknown' as const },
      { status: 'pending' as const, attempt: { gt: 1 } },
    ],
  };
}

/**
 * verify.mn-ийн данс, төслийн саад: засах хүртэл дэлгүүрийн нэг ч SMS явахгүй, нэвтрэх код ч мөн.
 * Дараагийн амжилттай илгээлтээр өөрөө арилна.
 */
async function currentSmsBlock() {
  const createdAt = { gte: new Date(Date.now() - 7 * 24 * 60 * 60_000) };
  const login = await prisma.phoneVerification.findFirst({
    where: { createdAt, OR: [{ errorCode: { in: VERIFY_BLOCKED_CODES } }, { sessionId: { not: null } }] },
    orderBy: { createdAt: 'desc' },
    select: { id: true, createdAt: true, errorCode: true },
  });
  if (login && isVerifyBlocked(login.errorCode)) {
    return { ...login, purpose: 'otp_session', status: 'failed', relatedId: null, relatedType: null, error: verifyErrorText(login.errorCode!, 'Verify') };
  }
  const last = await prisma.smsDispatch.findFirst({
    where: {
      channel: 'shop',
      createdAt,
      OR: [
        { errorCode: { in: VERIFY_BLOCKED_CODES } },
        { provider: 'verify', acceptedAt: { not: null } },
      ],
    },
    orderBy: { createdAt: 'desc' },
    select: { id: true, purpose: true, status: true, relatedId: true, relatedType: true, createdAt: true, error: true, errorCode: true },
  });
  return last && isVerifyBlocked(last.errorCode) ? last : null;
}

export async function loadTodayWork(input: {
  role: AdminRoleName;
  actorId: string;
  ownerAdminId?: string | null;
  day?: string | null;
  portal: 'shop' | 'leasing';
}): Promise<{ day: string; cards: TodayCard[] }> {
  const day = input.day ? parseUbDay(input.day) : new Date();
  const from = startOfUbDay(day);
  const to = endOfUbDay(day);
  const shop = input.portal === 'shop' && canAccessStaff(input.role);
  const leasing = input.portal === 'leasing' && canAccessLeasing(input.role);
  const ownerFilter =
    input.role === 'OWNER' && input.ownerAdminId?.trim()
      ? input.ownerAdminId.trim()
      : input.role === 'LEASING'
        ? input.actorId
        : undefined;
  const leasingAuth = leasing ? todayLeasingAuth(input) : null;
  const leasingOrderWhere = leasingAuth ? leasingVisibleOrderWhere(leasingAuth) : undefined;
  const smsChannel = smsChannelFor(input.portal);
  const gaps = leasing ? await currentLeasingPayGaps() : [];
  const dayKey = ubDateString(from);

  const tasks: Promise<TodayCard | null>[] = [];

  if (leasing) {
    tasks.push(
      (async () => {
        const orders = await prisma.order.findMany({
          where: {
            deletedAt: null,
            isLeasing: true,
            status: { not: 'CANCELLED' },
            ...(leasingOrderWhere ?? {}),
          },
          select: {
            createdAt: true,
            subtotal: true,
            leasingFee: true,
            paidAmount: true,
            refundedAmount: true,
            shopPaidAmount: true,
            isLeasing: true,
          },
        });
        let scheduled = 0;
        let paid = 0;
        let remaining = 0;
        let count = 0;
        for (const order of orders) {
          const plan = buildLeasingPayPlan({ ...order, payGaps: gaps, now: from });
          const steps = plan?.steps.filter((s) => s.dueDay === dayKey) ?? [];
          if (steps.length === 0) continue;
          count += 1;
          for (const step of steps) {
            scheduled += step.amount;
            paid += step.paidAmount;
            remaining += step.remaining;
          }
        }
        return {
          key: 'due_today' as const,
          label: 'Өнөөдөр төлөгдөх ёстой',
          count,
          amount: scheduled,
          paidAmount: paid,
          remainingAmount: remaining,
          href: '/workspace/leasing?goods=pay_due_today',
        };
      })(),
    );
  }

  if (shop || leasing) {
    tasks.push(
      (async () => {
        const payee =
          input.portal === 'leasing'
            ? { payeeKind: 'LEASING' as const }
            : { OR: [{ payeeKind: 'SHOP' as const }, { payeeKind: null }] };
        const agg = await prisma.payment.aggregate({
          where: {
            kind: 'PAYMENT',
            ...REAL_PAYMENT,
            createdAt: { gte: from, lte: to },
            ...payee,
            ...(leasingOrderWhere ? { order: leasingOrderWhere } : {}),
          },
          _sum: { amount: true },
          _count: true,
        });
        return {
          key: 'collected_today' as const,
          label: 'Өнөөдөр орсон төлбөр',
          count: agg._count,
          amount: agg._sum.amount ?? 0,
          href: shop ? '/workspace/shop?claimed=1' : '/workspace/leasing',
        };
      })(),
    );
  }

  if (canViewAllSettlements(input.role) || input.role === 'LEASING') {
    tasks.push(
      (async () => {
        const summary = await daySummary({
          ownerAdminId: ownerFilter,
          day: from,
        });
        return {
          key: 'unpaid_itgel' as const,
          label: 'Итгэлд төлөөгүй тооцоо',
          count: summary.totalUnpaidCount,
          amount: summary.totalUnpaidRemaining,
          href: '/workspace/shop/leasing-settlements?remaining=1',
        };
      })(),
    );
  }

  if (shop) {
    tasks.push(
      (async () => {
        const items = await prisma.orderItem.findMany({
          where: {
            cancelledAt: null,
            arrivedQty: { gt: 0 },
            order: { deletedAt: null, status: { not: 'CANCELLED' }, ...SHOP_STAFF_ORDER_WHERE },
          },
          select: {
            orderId: true,
            qty: true,
            arrivedQty: true,
            handedOverQty: true,
            handedOverAt: true,
            cancelledAt: true,
          },
        });
        const pickable = items.filter((item) => pickableQtyOf(item) > 0);
        const orderIds = new Set(pickable.map((item) => item.orderId));
        const pieceCount = pickable.reduce((sum, item) => sum + pickableQtyOf(item), 0);
        return {
          key: 'arrived_unhanded' as const,
          label: 'Ирсэн, олгоогүй',
          count: orderIds.size,
          amount: pieceCount,
          href: '/workspace/shop/handover',
        };
      })(),
    );
  }

  const batchCards: TodayCard[] = [];
  if (shop && (canWriteShop(input.role) || input.role === 'OWNER')) {
    const batches = await prisma.batch.findMany({
      where: { deletedAt: null },
      select: { id: true },
    });
    const qty = await qtyByBatchIds(batches.map((b) => b.id));
    let short = 0;
    let unlinked = 0;
    for (const row of qty.values()) {
      if (row.linkedQty - row.arrivedQty > 0) short += 1;
      if (row.unlinkedQty > 0) unlinked += 1;
    }
    batchCards.push(
      {
        key: 'short_cargo',
        label: 'Дутуу ачаа',
        count: short,
        amount: null,
        href: '/workspace/shop/batches?progress=mismatch',
      },
      {
        key: 'unlinked_batch',
        label: 'Холбоос дутуу багц',
        count: unlinked,
        amount: null,
        href: '/workspace/shop/batches?progress=mismatch',
      },
    );
  }

  if (canViewAllSettlements(input.role) || input.role === 'LEASING') {
    tasks.push(
      prisma.moneyException
        .count({
          where: {
            status: 'OPEN',
            ...(ownerFilter
              ? { settlementPayment: { ownerAdminId: ownerFilter } }
              : {}),
          },
        })
        .then((count) => ({
          key: 'money_exception' as const,
          label: 'Шалгах төлбөр',
          count,
          amount: null,
          href: alertsHref(input),
        })),
    );
  }

  if (smsChannel) {
    if (smsChannel === 'leasing' && leasingAuth) {
      tasks.push(
        countLeasingSms(leasingAuth, 'failed').then((count) => ({
          key: 'sms_failed' as const,
          label: 'Амжилтгүй SMS',
          count,
          amount: null,
          href: '/workspace/leasing/today?card=sms_failed',
        })),
      );
      tasks.push(
        countLeasingSms(leasingAuth, 'unknown').then((count) => ({
          key: 'sms_unknown' as const,
          label: 'Төлөв тодорхойгүй SMS',
          count,
          amount: null,
          href: '/workspace/leasing/today?card=sms_unknown',
        })),
      );
    } else {
      tasks.push(
        currentSmsBlock().then((block) => block && {
          key: 'sms_blocked' as const,
          label: 'SMS үйлчилгээ зогссон',
          count: 1,
          amount: null,
          href: '/workspace/shop/today?card=sms_blocked',
        }),
      );
      tasks.push(
        prisma.smsDispatch
          .count({
            where: {
              channel: smsChannel,
              status: 'failed',
              purpose: { notIn: ['otp_login', 'otp_change'] },
            },
          })
          .then((count) => ({
            key: 'sms_failed' as const,
            label: 'Амжилтгүй SMS',
            count,
            amount: null,
            href: '/workspace/shop/today?card=sms_failed',
          })),
      );
      tasks.push(
        prisma.smsDispatch
          .count({ where: shopSmsUnknownWhere(smsChannel) })
          .then((count) => ({
            key: 'sms_unknown' as const,
            label: 'Төлөв тодорхойгүй SMS',
            count,
            amount: null,
            href: '/workspace/shop/today?card=sms_unknown',
          })),
      );
    }
  }

  const resolved = await Promise.all(tasks);
  const cards: TodayCard[] = [...resolved.filter((row): row is TodayCard => Boolean(row)), ...batchCards];

  return { day: ubDateString(from), cards };
}

function pageMeta(total: number, page: number, pageSize: number) {
  return { total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) };
}

export async function loadTodayCardRows(input: {
  role: AdminRoleName;
  actorId: string;
  card: TodayCardKey;
  ownerAdminId?: string | null;
  page?: number;
  day?: string | null;
  portal: 'shop' | 'leasing';
}) {
  const page = Math.max(1, input.page ?? 1);
  const pageSize = 30;
  const skip = (page - 1) * pageSize;
  const smsChannel = smsChannelFor(input.portal);
  const day = input.day ? parseUbDay(input.day) : new Date();
  const from = startOfUbDay(day);
  const to = endOfUbDay(day);
  const shop = input.portal === 'shop' && canAccessStaff(input.role);
  const leasing = input.portal === 'leasing' && canAccessLeasing(input.role);
  const ownerFilter =
    input.role === 'OWNER' && input.ownerAdminId?.trim()
      ? input.ownerAdminId.trim()
      : input.role === 'LEASING'
        ? input.actorId
        : undefined;
  const leasingAuth = leasing ? todayLeasingAuth(input) : null;
  const leasingOrderWhere = leasingAuth ? leasingVisibleOrderWhere(leasingAuth) : undefined;
  const dayKey = ubDateString(from);

  if (input.card === 'sms_blocked' && shop) {
    const block = await currentSmsBlock();
    return {
      card: input.card,
      meta: pageMeta(block ? 1 : 0, page, pageSize),
      data: block && page === 1 ? [{ ...block, createdAt: block.createdAt.toISOString() }] : [],
    };
  }

  if ((input.card === 'sms_failed' || input.card === 'sms_unknown') && smsChannel) {
    const status = input.card === 'sms_failed' ? 'failed' : 'unknown';
    if (smsChannel === 'leasing' && leasingAuth) {
      const [total, rows] = await Promise.all([
        countLeasingSms(leasingAuth, status),
        listLeasingSms(leasingAuth, status, skip, pageSize),
      ]);
      return {
        card: input.card,
        meta: pageMeta(total, page, pageSize),
        data: rows.map((row) => ({
          id: row.id,
          purpose: row.purpose,
          status: row.status,
          relatedId: row.relatedId,
          relatedType: row.relatedType,
          createdAt: row.createdAt.toISOString(),
          error: row.error,
        })),
      };
    }
    const where =
      status === 'failed'
        ? {
            channel: smsChannel,
            status: 'failed' as const,
            purpose: { notIn: ['otp_login' as const, 'otp_change' as const] },
          }
        : shopSmsUnknownWhere(smsChannel);
    const [total, rows] = await Promise.all([
      prisma.smsDispatch.count({ where }),
      prisma.smsDispatch.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: pageSize,
        select: {
          id: true,
          purpose: true,
          status: true,
          relatedId: true,
          relatedType: true,
          createdAt: true,
          error: true,
        },
      }),
    ]);
    return {
      card: input.card,
      meta: pageMeta(total, page, pageSize),
      data: rows.map((row) => ({
        id: row.id,
        purpose: row.purpose,
        status: row.status,
        relatedId: row.relatedId,
        relatedType: row.relatedType,
        createdAt: row.createdAt.toISOString(),
        error: row.error,
      })),
    };
  }

  if (input.card === 'arrived_unhanded' && shop) {
    const items = await prisma.orderItem.findMany({
      where: {
        cancelledAt: null,
        arrivedQty: { gt: 0 },
        order: { deletedAt: null, status: { not: 'CANCELLED' }, ...SHOP_STAFF_ORDER_WHERE },
      },
      select: {
        orderId: true,
        qty: true,
        arrivedQty: true,
        handedOverQty: true,
        handedOverAt: true,
        cancelledAt: true,
        order: { select: { id: true, status: true, arrivedAt: true, customerId: true, customer: { select: { name: true, phone: true } } } },
      },
    });
    const byOrder = new Map<string, { id: string; customerId: string; title: string; status: string; at: string | null; pieces: number }>();
    for (const item of items) {
      const pieces = pickableQtyOf(item);
      if (pieces <= 0) continue;
      const current = byOrder.get(item.orderId);
      if (current) current.pieces += pieces;
      else {
        byOrder.set(item.orderId, {
          id: item.order.id,
          customerId: item.order.customerId,
          title: personName(item.order.customer),
          status: item.order.status,
          at: item.order.arrivedAt?.toISOString() ?? null,
          pieces,
        });
      }
    }
    // A DB scan without ordering can change between page requests. Keep a
    // stable order so every pickable order is returned exactly once.
    const matched = [...byOrder.values()].sort((a, b) => a.id.localeCompare(b.id));
    const shown = matched.slice(skip, skip + pageSize), titles = await orderTitles(shown.map((row) => row.id));
    return {
      card: input.card,
      meta: pageMeta(matched.length, page, pageSize),
      data: shown.map((row) => ({
        id: row.id,
        title: row.title,
        label: titles.get(row.id),
        status: row.status,
        amount: row.pieces,
        at: row.at,
        href: `/workspace/shop/handover?person=${row.customerId}`,
      })),
    };
  }

  if (input.card === 'due_today' && leasing) {
    const gaps = await currentLeasingPayGaps();
    const orders = await prisma.order.findMany({
      where: {
        deletedAt: null,
        isLeasing: true,
        status: { not: 'CANCELLED' },
        ...(leasingOrderWhere ?? {}),
      },
      select: {
        id: true,
        createdAt: true,
        items: TITLE_ITEMS,
        customer: { select: { name: true, phone: true } },
        subtotal: true,
        leasingFee: true,
        paidAmount: true,
        refundedAmount: true,
        shopPaidAmount: true,
        isLeasing: true,
        dueAmount: true,
      },
      orderBy: { createdAt: 'desc' },
    });
    const matched = orders.flatMap((order) => {
      const plan = buildLeasingPayPlan({ ...order, payGaps: gaps, now: from });
      const steps = plan?.steps.filter((s) => s.dueDay === dayKey) ?? [];
      if (steps.length === 0) return [];
      return [{
        id: order.id,
        title: personName(order.customer),
        label: orderTitle(order),
        amount: steps.reduce((sum, step) => sum + step.amount, 0),
        paidAmount: steps.reduce((sum, step) => sum + step.paidAmount, 0),
        remainingAmount: steps.reduce((sum, step) => sum + step.remaining, 0),
        href: `/workspace/leasing?order=${order.id}`,
      }];
    });
    return {
      card: input.card,
      meta: pageMeta(matched.length, page, pageSize),
      data: matched.slice(skip, skip + pageSize),
    };
  }

  if (input.card === 'collected_today' && (shop || leasing)) {
    const payee =
      input.portal === 'leasing'
        ? { payeeKind: 'LEASING' as const }
        : { OR: [{ payeeKind: 'SHOP' as const }, { payeeKind: null }] };
    const where = {
      kind: 'PAYMENT' as const,
      ...REAL_PAYMENT,
      createdAt: { gte: from, lte: to },
      ...payee,
      ...(leasingOrderWhere ? { order: leasingOrderWhere } : {}),
    };
    const [total, rows] = await Promise.all([
      prisma.payment.count({ where }),
      prisma.payment.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: pageSize,
        select: {
          id: true,
          amount: true,
          createdAt: true,
          order: { select: ROW_ORDER },
        },
      }),
    ]);
    return {
      card: input.card,
      meta: pageMeta(total, page, pageSize),
      data: rows.map((row) => ({
        id: row.id,
        title: personName(row.order.customer),
        label: orderTitle(row.order),
        amount: row.amount,
        at: row.createdAt.toISOString(),
        href: shop
          ? `/workspace/shop?order=${row.order.id}`
          : `/workspace/leasing?order=${row.order.id}`,
      })),
    };
  }

  if (input.card === 'unpaid_itgel' && (canViewAllSettlements(input.role) || input.role === 'LEASING')) {
    const where = {
      status: { in: ['OPEN', 'INVOICED', 'PENDING_BANK'] },
      ...(ownerFilter ? { ownerAdminId: ownerFilter } : {}),
    };
    const [total, rows] = await Promise.all([
      prisma.itgelSettlement.count({ where }),
      prisma.itgelSettlement.findMany({
        where,
        orderBy: { confirmedAt: 'desc' },
        skip,
        take: pageSize,
        select: {
          id: true,
          customerName: true,
          remainingAmount: true,
          productName: true,
        },
      }),
    ]);
    return {
      card: input.card,
      meta: pageMeta(total, page, pageSize),
      data: rows.map((row) => ({
        id: row.id,
        title: row.customerName.trim() || 'Нэргүй',
        amount: row.remainingAmount,
        label: row.productName,
        href: '/workspace/shop/leasing-settlements?remaining=1',
      })),
    };
  }

  if (
    (input.card === 'short_cargo' || input.card === 'unlinked_batch') &&
    (canWriteShop(input.role) || input.role === 'OWNER')
  ) {
    const batches = await prisma.batch.findMany({
      where: { deletedAt: null },
      select: { id: true, name: true },
      orderBy: { createdAt: 'desc' },
    });
    const qty = await qtyByBatchIds(batches.map((b) => b.id));
    const matched = batches.flatMap((batch) => {
      const row = qty.get(batch.id);
      if (!row) return [];
      const ok =
        input.card === 'short_cargo'
          ? row.linkedQty - row.arrivedQty > 0
          : row.unlinkedQty > 0;
      if (!ok) return [];
      return [
        {
          id: batch.id,
          title: batch.name,
          amount: input.card === 'short_cargo' ? row.linkedQty - row.arrivedQty : row.unlinkedQty,
          href: `/workspace/shop/batches/${batch.id}`,
        },
      ];
    });
    return {
      card: input.card,
      meta: pageMeta(matched.length, page, pageSize),
      data: matched.slice(skip, skip + pageSize),
    };
  }

  if (input.card === 'money_exception' && (canViewAllSettlements(input.role) || input.role === 'LEASING')) {
    const where = {
      status: 'OPEN',
      ...(ownerFilter ? { settlementPayment: { ownerAdminId: ownerFilter } } : {}),
    };
    const [total, rows] = await Promise.all([
      prisma.moneyException.count({ where }),
      prisma.moneyException.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: pageSize,
        select: {
          id: true,
          kind: true,
          amount: true,
          createdAt: true,
          order: { select: ROW_ORDER },
        },
      }),
    ]);
    return {
      card: input.card,
      meta: pageMeta(total, page, pageSize),
      data: rows.map((row) => ({
        id: row.id,
        title: row.order ? personName(row.order.customer) : alertLabel(row.kind),
        amount: row.amount,
        label: row.order ? `${alertLabel(row.kind)}, ${orderTitle(row.order)}` : undefined,
        at: row.createdAt.toISOString(),
        href: row.order && opensPaymentAlerts(input) ? `/workspace/shop?order=${row.order.id}` : alertsHref(input),
      })),
    };
  }

  return { card: input.card, meta: pageMeta(0, page, pageSize), data: [] };
}
