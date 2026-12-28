import type { Prisma } from '@prisma/client';
import { loadActorIdempotency } from '../../lib/actorIdempotency.js';
import { badRequest, conflict, forbidden } from '../../lib/errors.js';
import { handedQtyOf } from '../../lib/itemQty.js';
import { leasingHoldsGoods } from '../../lib/leasing.js';
import { prisma } from '../../prisma.js';
import { syncOrdersCargoFees } from '../../services/cargoFee.js';
import { bankReceipt, bankReference, lockBankReference } from '../../services/manualBankPayment.js';
import { shopDueAmount } from '../../services/money.js';
import { syncOrdersStorageFees } from '../../services/storageFee.js';
import { assertCancelStillSafe, closeOrderInvoices, type ClosedInvoices } from './cancel.js';
import { startCancelRun } from './cancelRun.js';
import { handOverItems, HANDOVER_MONEY_SELECT, type HandOverItemsResult, type HandOverLine } from './handover.js';

/**
 * Олгох үеийн төлбөр: дэлгүүрээс бараа авч байгаа захиалгын дэлгүүрийн бүтэн үлдэгдэл. Зарим бараагаа хүргүүлэх захиалга ч мөн адил:
 * хүргэлтийн бараа нь олгогдохгүй, хүргэлтдээ үлдэнэ. Зөвхөн хүргүүлэх захиалга, лизингийн үлдэгдэлд хамаарахгүй.
 * Дараалал: нээлттэй QPay нэхэмжлэлийг хаана → нэг transaction-д төлбөр бүртгээд барааг олгоно. Дүнг сервер тооцно.
 */
export const COUNTER_METHODS = ['CARD', 'CASH', 'BANK_TRANSFER'] as const;
export type CounterMethod = (typeof COUNTER_METHODS)[number];
export type CounterCollection = {
  method: CounterMethod;
  reference: string | null;
  /** Дэлгэц дээр харагдсан үлдэгдэл: захиалга бүрээр. */
  dues: Record<string, number>;
  closed: ReadonlyMap<string, ClosedInvoices>;
};

/** Карт, бэлэн: ADMIN, STAFF. Данс: зөвхөн ADMIN. Бусад эрх төлбөр авахгүй. */
export function assertMayCollect(role: string | undefined, method: CounterMethod): void {
  if (role === 'ADMIN' || (role === 'STAFF' && method !== 'BANK_TRANSFER')) return;
  throw forbidden(method === 'BANK_TRANSFER' ? 'Дансны орлогыг зөвхөн үндсэн ADMIN бүртгэнэ.' : 'Дэлгүүрийн төлбөрийг ADMIN, STAFF авна.');
}

const changed = (dues: ReadonlyMap<string, number>) =>
  conflict('Төлөх дүн өөрчлөгдсөн байна. Төлбөр бүртгээгүй, бараа олгоогүй. Шинэ дүнг хараад дахин дарна уу.', { code: 'DUE_CHANGED', dues: Object.fromEntries(dues) });

type Client = Prisma.TransactionClient;
/** Мөнгө авч болох эсэх. Урьдчилж нэг, түгжээний дотор дахин нэг шалгана. */
async function assertCollectable(db: Client, itemIds: string[], { method, reference, dues }: Omit<CounterCollection, 'closed'>, now: ReadonlyMap<string, number>): Promise<string[]> {
  if ([...now].some(([orderId, due]) => due !== (dues[orderId] ?? 0)) || Object.keys(dues).some((orderId) => !now.has(orderId))) throw changed(now);
  const owing = [...now].filter(([, due]) => due > 0).map(([orderId]) => orderId);
  // Захиалга бүрээс дор хаяж нэг бараа олгогдож байгаа: тэр нь хүргэлтийнх биш бол хэрэглэгч дэлгүүрээс авч байна.
  const delivering = await db.orderItem.findFirst({ where: { id: { in: itemIds }, fulfilment: 'DELIVERY' }, select: { nameSnapshot: true, order: { select: { code: true } } } });
  if (delivering) throw conflict(`${delivering.order.code}: "${delivering.nameSnapshot}" хүргэлтээр очно, дэлгүүрээс олгохгүй. Хүргэлтийн төлбөрийг QPay-ээр авна.`, { code: 'QPAY_REQUIRED' });
  if (method === 'BANK_TRANSFER') {
    if (owing.length > 1) throw conflict('Дансны нэг гүйлгээг нэг захиалгад бүртгэнэ. Захиалга бүрийг тусад нь олгоно уу.', { code: 'ONE_ORDER_PER_RECEIPT' });
    if (await bankReceipt(db, reference!)) throw conflict('Энэ гүйлгээний дугаар аль хэдийн бүртгэгдсэн байна. Давхар бүртгэхгүй.', { code: 'BANK_REFERENCE_USED' });
  }
  return owing;
}

