import type { Order, Payment, Prisma } from '@prisma/client';
import { beginActorIdempotency, hashActorPayload, loadActorIdempotency } from '../../lib/actorIdempotency.js';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors.js';
import { lockOrder } from '../../lib/orderLock.js';
import { lockedTransaction } from '../../lib/retryDeadlock.js';
import { prisma } from '../../prisma.js';
import { bankReceipt, bankReference, lockBankReference, manualBankRecipients } from '../../services/manualBankPayment.js';
import { computeTotals, recalcOrderTotals, type OrderTotals } from '../../services/money.js';
import { recordPaymentWithTotals } from '../../services/payments.js';
import { syncOrderStorageFee } from '../../services/storageFee.js';
import { confirmPaidOrder } from './autoConfirm.js';
import { assertCancelStillSafe } from './cancel.js';
import { closeQpay, type CounterMethod } from './counterPayment.js';

/**
 * Захиалгын хуудаснаас гараар бүртгэх орлого: карт, бэлэн, данс. Зөвхөн ADMIN. Лизингийн хэсэг зөвхөн дансаар.
 * Дараалал нь олгох үеийн төлбөртэй ижил (`counterPayment.ts`): нээлттэй QPay-г хаана → түгжээн дотор дүнг дахин шалгаад бүртгэнэ.
 */
type Tx = Prisma.TransactionClient;
type Payee = 'SHOP' | 'LEASING';
type Client = Pick<Tx, 'order' | 'payment' | 'itgelSettlementPayment'>;
const KIND = 'MANUAL_PAYMENT';
const WORDS = { next: 'Шинэ үлдэгдлийг хараарай.', nothing: 'юу ч бүртгээгүй' };

export type ManualPaymentInput = {
  orderId: string; method: CounterMethod; amount: number; reference?: string; note?: string; payeeKind?: Payee;
  /** Дэлгэц дээр харагдсан үлдэгдэл. Хуучин нээлттэй хуудас илгээдэггүй: дансны орлогод л заавал биш. */
  due?: number;
  role: string | undefined; actorAdminId: string; key?: string | null;
};
type Result = { payment: Payment; totals: OrderTotals; replayed: boolean };

export const dueChanged = (due: number) => conflict('Төлөх үлдэгдэл өөрчлөгдсөн байна. Төлбөр бүртгээгүй. Шинэ дүнг хараад дахин бүртгэнэ үү.', { code: 'DUE_CHANGED', due });

export function assertMayRecord(role: string | undefined): void {
  if (role !== 'ADMIN') throw forbidden('Гараар төлбөрийг зөвхөн үндсэн ADMIN бүртгэнэ.');
}

/** Дансанд гүйлгээний дугаар заавал. Картын баримтын дугаар заавал биш, бэлэнд дугаар байхгүй. */
export const referenceOf = (method: CounterMethod, raw?: string): string | null =>
  method === 'BANK_TRANSFER' ? bankReference(raw ?? '') : method === 'CARD' ? raw?.trim() || null : null;

/** Бүртгэж болох эсэх. Урьдчилж нэг, түгжээний дотор дахин нэг шалгана. Ижил дансны гүйлгээ давтагдсан бол анхных нь. */
async function check(db: Client, order: Order | null, input: ManualPaymentInput, reference: string | null): Promise<{ payee: Payee; replay: Payment | null }> {
  if (!order) throw notFound('Захиалга олдсонгүй.');
  const leasing = order.isLeasing || order.payeeKind === 'LEASING', bank = input.method === 'BANK_TRANSFER';
  const payee = input.payeeKind ?? (leasing ? undefined : 'SHOP');
  if (!payee) throw badRequest('Мөнгө орсон хүлээн авагчийг сонгоно уу.');
  const existing = bank ? await bankReceipt(db as Tx, reference!) : null;
  if (existing) {
    if (existing.method !== 'BANK_TRANSFER') throw conflict('Энэ гүйлгээ QPay эсвэл өөр аргаар бүртгэгдсэн. Дансаар давхар нэмэхгүй.');
    const original = existing.orderId === order.id ? order : await db.order.findUnique({ where: { id: existing.orderId } });
    const originalPayee = existing.payeeKind ?? (original?.isLeasing || original?.payeeKind === 'LEASING' ? 'LEASING' : 'SHOP');
    if (existing.orderId !== order.id || existing.amount !== input.amount || originalPayee !== payee) throw conflict('Энэ гүйлгээ өөр захиалга, дүн эсвэл хүлээн авагчид аль хэдийн бүртгэгдсэн.');
    return { payee, replay: existing };
  }
  if (order.deletedAt || order.status === 'CANCELLED' || order.debtClosedAt) throw conflict('Устсан, цуцалсан эсвэл өр хаасан захиалгад орлого нэмэхгүй.');
  if (payee === 'LEASING' && !bank) throw conflict('Лизингийн төлбөрийг зөвхөн дансаар бүртгэнэ. Картаар, бэлнээр карго, агуулахын төлбөрийг л авна.', { code: 'LEASING_BANK_ONLY' });
  const due = manualBankRecipients(order).find((row) => row.payeeKind === payee)?.dueAmount ?? 0;
  if (input.due !== undefined && input.due !== due) throw dueChanged(due);
  if (input.amount > due) throw conflict('Сонгосон хүлээн авагчийн үлдэгдлээс их дүн бүртгэхгүй.', { maxAmount: due });
  return { payee, replay: null };
}

