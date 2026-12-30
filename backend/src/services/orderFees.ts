import type { Setting } from '@prisma/client';
import { orderCargoFee, type CargoMoney, type FeeItem } from '../lib/arrivedParts.js';
import { feesFrozen } from './money.js';
import { peekStorageFee, type StorageFeeBreakdown } from './storageFee.js';

export type FeeOrder<I extends FeeItem = FeeItem> = CargoMoney & { id: string; status: string; storageFee: number; cargoFee: number; dueAmount: number; items: I[] };
/** `arrivals` ачаалаагүй мөрийг хүлээж авахгүй: ирэлтийн үнэ, өдөр нь алдагдана. */
type Loaded = FeeItem & { arrivals: NonNullable<FeeItem['arrivals']>; round: NonNullable<FeeItem['round']> };

/**
 * Захиалгын карго, агуулахын хураамж яг одоо хэд вэ. Бичихгүй: дэлгэцэд харуулах, сонгохоос өмнө бодох бүх газар үүгээр.
 * Хадгалах нь ижил функцүүдээр (`recalcOrderTotals`, `syncOrderStorageFee`). `items` — авах арга нь солигдвол ямар болохыг бодоход.
 */
export function currentFees(
  order: FeeOrder<Loaded>,
  settings: Pick<Setting, 'storageFeePerDay' | 'storageFreeDays'>,
  now = new Date(),
  items: Loaded[] = order.items,
): { cargoFee: number; storageFee: number; storage: StorageFeeBreakdown; dueAmount: number } {
  const storage = peekStorageFee({ id: order.id, status: order.status, storageFee: order.storageFee, items }, settings, now), storageFee = storage.fee;
  const cargoFee = feesFrozen(order) ? order.cargoFee : orderCargoFee({ ...order, storageFee }, items);
  return { cargoFee, storageFee, storage, dueAmount: order.dueAmount - order.cargoFee - order.storageFee + cargoFee + storageFee };
}
