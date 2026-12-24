import { Prisma } from '@prisma/client';

/**
 * Гараар бичсэн SQL-д огноо өгөх цорын ганц зам. Багана `timestamp` (UTC), харин Prisma Date-ийг `timestamptz`-ээр
 * явуулдаг: шууд хийвэл PostgreSQL сангийн цагийн бүсээр хөрвүүлж, UTC биш санд 8 цаг зөрнө. `NOW()`-ийн оронд мөн үүнийг.
 */
export const sqlTime = (date: Date): Prisma.Sql => Prisma.sql`(${date}::timestamptz AT TIME ZONE 'UTC')`;
