import { createHash } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { conflict } from './errors.js';
import { readCheckoutIdempotencyKey } from './checkoutIdempotency.js';

export function readActorIdempotencyKey(
  header: string | string[] | undefined,
  bodyKey?: string,
): string {
  const key = readCheckoutIdempotencyKey(header, bodyKey);
  if (!key) throw conflict('Idempotency-Key заавал байна.');
  return key;
}

export function hashActorPayload(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

export async function loadActorIdempotency(
  tx: Prisma.TransactionClient,
  input: { kind: string; actorId: string; key: string },
) {
  return tx.actorIdempotency.findUnique({
    where: {
      kind_actorId_idempotencyKey: {
        kind: input.kind,
        actorId: input.actorId,
        idempotencyKey: input.key,
      },
    },
  });
}

/**
 * Түлхүүрийг эзэлнэ. `created: false` бол өмнөх хүсэлтийн бичлэг, хариутайгаа. Ижил түлхүүр өөр агуулгатай бол 409.
 * Зэрэг ирсэн хоёр дахь нь эхнийх дуустал хүлээнэ. Давхцсан `create` нь transaction-ыг бүтнээр нь унагадаг тул `skipDuplicates`.
 */
export async function beginActorIdempotency(
  tx: Prisma.TransactionClient,
  input: { kind: string; actorId: string; key: string; payloadHash: string },
): Promise<{ record: { id: string; payloadHash: string; response: unknown }; created: boolean }> {
  const { count } = await tx.actorIdempotency.createMany({
    data: [{ kind: input.kind, actorId: input.actorId, idempotencyKey: input.key, payloadHash: input.payloadHash }],
    skipDuplicates: true,
  });
  const record = await loadActorIdempotency(tx, input);
  if (!record) throw conflict('Хүсэлт давхцсан. Дахин оролдоно уу.');
  if (record.payloadHash !== input.payloadHash) {
    throw conflict('Энэ Idempotency-Key өөр хүсэлтэд ашиглагдсан.', {
      code: 'IDEMPOTENCY_KEY_REUSED',
    });
  }
  return { record, created: count === 1 };
}
