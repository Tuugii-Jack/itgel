import { prisma } from '../../prisma.js';
import { audit } from '../../lib/audit.js';
import { arrivalSmsEligibility, isArrivalSmsEligible } from '../../lib/arrivalSms.js';
import { env } from '../../env.js';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { assertSmsText, smsPreviewToken, smsSegmentOf } from '../../lib/smsCompose.js';
import { findOrderIdsForBatch } from '../../services/batches.js';
import { arrivalUsesTemplate, smsTemplates } from '../../services/sms.js';
import { isVerifyBalanceOut } from '../../services/smsCosts.js';
import { refreshQueuedSms } from '../../services/smsDeliveryJob.js';
import { canContinueSms } from '../../services/smsDispatch.js';
import { isVerifyBlocked, VERIFY_SMS_PRICE } from '../../services/verifyMn.js';
import { notifyArrival } from '../orders/notify.js';
import { mapConcurrent } from '../../lib/mapConcurrent.js';

/** Яагаад алгассан: илгээх хэсэгт шалтгаан бүрээр хүнийг тоолно. `waiting` — өмнөх нь явсан эсэх тодорхойгүй. */
export type ArrivalSkipKind = 'no_phone' | 'already_sent' | 'waiting' | 'not_arrived' | 'handed_over' | 'closed';

function arrivalTextOf(code: string, commonText?: string, override?: string) {
  if (arrivalUsesTemplate) return smsTemplates.arrivedTemplate(code);
  if (override?.trim()) return assertSmsText(override.replaceAll('{code}', code));
  if (commonText?.trim()) return assertSmsText(commonText.replaceAll('{code}', code));
  return smsTemplates.arrived(code);
}

export async function previewBatchArrivalSms(
  batchId: string,
  opts: { commonText?: string; overrides?: { orderId: string; text: string }[]; refresh?: boolean } = {},
) {
  if (arrivalUsesTemplate && (opts.commonText?.trim() || opts.overrides?.length)) {
    throw badRequest('Мессеж бэлэн загвараар явдаг тул бичвэрийг засах боломжгүй.');
  }
  const batch = await prisma.batch.findFirst({
    where: { id: batchId, deletedAt: null },
    include: { rounds: { where: { deletedAt: null }, select: { id: true } } },
  });
  if (!batch) throw notFound('Багц олдсонгүй.');
  if (batch.stage !== 'AT_WAREHOUSE' && batch.stage !== 'DONE') {
    throw conflict('Багцыг агуулахад оруулсны дараа SMS илгээнэ.');
  }
  const roundIds = batch.rounds.map((r) => r.id);
  const activeIds = await findOrderIdsForBatch(prisma, batch.id, roundIds, false);
  const orders = await prisma.order.findMany({
    where: { id: { in: activeIds }, deletedAt: null, status: { not: 'CANCELLED' } },
    include: {
      customer: { select: { name: true, phone: true } },
      items: {
        select: {
          cancelledAt: true,
          arrivedAt: true,
          arrivedQty: true,
          qty: true,
          handedOverAt: true,
          handedOverQty: true,
        },
      },
    },
    orderBy: { createdAt: 'asc' },
  });
  if (opts.refresh) await refreshQueuedSms(orders.map((order) => order.id));
  const latestSms = await prisma.smsDispatch.findMany({
    where: { relatedType: 'order', relatedId: { in: orders.map((o) => o.id) }, purpose: 'arrival' },
    orderBy: { createdAt: 'desc' },
    select: { relatedId: true, provider: true, status: true, error: true, providerMessageId: true, createdAt: true, updatedAt: true },
  });
  const latestByOrder = new Map<string, (typeof latestSms)[number]>();
  for (const row of latestSms) {
    if (!row.relatedId || latestByOrder.has(row.relatedId)) continue;
    latestByOrder.set(row.relatedId, row);
  }

  const overrideMap = new Map((opts.overrides ?? []).map((row) => [row.orderId, row.text]));
  const recipients: {
    orderId: string;
    code: string;
    customerId: string;
    name: string | null;
    phone: string;
    text: string;
    chars: number;
    segments: number;
  }[] = [];
  const skipped: { orderId: string; code: string; customerId: string; name: string | null; kind: ArrivalSkipKind; reason: string; status: string | null; error: string | null }[] = [];
  for (const order of orders) {
    const last = latestByOrder.get(order.id);
    const skip = (kind: ArrivalSkipKind, reason: string) => skipped.push({ orderId: order.id, code: order.code, customerId: order.customerId, name: order.customer.name, kind, reason, status: last?.status ?? null, error: last?.error ?? null });
    const eligible = arrivalSmsEligibility(order);
    if (!eligible.ok) {
      skip(eligible.kind, eligible.reason.replace(/\.$/, ''));
      continue;
    }
    if (!order.customer.phone) {
      skip('no_phone', 'Утас алга');
      continue;
    }
    if (order.arrivalNotifiedAt) {
      skip('already_sent', 'Аль хэдийн илгээсэн');
      continue;
    }
    const unfinished = Boolean(last && arrivalUsesTemplate && canContinueSms(last));
    if (last && !unfinished && ['queued', 'pending', 'sent', 'unknown'].includes(last.status)) {
      skip('waiting', 'Хүргэлт хүлээгдэж байна');
      continue;
    }
    const text = arrivalTextOf(order.code, opts.commonText, overrideMap.get(order.id));
    const seg = smsSegmentOf(text);
    recipients.push({
      orderId: order.id,
      code: order.code,
      customerId: order.customerId,
      name: order.customer.name,
      phone: order.customer.phone,
      text,
      chars: seg.chars,
      segments: seg.segments,
    });
  }
  return {
    sender: arrivalUsesTemplate ? null : (env.SHOP_SMS_FROM ?? null),
    channel: 'shop' as const,
    /** Бэлэн загвар: бичвэр засахгүй, нэг мессежийн үнэ тодорхой. */
    template: arrivalUsesTemplate,
    priceEach: arrivalUsesTemplate ? VERIFY_SMS_PRICE : null,
    /** Сүүлийн SMS үлдэгдэл хүрэлцээгүйгээс унасан: илгээвэл дахин унана. */
    lowBalance: arrivalUsesTemplate && await isVerifyBalanceOut(),
    recipients,
    skipped,
    previewToken: smsPreviewToken(
      recipients.map((row) => ({ id: row.orderId, text: row.text })),
      { channel: 'shop', relatedType: 'order' },
    ),
  };
}

