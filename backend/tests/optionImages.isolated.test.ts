import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/** Сонголтын утга бүрийн зураг (`ProductVariant.imageUrl`): өнгө, код. Дэлгүүр (ADMIN), лизинг (LEASING) хоёуланд ижил. */
let app: { url: string; close: () => Promise<void> };
let prisma: typeof import('../src/prisma.js').prisma;
let seed: typeof import('./helpers/seedAdmin.js');
let sign: typeof import('../src/lib/jwt.js').signCustomerToken;
beforeAll(async () => {
  ({ prisma } = await import('../src/prisma.js'));
  ({ signCustomerToken: sign } = await import('../src/lib/jwt.js'));
  seed = await import('./helpers/seedAdmin.js');
  app = await (await import('./helpers/httpApp.js')).startApp();
});
afterAll(() => app?.close());

const pic = (name: string | number) => `https://img.example.test/${name}.jpg`;
const [RED, BLUE, SIDE] = [pic('red'), pic('blue'), pic('side')];
type Headers = Record<string, string>;
const send = async (headers: Headers, method: string, path: string, body?: unknown) => {
  const response = await fetch(`${app.url}/api${path}`, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = (await response.json()) as { data: any; error?: { message: string } };
  return { status: response.status, data: json.data, message: json.error?.message ?? '' };
};
const customerHeaders = (customer: { id: string; phone: string | null; tokenVersion: number }): Headers =>
  ({ Authorization: `Bearer ${sign({ sub: customer.id, email: null, phone: customer.phone, tv: customer.tokenVersion })}` });
const links = async (productId: string) => Object.fromEntries((await prisma.productVariant.findMany({ where: { productId }, orderBy: { sortOrder: 'asc' } })).map((row) => [`${row.kind}:${row.value}`, row.imageUrl]));

const COLOR = { name: 'Өнгө', values: ['Улаан', 'Цэнхэр'], images: { Улаан: RED, Цэнхэр: BLUE } };
const SIZE = { name: 'Хэмжээ', values: ['S', 'M'] };

describe.each([['ADMIN', '/admin/products'], ['LEASING', '/leasing/products']] as const)('%s', (role, base) => {
  const start = async (extra: Record<string, unknown> = {}) => {
    const { headers } = await seed.seedAdmin(role);
    const { category } = await seed.seedCatalog();
    const goods = { name: 'Гутал', categoryId: category.id, images: [SIDE, RED, BLUE], options: [COLOR, SIZE], ...(role === 'LEASING' && { sellPrice: 50_000, stock: 0, status: 'ACTIVE' }), ...extra };
    const made = await send(headers, 'POST', base, goods);
    return { headers, made, id: made.data?.id as string, save: (body: unknown) => send(headers, 'PATCH', `${base}/${made.data.id}`, body) };
  };

  it('утгад зураг холбож, нэг зургийг олон утгад хэрэглэнэ; зураггүй төрөлд талбар нэмэгдэхгүй', async () => {
    const { made, id, save, headers } = await start({ options: [{ ...COLOR, images: { Улаан: RED, Цэнхэр: RED } }, SIZE] });
    expect(made.status).toBe(201);
    expect(made.data.options).toEqual([{ name: 'Өнгө', values: ['Улаан', 'Цэнхэр'], images: { Улаан: RED, Цэнхэр: RED } }, SIZE]);
    expect(await links(id)).toEqual({ 'Өнгө:Улаан': RED, 'Өнгө:Цэнхэр': RED, 'Хэмжээ:S': null, 'Хэмжээ:M': null });
    // Нэрийг нь засахад маягт холбоосоо шинэ нэрээр нь илгээнэ; холбоосыг авах нь хоосон.
    expect((await save({ options: [{ name: 'Өнгө', values: ['Час улаан', 'Цэнхэр'], images: { 'Час улаан': RED } }] })).data.options).toEqual([{ name: 'Өнгө', values: ['Час улаан', 'Цэнхэр'], images: { 'Час улаан': RED } }]);
    expect((await save({ options: [{ name: 'Өнгө', values: ['Час улаан', 'Цэнхэр'], images: {} }] })).data.options).toEqual([{ name: 'Өнгө', values: ['Час улаан', 'Цэнхэр'] }]);
    if (role === 'ADMIN') expect((await send(headers, 'GET', `${base}/${id}`)).data.options).toEqual([{ name: 'Өнгө', values: ['Час улаан', 'Цэнхэр'] }]);
  });

  it('хуучин нээлттэй хуудас зургийн талбаргүй хадгалахад холбоос үлдэнэ', async () => {
    const { id, save } = await start();
    const old = await save({ name: 'Гутал 2', options: [{ name: 'Өнгө', values: ['Цэнхэр', 'Ногоон', 'Улаан'] }, { name: 'Хэмжээ', values: ['M', 'L'] }] });
    expect(old.status).toBe(200);
    expect(await links(id)).toEqual({ 'Өнгө:Цэнхэр': BLUE, 'Өнгө:Ногоон': null, 'Өнгө:Улаан': RED, 'Хэмжээ:M': null, 'Хэмжээ:L': null });
    // Сонголтод огт хүрээгүй хадгалалт.
    await save({ name: 'Гутал 3' });
    expect(await links(id)).toMatchObject({ 'Өнгө:Цэнхэр': BLUE, 'Өнгө:Улаан': RED });
  });

  it('зөвхөн энэ барааны зураг: өөр барааных, дур мэдэн бичсэн хаяг 400, юу ч өөрчлөгдөхгүй', async () => {
    const other = await start({ images: [pic('other')], options: [] });
    const { id, save, headers } = await start();
    for (const url of [other.made.data.images[0], pic('nowhere')]) {
      const refused = await save({ name: 'Өөр нэр', options: [{ ...COLOR, images: { Улаан: url } }] });
      expect(refused.status).toBe(400);
      expect(refused.message).toMatch(/Улаан.*энэ бараан/);
    }
    expect(await links(id)).toMatchObject({ 'Өнгө:Улаан': RED, 'Өнгө:Цэнхэр': BLUE });
    expect((await prisma.product.findUniqueOrThrow({ where: { id } })).name).toBe('Гутал');
    expect((await send(headers, 'POST', base, { name: 'x', categoryId: other.made.data.categoryId, images: [SIDE], options: [COLOR], sellPrice: 1, stock: 0 })).status).toBe(400);
  });

  it('барааны зургаас хасмагц холбоос нь цэвэрлэгдэнэ, бусад нь үлдэнэ', async () => {
    const { id, save, headers } = await start();
    expect((await send(headers, 'PATCH', `${base}/${id}/images`, { images: [SIDE, BLUE] })).status).toBe(200);
    expect(await links(id)).toMatchObject({ 'Өнгө:Улаан': null, 'Өнгө:Цэнхэр': BLUE });
    // Маягтаар хадгалахад ч, хуучин хуудас шиг талбаргүй ирсэн ч.
    await save({ images: [SIDE] });
    expect(await links(id)).toMatchObject({ 'Өнгө:Улаан': null, 'Өнгө:Цэнхэр': null });
    await save({ images: [SIDE, RED], options: [{ ...COLOR, images: { Улаан: RED } }] });
    await save({ images: [SIDE], options: [{ name: 'Өнгө', values: ['Улаан'] }] });
    expect(await links(id)).toEqual({ 'Өнгө:Улаан': null });
  });

  it('30 зураг орно, 31 дэх нь орохгүй', async () => {
    const many = Array.from({ length: 30 }, (_, i) => pic(i));
    const { id, made, headers } = await start({ images: many, options: [{ name: 'Код', values: many.slice(0, 20).map((_, i) => `A-${i}`), images: Object.fromEntries(many.slice(0, 20).map((url, i) => [`A-${i}`, url])) }] });
    expect(made.status).toBe(201);
    expect(made.data.images).toHaveLength(30);
    expect(Object.keys(made.data.options[0].images)).toHaveLength(20);
    expect((await send(headers, 'PATCH', `${base}/${id}/images`, { images: [...many, pic(30)] })).status).toBe(400);
    const full = await fetch(`${app.url}/api${base}/${id}/images/upload`, { method: 'POST', headers: { ...headers, 'Content-Type': 'image/png' }, body: Buffer.from('x') });
    expect(full.status).toBe(409);
    expect(((await full.json()) as any).error.message).toMatch(/30 зураг/);
  });

  it('нэг ажилтан зураг хасах, нөгөө нь холбох зэрэг давхцахад байхгүй зураг руу заасан холбоос үлдэхгүй', async () => {
    const { id, save, headers } = await start();
    for (let n = 0; n < 6; n += 1) {
      await save({ images: [SIDE, RED, BLUE], options: [COLOR] });
      await Promise.all([send(headers, 'PATCH', `${base}/${id}/images`, { images: [SIDE] }), save({ options: [COLOR] })]);
      const { images } = await prisma.product.findUniqueOrThrow({ where: { id } });
      for (const url of Object.values(await links(id))) if (url) expect(images).toContain(url);
    }
  });
});

/** Хоёр төрөлтэй бараа, захиалга. */
async function ordered(lines: Record<string, string>[], extra: Record<string, unknown> = {}) {
  const { customer, round, product, t } = await seed.seedCatalog();
  await prisma.product.update({ where: { id: product.id }, data: { images: [SIDE, RED, BLUE], variants: { create: [
    { kind: 'Өнгө', value: 'Улаан', sortOrder: 0, imageUrl: RED }, { kind: 'Өнгө', value: 'Цэнхэр', sortOrder: 1, imageUrl: BLUE },
    { kind: 'Хэмжээ', value: 'S', sortOrder: 100 }, { kind: 'Код', value: 'K1', sortOrder: 200, imageUrl: SIDE },
  ] } } });
  const order = await prisma.order.create({ data: {
    code: `OI-${t.toUpperCase()}`, customerId: customer.id, status: 'ARRIVED', subtotal: 1_000 * lines.length, paidAmount: 1_000 * lines.length,
    items: { create: lines.map((selections) => ({ roundId: round.id, productId: product.id, nameSnapshot: 'Гутал', qty: 1, arrivedQty: 1, arrivedAt: new Date(), unitPrice: 1_000, costPriceSnapshot: 1, selections, fulfilment: 'DELIVERY' as const })) },
    ...extra,
  } });
  return { customer, round, product, order };
}

it('дэлгүүр: барааны хуудсанд холбоостой, жагсаалтад илүү өгөгдөл явахгүй, зураггүй хуучин бараа өмнөх хэвээр', async () => {
  const { round, product } = await ordered([{ Өнгө: 'Улаан' }]);
  await prisma.productRound.update({ where: { id: round.id }, data: { stock: 5, available: 5 } });
  const page = await send({}, 'GET', `/products/${round.id}`);
  expect(page.data.options).toEqual([{ name: 'Өнгө', values: ['Улаан', 'Цэнхэр'], images: { Улаан: RED, Цэнхэр: BLUE } }, { name: 'Хэмжээ', values: ['S'] }, { name: 'Код', values: ['K1'], images: { K1: SIDE } }]);
  const list = await send({}, 'GET', `/products?type=ready&q=${product.name}`);
  expect(list.data[0].options[0]).toEqual({ name: 'Өнгө', values: ['Улаан', 'Цэнхэр'] });
  const old = await seed.seedCatalog();
  await prisma.productVariant.create({ data: { productId: old.product.id, kind: 'Өнгө', value: 'Хар' } });
  expect((await send({}, 'GET', `/products/${old.round.id}`)).data.options).toEqual([{ name: 'Өнгө', values: ['Хар'] }]);
});

it('захиалгын мөр сонгосон утгынхаа зурагтай: хэрэглэгч, админ, олголт, хүргэлт, лизинг. Байхгүй бол эхний зураг', async () => {
  // Хоёр төрөл зурагтай бол эхний төрлийнх. Нэр нь өөрчлөгдсөн, устсан утга эхний зураг руу буцна.
  const lines: Record<string, string>[] = [{ Өнгө: 'Цэнхэр', Хэмжээ: 'S' }, { Хэмжээ: 'S', Код: 'K1', Өнгө: 'Улаан' }, { Өнгө: 'Устсан' }, {}];
  const want = [BLUE, RED, SIDE, SIDE].sort();
  const { customer, order } = await ordered(lines, { delivery: { create: { scheduledDay: new Date(), district: 'Баянгол', khoroo: '1', addressText: 'x', fee: 0 } }, fulfilment: 'DELIVERY' });
  const { headers } = await seed.seedAdmin('ADMIN');
  const pictures = (items: { image: string | null }[]) => items.map((item) => item.image).sort();
  const own = customerHeaders(customer);
  expect(pictures((await send(own, 'GET', `/orders/${order.code}`)).data.items), 'хэрэглэгчийн захиалга').toEqual(want);
  expect(pictures((await send(own, 'GET', '/me/orders')).data[0].items), 'жагсаалт').toEqual(want);
  expect(pictures((await send(headers, 'GET', `/admin/orders/${order.id}`)).data.items), 'админ').toEqual(want);
  const hand = await send(headers, 'GET', `/admin/handover/lookup?code=${order.code}`);
  const found = JSON.stringify(hand.data);
  for (const url of [BLUE, RED, SIDE]) expect(found, `олголт ${hand.status}`).toContain(url);
  const deliveries = await send(headers, 'GET', '/admin/deliveries?pageSize=500');
  expect(pictures(deliveries.data.find((row: any) => row.order.code === order.code).order.items), 'хүргэлт').toEqual(want);

  const operator = await seed.seedAdmin('LEASING');
  const lease = await ordered(lines, { isLeasing: true, payeeKind: 'LEASING', leasingOperatorAdminId: operator.admin.id, leasingFee: 100, paidAmount: 100 });
  expect(pictures((await send(operator.headers, 'GET', `/leasing/orders/${lease.order.id}`)).data.items), 'лизинг').toEqual(want);
});

it('мөр олширсон ч асуулгын тоо нэмэгдэхгүй', async () => {
  const { headers } = await seed.seedAdmin('ADMIN');
  /** `Server-Timing: db;desc="n=…"` — нэг хүсэлтэд Prisma-гийн үйлдлийн тоо. */
  const cost = async (path: string, as: Headers) => {
    const response = await fetch(`${app.url}/api${path}`, { headers: as });
    expect(response.status).toBe(200);
    return Number(/db;[^,]*desc="n=(\d+)/.exec(response.headers.get('server-timing') ?? '')?.[1]);
  };
  const one = await ordered([{ Өнгө: 'Улаан' }]), many = await ordered(Array.from({ length: 12 }, (_, i) => ({ Өнгө: i % 2 ? 'Улаан' : 'Цэнхэр' })));
  const few = await cost(`/admin/orders/${one.order.id}`, headers);
  expect(few).toBeGreaterThan(0);
  expect(await cost(`/admin/orders/${many.order.id}`, headers)).toBe(few);
  expect(await cost(`/orders/${many.order.code}`, customerHeaders(many.customer))).toBe(await cost(`/orders/${one.order.code}`, customerHeaders(one.customer)));
});

it('лизингийн бэлэн бараанд шилжүүлэхэд зураг, холбоос хамт хуулагдана', async () => {
  const operator = await seed.seedAdmin('LEASING');
  const { order } = await ordered([{ Өнгө: 'Улаан', Хэмжээ: 'S' }], { isLeasing: true, payeeKind: 'LEASING', leasingOperatorAdminId: operator.admin.id, leasingFee: 100, paidAmount: 100, confirmedAt: new Date() });
  const item = await prisma.orderItem.findFirstOrThrow({ where: { orderId: order.id } });
  const moved = await send(operator.headers, 'POST', `/leasing/orders/${order.id}/ready-transfer`, { reason: 'Авахгүй болсон', lines: [{ orderItemId: item.id, qty: 1, resaleUnitPrice: 900 }] });
  expect(moved.status, moved.message).toBe(201);
  const { product } = await prisma.productRound.findUniqueOrThrow({ where: { id: moved.data.destRoundIds[0] }, include: { product: true } });
  expect(product.images).toEqual([SIDE, RED, BLUE]);
  expect(await links(product.id)).toEqual({ 'Өнгө:Улаан': RED, 'Өнгө:Цэнхэр': BLUE, 'Хэмжээ:S': null, 'Код:K1': SIDE });
});
