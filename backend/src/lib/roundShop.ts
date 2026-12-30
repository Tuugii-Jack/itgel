import type { Prisma, ProductStatus } from '@prisma/client';
import { diffUbDays, ubYmd, UB_OFFSET_MINUTES } from './date.js';

const SHOP_STATUSES: ProductStatus[] = ['ACTIVE', 'SOLD_OUT'];

/** Хаах цаг нь ирсэн эсэх — cron төлөв солихоос өмнө ч захиалга хаагдсан гэж үзнэ. */
export function roundDeadlinePassed(closeAt: Date | null, now = new Date()): boolean {
  return closeAt !== null && closeAt.getTime() <= now.getTime();
}

type Start = { startAt?: Date | null; showBeforeStart?: boolean };

/** Эхлэх цаг нь болоогүй. Яг цагтаа нээлттэй. */
export const roundNotStarted = ({ startAt }: Start, now = new Date()): boolean => startAt != null && startAt.getTime() > now.getTime();

/** Эхлээгүй, «эхлэхээс өмнө харуулах» сонгоогүй: жагсаалтад ч, шууд холбоосоор ч байхгүй мэт. */
export const roundUnseen = (round: Start, now = new Date()): boolean => roundNotStarted(round, now) && !round.showBeforeStart;

/** `roundUnseen`-ий эсрэг, асуулгад. */
export const seenRoundWhere = (now = new Date()): Prisma.ProductRoundWhereInput => ({ OR: [{ startAt: null }, { startAt: { lte: now } }, { showBeforeStart: true }] });

/** Өгүүлбэр дунд: «өнөөдөр 10:00-д», «маргааш 10:00-д», «1-р сарын 5, 10:00-д». Улаанбаатарын цагаар. */
export function startText(startAt: Date, now = new Date()): string {
  const time = new Date(startAt.getTime() + UB_OFFSET_MINUTES * 60_000).toISOString().slice(11, 16);
  const days = diffUbDays(startAt, now), { month, day } = ubYmd(startAt);
  return `${days === 0 ? 'өнөөдөр ' : days === 1 ? 'маргааш ' : `${month}-р сарын ${day}, `}${time}-д`;
}

/** Хаах цаг хүрсэн ACTIVE тойрог — UI/API дээр CLOSED. */
export function effectiveRoundStatus(
  status: ProductStatus,
  closeAt: Date | null,
  now = new Date(),
): ProductStatus {
  if (status === 'ACTIVE' && roundDeadlinePassed(closeAt, now)) return 'CLOSED';
  return status;
}

/**
 * Дэлгүүрт харагдах тойрог: идэвхтэй/дууссан, хаах цаг нь хараахан болоогүй, эхэлсэн эсвэл эхлэхээс өмнө харуулахаар сонгосон.
 * CLOSED болон `closeAt` хүрсэн урьдчилсан гаргалт нүүрэнд гарахгүй.
 */
export function shopRoundWhere(now = new Date()): Prisma.ProductRoundWhereInput {
  return {
    deletedAt: null,
    status: { in: SHOP_STATUSES },
    OR: [{ closeAt: null }, { closeAt: { gt: now } }],
    AND: [seenRoundWhere(now)],
  };
}
