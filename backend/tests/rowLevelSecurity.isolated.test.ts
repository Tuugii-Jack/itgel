import { readFileSync } from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/prisma.js';

/**
 * Supabase нь public схемийг нийтийн түлхүүрээр API-аар гаргадаг. RLS асаалттай, policy-гүй хүснэгтийг
 * тэр замаар хэн ч уншиж чадахгүй. Манай API хүснэгтийн эзнээр холбогддог тул RLS түүнд нөлөөлөхгүй.
 */
afterAll(() => prisma.$disconnect());

const tables = () => prisma.$queryRaw<{ name: string; rls: boolean; forced: boolean }[]>`
  SELECT c.relname AS name, c.relrowsecurity AS rls, c.relforcerowsecurity AS forced
  FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') ORDER BY 1`;

describe('Row Level Security', () => {
  it('public схемийн хүснэгт бүрд асаалттай (шинэ хүснэгтийн migration-д ENABLE ROW LEVEL SECURITY нэмнэ)', async () => {
    const rows = await tables();
    expect(rows.length).toBeGreaterThan(30);
    expect(rows.filter((row) => !row.rls).map((row) => row.name)).toEqual([]);
    // FORCE тавибал манай API өөрөө уншиж чадахгүй болно.
    expect(rows.filter((row) => row.forced).map((row) => row.name)).toEqual([]);
  });

  it('policy байхгүй: нийтийн түлхүүрээр юу ч уншигдахгүй', async () => {
    const policies = await prisma.$queryRaw<{ name: string }[]>`
      SELECT tablename || '.' || policyname AS name FROM pg_policies WHERE schemaname = 'public'`;
    expect(policies).toEqual([]);
  });

  it('аль хэдийн асаалттай санд migration алдаагүй дахин ажиллана', async () => {
    const sql = readFileSync(new URL('../prisma/migrations/20261223180000_enable_rls_late_tables/migration.sql', import.meta.url), 'utf8');
    const statements = sql.replace(/^--.*$/gm, '').split(';').map((part) => part.trim()).filter(Boolean);
    expect(statements).toHaveLength(2);
    for (let i = 0; i < 2; i++) for (const statement of statements) await prisma.$executeRawUnsafe(statement);
    expect((await tables()).every((row) => row.rls)).toBe(true);
  });
});
