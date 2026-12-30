import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Prisma, PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * `ops/cleanup/test-data.sql` нь хүснэгт бүрийг «үлдэнэ» эсвэл «устана» гэж мэдэж байх ёстой.
 * Шинэ хүснэгт нэмээд ангилаагүй бол энэ тест унана: SQL-ийн `gone` эсвэл `kept`-д нэмж, «устана» бол доорх `fill`-д нэг мөр үүсгэнэ.
 */
const file = fileURLToPath(new URL('../../ops/cleanup/test-data.sql', import.meta.url));
const sql = readFileSync(file, 'utf8');
const listed = (name: 'gone' | 'kept') => {
  const values = new RegExp(`INSERT INTO ${name} VALUES ([^;]+);`).exec(sql)?.[1] ?? '';
  return [...values.matchAll(/\('(\w+)'\)/g)].map((match) => match[1]!);
};
const gone = listed('gone');
const kept = listed('kept');
const models = Prisma.dmmf.datamodel.models.map((model) => model.dbName ?? model.name);

describe('цэвэрлэгээний ангилал', () => {
  it('schema.prisma-гийн хүснэгт бүр яг нэг ангилалтай', () => {
    expect(models.length).toBeGreaterThan(40);
    expect(models.filter((name) => !gone.includes(name) && !kept.includes(name)), 'ангилалгүй хүснэгт').toEqual([]);
    expect(gone.filter((name) => kept.includes(name)), 'хоёр ангилалд орсон').toEqual([]);
    expect([...gone, ...kept].filter((name) => !models.includes(name)), 'schema-д байхгүй нэр').toEqual([]);
    expect(new Set([...gone, ...kept]).size).toBe(gone.length + kept.length);
  });

  it('«устана» хүснэгт бүрийг устгадаг, «үлдэнэ»-д хүрдэггүй', () => {
    const deleted = [...sql.matchAll(/^DELETE FROM "(\w+)";$/gm)].map((match) => match[1]!);
    expect([...deleted].sort()).toEqual([...gone].sort());
    expect(sql).not.toMatch(/TRUNCATE|DROP TABLE|CASCADE/i);
  });
});

