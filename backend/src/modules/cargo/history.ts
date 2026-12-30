import { moneyText } from '../../lib/money.js';
import { orderTitle, TITLE_ITEMS } from '../../lib/orderWords.js';
import { prisma } from '../../prisma.js';
import { adminNames } from '../../services/adminNames.js';
import type { EditChange } from '../orders/edit.js';
import { changeWords } from '../orders/history.js';
import type { SwapFacts } from '../orders/swap.js';

/** «Замд болгосон», «Ирсэн» хоёр өөрийн жагсаалттай. Энд бусад нь: тоо, карго зассан, бараа сольсон. */
export type GoodChange = { id: string; at: string; by: string | null; title: string; lines: string[] };

const LIMIT = 200;
const ACTIONS = ['BATCH_ARRIVAL', 'UPDATE_CARGO_FEES', 'ORDER_SWAP'];
type Selections = Record<string, string>;
type CountLine = { roundId: string; selections?: Selections; arrivedQty?: number };
type FeeItem = { roundId: string; cargoFee: number; variants?: { selections: Selections; cargoFee: number }[] };
type After = { groupId?: string; allocated?: number; released?: number; reason?: string | null; lines?: CountLine[]; items?: FeeItem[]; orderCode?: string; changes?: EditChange[]; swap?: Pick<SwapFacts, 'reason'>; note?: string | null };

const named = (selections: Selections | undefined) => Object.values(selections ?? {}).filter(Boolean).join(', ') || 'Сонголтгүй';
const said = (label: string, text: string | null | undefined) => (text?.trim() ? [`${label}: ${text.trim()}`] : []);

/** Аудитын нэг мөрөөс энэ бараанд хамаарах хэсэг. Хамаагүй бол `null`. */
function changeOf(action: string, after: After, good: { roundId: string; name: string }, orders: ReadonlyMap<string, string>): Pick<GoodChange, 'title' | 'lines'> | null {
  if (action === 'BATCH_ARRIVAL') {
    // «Ирсэн болгох» өөрөө «Ирсэн» хэсэгт байна. Зөвхөн тэмдэглэл нэмсэн нь тоог хөдөлгөөгүй.
    const own = after.groupId || !(after.allocated || after.released) ? [] : (after.lines ?? []).filter((line) => line.roundId === good.roundId);
    return own.length === 0 ? null : { title: 'Ирсэн тоог зассан', lines: [...own.map((line) => `${named(line.selections)}: нийт ${line.arrivedQty ?? 0} ш`), ...said('Шалтгаан', after.reason)] };
  }
  if (action === 'UPDATE_CARGO_FEES') {
    const item = after.items?.find((one) => one.roundId === good.roundId);
    return item ? { title: 'Карго үнэ зассан', lines: item.variants?.length ? item.variants.map((one) => `${named(one.selections)}: ${moneyText(one.cargoFee)}`) : [moneyText(item.cargoFee)] } : null;
  }
  const changes = (after.changes ?? []).filter(({ from, to }) => [...(from ? [from] : []), ...to].some((line) => line.name === good.name));
  if (changes.length === 0) return null;
  return { title: 'Бараа сольсон', lines: [...said('Захиалга', orders.get(after.orderCode ?? '')), ...changes.map(changeWords), ...said('Шалтгаан', after.swap?.reason === 'WRONG' ? 'өөр өнгө ирсэн' : 'хэрэглэгч хүссэн'), ...said('Тэмдэглэл', after.note)] };
}

export async function goodChanges(batchId: string, good: { roundId: string; name: string }): Promise<GoodChange[]> {
  const logs = await prisma.auditLog.findMany({ where: { entity: 'Batch', entityId: batchId, action: { in: ACTIONS } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: LIMIT });
  // Түүхэнд кодоор хадгалсан захиалгыг хүн, бараагаар нь нэрлэнэ: дотоод код дэлгэцэд гарахгүй.
  const codes = [...new Set(logs.flatMap((log) => (log.after as After | null)?.orderCode ?? []))];
  const orders = codes.length === 0 ? [] : await prisma.order.findMany({ where: { code: { in: codes } }, select: { code: true, createdAt: true, items: TITLE_ITEMS, customer: { select: { name: true, phone: true } } } });
  const titles = new Map(orders.map((order) => [order.code, [order.customer.name?.trim() || order.customer.phone, orderTitle(order)].filter(Boolean).join(', ')]));
  const rows = logs.flatMap((log) => { const change = changeOf(log.action, (log.after ?? {}) as After, good, titles); return change ? [{ log, change }] : []; });
  const names = await adminNames(rows.map(({ log }) => log.actor));
  return rows.map(({ log, change }) => ({ id: log.id, at: log.createdAt.toISOString(), by: names.get(log.actor) ?? null, ...change }));
}
