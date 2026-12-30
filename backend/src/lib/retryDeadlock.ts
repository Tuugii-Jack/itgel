import { AsyncLocalStorage } from 'node:async_hooks';
import { Prisma } from '@prisma/client';
import { prisma } from '../prisma.js';
import { runAfterCommit } from './afterCommit.js';

const isDeadlock = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError
    ? error.code === 'P2034' || (error.code === 'P2010' && (error.meta as { code?: string } | undefined)?.code === '40P01')
    : error instanceof Prisma.PrismaClientUnknownRequestError && error.message.includes('40P01');

const inside = new AsyncLocalStorage<true>();

/**
 * Хоёр transaction бие биенээ хүлээвэл Postgres нэгийг нь бүтнээр нь буцаадаг: түүнийг дахин ажиллуулна. Энэ нь нөөц хамгаалалт,
 * үндсэн нь түгжээний нэг дараалал (`orderLock.ts`). `run` зөвхөн сантай ажиллана: давтагдах тул QPay, SMS, и-мэйл дотор нь байж болохгүй.
 */
export async function retryDeadlock<T>(run: () => Promise<T>, attempts = 3): Promise<T> {
  for (let left = attempts - 1; ; left -= 1) {
    try {
      return await inside.run(true, run);
    } catch (error) {
      if (left <= 0 || !isDeadlock(error)) throw error;
      console.warn('[retry] түгжрэл: дахин оролдож байна');
      // Мөргөлдсөн хоёр яг зэрэг дахин эхлэхгүй.
      await new Promise((resolve) => setTimeout(resolve, 10 + Math.random() * 40));
    }
  }
}

/**
 * Захиалга, гаргалт, үлдэгдэл түгждэг transaction бүр үүгээр явна. `run` давтагдаж болно: гаднах хувьсагчид нэмж бичихгүй.
 * Хаагдсаны дараах ажлыг (`afterCommit`) дуустал хүлээнэ.
 */
export async function lockedTransaction<T>(run: (tx: Prisma.TransactionClient) => Promise<T>, options?: { timeout?: number; isolationLevel?: Prisma.TransactionIsolationLevel }): Promise<T> {
  let committed: Prisma.TransactionClient | null = null;
  const result = await retryDeadlock(() => prisma.$transaction((tx) => { committed = tx; return run(tx); }, options));
  if (committed) await runAfterCommit(committed);
  return result;
}

/** Гадагш дуудлага бүр үүнийг асууна. Тестэд алдаа шиднэ; production-д хэрэглэгчийн төлбөрийг зогсоохгүй, логт үлдээнэ. */
export function assertOutsideRetry(service: string): void {
  if (!inside.getStore()) return;
  const error = new Error(`${service}: давтагдаж болох transaction дотроос гадагш дуудлага хийсэн.`);
  if (process.env.NODE_ENV !== 'production') throw error;
  console.error('[retry]', error);
}
