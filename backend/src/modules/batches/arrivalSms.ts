import { prisma } from '../../prisma.js';
import { audit } from '../../lib/audit.js';
import { env } from '../../env.js';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { goodsLabel } from '../../lib/orderWords.js';
import { assertSmsText, smsPreviewToken, smsSegmentOf } from '../../lib/smsCompose.js';
import { findOrderIdsForBatch } from '../../services/batches.js';
import { arrivalUsesTemplate, smsPhoneOf, smsTemplates } from '../../services/sms.js';
import { isVerifyBalanceOut } from '../../services/smsCosts.js';
import { refreshQueuedSms } from '../../services/smsDeliveryJob.js';
import { isVerifyBlocked, VERIFY_SMS_PRICE } from '../../services/verifyMn.js';
import { mapConcurrent } from '../../lib/mapConcurrent.js';
import { arrivedOrderWhere } from '../cargo/people.js';
import { arrivalDispatches, byCustomer, decideNotice, NOTICE_ORDER, sendArrivalNotice, type ArrivalSkipKind, type NoticeOrder, type NoticeResult } from './arrivalNotice.js';

/** `{utas}` хүний дугаараар солигдоно. Хуучин `{code}` ч мөн адил: дотоод код SMS-д хэзээ ч орохгүй. */
function arrivalTextOf(phone: string, commonText?: string, override?: string) {
  if (arrivalUsesTemplate) return smsTemplates.arrivedTemplate(phone);
  const own = override?.trim() || commonText?.trim();
  return own ? assertSmsText(own.replaceAll('{utas}', phone).replaceAll('{code}', phone)) : smsTemplates.arrived(phone);
}

/** Хүн яагаад алгасагдсаныг нэг шалтгаанаар: хамгийн түрүүнд ажилтан ямар нэг юм хийж болох нь. */
const SKIP_ORDER: ArrivalSkipKind[] = ['waiting', 'already_sent', 'not_arrived', 'handed_over', 'closed'];

/** Хэнд: нэг ачааны захиалагчид, эсвэл «Ачаа» цэсэнд сонгосон хүмүүс, аль ачааных нь бараа ирсэн ч бүх захиалгаараа. */
export type SmsAudience = { batchId: string } | { customerIds: string[] };