describe('жинхэнэ ажиллуулалт (тусдаа түр сан)', () => {
  const base = new URL(process.env.DATABASE_URL!);
  const name = `itgel_cleanup_${randomUUID().slice(0, 8)}`;
  const url = new URL(base); url.pathname = `/${name}`; url.search = '';
  const admin = new URL(base); admin.search = '';
  let db: PrismaClient;

  const psql = (target: URL, args: string[]) => {
    const run = spawnSync('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', ...args, target.href], { encoding: 'utf8', maxBuffer: 64e6 });
    if (run.error) throw run.error;
    return { code: run.status, output: run.stdout + run.stderr };
  };
  const must = (target: URL, args: string[]) => { const run = psql(target, args); expect(run.code, run.output).toBe(0); return run.output; };
  const clean = (apply: 'no' | 'DELETE') => psql(url, ['-v', `apply=${apply}`, '-f', file]);
  const counts = async (names: string[]) => Object.fromEntries(await Promise.all(names.map(async (table) =>
    [table, Number((await db.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) AS n FROM "${table}"`))[0]!.n)] as const)));

  beforeAll(async () => {
    must(admin, ['-c', `CREATE DATABASE ${name}`]);
    const migrations = fileURLToPath(new URL('../prisma/migrations/', import.meta.url));
    const files = readdirSync(migrations, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
    must(url, files.flatMap((dir) => ['-f', `${migrations}${dir}/migration.sql`]));
    db = new PrismaClient({ datasources: { db: { url: url.href } } });
    await fill(db);
  }, 60_000);
  afterAll(async () => {
    await db?.$disconnect();
    psql(admin, ['-c', `DROP DATABASE IF EXISTS ${name} WITH (FORCE)`]);
  });

  it('хаагдаагүй QR байвал юу ч устгахгүй', async () => {
    const before = await counts([...gone, ...kept]);
    // Энэ сорил «устана» хүснэгт бүрийг хамарна: шинэ хүснэгтэд `fill`-д мөр нэмнэ.
    expect(gone.filter((table) => before[table] === 0), 'мөргүй тул шалгагдахгүй хүснэгт').toEqual([]);
    await db.qpayInvoice.create({ data: { id: 'open-qr', account: 'shop', amount: 1 } });
    const run = clean('DELETE');
    expect(run.code).not.toBe(0);
    expect(run.output).toContain('хаагдаагүй 1 QR');
    await db.qpayInvoice.delete({ where: { id: 'open-qr' } });
    expect(await counts([...gone, ...kept])).toEqual(before);
  });

  it('ангилаагүй хүснэгттэй сан дээр эхлэхгүй', async () => {
    const before = await counts([...gone, ...kept]);
    await db.$executeRawUnsafe('CREATE TABLE "Unsorted" (id int)');
    const run = clean('DELETE');
    await db.$executeRawUnsafe('DROP TABLE "Unsorted"');
    expect(run.code).not.toBe(0);
    expect(run.output).toContain('ангилагдаагүй хүснэгт: Unsorted');
    expect(await counts([...gone, ...kept])).toEqual(before);
  });

  it('туршилтын горимд бүгдийг хийж үзээд буцаана, DELETE горимд зөвхөн «устана»-г хоослоно', async () => {
    const before = await counts([...gone, ...kept]);
    const dry = clean('no');
    expect(dry.code, dry.output).toBe(0);
    expect(dry.output).toContain('ТУРШИЛТ');
    expect(await counts([...gone, ...kept])).toEqual(before);

    const real = clean('DELETE');
    expect(real.code, real.output).toBe(0);
    expect(real.output).toContain('ЦЭВЭРЛЭСЭН');
    expect(await counts(gone)).toEqual(Object.fromEntries(gone.map((table) => [table, 0])));
    expect(await counts(kept)).toEqual(Object.fromEntries(kept.map((table) => [table, before[table]])));
    expect(await db.productRound.findFirstOrThrow()).toMatchObject({ batchId: null, stock: 5, reserved: 0, available: 5 });
  });
});

/** Хүснэгт бүрд дор хаяж нэг мөр, хоорондын холбоостойгоо. Хүн, утас зохиомол. */
async function fill(db: PrismaClient) {
  const at = new Date();
  const category = await db.category.create({ data: { name: 'c' } });
  await db.optionType.create({ data: { name: 'Код', key: 'код', createdBy: 'test' } });
  const product = await db.product.create({
    data: {
      name: 'p', categoryId: category.id,
      variants: { create: { kind: 'Өнгө', value: 'Хар' } }, sizeChart: { create: { size: 'M', heightRange: '1', chestCm: '1' } },
    },
  });
  const batch = await db.batch.create({ data: { name: 'b' } });
  const round = await db.productRound.create({
    data: {
      productId: product.id, batchId: batch.id, roundNo: 1, costPrice: 1, sellPrice: 2, stock: 5, reserved: 2, available: 3,
      optionPrices: { create: { skuKey: 'k', selections: {}, sellPrice: 1 } }, skuStocks: { create: { skuKey: 'k', selections: {}, stock: 5, reserved: 2, available: 3 } },
      cargoFees: { create: { skuKey: 'k', selections: {}, cargoFee: 1 } },
    },
  });
  await db.batchShipment.create({ data: { batchId: batch.id, lines: [], actor: 'test' } });
  await db.batchArrivalNote.create({ data: { batchId: batch.id, roundId: round.id, kind: 'SHORT', qty: 1, actor: 'test' } });
  const admin = await db.adminUser.create({ data: { email: 'a@itgel.test', name: 'a', passwordHash: 'x', loginPhones: { create: { phone: '80000001', verifiedAt: at } } } });
  const courier = await db.courier.create({ data: { name: 'к', phone: '80000002', areas: { create: { place: 'Баянгол' } } } });
  await db.ad.create({ data: { imageUrl: 'x' } });
  await db.setting.create({ data: { id: 1 } });
  await db.auditLog.create({ data: { actor: 'test', action: 'CREATE', entity: 'Order', entityId: 'x' } });

  const customer = await db.customer.create({ data: { phone: '90000001' } });
  await db.cartLine.create({ data: { customerId: customer.id, roundId: round.id, qty: 1, seenPrice: 2 } });
  await db.phoneOtp.create({ data: { phone: '90000001', code: 'x', customerId: customer.id, expiresAt: at } });
  await db.emailOtp.create({ data: { email: 'a@itgel.test', code: 'x', purpose: 'VERIFY', customerId: customer.id, expiresAt: at } });
  await db.phoneVerification.create({ data: { phone: '90000001', purpose: 'LOGIN', customerId: customer.id, browserHash: 'x', expiresAt: at } });
  await db.checkoutIdempotency.create({ data: { customerId: customer.id, idempotencyKey: 'x', payloadHash: 'x' } });
  await db.actorIdempotency.create({ data: { kind: 'x', actorId: admin.id, idempotencyKey: 'x', payloadHash: 'x' } });
  await db.smsDispatch.create({ data: { channel: 'shop', purpose: 'arrival', provider: 'console', phone: '90000001', status: 'queued', idempotencyKey: 'x' } });
  await db.refundPayout.create({ data: { customerId: customer.id, payoutDay: '2026-12-10', amount: 1, actor: 'test' } });

  const order = await db.order.create({
    data: {
      code: 'PH-CLEAN', customerId: customer.id, batchId: batch.id,
      items: { create: { roundId: round.id, productId: product.id, nameSnapshot: 'p', qty: 2, unitPrice: 2, costPriceSnapshot: 1 } },
      delivery: { create: { scheduledDay: at, district: 'Баянгол', courierId: courier.id } },
    },
    include: { items: true, delivery: true },
  });
  const item = order.items[0]!;
  await db.deliveryTrip.create({
    data: {
      deliveryId: order.delivery!.id, orderId: order.id, batchId: 'x', courierId: courier.id, courierName: 'к', district: 'Баянгол', chosenAt: at,
      items: { create: { orderItemId: item.id, qty: 1, chosenAt: at } },
    },
  });
  // Нийтийн QR: төлөгдсөн, хуваарьтай. Залруулсан төлбөр нь өөр төлбөрөө заана.
  const invoice = await db.qpayInvoice.create({ data: { id: 'paid-qr', account: 'shop', purpose: 'COMBINED', amount: 4, shares: { create: { orderId: order.id, amount: 4 } } } });
  const payment = await db.payment.create({ data: { orderId: order.id, kind: 'PAYMENT', amount: 4, method: 'QPAY', qpayInvoiceId: invoice.id, actor: 'test' } });
  await db.payment.create({ data: { orderId: order.id, kind: 'REFUND', amount: 4, correctsId: payment.id, actor: 'correction:test' } });

  const transfer = await db.readyStockTransfer.create({
    data: {
      sourceOrderId: order.id, ownerAdminId: admin.id, reason: 'x', paidKeptAmount: 0, dueClosedAmount: 0, actor: 'test',
      lines: { create: { orderItemId: item.id, sourceRoundId: round.id, destProductId: product.id, destRoundId: round.id, qty: 1, resaleUnitPrice: 1, nameSnapshot: 'p' } },
    },
  });
  await db.orderItem.update({ where: { id: item.id }, data: { readyTransferId: transfer.id } });
  await db.arrival.create({ data: { groupId: 'g', roundId: round.id, actor: 'test', allocations: { create: { orderItemId: item.id, qty: 1, arrivedAt: at } } } });
  const settlement = await db.itgelSettlement.create({
    data: {
      sourceOrderItemId: item.id, sourceOrderId: order.id, sourceOrderCode: order.code, customerId: customer.id, ownerAdminId: admin.id, productId: product.id, roundId: round.id,
      productName: 'p', qty: 1, unitPrice: 1, amount: 1, remainingAmount: 1, confirmedAt: at, readyTransferId: transfer.id,
    },
  });
  const settled = await db.itgelSettlementPayment.create({
    data: { ownerAdminId: admin.id, method: 'BANK_TRANSFER', amount: 1, claimedBy: 'test', lines: { create: { settlementId: settlement.id, amount: 1 } } },
  });
  await db.moneyException.create({ data: { kind: 'SETTLEMENT_OVERPAY', orderId: order.id, settlementPaymentId: settled.id, amount: 1, actor: 'test' } });
}
