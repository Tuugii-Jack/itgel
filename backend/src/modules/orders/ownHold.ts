import { prisma } from '../../prisma.js';
import { conflict, isAppError } from '../../lib/errors.js';
import { normalizeSelections, selectionsOf } from '../../lib/options.js';
import { goodsLabel } from '../../lib/orderWords.js';
import { skuKeyOf } from '../../lib/skuStock.js';
import type { CheckoutLine } from './checkoutLines.js';

type Round = { closeAt: Date | null; skuStocks: unknown[]; product: { name: string } };

/**
 * Бэлэн бараа дууссан гэж татгалзах гэж байна. Гэтэл сүүлийнх нь энэ хүний өөрийнх нь төлөөгүй захиалгад
 * нөөцлөгдсөн бол тэр захиалгыг нь хэлнэ. Зөвхөн татгалзсан үед уншина; өөр хүний захиалгыг хэзээ ч хэлэхгүй.
 */
export async function explainOwnHold(
  customerId: string,
  line: CheckoutLine,
  round: Round | undefined,
  refusal: unknown,
): Promise<unknown> {
  if (!round || round.closeAt !== null || !isAppError(refusal) || refusal.status !== 409) return refusal;
  const held = await prisma.orderItem.findMany({
    where: {
      roundId: line.productId,
      stockHold: 'RESERVED',
      cancelledAt: null,
      order: { customerId, status: 'NEW', deletedAt: null },
    },
    select: { selections: true, order: { select: { code: true, items: { orderBy: { id: 'asc' }, select: { nameSnapshot: true, cancelledAt: true } } } } },
    orderBy: { order: { createdAt: 'desc' } },
  });
  const wanted = skuKeyOf(normalizeSelections(line));
  const mine = held.find((item) => round.skuStocks.length === 0 || skuKeyOf(selectionsOf(item.selections)) === wanted);
  if (!mine) return refusal;
  const orderCode = mine.order.code;
  return conflict(`"${round.product.name}" таны төлөөгүй «${goodsLabel(mine.order.items)}» захиалгад нөөцлөгдсөн байна. Тэр захиалгаа төлнө үү.`, {
    code: 'HELD_BY_OWN_ORDER',
    orderCode,
  });
}