/** Идэвхтэй захиалгууд, хүнээр нь. Багцын шатнаас хамаарахгүй: ирсэн эсэхийг бараа бүрийн тоо шийднэ. */
async function peopleOf(audience: SmsAudience): Promise<NoticeOrder[][]> {
  const orders = await prisma.order.findMany({
    where: 'batchId' in audience ? { id: { in: await orderIdsOfBatch(audience.batchId) }, deletedAt: null, status: { not: 'CANCELLED' } } : arrivedOrderWhere(audience.customerIds),
    include: NOTICE_ORDER,
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  const people = new Map<string, NoticeOrder[]>();
  for (const order of orders) people.set(order.customerId, [...(people.get(order.customerId) ?? []), order]);
  return [...people.values()];
}

async function orderIdsOfBatch(batchId: string): Promise<string[]> {
  const batch = await prisma.batch.findFirst({
    where: { id: batchId, deletedAt: null },
    include: { rounds: { where: { deletedAt: null }, select: { id: true } } },
  });
  if (!batch) throw notFound('Ачаа олдсонгүй.');
  return findOrderIdsForBatch(prisma, batch.id, batch.rounds.map((round) => round.id), false);
}

type PreviewOptions = {
  commonText?: string; overrides?: { orderId: string; text: string }[]; refresh?: boolean;
  /** Сонгосон хүмүүст дахин: өмнө нь явсныг үл тооно. Баталгаажуулах түлхүүр нь энгийн илгээлтийнхээс өөр. */
  resend?: boolean;
};

/** Нэг хүн нэг мөр. `orderId` — тэр хүний хэлэх захиалгуудын эхнийх: мөрийг ийм дугаараар сонгож, баталгаажуулна. */
export async function previewBatchArrivalSms(batchId: string, opts: PreviewOptions = {}) {
  return (await previewOf({ batchId }, opts)).preview;
}
export async function previewPeopleSms(customerIds: string[], opts: Pick<PreviewOptions, 'resend' | 'refresh'> = {}) {
  return (await previewOf({ customerIds }, opts)).preview;
}

async function previewOf(audience: SmsAudience, opts: PreviewOptions) {
  if (arrivalUsesTemplate && (opts.commonText?.trim() || opts.overrides?.length)) {
    throw badRequest('Мессеж бэлэн загвараар явдаг тул бичвэрийг засах боломжгүй.');
  }
  const people = await peopleOf(audience), orders = people.flat();
  if (opts.refresh) await refreshQueuedSms(orders);
  const rows = byCustomer(orders, await arrivalDispatches(prisma, orders));
  const overrideMap = new Map((opts.overrides ?? []).map((row) => [row.orderId, row.text]));

  const goodsOf = (own: NoticeOrder[]) => own.map((order) => ({ id: order.id, goods: goodsLabel(order.items), orderedAt: order.createdAt.toISOString() }));
  const recipients = [], skipped = [];
  for (const own of people) {
    const { customer } = own[0]!, base = { customerId: customer.id, name: customer.name };
    const decided = own.map((order) => ({ order, decision: decideNotice(order, rows.get(customer.id) ?? [], { resend: opts.resend }) }));
    const due = decided.filter(({ decision }) => decision.ok).map(({ order }) => order);
    const phone = smsPhoneOf(customer.phone ?? '');
    if (due.length === 0 || !phone) {
      const why = due.length === 0
        ? decided.flatMap(({ order, decision }) => (decision.ok ? [] : [{ order, ...decision }])).sort((a, b) => SKIP_ORDER.indexOf(a.kind) - SKIP_ORDER.indexOf(b.kind))[0]!
        : { order: due[0]!, kind: 'no_phone' as const, reason: customer.phone ? 'Утасны дугаар буруу' : 'Утас алга', last: undefined };
      skipped.push({
        ...base, orderId: why.order.id, code: why.order.code, phone, orders: goodsOf(own),
        kind: why.kind as ArrivalSkipKind, reason: why.reason, status: why.last?.status ?? null, error: why.last?.error ?? null,
      });
      continue;
    }
    const text = arrivalTextOf(phone, opts.commonText, overrideMap.get(due[0]!.id));
    recipients.push({ ...base, orderId: due[0]!.id, code: due[0]!.code, phone, orders: goodsOf(due), text, ...smsSegmentOf(text) });
  }
  return {
    people: new Map(people.map((own) => [own[0]!.customerId, own])),
    preview: {
      sender: arrivalUsesTemplate ? null : (env.SHOP_SMS_FROM ?? null),
      channel: 'shop' as const,
      /** Бэлэн загвар: бичвэр засахгүй, нэг мессежийн үнэ тодорхой. */
      template: arrivalUsesTemplate,
      priceEach: arrivalUsesTemplate ? VERIFY_SMS_PRICE : null,
      /** Сүүлийн SMS үлдэгдэл хүрэлцээгүйгээс унасан: илгээвэл дахин унана. */
      lowBalance: arrivalUsesTemplate && await isVerifyBalanceOut(),
      recipients: recipients.map(({ encoding: _encoding, maxChars: _maxChars, ...row }) => row),
      skipped,
      previewToken: tokenOf(recipients, opts.resend),
    },
  };
}

const tokenOf = (rows: { orderId: string; text: string }[], resend = false) =>
  smsPreviewToken(rows.map((row) => ({ id: row.orderId, text: row.text })), { channel: 'shop', relatedType: resend ? 'order-resend' : 'order' });

export const sendBatchArrivalSms = ({ batchId, ...opts }: { batchId: string } & Omit<SendOptions, 'audience'>) =>
  // Ачаагаар нь бүгдэд дахин илгээхгүй: дахин илгээх нь нэг хүнийх, эсвэл нэрээр нь сонгосон хүмүүсийнх.
  sendArrivalSms({ ...opts, resend: opts.resend && Boolean(opts.orderId), audience: { batchId } });

type SendOptions = {
  audience: SmsAudience;
  /** Нэг хүнд: түүний аль нэг захиалга. */
  orderId?: string;
  /** Баталсан мөрүүд, `recipients[].orderId`. */
  orderIds?: string[];
  resend?: boolean;
  actor: string;
  previewToken?: string;
  commonText?: string;
  overrides?: { orderId: string; text: string }[];
  sendKey?: string;
};
export async function sendArrivalSms(opts: SendOptions) {
  const { orderId, actor, audience } = opts, sendKey = opts.sendKey?.trim();
  if (!sendKey) throw badRequest('Илгээлтийн түлхүүр алга.');
  if (orderId && opts.orderIds) throw badRequest('Нэг захиалга эсвэл жагсаалт сонгоно уу.');
  // Багцын хуудсанд дахин илгээх нь нэг хүнийх: жагсаалт нь энгийн хэвээр, доор нь тэр хүнийг олно.
  const resendAll = Boolean(opts.resend && !orderId);
  const { people, preview } = await previewOf(audience, { ...opts, resend: resendAll });
  const requested = opts.orderIds ? new Set(opts.orderIds) : null;
  const recipients = requested ? preview.recipients.filter((row) => requested.has(row.orderId)) : preview.recipients;
  if (opts.previewToken !== tokenOf(recipients, resendAll)) {
    throw conflict('Preview-ийн дараа хүлээн авагч эсвэл мессеж өөрчлөгдсөн. Дахин шалгана уу.');
  }

  type Target = { customerId: string; orderId: string; code: string; text: string };
  const targets: Target[] = orderId ? [targetOf(orderId)] : recipients;
  function targetOf(id: string): Target {
    const own = [...people.values()].find((rows) => rows.some((order) => order.id === id));
    if (!own) throw badRequest('Энэ захиалга ачаанд алга.');
    const { customerId, customer } = own[0]!;
    const listed = recipients.find((row) => row.customerId === customerId);
    if (listed && !opts.resend) return listed;
    // Дахин илгээх: өмнө нь явсан тул жагсаалтад алга.
    const phone = smsPhoneOf(customer.phone ?? '');
    return { customerId, orderId: id, code: own.find((order) => order.id === id)!.code, text: phone ? arrivalTextOf(phone, opts.commonText) : '' };
  }

  const sent: string[] = [];
  const skipped: string[] = [];
  const failed: { orderId: string; code: string; name: string | null; phone: string | null; error: string }[] = [];
  let pending = 0;
  let delivered = 0;
  let unknown = 0;
  let unsent = 0;
  let charged = 0;

  // Хязгаарт хүрсэн, данс хаагдсан бол дараагийн мессеж бүр мөн унана: үлдсэнийг хөндөхгүй.
  let stopped: string | null = null;
  const results = await mapConcurrent(targets, 4, async (target): Promise<NoticeResult> => {
    if (stopped) return { ok: false, status: 'unsent' };
    const result = await sendArrivalNotice({
      customerId: target.customerId,
      orderIds: people.get(target.customerId)!.map((order) => order.id),
      confirmedOrderId: target.orderId,
      text: target.text,
      confirmKey: sendKey,
      resend: Boolean(opts.resend),
    });
    if (!result.ok && (result.status === 'unsent' || isVerifyBlocked(result.code))) stopped = result.error ?? 'Илгээлт зогслоо.';
    return result;
  });
  for (const [index, outcome] of results.entries()) {
    const target = targets[index]!;
    if (outcome.status === 'rejected') {
      // Бүртгэлээ хадгалж чадаагүй: илгээсэн байж болно.
      console.error('[sms] бараа ирсэн SMS-ийн үр дүн тодорхойгүй', outcome.reason);
      unknown += 1;
      continue;
    }
    const result = outcome.value;
    if (result.skipped) skipped.push(target.customerId);
    else if (result.ok) {
      sent.push(target.customerId);
      if (result.charged && result.status !== 'unknown') charged += 1;
      if (result.status === 'delivered') delivered += 1;
      else if (result.status === 'unknown') unknown += 1;
      else pending += 1;
    } else if (result.status === 'unsent') unsent += 1;
    // Хариу ирээгүй: явсан байж болно. «Яваагүй» гэж хэлэхгүй, ижил түлхүүрээр дахин асуухад давхар явахгүй.
    else if (result.status === 'unknown') unknown += 1;
    else {
      const { customer } = people.get(target.customerId)![0]!;
      failed.push({ orderId: target.orderId, code: target.code, name: customer.name, phone: customer.phone, error: result.error ?? 'Алдаа' });
    }
  }
  const spent = arrivalUsesTemplate ? charged * VERIFY_SMS_PRICE : null;

  await audit({
    actor,
    action: 'ARRIVAL_SMS',
    entity: 'batchId' in audience ? 'Batch' : 'Arrival',
    entityId: 'batchId' in audience ? audience.batchId : 'sms',
    after: {
      ...(resendAll ? { resend: true } : {}),
      sent: sent.length,
      skipped: skipped.length,
      failed: failed.length,
      pending,
      delivered,
      unknown,
      ...(unsent ? { unsent } : {}),
      ...(spent !== null ? { spent } : {}),
      orderId: orderId ?? null,
    },
  });

  return {
    /** Хүний тоо: нэг хүнд нэг SMS. */
    sent: sent.length,
    skipped: skipped.length,
    pending,
    delivered,
    failed,
    failedCount: failed.length,
    unknown,
    unsent,
    /** Энэ илгээлтэд хасагдсан дүн, ₮. Үнэ нь мэдэгдэхгүй үйлчилгээнд `null`. */
    spent,
    stopped,
  };
}
