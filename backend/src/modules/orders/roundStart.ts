import type { Prisma } from '@prisma/client';
import { badRequest, conflict, type AppError } from '../../lib/errors.js';
import { roundNotStarted, roundUnseen, startText } from '../../lib/roundShop.js';

type Tx = Prisma.TransactionClient;
type Round = { id: string; startAt?: Date | null; showBeforeStart?: boolean; product: { name: string } };

/** Ажилтанд: аль бараа, хэзээ эхлэхийг хэлнэ. */
export const notStartedError = (round: Round, now = new Date()): AppError =>
  conflict(`"${round.product.name}" барааны захиалга ${startText(round.startAt!, now)} эхэлнэ.`, { code: 'ROUND_NOT_STARTED', productId: round.id, startAt: round.startAt!.toISOString() });

/** Хэрэглэгчид: харагдахгүй барааны нэр, цагийг ч хэлэхгүй. Байхгүй бараатай ижил хариу. */
export function assertStarted(round: Round, now = new Date()): void {
  if (roundUnseen(round, now)) throw badRequest(`Бараа олдсонгүй: ${round.id}`);
  if (roundNotStarted(round, now)) throw notStartedError(round, now);
}

/**
 * Захиалгад шинээр орох гаргалтуудыг COMMIT хүртэл барина: энэ хооронд админ эхлэх цагийг нь хойшлуулахгүй (`FOR UPDATE`-тэй
 * зөрчилдөнө, бусад захиалга, ширхгийн өөрчлөлтөд саадгүй). Хойшлуулах нь түрүүлсэн бол шинэ цаг нь энд уншигдана.
 */
export async function holdRounds(tx: Tx, roundIds: string[]): Promise<Round[]> {
  const ids = [...new Set(roundIds)].sort();
  if (ids.length === 0) return [];
  await tx.$queryRaw`SELECT "id" FROM "ProductRound" WHERE "id" = ANY(${ids}) AND "closeAt" IS NOT NULL ORDER BY "id" COLLATE "C" FOR KEY SHARE`;
  return tx.productRound.findMany({ where: { id: { in: ids }, startAt: { not: null } }, select: { id: true, startAt: true, showBeforeStart: true, product: { select: { name: true } } } });
}

/** Захиалга үүсгэх transaction дотор, бичихээс өмнө. */
export async function holdStarted(tx: Tx, roundIds: string[], refuse: (round: Round) => void = assertStarted): Promise<void> {
  for (const round of await holdRounds(tx, roundIds)) refuse(round);
}
