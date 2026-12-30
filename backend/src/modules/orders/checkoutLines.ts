import { prisma } from '../../prisma.js';
import { badRequest, conflict, isAppError } from '../../lib/errors.js';
import {
  indexExpiredReserved,
  loadExpiredReservedHolds,
  sellableAvailable,
  skuExpiredKey,
  unpaidHoldCutoff,
} from '../../lib/expiredReadyHold.js';
import { assertComboExists } from '../../lib/combos.js';
import { normalizeSelections, optionsFromVariants } from '../../lib/options.js';
import { comboLabel, findSku } from '../../lib/skuStock.js';
import { getSettingsCached } from '../../services/settings.js';
import type { NewOrderLine } from './createWithCode.js';
import { snapshotOrderLines } from './lineSnapshots.js';
import { assertStarted } from './roundStart.js';

export type CheckoutLine = {
  /** Дэлгүүрийн зүгээс ТОЙРГИЙН id — /products тэрийг буцаадаг. */
  productId: string;
  selections?: Record<string, string>;
  size?: string;
  color?: string;
};

/** Сагсны мөрүүдийг шалгах, үнэлэхэд хэрэгтэй бүхнийг нэг дор уншина. */
export async function loadCheckout(lines: CheckoutLine[], now = new Date()) {
  const rounds = await prisma.productRound.findMany({
    where: { id: { in: lines.map((line) => line.productId) }, deletedAt: null },
    include: { product: { include: { variants: true } }, optionPrices: true, skuStocks: true },
  });
  const readyIds = rounds.filter((round) => round.closeAt === null).map((round) => round.id);
  const holdCutoff = unpaidHoldCutoff((await getSettingsCached()).unpaidCancelHours, now);
  const expired = indexExpiredReserved(
    holdCutoff ? await loadExpiredReservedHolds(prisma, holdCutoff, readyIds) : [],
  );
  return { byId: new Map(rounds.map((round) => [round.id, round])), readyIds, holdCutoff, expired, now };
}

type PickLine = Pick<CheckoutLine, 'selections' | 'size' | 'color'>;
type PickProduct = Parameters<typeof assertComboExists>[0] & { variants: Parameters<typeof optionsFromVariants>[0] };

/** Төрөл бүрийн утга сонгогдсон, тийм хослол байгаа эсэх. Байгаа төрлүүдийнх нь сонголтыг буцаана. */
export function pickSelections(product: PickProduct, line: PickLine): Record<string, string> {
  const options = optionsFromVariants(product.variants);
  const selections = normalizeSelections(line);
  for (const opt of options) {
    const value = selections[opt.name];
    if (!value || !opt.values.includes(value)) {
      throw badRequest(`"${product.name}" барааны ${opt.name}-г сонгоно уу.`, { option: opt.name, values: opt.values });
    }
  }
  const picked = Object.fromEntries(options.map((opt) => [opt.name, selections[opt.name]!]));
  assertComboExists(product, picked);
  return picked;
}

/**
 * Мөрийг захиалж болохгүй бол хэрэглэгчид харуулах алдаа шиднэ.
 * `stock` — бэлэн барааны одоо авч болох тоо, урьдчилсан захиалгад null.
 */
export function checkOrderable(
  line: CheckoutLine,
  { byId, expired, now }: Awaited<ReturnType<typeof loadCheckout>>,
): { label: string; stock: number | null } {
  const round = byId.get(line.productId);
  if (!round) throw badRequest(`Бараа олдсонгүй: ${line.productId}`);
  const name = round.product.name;

  if (round.product.deletedAt !== null) throw conflict(`"${name}" олдсонгүй.`);
  const roundStock = sellableAvailable(
    round.available ?? Math.max(0, round.stock - (round.reserved ?? 0)),
    expired.byRound.get(round.id) ?? 0,
  );
  if (round.status !== 'ACTIVE' && !(round.closeAt === null && round.status === 'SOLD_OUT' && roundStock > 0)) {
    throw conflict(`"${name}" одоогоор захиалах боломжгүй байна.`);
  }
  assertStarted(round, now);
  if (round.closeAt && round.closeAt <= now) {
    throw conflict(`"${name}" барааны захиалга хаагдсан байна.`);
  }
  const picked = pickSelections(round.product, line);

  if (round.closeAt !== null) return { label: `"${name}"`, stock: null };
  if (round.skuStocks.length === 0) return { label: `"${name}" барааны`, stock: roundStock };
  const sku = findSku(round.skuStocks, picked);
  if (!sku) throw conflict(`"${name}" барааны сонголтыг сонгоно уу.`);
  return {
    label: `"${name}" — ${comboLabel(picked)}`,
    stock: sellableAvailable(
      sku.available ?? Math.max(0, sku.stock - (sku.reserved ?? 0)),
      expired.bySku.get(skuExpiredKey(round.id, sku.skuKey)) ?? 0,
    ),
  };
}

/** Сагсны нэг мөрийн одоогийн үнэ, үлдэгдэл. Захиалга үүсгэхтэй ижил дүрэм: эндээс авсан үнийг `expectedPrice` болгож илгээнэ. */
export function quoteLine(item: CheckoutLine, checkout: Awaited<ReturnType<typeof loadCheckout>>): { available: boolean; price: number | null; stock: number | null; reason?: 'COMBO_UNAVAILABLE' | 'NOT_STARTED'; startAt?: string } {
  try {
    const { stock } = checkOrderable(item, checkout);
    if (stock !== null && stock <= 0) return { available: false, price: null, stock: null };
    return { available: true, price: snapshotOrderLines([{ ...item, qty: 1 }], checkout.byId)[0]!.unitPrice, stock };
  } catch (error) {
    if (!isAppError(error)) throw error;
    // Бараа нь зарагдсаар байгаа, зөвхөн энэ хослол байхгүй: хэрэглэгч өөр сонголт авч болохыг мэднэ.
    const { code, startAt } = (error.details as { code?: string; startAt?: string } | undefined) ?? {};
    return {
      available: false, price: null, stock: null,
      ...(code === 'COMBO_UNAVAILABLE' && { reason: 'COMBO_UNAVAILABLE' as const }),
      ...(code === 'ROUND_NOT_STARTED' && { reason: 'NOT_STARTED' as const, startAt }),
    };
  }
}

/** Хэрэглэгчийн харсан үнэ серверийнхээс зөрвөл захиалгыг бүхэлд нь зогсооно. Үнэ илгээгээгүй мөрийг алгасна. */
export function assertExpectedPrices(
  lines: (CheckoutLine & { expectedPrice?: number })[],
  priced: NewOrderLine[],
): void {
  const changed = lines.flatMap((line, i) => {
    const price = priced[i]!.unitPrice;
    if (line.expectedPrice === undefined || line.expectedPrice === price) return [];
    return [{ productId: line.productId, selections: normalizeSelections(line), price }];
  });
  if (changed.length === 0) return;
  throw conflict('Барааны үнэ өөрчлөгдсөн байна. Шинэ дүнг хараад дахин дарна уу.', {
    code: 'PRICE_CHANGED',
    items: changed,
  });
}