/** Гүйлгээний дугаарын түгжээ захиалгын түгжээнээс өмнө: `recordManualPayment`-тай нэг дараалал. */
export async function lockCounterPayment(tx: Client, { reference }: CounterCollection): Promise<void> {
  if (reference) await lockBankReference(tx, reference);
}

/** Захиалгууд түгжигдсэн үед: дүн, хаасан QPay хэвээр, шинэ QR, төлбөр нэмэгдээгүй. */
export async function assertCounterPayment(tx: Client, itemIds: string[], counter: CounterCollection, now: ReadonlyMap<string, number>): Promise<void> {
  for (const orderId of await assertCollectable(tx, itemIds, counter, now)) {
    const closed = counter.closed.get(orderId);
    if (!closed) throw changed(now);
    await assertCancelStillSafe(tx, orderId, closed, { doing: 'Төлбөр авч', again: 'Дахин дарна уу.' });
  }
}

const HANDING = { next: 'Үлдэгдлийг шинээр хараад олгоно уу.', nothing: 'юу ч бүртгээгүй, бараа олгоогүй' };
/** Нээлттэй QPay-г хаана. Төлөгдсөн нь илэрвэл тэр нь бүртгэгдэж, дахин мөнгө авахгүй. Хариу өгөхгүй бол зогсоно. */
export async function closeQpay(orderIds: string[], words = HANDING): Promise<Map<string, ClosedInvoices>> {
  const run = startCancelRun(), closed = new Map<string, ClosedInvoices>();
  for (const orderId of orderIds) {
    const result = await closeOrderInvoices(orderId, { mode: 'auto', run });
    if (result.paid) throw conflict(`Энэ захиалгад QPay төлбөр орж, бүртгэгдлээ. Дахин мөнгө бүү ав. ${words.next}`, { code: 'QPAY_PAID' });
    if (result.disputed || result.unresolved.length > 0) throw conflict(`QPay хариу өгсөнгүй. Төлбөр давхардахаас сэргийлж ${words.nothing}. Хэдэн минутын дараа дахин оролдоно уу.`, { code: 'QPAY_UNAVAILABLE' });
    closed.set(orderId, result);
  }
  return closed;
}

export async function payAndHandOver(input: {
  lines: HandOverLine[]; method: CounterMethod; reference?: string; dues: Record<string, number>; note?: string;
  role: string | undefined; actor: string; key: string;
}): Promise<HandOverItemsResult> {
  const { method, dues, role, actor, key } = input;
  assertMayCollect(role, method);
  if (Object.values(dues).every((due) => due <= 0)) throw badRequest('Төлөх дүн алга.');
  const reference = method === 'BANK_TRANSFER' ? bankReference(input.reference ?? '') : null;
  const give = (closed: ReadonlyMap<string, ClosedInvoices>) =>
    handOverItems({ lines: input.lines, actor, note: input.note, idempotencyKey: key, collection: { counter: { method, reference, dues, closed } } });
  /** Давхар дарсан, хариу нь тасарсны дараах давталт: анхны үр дүн нь буцна. */
  const done = async () => Boolean((await loadActorIdempotency(prisma, { kind: 'handover', actorId: actor, key }))?.response);
  if (await done()) return give(new Map());

  const items = await prisma.orderItem.findMany({ where: { id: { in: input.lines.map((line) => line.itemId) } }, select: { id: true, orderId: true, nameSnapshot: true, handedOverQty: true, handedOverAt: true, qty: true, arrivedQty: true, cancelledAt: true } });
  if (items.length !== input.lines.length) throw conflict('Зарим бараа олдсонгүй.');
  const stale = input.lines.find((line) => handedQtyOf(items.find((item) => item.id === line.itemId)!) !== line.expectedHandedQty);
  if (stale) throw conflict(`"${items.find((item) => item.id === stale.itemId)!.nameSnapshot}"-ийн олголт өөрчлөгдсөн. Дахин ачаална уу.`, { code: 'HANDOVER_STALE', itemId: stale.itemId });
  const orderIds = [...new Set(items.map((item) => item.orderId))];
  await syncOrdersStorageFees(orderIds);
  await syncOrdersCargoFees(orderIds);
  const orders = await prisma.order.findMany({ where: { id: { in: orderIds } }, select: HANDOVER_MONEY_SELECT });
  if (orders.some(leasingHoldsGoods)) throw conflict('Лизингийн үндсэн төлбөр дутуу. Лизингийн дансанд төлнө, дэлгүүрийн кассанд бүү ав.', { code: 'LEASING_BALANCE_DUE' });
  // Хэрэглэгчийн QR-ыг дэмий хаахгүй: эхлээд болох эсэхийг нь үзнэ.
  const owing = await assertCollectable(prisma, input.lines.map((line) => line.itemId), { method, reference, dues }, new Map(orders.map((order) => [order.id, shopDueAmount(order)])));
  try {
    return await give(await closeQpay(owing));
  } catch (error) {
    if (await done()) return give(new Map());
    throw error;
  }
}
