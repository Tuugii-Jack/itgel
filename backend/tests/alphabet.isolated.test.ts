import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { byName } from '../src/lib/alphabet.js';
import { prisma } from '../src/prisma.js';
import { startApp } from './helpers/httpApp.js';
import { seedAdmin, seedCatalog } from './helpers/seedAdmin.js';

/** Монгол А-Я: Ө нь О-ийн, Ү нь У-ийн дараа. Сангийн эрэмбэ эднийг хамгийн ард гаргадаг. */
const SORTED = ['Аяга', 'Ердийн сандал', 'Ёотонгийн сав', 'Жүржийн шүүсэгч', 'Орны бүтээлэг', 'Өлгүүр', 'Пүүз', 'Ус буцалгагч', 'Үсний хатаагч', 'Фен', 'Ширээ 2', 'Ширээ 10', 'Ялаа хөөгч'];
const SHUFFLED = [7, 12, 0, 9, 5, 2, 11, 4, 8, 1, 10, 3, 6].map((i) => SORTED[i]!);

let app: Awaited<ReturnType<typeof startApp>>;
beforeAll(async () => { app = await startApp(); });
afterAll(async () => { await app.close(); });
const get = async (path: string, headers = {}) => {
  const response = await fetch(`${app.url}/api${path}`, { headers });
  expect(response.status, path).toBe(200);
  return (await response.json()) as { data: any; meta: { total: number; pages: number } };
};

it('том жижиг үсэг хамаагүй, ижил нэр тогтмол дараалалтай', () => {
  const rows = ['аяга', 'Өрөө', 'АЯГА 2', 'орон'].map((name, i) => ({ id: `${i}`, name }));
  expect(rows.sort(byName).map((row) => row.name)).toEqual(['аяга', 'АЯГА 2', 'орон', 'Өрөө']);
  expect([{ id: 'b', name: 'Ор' }, { id: 'a', name: 'Ор' }].sort(byName).map((row) => row.id)).toEqual(['a', 'b']);
});

it('монгол цагаан толгойн 35 үсэг бүгд байрандаа, үгийн дунд ч', () => {
  const alphabet = [...'абвгдеёжзийклмноөпрстуүфхцчшщъыьэюя'];
  for (const wrap of [(l: string) => l, (l: string) => `${l.toUpperCase()}яа`, (l: string) => `Са${l}аа`]) {
    const rows = alphabet.map((letter, i) => ({ id: `${i}`, name: wrap(letter) }));
    expect([...rows].reverse().sort(byName).map((row) => row.name)).toEqual(rows.map((row) => row.name));
  }
});

describe('ангилал А-Я', () => {
  it('дэлгүүр, дэлгүүрийн нүүр, админ, лизинг дөрөв ижил', async () => {
    const c = await seedCatalog();
    // Хуучин дугаарлалт (sortOrder) дараалалд нөлөөлөхгүй.
    for (const [i, name] of SHUFFLED.entries()) {
      const category = await prisma.category.create({ data: { name: `${name} ${c.t}`, sortOrder: i } });
      const product = await prisma.product.create({ data: { name: `x-${c.t}-${i}`, categoryId: category.id } });
      await prisma.productRound.create({ data: { productId: product.id, roundNo: 1, costPrice: 0, sellPrice: 1000, stock: 5, available: 5, status: 'ACTIVE' } });
    }
    const mine = (rows: { name: string }[]) => rows.filter((row) => row.name.endsWith(` ${c.t}`)).map((row) => row.name.slice(0, -c.t.length - 1));
    const [admin, leasing] = [await seedAdmin('ADMIN'), await seedAdmin('LEASING')];
    expect(mine((await get('/categories')).data)).toEqual(SORTED);
    expect(mine((await get('/home')).data.categories)).toEqual(SORTED);
    expect(mine((await get('/admin/categories', admin.headers)).data)).toEqual(SORTED);
    expect(mine((await get('/leasing/products/categories', leasing.headers)).data)).toEqual(SORTED);
  });
});

describe('админы барааны жагсаалт А-Я', () => {
  it('хуудас бүрээр дараалал зөв, давхардахгүй, дутахгүй; бүтэн ба товч хэлбэр ижил', async () => {
    const admin = await seedAdmin('ADMIN');
    const c = await seedCatalog();
    for (const name of [...SHUFFLED, 'Өлгүүр']) await prisma.product.create({ data: { name: `${name} ${c.t}`, categoryId: c.category.id } });
    const want = [...SORTED.slice(0, 5), 'Өлгүүр', ...SORTED.slice(5)];
    for (const view of ['', '&view=templates']) {
      const rows: { id: string; name: string }[] = [];
      for (let page = 1; page <= 4; page += 1) {
        const { data, meta } = await get(`/admin/products?sort=name&q=${c.t}&category=${c.category.id}&pageSize=5&page=${page}${view}`, admin.headers);
        expect(meta).toMatchObject({ total: 15, pages: 3 });
        rows.push(...data);
      }
      // seedCatalog-ийн «p-…» нь латин: монгол үсгийн ард.
      expect(rows.map((row) => row.name)).toEqual([...want.map((name) => `${name} ${c.t}`), c.product.name]);
      expect(new Set(rows.map((row) => row.id)).size).toBe(15);
    }
  });

  it('эрэмбэ хүсээгүй жагсаалт (гаргалтууд) өмнөх шигээ: сүүлд зассан нь эхэнд', async () => {
    const admin = await seedAdmin('ADMIN');
    const c = await seedCatalog();
    for (const [i, name] of ['Аяга', 'Ялаа', 'Орон'].entries()) await prisma.product.create({ data: { name: `${name} ${c.t}`, categoryId: c.category.id, updatedAt: new Date(Date.now() + (i + 1) * 60_000) } });
    const { data } = await get(`/admin/products?q=${c.t}&category=${c.category.id}`, admin.headers);
    expect(data.map((row: { name: string }) => row.name.split(/[ -]/)[0])).toEqual(['Орон', 'Ялаа', 'Аяга', 'p']);
  });

  it('архивын хайлт мөн А-Я', async () => {
    const admin = await seedAdmin('ADMIN');
    const c = await seedCatalog();
    for (const name of ['Үсний', 'Өлгүүр', 'Ус', 'Орон']) await prisma.product.create({ data: { name: `${name} ${c.t}`, categoryId: c.category.id } });
    const { data } = await get(`/admin/archive/search?q=${c.t}`, admin.headers);
    expect(data.products.map((row: { name: string }) => row.name.split(/[ -]/)[0])).toEqual(['Орон', 'Өлгүүр', 'Ус', 'Үсний', 'p']);
  });
});
