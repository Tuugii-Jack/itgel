import type { Prisma } from '@prisma/client';
import { arrivedQtyOf, handedQtyOf, orderedQtyOf, waitingQtyOf, type QtyItem } from './itemQty.js';
import { itemSelections } from './options.js';
import { skuKeyOf } from './skuStock.js';

/**
 * Мөрийн ирсэн хэсгүүд: карго, агуулахын хоног хоёулаа үүнээс гарна. Хэсэг бүр өөрийн ирэлтийн үнэ, өдөртэй.
 *
 * - Урьдчилсан захиалга: карго зөвхөн ирсэн ширхэгт, ирэлтийнхээ үнээр. Бүртгэлгүй хуучин ирсэн ширхэг гаргалтынхаа одоогийн нэгж үнээр
 *   (`cargoUnitFee` тогтсон бол түүгээр), `item.arrivedAt`-аас.
 * - Бэлэн бараа (`closeAt` хоосон): бүх ширхэг нь одоогийн нэгж үнээр, `item.arrivedAt`-аас. Ирэлт гэж байхгүй.
 * - Олгоход эхэлж ирсэн ширхэг эхэлж гарна.
 */
export type CargoFeeRow = { skuKey: string; cargoFee: number };
export type CargoRound = { cargoFee: number; cargoFees?: CargoFeeRow[] | null } | null | undefined;

export type AllocatedPart = { id: string; qty: number; cargoFee: number; arrivedAt: Date };
export type FeeItem = QtyItem & {
  selections?: unknown;
  size?: string | null;
  color?: string | null;
  fulfilment?: 'PICKUP' | 'DELIVERY' | null;
  round?: (NonNullable<CargoRound> & { closeAt?: Date | null }) | null;
  cargoUnitFee?: number | null;
  cargoPrepaid?: number | null;
  storageSettled?: number | null;
  /** Ирэлтийн хуваарилалт. Мөрийг уншихдаа `FEE_ITEM`, эсвэл `arrivals: true`-гаар заавал хамт авна. */
  arrivals?: AllocatedPart[] | null;
};

/** Карго, хураамж бодоход хэрэгтэй багана. */
export const FEE_ITEM = {
  qty: true, arrivedQty: true, arrivedAt: true, handedOverQty: true, handedOverAt: true, cancelledAt: true, fulfilment: true,
  selections: true, size: true, color: true, cargoUnitFee: true, cargoPrepaid: true, storageSettled: true,
  round: { select: { closeAt: true, cargoFee: true, cargoFees: { select: { skuKey: true, cargoFee: true } } } },
  arrivals: { select: { id: true, qty: true, cargoFee: true, arrivedAt: true } },
} satisfies Prisma.OrderItemSelect;

/** `include`-ээр уншдаг газарт: захиалгын мөр бүтнээрээ, дээр нь хураамж бодоход хэрэгтэй холбоос. */
export const FEE_INCLUDE = { round: { include: { cargoFees: true } }, arrivals: true } satisfies Prisma.OrderItemInclude;

/** Сонголтын нэгж карго: яг таарсан мөр байхгүй бол гаргалтын үндсэн үнэ. Дараагийн ирэлт энэ үнээр эхэлнэ. */
export function unitCargoFee(round: CargoRound, selections: Record<string, string>): number {
  const base = round?.cargoFee ?? 0;
  const key = skuKeyOf(selections);
  if (!key || !round?.cargoFees?.length) return base;
  return round.cargoFees.find((row) => row.skuKey === key)?.cargoFee ?? base;
}

export const lineCargoFee = (qty: number, round: CargoRound, selections: Record<string, string>): number => Math.max(0, qty) * unitCargoFee(round, selections);

/** Ирэлт гэж байхгүй бэлэн бараа. Захиалгатай гаргалтыг бэлэн болгосон бол ирсэн хэсэг нь ирэлтээрээ үлдэнэ. */
export const isReadyLine = (item: Pick<FeeItem, 'round' | 'arrivals'>): boolean => item.round?.closeAt === null && !item.arrivals?.length;

export type ArrivedPart = { qty: number; cargoFee: number; arrivedAt: Date | null; allocationId: string | null };

const unitOf = (item: FeeItem): number => (isReadyLine(item) ? null : item.cargoUnitFee) ?? unitCargoFee(item.round, itemSelections(item));
const time = (value: Date | string | null | undefined): Date | null => (value ? new Date(value) : null);

/** Ирсэн хэсгүүд, эхэлж ирснээс нь. Нийлбэр нь үргэлж ирсэн тоотой тэнцүү: дутвал бүртгэлгүй хуучин ширхэг, илүү бол хамгийн сүүлийнхээс хасна. */
export function arrivedParts(item: FeeItem): ArrivedPart[] {
  const arrived = item.arrivedQty != null ? arrivedQtyOf(item) : item.arrivedAt ? orderedQtyOf(item) : 0;
  let left = arrived;
  const recorded: ArrivedPart[] = [];
  for (const row of [...(item.arrivals ?? [])].sort((a, b) => a.arrivedAt.getTime() - b.arrivedAt.getTime() || (a.id < b.id ? -1 : 1))) {
    const qty = Math.min(row.qty, left);
    if (qty <= 0) break;
    recorded.push({ qty, cargoFee: row.cargoFee, arrivedAt: row.arrivedAt, allocationId: row.id });
    left -= qty;
  }
  return left > 0 ? [{ qty: left, cargoFee: unitOf(item), arrivedAt: time(item.arrivedAt), allocationId: null }, ...recorded] : recorded;
}

