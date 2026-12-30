import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/prisma.js';
import { startApp } from './helpers/httpApp.js';
import { seedAdmin, seedCatalog } from './helpers/seedAdmin.js';

/** Гаргалт засах маягт нээлттэй байхад бараа зарагдвал: зарагдсан тоо буцаж нэмэгдэхгүй, илүү зарагдахгүй. */
describe('гаргалтын үлдэгдлийг засах', () => {
  let app: Awaited<ReturnType<typeof startApp>>;
  let one: Awaited<ReturnType<typeof seedAdmin>>;
  let two: Awaited<ReturnType<typeof seedAdmin>>;
  beforeAll(async () => { app = await startApp(); [one, two] = [await seedAdmin('ADMIN'), await seedAdmin('ADMIN')]; });
  afterAll(async () => { await app.close(); });

  const patch = async (who: typeof one, id: string, body: unknown) => {
    const res = await fetch(`${app.url}/api/admin/rounds/${id}`, { method: 'PATCH', headers: who.headers, body: JSON.stringify(body) });
    return { status: res.status, ...((await res.json()) as { data?: any; error?: { message: string; details?: any } }) };
  };
  const plain = async (stock: number) => {
    const { round } = await seedCatalog();
    await prisma.productRound.update({ where: { id: round.id }, data: { stock, available: stock, closeAt: null } });
    /** Төлбөр орж бараа зарагдсан: `commitReadyStock`. */
    const sell = (qty: number) => prisma.productRound.update({ where: { id: round.id }, data: { stock: { decrement: qty }, available: { decrement: qty } } });
    const now = async () => { const row = await prisma.productRound.findUniqueOrThrow({ where: { id: round.id } }); return [row.stock, row.available, row.sellPrice]; };
    return { id: round.id, sell, now };
  };
  const colors = async (rows: Record<string, number>) => {
    const { id } = await plain(Object.values(rows).reduce((sum, n) => sum + n, 0));
    const list = (all: Record<string, number>) => Object.entries(all).map(([color, stock]) => ({ selections: { Өнгө: color }, stock }));
    await patch(one, id, { skuStocks: list(rows) });
    const sell = async (color: string, qty: number) => {
      await prisma.roundSkuStock.updateMany({ where: { roundId: id, skuKey: `Өнгө=${color}` }, data: { stock: { decrement: qty }, available: { decrement: qty } } });
      await prisma.productRound.update({ where: { id }, data: { stock: { decrement: qty }, available: { decrement: qty } } });
    };
    const now = async () => {
      const row = await prisma.productRound.findUniqueOrThrow({ where: { id }, include: { skuStocks: true } });
      return { total: row.stock, ...Object.fromEntries(row.skuStocks.map((sku) => [sku.skuKey.split('=')[1], sku.stock])) };
    };
    return { id, list, sell, now };
  };

  it('үнийг нь л зассан бол энэ хооронд зарагдсан тоо буцаж нэмэгдэхгүй', async () => {
    const { id, sell, now } = await plain(6);
    await sell(2);
    expect((await patch(one, id, { sellPrice: 25_000, stock: 6, skuStocks: [], seen: { stock: 6, skuStocks: [] } })).status).toBe(200);
    expect(await now()).toEqual([4, 4, 25_000]);
  });

  it('үлдэгдлийг нь зассан, гэтэл энэ хооронд зарагдсан бол 409, одоогийн тоог хэлнэ, юу ч өөрчлөхгүй', async () => {
    const { id, sell, now } = await plain(6);
    await sell(2);
    const late = await patch(one, id, { sellPrice: 25_000, stock: 9, skuStocks: [], seen: { stock: 6, skuStocks: [] } });
    expect(late.status).toBe(409);
    expect(late.error?.message).toMatch(/одоо 4 ш/);
    expect(late.error?.details).toMatchObject({ code: 'STOCK_CHANGED', stock: 4 });
    expect(await now()).toEqual([4, 4, 20_000]);
    expect((await patch(one, id, { stock: 9, skuStocks: [], seen: { stock: 4, skuStocks: [] } })).status).toBe(200);
    expect((await now())[0]).toBe(9);
  });

  it('хоёр ажилтан зэрэг засвал нэг нь л хадгалагдана', async () => {
    const { id, now } = await plain(6);
    const seen = { stock: 6, skuStocks: [] };
    const replies = await Promise.all([patch(one, id, { stock: 9, skuStocks: [], seen }), patch(two, id, { stock: 3, skuStocks: [], seen })]);
    expect(replies.map((reply) => reply.status).sort()).toEqual([200, 409]);
    expect((await now())[0]).toBe(replies[0]!.status === 200 ? 9 : 3);
  });

  it('сонголттой бараа: өөр өнгийг нь засахад зарагдсан өнгө хэвээр, зарагдсан өнгөө засвал 409', async () => {
    const { id, list, sell, now } = await colors({ Хар: 4, Цагаан: 3 });
    const seen = { stock: 7, skuStocks: list({ Хар: 4, Цагаан: 3 }) };
    await sell('Хар', 1);
    expect((await patch(one, id, { stock: 9, skuStocks: list({ Хар: 4, Цагаан: 5 }), seen })).status).toBe(200);
    expect(await now()).toEqual({ total: 8, Хар: 3, Цагаан: 5 });
    const late = await patch(two, id, { stock: 12, skuStocks: list({ Хар: 9, Цагаан: 3 }), seen });
    expect(late.status).toBe(409);
    expect(late.error?.message).toMatch(/«Хар» одоо 3 ш/);
    expect(late.error?.details.skuStocks).toHaveLength(2);
    expect(await now()).toEqual({ total: 8, Хар: 3, Цагаан: 5 });
  });

  it('сонголтгүй барааны үлдэгдлийг нэмбэл дэлгүүрт зарагдах тоо нь ч нэмэгдэнэ', async () => {
    const { id, now } = await plain(6);
    expect((await patch(one, id, { stock: 9, skuStocks: [], optionPrices: [] })).status).toBe(200);
    expect(await now()).toEqual([9, 9, 20_000]);
    await prisma.productRound.update({ where: { id }, data: { reserved: 2, available: 7 } });
    expect((await patch(one, id, { stock: 1, skuStocks: [] })).status).toBe(409);
    expect((await patch(one, id, { stock: 5, skuStocks: [] })).status).toBe(200);
    expect((await now()).slice(0, 2)).toEqual([5, 3]);
  });

  it('лизингийн бэлэн бараа ч мөн адил', async () => {
    const owner = await seedAdmin('LEASING');
    const { id, now } = await plain(6);
    const { productId } = await prisma.productRound.update({ where: { id }, data: { ownerKind: 'LEASING', ownerAdminId: owner.admin.id } });
    await prisma.product.update({ where: { id: productId }, data: { ownerKind: 'LEASING', ownerAdminId: owner.admin.id } });
    const res = await fetch(`${app.url}/api/leasing/products/rounds/${id}`, { method: 'PATCH', headers: owner.headers, body: JSON.stringify({ sellPrice: 20_000, stock: 2, skuStocks: [] }) });
    expect(res.status).toBe(200);
    expect((await now()).slice(0, 2)).toEqual([2, 2]);
  });

  it('лизингийн маягт нээлттэй байхад зарагдсан тоо буцаж нэмэгдэхгүй, зассан тоо нь зөрвөл 409', async () => {
    const owner = await seedAdmin('LEASING');
    const { id, sell, now } = await plain(6);
    const { productId } = await prisma.productRound.update({ where: { id }, data: { ownerKind: 'LEASING', ownerAdminId: owner.admin.id } });
    await prisma.product.update({ where: { id: productId }, data: { ownerKind: 'LEASING', ownerAdminId: owner.admin.id } });
    const save = async (body: unknown) => (await fetch(`${app.url}/api/leasing/products/rounds/${id}`, { method: 'PATCH', headers: owner.headers, body: JSON.stringify(body) })).status;
    const seen = { stock: 6, skuStocks: [] };
    await sell(2);
    expect(await save({ sellPrice: 25_000, stock: 6, skuStocks: [], seen })).toBe(200);
    expect(await now()).toEqual([4, 4, 25_000]);
    expect(await save({ sellPrice: 26_000, stock: 9, skuStocks: [], seen })).toBe(409);
    expect(await now()).toEqual([4, 4, 25_000]);
    expect(await save({ stock: 9, skuStocks: [], seen: { stock: 4, skuStocks: [] } })).toBe(200);
    expect((await now()).slice(0, 2)).toEqual([9, 9]);
  });

  it('маягт нээснээс хойш өөр ажилтны нэмсэн сонголтыг чимээгүй устгахгүй', async () => {
    const { id, list, now } = await colors({ Хар: 4 });
    const seen = { stock: 4, skuStocks: list({ Хар: 4 }) };
    expect((await patch(two, id, { skuStocks: list({ Хар: 4, Улаан: 5 }), seen })).status).toBe(200);
    const late = await patch(one, id, { sellPrice: 25_000, skuStocks: list({ Хар: 4 }), seen });
    expect(late.status).toBe(409);
    expect(late.error?.message).toMatch(/«Улаан» одоо 5 ш/);
    expect(await now()).toEqual({ total: 9, Хар: 4, Улаан: 5 });
    // Өөрөө хассан сонголт нь `seen`-д байдаг: устгаж болно.
    expect((await patch(one, id, { skuStocks: list({ Хар: 4 }), seen: { stock: 9, skuStocks: list({ Хар: 4, Улаан: 5 }) } })).status).toBe(200);
    expect(await now()).toEqual({ total: 4, Хар: 4 });
  });

  it('`seen` илгээдэггүй хуучин хуудас өмнөх шигээ ажиллана', async () => {
    const { id, sell, now } = await plain(6);
    await sell(2);
    expect((await patch(one, id, { stock: 6, skuStocks: [] })).status).toBe(200);
    expect((await now())[0]).toBe(6);
  });
});
