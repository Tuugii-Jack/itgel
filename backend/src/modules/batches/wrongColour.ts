/**
 * Ачаа хүлээн авахад «Өөр өнгө ирсэн»: дутуу сонголтыг хүлээж байсан захиалгуудаас сонгож, ирсэн өнгөөр нь солино.
 * Солих дүрэм, түгжээ, хадгалалт нь захиалгын «Солих»-тай нэг (`saveOrderEdit`). Захиалга бүр тусдаа: нэг нь болохгүй бол бусад нь үргэлжилнэ.
 */
import { prisma } from '../../prisma.js';
import { AppError, forbidden, notFound } from '../../lib/errors.js';
import { accountedQtyOf } from '../../lib/itemQty.js';
import { skuKeyOf } from '../../lib/skuStock.js';
import { isOrdered } from '../orders/state.js';
import { selectionsFromItem } from '../../services/readyStock.js';
import { qtyWithCourier } from '../deliveries/withCourier.js';
import { editVersion, swapBlock } from '../orders/editRules.js';
import { previewOrderEdit, saveOrderEdit, type EditOutcome, type EditRequest } from '../orders/edit.js';

type Selections = Record<string, string>;
export type WrongLine = { roundId: string; selections: Selections };
export type WrongPick = { orderId: string; itemId: string; version: string; qty: number; price?: 'ORIGINAL' | 'NEW' };
export type WrongSave = WrongPick & { expected: { total: number; dueAmount: number; waiting: number } };
type Failure = { itemId: string; code: string | null; name: string | null; message: string; reason: string | null; prices: { original: number; current: number } | null };

function assertAdmin(role: string | undefined): void {
  if (role !== 'ADMIN') throw forbidden('Барааг зөвхөн үндсэн ADMIN солино.');
}
async function assertInBatch(batchId: string, roundId: string): Promise<void> {
  if (!(await prisma.productRound.count({ where: { id: roundId, batchId, deletedAt: null, batch: { deletedAt: null } } }))) throw notFound('Энэ багцад байхгүй бараа байна.');
}

/** Дутуу сонголтыг хүлээж байгаа захиалгууд, захиалсан дарааллаар: ирэлтийн хуваарилалттай ижил дараалал. */
export async function wrongColourCandidates(batchId: string, { roundId, selections }: WrongLine, role: string | undefined) {
  assertAdmin(role);
  await assertInBatch(batchId, roundId);
  const key = skuKeyOf(selections);
  const items = await prisma.orderItem.findMany({
    where: { roundId, cancelledAt: null, order: { deletedAt: null, status: { not: 'CANCELLED' }, batchOmittedAt: null } },
    include: { order: { include: { customer: { select: { name: true } }, items: { orderBy: { id: 'asc' }, include: { round: true } } } } },
  });
  const rows = items.filter((item) => skuKeyOf(selectionsFromItem(item)) === key && accountedQtyOf(item) < item.qty && isOrdered(item.order))
    .sort((a, b) => a.order.createdAt.getTime() - b.order.createdAt.getTime() || a.id.localeCompare(b.id));
  const out = await qtyWithCourier(prisma, { orderId: { in: rows.map((row) => row.orderId) } });
  const outOf = (ids: string[]) => new Map([...out].filter(([id]) => ids.includes(id)));
  return rows.map((item) => ({
    itemId: item.id, orderId: item.orderId, code: item.order.code, name: item.order.customer.name, orderedAt: item.order.createdAt.toISOString(),
    qty: item.qty - accountedQtyOf(item), unitPrice: item.unitPrice,
    blocked: swapBlock(item.order, item.order.items.find((row) => row.id === item.id)!, out),
    version: editVersion(item.order, outOf(item.order.items.map((row) => row.id))),
  }));
}

const requestOf = (pick: WrongPick, line: WrongLine, to: Selections, role: string | undefined): EditRequest => ({
  orderId: pick.orderId, role, version: pick.version, lines: [],
  swap: { itemId: pick.itemId, roundId: line.roundId, selections: to, qty: pick.qty, reason: 'WRONG', arrival: 'HERE', price: pick.price },
});
async function failureOf(pick: WrongPick, error: unknown): Promise<Failure> {
  if (!(error instanceof AppError)) console.error('[wrong-colour] захиалга солигдсонгүй:', error);
  const details = error instanceof AppError ? (error.details as { code?: string; original?: number; current?: number } | undefined) : undefined;
  const order = await prisma.order.findUnique({ where: { id: pick.orderId }, select: { code: true, customer: { select: { name: true, phone: true } } } });
  return {
    itemId: pick.itemId, code: order?.code ?? null, name: order ? order.customer.name?.trim() || order.customer.phone : null,
    message: error instanceof AppError ? error.message : 'Хадгалж чадсангүй. Дахин оролдоно уу.', reason: details?.code ?? null,
    prices: details?.code === 'PRICE_CHOICE' ? { original: details.original!, current: details.current! } : null,
  };
}

export async function previewWrongColour(batchId: string, line: WrongLine, to: Selections, picks: WrongPick[], role: string | undefined, actor: string) {
  assertAdmin(role);
  await assertInBatch(batchId, line.roundId);
  const rows: { itemId: string; orderId: string; outcome: EditOutcome }[] = [], failed: Failure[] = [];
  for (const pick of picks) {
    try {
      rows.push({ itemId: pick.itemId, orderId: pick.orderId, outcome: await previewOrderEdit(requestOf(pick, line, to, role), actor) });
    } catch (error) { failed.push(await failureOf(pick, error)); }
  }
  return { rows, failed };
}

/** `key` — нэг «Хадгалах». Давтан илгээхэд солигдсон нь дахин солигдохгүй, үлдсэн нь үргэлжилнэ. */
export async function saveWrongColour(batchId: string, line: WrongLine, to: Selections, picks: WrongSave[], input: { role: string | undefined; actorId: string; key: string; note?: string }) {
  assertAdmin(input.role);
  await assertInBatch(batchId, line.roundId);
  const done: string[] = [], failed: Failure[] = [];
  for (const pick of picks) {
    try {
      await saveOrderEdit({ ...requestOf(pick, line, to, input.role), actorId: input.actorId, key: `${input.key}:${pick.itemId}`, reason: input.note, expected: pick.expected });
      done.push(pick.itemId);
    } catch (error) { failed.push(await failureOf(pick, error)); }
  }
  return { done, failed };
}