export async function sendBatchArrivalSms(opts: {
  batchId: string;
  orderId?: string;
  orderIds?: string[];
  resend?: boolean;
  actor: string;
  previewToken?: string;
  commonText?: string;
  overrides?: { orderId: string; text: string }[];
  sendKey?: string;
}) {
  const { batchId, orderId, resend, actor } = opts;
  const preview = await previewBatchArrivalSms(batchId, {
    commonText: opts.commonText,
    overrides: opts.overrides,
  });
  if (!opts.sendKey?.trim()) {
    throw badRequest('Илгээлтийн түлхүүр алга.');
  }
  if (orderId && opts.orderIds) throw badRequest('Нэг захиалга эсвэл жагсаалт сонгоно уу.');
  const requestedIds = opts.orderIds ? new Set(opts.orderIds) : null;
  const recipients = requestedIds ? preview.recipients.filter((row) => requestedIds.has(row.orderId)) : preview.recipients;
  const expectedToken = requestedIds
    ? smsPreviewToken(recipients.map((row) => ({ id: row.orderId, text: row.text })), { channel: 'shop', relatedType: 'order' })
    : preview.previewToken;
  if (opts.previewToken !== expectedToken) {
    throw conflict('Preview-ийн дараа хүлээн авагч эсвэл мессеж өөрчлөгдсөн. Дахин шалгана уу.');
  }
  const batch = await prisma.batch.findFirst({
    where: { id: batchId, deletedAt: null },
    include: { rounds: { where: { deletedAt: null }, select: { id: true } } },
  });
  if (!batch) throw notFound('Багц олдсонгүй.');
  if (batch.stage !== 'AT_WAREHOUSE' && batch.stage !== 'DONE') {
    throw conflict('Багцыг агуулахад оруулсны дараа SMS илгээнэ.');
  }

  const roundIds = batch.rounds.map((r) => r.id);
  const activeIds = await findOrderIdsForBatch(prisma, batch.id, roundIds, false);
  if (orderId && !activeIds.includes(orderId)) {
    throw badRequest('Энэ захиалга энэ багцад алга.');
  }
  const targetRecipients = orderId
    ? recipients.filter((row) => row.orderId === orderId)
    : recipients;
  const textByOrder = new Map(targetRecipients.map((row) => [row.orderId, row.text]));
  const targetIds = orderId ? [orderId] : targetRecipients.map((row) => row.orderId);
  const orders = await prisma.order.findMany({
    where: {
      id: { in: targetIds },
      deletedAt: null,
      status: { not: 'CANCELLED' },
    },
    include: {
      customer: { select: { phone: true } },
      items: {
        select: {
          cancelledAt: true,
          arrivedAt: true,
          arrivedQty: true,
          qty: true,
          handedOverAt: true,
          handedOverQty: true,
        },
      },
    },
  });

  const forceSingle = Boolean(orderId);
  const sent: string[] = [];
  const skipped: string[] = [];
  const failed: { orderId: string; code: string; error: string }[] = [];
  let pending = 0;
  let delivered = 0;
  let failedCount = 0;
  let unknown = 0;
  let unsent = 0;
  let charged = 0;

  // Хязгаарт хүрсэн, данс хаагдсан бол дараагийн мессеж бүр мөн унана: үлдсэнийг хөндөхгүй.
  let stopped: string | null = null;
  const results = await mapConcurrent(orders, 4, async (order) => {
    if (stopped) return { ok: false, status: 'unsent' };
    if (!orderId && !isArrivalSmsEligible(order)) {
      return { ok: true, skipped: true };
    }
    const result = await notifyArrival(order, {
      resend: Boolean(resend) && forceSingle,
      text: textByOrder.get(order.id),
      confirmKey: opts.sendKey,
    });
    if (!result.ok && (result.status === 'unsent' || isVerifyBlocked(result.code))) stopped = result.error ?? 'Илгээлт зогслоо.';
    return result;
  });
  for (const [index, outcome] of results.entries()) {
    const order = orders[index]!;
    if (outcome.status === 'rejected') {
      // Бүртгэлээ хадгалж чадаагүй: илгээсэн байж болно.
      console.error(`[sms] ${order.code} илгээлтийн үр дүн тодорхойгүй`, outcome.reason);
      unknown += 1;
      continue;
    }
    const result = outcome.value;
    if (result.skipped) skipped.push(order.id);
    else if (result.ok) {
      sent.push(order.id);
      if (result.charged && result.status !== 'unknown') charged += 1;
      if (result.status === 'delivered') delivered += 1;
      else if (result.status === 'unknown') unknown += 1;
      else pending += 1;
    } else if (result.status === 'unsent') {
      unsent += 1;
    } else if (result.status === 'unknown') {
      // Хариу ирээгүй: явсан байж болно. «Яваагүй» гэж хэлэхгүй, ижил түлхүүрээр дахин асуухад давхар явахгүй.
      unknown += 1;
    } else {
      failed.push({ orderId: order.id, code: order.code, error: result.error ?? 'Алдаа' });
      failedCount += 1;
    }
  }

  await audit({
    actor,
    action: 'ARRIVAL_SMS',
    entity: 'Batch',
    entityId: batch.id,
    after: {
      sent: sent.length,
      skipped: skipped.length,
      failed: failed.length,
      pending,
      delivered,
      unknown,
      ...(unsent ? { unsent } : {}),
      ...(arrivalUsesTemplate ? { spent: charged * VERIFY_SMS_PRICE } : {}),
      orderId: orderId ?? null,
    },
  });

  return {
    sent: sent.length,
    skipped: skipped.length,
    pending,
    delivered,
    failed,
    failedCount,
    unknown,
    unsent,
    /** Энэ илгээлтэд хасагдсан дүн, ₮. Үнэ нь мэдэгдэхгүй үйлчилгээнд `null`. */
    spent: arrivalUsesTemplate ? charged * VERIFY_SMS_PRICE : null,
    stopped,
  };
}
