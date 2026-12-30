import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

/** Админ, ажилтан, лизингийн нэвтрэлт 7 хоног: нэвтэрснээс хойш тогтмол, сунахгүй. Гаргах, идэвхгүй болгох нь тэр дороо үйлчилнэ. */
const WEEK = 7 * 24 * 60 * 60;
let app: { url: string; close: () => Promise<void> };
let prisma: typeof import('../src/prisma.js').prisma;
let seed: typeof import('./helpers/seedAdmin.js');
beforeAll(async () => {
  ({ prisma } = await import('../src/prisma.js'));
  seed = await import('./helpers/seedAdmin.js');
  app = await (await import('./helpers/httpApp.js')).startApp();
});
afterAll(() => app?.close());
afterEach(() => { vi.useRealTimers(); });

const lifetime = (token: string) => { const { iat, exp } = JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString()); return exp - iat; };
const call = async (token: string, path: string, method = 'GET') => {
  const response = await fetch(`${app.url}/api${path}`, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, ...(method === 'GET' ? {} : { body: '{}' }) });
  return { status: response.status, body: (await response.json()) as any };
};
const HOME = { ADMIN: '/admin/auth/me', STAFF: '/admin/auth/me', LEASING: '/admin/auth/me', OWNER: '/admin/auth/me' } as const;

it('хугацаа гурван газарт ижил: токен, cookie, вэбийн тэмдэг. Нэг нь зөрвөл энэ тест унана', async () => {
  const { signAdminToken } = await import('../src/lib/jwt.js');
  const { ADMIN_MAX_AGE_SEC } = await import('../src/lib/sessionCookies.js');
  // Өөр төслийн файл: tsc-ийн хүрээнээс гадуур тул замыг нь ажиллах үед өгнө.
  const { SESSION_MAX_AGE_SEC } = await import(new URL('../../frontend/lib/api/sessionMarker.ts', import.meta.url).href);
  expect({
    'JWT_ADMIN_TTL (env.ts)': lifetime(signAdminToken({ sub: 'x', email: 'x@itgel.test', role: 'STAFF', tv: 0 })),
    'ADMIN_MAX_AGE_SEC (sessionCookies.ts)': ADMIN_MAX_AGE_SEC,
    'admin (sessionMarker.ts)': SESSION_MAX_AGE_SEC.admin,
  }).toEqual({ 'JWT_ADMIN_TTL (env.ts)': WEEK, 'ADMIN_MAX_AGE_SEC (sessionCookies.ts)': WEEK, 'admin (sessionMarker.ts)': WEEK });
});

it('6 хоног 23 цагт хүчинтэй, 7 хоногт дуусна; хооронд ажилласан нь сунгахгүй', async () => {
  const { jwt } = await seed.seedAdmin('STAFF');
  const start = Date.now();
  for (const day of [1, 3, 6]) {
    vi.useFakeTimers({ toFake: ['Date'], now: start + day * 86_400_000 });
    expect((await call(jwt, '/admin/auth/me')).status, `${day} дахь хоног`).toBe(200);
  }
  vi.setSystemTime(start + WEEK * 1000 - 3_600_000);
  expect((await call(jwt, '/admin/auth/me')).status).toBe(200);
  vi.setSystemTime(start + WEEK * 1000 + 1_000);
  expect((await call(jwt, '/admin/auth/me')).status).toBe(401);
});

describe.each(['STAFF', 'LEASING', 'ADMIN', 'OWNER'] as const)('%s-ийн 7 хоногийн токен', (role) => {
  it('идэвхгүй болгомогц, өөрөө «Гарах» дармагц өөр төхөөрөмжийнх ч хүчингүй', async () => {
    const { signAdminToken } = await import('../src/lib/jwt.js');
    // Сүүлийн ADMIN-ийг идэвхгүй болгож болдоггүй: нэг нь үлдэнэ.
    await seed.seedAdmin('ADMIN');
    const owner = await seed.seedAdmin('OWNER'), person = await seed.seedAdmin(role);
    // Хоёр дахь төхөөрөмж.
    const other = signAdminToken({ sub: person.admin.id, email: person.admin.email, role, tv: person.admin.tokenVersion });
    expect((await call(other, HOME[role])).status).toBe(200);
    expect((await call(person.jwt, '/admin/auth/logout', 'POST')).status).toBe(200);
    for (const token of [person.jwt, other]) expect((await call(token, HOME[role])).status, 'гарсны дараа').toBe(401);

    const again = await prisma.adminUser.findUniqueOrThrow({ where: { id: person.admin.id } });
    const fresh = signAdminToken({ sub: again.id, email: again.email, role, tv: again.tokenVersion });
    expect((await call(fresh, HOME[role])).status).toBe(200);
    const off = await fetch(`${app.url}/api/admin/staff/${again.id}`, { method: 'PATCH', headers: owner.headers, body: JSON.stringify({ isActive: false }) });
    expect(off.status).toBe(200);
    expect((await call(fresh, HOME[role])).status, 'идэвхгүй болсны дараа').toBe(401);
    // Дахин идэвхжүүлсэн ч хуучин токен амилахгүй.
    await fetch(`${app.url}/api/admin/staff/${again.id}`, { method: 'PATCH', headers: owner.headers, body: JSON.stringify({ isActive: true }) });
    expect((await call(fresh, HOME[role])).status).toBe(401);
  });

  it('OWNER бүх төхөөрөмжөөс гаргана: токен хүчингүй, идэвхтэй хэвээр, хэн хийснийг аудитад бичнэ', async () => {
    const owner = await seed.seedAdmin('OWNER'), person = await seed.seedAdmin(role);
    const done = await call(owner.jwt, `/admin/staff/${person.admin.id}/revoke-sessions`, 'POST');
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect((await call(person.jwt, HOME[role])).status).toBe(401);
    expect((await call(owner.jwt, '/admin/auth/me')).status, 'OWNER өөрөө хэвээр').toBe(200);
    expect((await prisma.adminUser.findUniqueOrThrow({ where: { id: person.admin.id } })).isActive).toBe(true);
    const log = await prisma.auditLog.findMany({ where: { action: 'AUTH_WORKSPACE_REVOKE', entityId: person.admin.id } });
    expect(log.map((row) => [row.actor, row.entity, row.after])).toEqual([[`admin:${owner.admin.id}`, 'AdminUser', { name: person.admin.name }]]);
  });
});

it('бүх төхөөрөмжөөс гаргах нь зөвхөн OWNER-ийн эрх', async () => {
  const target = await seed.seedAdmin('STAFF');
  for (const role of ['ADMIN', 'STAFF', 'LEASING'] as const) {
    const { jwt } = await seed.seedAdmin(role);
    expect((await call(jwt, `/admin/staff/${target.admin.id}/revoke-sessions`, 'POST')).status, role).toBe(403);
  }
  expect((await call(target.jwt, '/admin/auth/me')).status).toBe(200);
  const owner = await seed.seedAdmin('OWNER');
  expect((await call(owner.jwt, '/admin/staff/байхгүй/revoke-sessions', 'POST')).status).toBe(404);
});
