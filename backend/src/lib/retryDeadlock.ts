import { Prisma } from '@prisma/client';

const isDeadlock = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError
    ? error.code === 'P2034' || (error.code === 'P2010' && (error.meta as { code?: string } | undefined)?.code === '40P01')
    : error instanceof Prisma.PrismaClientUnknownRequestError && error.message.includes('40P01');

/**
 * Хоёр transaction бие биенээ хүлээвэл Postgres нэгийг нь бүтнээр нь буцаадаг: түүнийг дахин ажиллуулна.
 * `run` зөвхөн нэг transaction байна, гадна талд юу ч өөрчлөхгүй.
 */
export async function retryDeadlock<T>(run: () => Promise<T>, attempts = 3): Promise<T> {
  for (let left = attempts - 1; ; left -= 1) {
    try {
      return await run();
    } catch (error) {
      if (left <= 0 || !isDeadlock(error)) throw error;
    }
  }
}
