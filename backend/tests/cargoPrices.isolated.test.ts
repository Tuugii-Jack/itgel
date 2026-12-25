import { afterAll, beforeAll, expect, it } from 'vitest';

let app: { url: string; close: () => Promise<void> };
let prisma: typeof import('../src/prisma.js').prisma;
let seed: typeof import('./helpers/seedAdmin.js');
beforeAll(async () => {
  ({ prisma } = await import('../src/prisma.js'));
  seed = await import('./helpers/seedAdmin.js');
  app = await (await import('./helpers/httpApp.js')).startApp();
});
afterAll(() => app?.close());

/** Хоёр ажилтан нэг багцын карго үнийг зэрэг нээсэн. */
it('нээлттэй байсан хуудас өөр хүний хадгалсан карго үнийг дарахгүй', async () => {
  const { headers } = await seed.seedAdmin('ADMIN');
  const { round, t } = await seed.seedCatalog();
  const batch = await prisma.batch.create({ data: { name: `Cargo ${t}` } });
  await prisma.productRound.update({ where: { id: round.id }, data: { batchId: batch.id, status: 'CLOSED' } });
  const [red, blue] = [{ Өнгө: 'Улаан' }, { Өнгө: 'Хөх' }];
  const save = async (item: Record<string, unknown>) => {
    const response = await fetch(`${app.url}/api/admin/batches/${batch.id}/cargo-fees`, { method: 'POST', headers, body: JSON.stringify({ items: [{ roundId: round.id, ...item }] }) });
    return { status: response.status, body: await response.json() };
  };
  const fees = async () => Object.fromEntries((await prisma.roundCargoFee.findMany({ where: { roundId: round.id } })).map((row) => [Object.values(row.selections as object)[0], row.cargoFee]));
  const both = (a: number, b: number, seenA: number, seenB: number) => save({ cargoFee: a, variants: [{ selections: red, cargoFee: a, seen: seenA }, { selections: blue, cargoFee: b, seen: seenB }] });

  expect((await both(6_000, 0, 0, 0)).status).toBe(200);
  expect(await fees()).toEqual({ Улаан: 6_000, Хөх: 0 });
  const stale = await both(0, 3_000, 0, 0);
  expect(stale).toMatchObject({ status: 409, body: { error: { details: { code: 'CARGO_CHANGED' } } } });
  expect(await fees()).toEqual({ Улаан: 6_000, Хөх: 0 });
  // Зэрэг дарсан хоёроос нэг нь л хадгалагдана.
  const race = await Promise.all([both(7_000, 0, 6_000, 0), both(8_000, 0, 6_000, 0)]);
  expect(race.map((r) => r.status).sort()).toEqual([200, 409]);
  // Сонголтгүй бараа, мөн хуучин хуудас (seen илгээдэггүй) өмнөх шигээ.
  expect((await save({ cargoFee: 500 })).status).toBe(200);
  expect((await save({ cargoFee: 900, seen: 400 })).status).toBe(409);
  expect((await save({ cargoFee: 900, seen: 500 })).status).toBe(200);
});
