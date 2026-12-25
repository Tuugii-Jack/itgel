import { prisma } from '../../src/prisma.js';

const BLOCK = 1000;

/**
 * Давхцахгүй утасны дугаар үүсгэгч: `const phoneOf = await phonePool()`. Дуудагч бүр тестийн сангийн дарааллаас
 * өөрийн 1000 дугаарыг авдаг тул өөр файл, өөр процессынхтой ч давхцахгүй. Санамсаргүй тоо ашиглахгүй.
 * 91–97, 81–87 эхлэлтэй: тестүүдийн бэхлэсэн 9911…, 8811… дугааруудтай давхцахгүй.
 */
export async function phonePool(prefix: '8' | '9' = '9'): Promise<() => string> {
  const [row] = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('test-phone-blocks'))`;
    await tx.$executeRaw`CREATE SEQUENCE IF NOT EXISTS test_phone_blocks MINVALUE 1000 MAXVALUE 7999 CYCLE`;
    return tx.$queryRaw<{ block: number }[]>`SELECT nextval('test_phone_blocks')::int AS block`;
  });
  let used = 0;
  return () => {
    if (used >= BLOCK) throw new Error(`Нэг тест ${BLOCK}-аас олон дугаар ашиглалаа: phonePool()-ийг дахин дуудна уу.`);
    return `${prefix}${row!.block * BLOCK + used++}`;
  };
}
