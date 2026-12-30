import type { Prisma } from '@prisma/client';
import { conflict } from '../../lib/errors.js';
import { selectionImage } from '../../lib/combos.js';
import { computeArrival } from '../../lib/date.js';
import { itemSelections, normalizeSelections, sizeColorFromSelections } from '../../lib/options.js';
import { skuKeyOf } from '../../lib/skuStock.js';
import { prisma } from '../../prisma.js';
import { loadCheckout, quoteLine } from './checkoutLines.js';

type Tx = Prisma.TransactionClient;

/** Нэг мөрд багтах ширхэг (`POST /orders`). */
export const MAX_LINE_QTY = 50;

/** Хэрэглэгч өөрөө сагсаасаа үүсгэсэн захиалгууд. Админы шивснийг ялгана. */
export async function ownMade(ids: string[], db: Pick<Tx, 'auditLog'> = prisma): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const rows = await db.auditLog.findMany({ where: { entity: 'Order', entityId: { in: ids }, action: 'CREATE', actor: { startsWith: 'customer:' } }, select: { entityId: true } });
  return new Set(rows.map((row) => row.entityId));
}

/**
 * Захиалга цуцлагдахтай НЭГ transaction-д барааг нь эзнийх нь сагсанд буцаана: хоёулаа болно, эсвэл аль нь ч үгүй. Захиалга нэг л удаа
 * цуцлагддаг тул бараа давхардахгүй. Зөвхөн хэрэглэгчийн өөрийн үүсгэсэн, мөнгө огт ороогүй захиалга. `changes` — мөрийн шинэ тоо, 0 бол хассан.
 * Түгжээний дараалал: захиалга → тойрог, үлдэгдэл → сагсны мөр. Захиалга үүсгэх ч сагсны мөрөө хамгийн сүүлд авдаг.
 */
export async function returnToCart(tx: Tx, orderId: string, changes?: ReadonlyMap<string, number>): Promise<void> {
  const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: { where: { cancelledAt: null }, orderBy: { id: 'asc' } }, _count: { select: { payments: true } } } });
  if (order.paidAmount !== 0 || order._count.payments > 0 || !(await ownMade([orderId], tx)).has(orderId)) return;
  const lines = order.items.map((item) => ({ item, qty: Math.min(MAX_LINE_QTY, changes?.get(item.id) ?? item.qty), selections: itemSelections(item) }))
    .filter(({ qty }) => qty > 0).map((line) => ({ ...line, skuKey: skuKeyOf(line.selections) }))
    // Хоёр захиалга зэрэг буцахад мөрүүдээ ижил дарааллаар түгжинэ.
    .sort((a, b) => (`${a.item.roundId} ${a.skuKey}` < `${b.item.roundId} ${b.skuKey}` ? -1 : 1));
  for (const { item, qty, selections, skuKey } of lines) {
    await tx.$executeRaw`
      INSERT INTO "CartLine" (id, "customerId", "roundId", selections, "skuKey", qty, "seenPrice", "fromOrderId")
      VALUES (${`cl${item.id}`}, ${order.customerId}, ${item.roundId}, ${JSON.stringify(selections)}::jsonb, ${skuKey}, ${qty}, ${item.unitPrice}, ${orderId})
      ON CONFLICT ("customerId", "roundId", "skuKey") DO UPDATE
        SET qty = LEAST(${MAX_LINE_QTY}, "CartLine".qty + EXCLUDED.qty), "seenPrice" = EXCLUDED."seenPrice", "fromOrderId" = EXCLUDED."fromOrderId", "updatedAt" = now()`;
  }
}

/** Цуцлагдсан захиалгыг ажилтан сэргээвэл сагсанд буцсан бараа нь хоёр болохгүй. */
export async function takeBackFromCart(tx: Tx, orderId: string): Promise<void> {
  await tx.cartLine.deleteMany({ where: { fromOrderId: orderId } });
}