export async function recordManualPayment(input: ManualPaymentInput): Promise<Result> {
  assertMayRecord(input.role);
  const { orderId, method, key } = input, actor = `admin:${input.actorAdminId}`;
  if (method !== 'BANK_TRANSFER' && (input.due === undefined || !key)) throw badRequest('Хуудсаа дахин ачаалаад төлбөрөө бүртгэнэ үү.');
  const reference = referenceOf(method, input.reference);
  const once = key ? { kind: KIND, actorId: input.actorAdminId, key, payloadHash: hashActorPayload([orderId, method, input.amount, reference, input.note ?? null, input.payeeKind ?? null]) } : null;
  /** Давхар дарсан, хариу нь тасарсны дараах давталт: анхны төлбөр нь буцна. */
  const saved = async (): Promise<Result | null> => {
    const record = once && (await loadActorIdempotency(prisma, once));
    if (!record) return null;
    if (record.payloadHash !== once.payloadHash) throw conflict('Энэ Idempotency-Key өөр хүсэлтэд ашиглагдсан.', { code: 'IDEMPOTENCY_KEY_REUSED' });
    const [payment, order] = await Promise.all([
      prisma.payment.findUniqueOrThrow({ where: { id: (record.response as { paymentId: string }).paymentId } }),
      prisma.order.findUniqueOrThrow({ where: { id: orderId } }),
    ]);
    return { payment, totals: computeTotals(order), replayed: true };
  };

  const write = async (): Promise<Result> => {
    await syncOrderStorageFee(orderId);
    // Хэрэглэгчийн QR-ыг дэмий хаахгүй: эхлээд болох эсэхийг нь үзнэ.
    const seen = await prisma.order.findUnique({ where: { id: orderId } });
    const { replay } = await check(prisma, seen, input, reference);
    if (replay) return { payment: replay, totals: computeTotals(seen!), replayed: true };
    const closed = (await closeQpay([orderId], WORDS)).get(orderId)!;
    return lockedTransaction(async (tx) => {
      if (method === 'BANK_TRANSFER') await lockBankReference(tx, reference!);
      await lockOrder(tx, orderId);
      const attempt = once && (await beginActorIdempotency(tx, once));
      if (attempt && !attempt.created) {
        const { paymentId } = attempt.record.response as { paymentId: string };
        return { payment: await tx.payment.findUniqueOrThrow({ where: { id: paymentId } }), totals: await recalcOrderTotals(tx, orderId), replayed: true };
      }
      const finish = async (result: Result) => {
        if (attempt) await tx.actorIdempotency.update({ where: { id: attempt.record.id }, data: { response: { paymentId: result.payment.id } } });
        return result;
      };
      const totals = await recalcOrderTotals(tx, orderId);
      const { payee, replay: raced } = await check(tx, await tx.order.findUnique({ where: { id: orderId } }), input, reference);
      if (raced) return finish({ payment: raced, totals, replayed: true });
      await assertCancelStillSafe(tx, orderId, closed, { doing: 'Төлбөр бүртгэж', again: 'Дахин дарна уу.' });
      return finish({ ...(await recordPaymentWithTotals(tx, { orderId, kind: 'PAYMENT', amount: input.amount, method, reference, note: input.note, payeeKind: payee, actor })), replayed: false });
    });
  };

  let result = await saved();
  if (!result) {
    try {
      result = await write();
    } catch (error) {
      result = await saved();
      if (!result) throw error;
    }
  }
  // Лизингийн шимтгэл орсон бол баталгаажна. Дэлгүүрийн захиалгыг ажилтан өөрөө баталгаажуулна.
  await confirmPaidOrder(orderId, actor, { fresh: true });
  return result;
}

/** Гараар оруулж байгаа шинэ захиалгын «Одоо төлсөн»: захиалгатайгаа нэг transaction-д бүртгэгдэнэ. */
export type NewOrderPayment = { method: CounterMethod; amount: number; reference: string | null; due: number };

export async function payNewOrder(tx: Tx, orderId: string, pay: NewOrderPayment, actor: string): Promise<void> {
  if (pay.reference && pay.method === 'BANK_TRANSFER') {
    await lockBankReference(tx, pay.reference);
    if (await bankReceipt(tx, pay.reference)) throw conflict('Энэ гүйлгээний дугаар аль хэдийн бүртгэгдсэн байна. Захиалга үүсээгүй.', { code: 'BANK_REFERENCE_USED' });
  }
  const { dueAmount } = await recalcOrderTotals(tx, orderId);
  if (dueAmount !== pay.due) throw conflict('Барааны үнэ өөрчлөгдсөн байна. Захиалга үүсээгүй, төлбөр бүртгээгүй. Хуудсаа дахин ачаална уу.', { code: 'DUE_CHANGED', due: dueAmount });
  if (pay.amount > dueAmount) throw conflict('Үлдэгдлээс их дүн бүртгэхгүй.', { maxAmount: dueAmount });
  await recordPaymentWithTotals(tx, { orderId, kind: 'PAYMENT', amount: pay.amount, method: pay.method, reference: pay.reference, payeeKind: 'SHOP', actor });
}
