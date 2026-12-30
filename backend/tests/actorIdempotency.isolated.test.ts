import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { beginActorIdempotency, hashActorPayload } from '../src/lib/actorIdempotency.js';
import { AppError } from '../src/lib/errors.js';
import { prisma } from '../src/prisma.js';

/** Нэг түлхүүртэй хоёр хүсэлт яг зэрэг: эхнийх нь бичсэн ч хараахан дуусаагүй байхад хоёр дахь нь ирнэ. Өмнө нь 25P02, 500 болдог байсан. */
async function pair(first: unknown, second: unknown, { fail = false } = {}) {
  const key = randomUUID(), run = (payload: unknown) => ({ kind: 'TEST', actorId: 'admin-1', key, payloadHash: hashActorPayload(payload) });
  let wrote!: () => void, finish!: () => void;
  const written = new Promise<void>((resolve) => { wrote = resolve; }), hold = new Promise<void>((resolve) => { finish = resolve; });
  const one = prisma.$transaction(async (tx) => {
    const attempt = await beginActorIdempotency(tx, run(first));
    wrote();
    await hold;
    if (fail) throw new Error('эхнийх нь болсонгүй');
    await tx.actorIdempotency.update({ where: { id: attempt.record.id }, data: { response: { done: 1 } } });
    return attempt.created;
  });
  const settledOne = one.then((value) => value, () => 'failed' as const);
  await written;
  const two = prisma.$transaction(async (tx) => {
    const attempt = await beginActorIdempotency(tx, run(second));
    // Transaction нь тасраагүй: үргэлжлүүлж болно.
    await tx.$queryRaw`SELECT 1`;
    return { created: attempt.created, response: attempt.record.response };
  }).then((value) => ({ value, error: null }), (error: unknown) => ({ value: null, error }));
  // Хоёр дахь нь санд хүрч, эхнийхийг хүлээж эхэлтэл.
  for (let i = 0; i < 100; i += 1) {
    const [row] = await prisma.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%ActorIdempotency%'`;
    if (row!.n > 0n) break;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  finish();
  return { first: await settledOne, second: await two, rows: await prisma.actorIdempotency.count({ where: { idempotencyKey: key } }) };
}

describe('нэг түлхүүртэй зэрэг хүсэлт', () => {
  it('ижил агуулга: хоёр дахь нь хадгалсан хариуг авна', async () => {
    expect(await pair({ qty: 1 }, { qty: 1 })).toEqual({ first: true, second: { value: { created: false, response: { done: 1 } }, error: null }, rows: 1 });
  });
  it('өөр агуулга: 409, IDEMPOTENCY_KEY_REUSED', async () => {
    const { first, second, rows } = await pair({ qty: 1 }, { qty: 2 });
    expect([first, second.value, rows]).toEqual([true, null, 1]);
    expect(second.error).toBeInstanceOf(AppError);
    expect(second.error).toMatchObject({ status: 409, details: { code: 'IDEMPOTENCY_KEY_REUSED' } });
  });
  it('эхнийх нь болоогүй бол хоёр дахь нь өөрөө хийнэ', async () => {
    expect(await pair({ qty: 1 }, { qty: 1 }, { fail: true })).toEqual({ first: 'failed', second: { value: { created: true, response: null }, error: null }, rows: 1 });
  });
});