export type CartLineRef = { id: string; qty: number };
const LINE = { round: { include: { product: { include: { variants: true } } } } } satisfies Prisma.CartLineInclude;

/** Сагсанд буцсан бараа, одоогийн үнэ, үлдэгдлээр. Захиалга нь хаагдсан бол `available: false`. */
export async function savedLines(customerId: string) {
  const rows = await prisma.cartLine.findMany({ where: { customerId }, include: LINE, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], take: 100 });
  if (rows.length === 0) return [];
  const checkout = await loadCheckout(rows.map((row) => ({ productId: row.roundId })));
  return rows.map((row) => {
    const { round } = row, selections = normalizeSelections({ selections: row.selections as Record<string, string> }), ready = round.closeAt === null;
    const quote = quoteLine({ productId: row.roundId, selections }, checkout), eta = ready ? computeArrival(null, 0, 0) : null;
    return {
      id: row.id, qty: row.qty,
      /** Дэлгүүрт «бараа» нь тойрог. */
      productId: row.roundId, name: round.product.name, image: selectionImage(round.product, selections), type: ready ? 'ready' as const : 'order' as const,
      selections, ...sizeColorFromSelections(selections), ownerKind: round.ownerKind === 'LEASING' ? 'LEASING' as const : 'SHOP' as const,
      arriveFrom: eta?.arriveFrom.toISOString() ?? '', arriveTo: eta?.arriveTo.toISOString() ?? '',
      /** Захиалсан үеийн үнэ нь өөр байсан бол `priceWas`. */
      price: quote.price ?? row.seenPrice, priceWas: quote.price !== null && quote.price !== row.seenPrice ? row.seenPrice : null,
      stock: quote.stock ?? 0, available: quote.available, noCombo: quote.reason === 'COMBO_UNAVAILABLE',
      ...(quote.startAt && { startAt: quote.startAt }),
    };
  });
}

const CHANGED = 'Сагс тань өөр төхөөрөмж дээр өөрчлөгдсөн байна. Бараа, тоогоо шалгаад дахин дарна уу.';

/**
 * Захиалга үүсгэх transaction-ий төгсгөлд: захиалгад орсон мөрүүдийг сагснаас авна. Аль нэг нь алга, эсвэл тоо нь өөр бол өөр төхөөрөмж
 * түрүүлсэн: захиалга бүхэлдээ үүсэхгүй. Авсан барааг буцаана.
 */
export async function consumeCartLines(tx: Tx, customerId: string, refs: readonly CartLineRef[]) {
  if (refs.length === 0) return [];
  const ids = refs.map((ref) => ref.id);
  await tx.$queryRaw`SELECT id FROM "CartLine" WHERE "customerId" = ${customerId} AND id = ANY(${ids}) ORDER BY "roundId", "skuKey" FOR UPDATE`;
  const rows = await tx.cartLine.findMany({ where: { customerId, id: { in: ids } } });
  if (rows.length !== new Set(ids).size || refs.some((ref) => rows.find((row) => row.id === ref.id)?.qty !== ref.qty)) throw conflict(CHANGED, { code: 'CART_CHANGED' });
  await tx.cartLine.deleteMany({ where: { id: { in: ids } } });
  return rows.map(({ roundId, skuKey, qty }) => ({ roundId, skuKey, qty }));
}
export type ConsumedLine = Awaited<ReturnType<typeof consumeCartLines>>[number];

/** Тоог нь солих, 0 бол хасах. Алга болсон мөр: өөр төхөөрөмж захиалсан, хассан. Алдаа биш, хөтөч сагсаа дахин уншина. */
export async function setCartLine(customerId: string, id: string, qty: number): Promise<{ changed: boolean }> {
  const where = { id, customerId };
  const { count } = qty > 0 ? await prisma.cartLine.updateMany({ where, data: { qty } }) : await prisma.cartLine.deleteMany({ where });
  return { changed: count > 0 };
}