/** Агуулахаас гарсан `skip` ширхгийг эхнээс нь хасаад дараагийн `take` ширхэг. */
export function partsAfter(parts: readonly ArrivedPart[], skip: number, take = Infinity): ArrivedPart[] {
  const out: ArrivedPart[] = [];
  let gone = skip, room = take;
  for (const part of parts) {
    const passed = Math.min(gone, part.qty), qty = Math.min(part.qty - passed, room);
    gone -= passed;
    room -= qty;
    if (qty > 0) out.push({ ...part, qty });
  }
  return out;
}

/** Мөрийн карго. `prepaidRoom` — ирээгүй ширхэгт урьдчилж төлсөн байж болох дээд дүн: түүнээс дотогшийг илүү төлөлт гэж үзэхгүй. */
export function lineCargo(item: FeeItem): { fee: number; prepaidRoom: number } {
  if (item.cancelledAt) return { fee: 0, prepaidRoom: 0 };
  if (isReadyLine(item)) return { fee: orderedQtyOf(item) * unitOf(item), prepaidRoom: 0 };
  const waiting = waitingQtyOf(item);
  return {
    fee: arrivedParts(item).reduce((sum, part) => sum + part.qty * part.cargoFee, 0),
    prepaidRoom: waiting > 0 ? Math.max(waiting * unitOf(item), item.cargoPrepaid ?? 0) : 0,
  };
}

/** Мөрд ногдож болох карго бүтнээрээ: ирсэн нь ба ирээгүйд нь урьдчилж төлсөн байж болох нь. Солиход шинэ мөр рүү хэдийг нь авч явахыг бодно. */
export const lineCargoWorth = (item: FeeItem): number => { const { fee, prepaidRoom } = lineCargo(item); return fee + prepaidRoom; };

export type CargoMoney = {
  isLeasing?: boolean | null;
  subtotal: number;
  leasingFee?: number | null;
  storageFee?: number | null;
  paidAmount: number;
  refundedAmount: number;
  shopPaidAmount?: number | null;
  writtenOffAmount?: number | null;
};

/**
 * Агуулах, каргонд оногдох мөнгө: барааны үнийн дараа үлдсэн нь. Эхлээд хураамж, дараа нь карго төлөгдсөнд тооцно (`unpaidCargoFee`-тай нэг дараалал).
 * Лизингийн захиалгад карго дэлгүүрийн данстай: үндсэн төлбөр үлдсэн ч карго нь төлөгдсөн байж болно.
 */
export function moneyForFees(order: CargoMoney): number {
  const net = order.paidAmount - order.refundedAmount, leasingFee = order.leasingFee ?? 0;
  const left = net + (order.writtenOffAmount ?? 0) - order.subtotal - leasingFee;
  if (!order.isLeasing && leasingFee <= 0) return left;
  const shopPaid = Math.max(0, order.shopPaidAmount ?? 0);
  return Math.max(left, shopPaid + Math.max(0, net - shopPaid - leasingFee - order.subtotal));
}

/**
 * Захиалгын карго: ирсэн ширхэг бүрийн ирэлтийнхээ үнэ. Ирээгүй ширхэгт карго нэхэхгүй. Ирээгүйд нь урьд нь төлчихсөн мөнгийг дээр нь
 * үлдээнэ: илүү төлөлт, буцаалт болж харагдахгүй, ирэхэд нь тооцогдоно.
 */
export function orderCargoFee(order: CargoMoney, items: readonly FeeItem[]): number {
  let fee = 0, room = 0;
  for (const item of items) {
    const line = lineCargo(item);
    fee += line.fee;
    room += line.prepaidRoom;
  }
  if (room <= 0) return fee;
  return fee + Math.min(room, Math.max(0, moneyForFees(order) - (order.storageFee ?? 0) - fee));
}

/** Агуулахад байгаа (аваагүй) хэсгүүд. */
export const storedParts = (item: FeeItem): ArrivedPart[] => {
  if (item.cancelledAt) return [];
  const parts = arrivedParts(item), arrived = parts.reduce((sum, part) => sum + part.qty, 0);
  return partsAfter(parts, handedQtyOf({ ...item, arrivedQty: arrived }));
};

/** Агуулахад байгаа ширхгийн карго: «Барааг авах» хуудасны мөрд. Бэлэн бараанд мөрийнх нь бүтэн карго. */
export const storedCargo = (item: FeeItem): number => (isReadyLine(item) ? lineCargo(item).fee : storedParts(item).reduce((sum, part) => sum + part.qty * part.cargoFee, 0));
