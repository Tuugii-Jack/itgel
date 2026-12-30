import type { Prisma } from '@prisma/client';
import { audit } from '../../lib/audit.js';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { lockRounds } from '../../lib/orderLock.js';
import { lockedTransaction } from '../../lib/retryDeadlock.js';
import { roundDeadlinePassed, roundNotStarted } from '../../lib/roundShop.js';

type Tx = Prisma.TransactionClient;
export const MAX_START_ROUNDS = 200;

/** Гаргалтад хадгалах эхлэх цаг зөв эсэх. `closeAt: null` — бэлэн бараа: эхлэх цаггүй. */
export function assertStartAt(startAt: Date | null | undefined, closeAt: Date | null, now = new Date()): void {
  if (startAt == null) return;
  if (closeAt === null) throw badRequest('Эхлэх цагийг зөвхөн урьдчилсан захиалгад тавина.');
  if (startAt <= now) throw badRequest('Эхлэх цаг өнгөрсөн байна. Шууд эхлүүлэх бол цаг тавихгүй хадгална уу.');
  if (startAt >= closeAt) throw badRequest('Эхлэх цаг хаагдах цагаас өмнө байх ёстой.');
}

/** Захиалга орсон гаргалтууд: төлөөгүй нь ч. Цуцлагдсаныг тооцохгүй. */
async function ordered(tx: Tx, roundIds: string[]): Promise<Set<string>> {
  const rows = await tx.orderItem.findMany({
    where: { roundId: { in: roundIds }, cancelledAt: null, order: { deletedAt: null, status: { not: 'CANCELLED' } } },
    select: { roundId: true }, distinct: ['roundId'],
  });
  return new Set(rows.map((row) => row.roundId));
}

/** Гаргалтууд `FOR UPDATE` түгжигдсэн үед. Захиалсан хүнтэй гаргалтын эхлэл ирээдүй рүү явахгүй. */
export async function assertMayDelay(tx: Tx, roundId: string): Promise<void> {
  if ((await ordered(tx, [roundId])).size > 0) throw conflict('Захиалга орсон тул эхлэх цагийг нь хойшлуулах боломжгүй.', { code: 'ROUND_HAS_ORDERS' });
}

const listed = (names: string[]) => `${names.slice(0, 3).map((name) => `«${name}»`).join(', ')}${names.length > 3 ? ` болон өөр ${names.length - 3} бараа` : ''}`;

/**
 * Олон гаргалтыг нэг дор: `startAt: null` — одоо эхлэх. Бүгд, эсвэл аль нь ч үгүй. Ноорог, нуусан нь идэвхтэй болно: эс тэгвэл цаг нь
 * болсон ч дэлгүүрт гарахгүй.
 */
export async function startRounds(ids: string[], input: { startAt: Date | null; showBeforeStart?: boolean }, actor: string): Promise<{ rounds: number; published: number }> {
  const roundIds = [...new Set(ids)];
  return lockedTransaction(async (tx) => {
    await lockRounds(tx, roundIds);
    const now = new Date();
    const rounds = await tx.productRound.findMany({ where: { id: { in: roundIds }, deletedAt: null, ownerKind: 'SHOP', product: { deletedAt: null } }, select: { id: true, status: true, closeAt: true, startAt: true, showBeforeStart: true, product: { select: { name: true } } } });
    if (rounds.length !== roundIds.length) throw notFound('Сонгосон барааны зарим нь олдсонгүй. Жагсаалтаа шинэчилнэ үү.');
    const refuse = (bad: typeof rounds, text: string, code: string) => { if (bad.length > 0) throw conflict(`${listed(bad.map((round) => round.product.name))}: ${text}`, { code, ids: bad.map((round) => round.id) }); };
    refuse(rounds.filter((round) => round.closeAt === null), 'бэлэн бараа тул эхлэх цаггүй. Сонголтоос хасна уу.', 'ROUND_READY');
    refuse(rounds.filter((round) => !['ACTIVE', 'DRAFT', 'HIDDEN'].includes(round.status) || roundDeadlinePassed(round.closeAt, now)), 'захиалга нь хаагдсан. Сонголтоос хасна уу.', 'ROUND_CLOSED');
    if (input.startAt) {
      const { startAt } = input;
      if (startAt <= now) throw badRequest('Эхлэх цаг өнгөрсөн байна. «Одоо эхлэх»-ийг дарна уу.');
      refuse(rounds.filter((round) => round.closeAt! <= startAt), 'эхлэх цаг хаагдах цагаас нь өмнө байх ёстой.', 'START_AFTER_CLOSE');
      const taken = await ordered(tx, roundIds);
      refuse(rounds.filter((round) => taken.has(round.id)), 'захиалга орсон тул эхлэх цагийг нь хойшлуулахгүй. Сонголтоос хасна уу.', 'ROUND_HAS_ORDERS');
    }
    const next = (round: (typeof rounds)[number]) => ({
      status: 'ACTIVE' as const,
      // Аль хэдийн эхэлснийг хэвээр: «Одоо эхлэх» түүнд юу ч өөрчлөхгүй.
      startAt: input.startAt ?? (roundNotStarted(round, now) ? null : round.startAt),
      showBeforeStart: input.startAt ? (input.showBeforeStart ?? round.showBeforeStart) : round.showBeforeStart,
    });
    const changed = rounds.filter((round) => { const to = next(round); return to.status !== round.status || to.startAt?.getTime() !== round.startAt?.getTime() || to.showBeforeStart !== round.showBeforeStart; });
    for (const round of changed) {
      const data = next(round);
      await tx.productRound.update({ where: { id: round.id }, data });
      const { status, startAt, showBeforeStart } = round;
      await audit({ actor, action: 'UPDATE', entity: 'ProductRound', entityId: round.id, before: { status, startAt, showBeforeStart }, after: data }, tx);
    }
    return { rounds: changed.length, published: changed.filter((round) => round.status !== 'ACTIVE').length };
  });
}
