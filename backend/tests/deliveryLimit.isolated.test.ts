import { afterAll, beforeAll, expect, it } from 'vitest';
import { prisma } from '../src/prisma.js';
import { invalidateSettingsCache } from '../src/services/settings.js';
import { startApp } from './helpers/httpApp.js';
import { seedAdmin } from './helpers/seedAdmin.js';

let server: Awaited<ReturnType<typeof startApp>>;
beforeAll(async () => { server = await startApp(); });
afterAll(async () => { await server?.close(); });

it('хэн ч ашигладаггүй өдрийн сул хэмжээний зам байхгүй', async () => {
  expect((await fetch(`${server.url}/api/delivery/slots`)).status).toBe(404);
});

it('тохиргоо хадгалахад сан дахь өдрийн багтаамж хэвээр үлдэнэ', async () => {
  const owner = await seedAdmin('OWNER');
  const before = await prisma.setting.findUniqueOrThrow({ where: { id: 1 } });
  await prisma.setting.update({ where: { id: 1 }, data: { deliveryDailyLimit: 37 } });
  invalidateSettingsCache();
  try {
    const saved = await fetch(`${server.url}/api/admin/settings`, {
      method: 'PATCH', headers: owner.headers, body: JSON.stringify({ workHours: 'Даваа–Бямба 10:00–19:00' }),
    });
    expect(saved.status, await saved.text()).toBe(200);
    expect((await prisma.setting.findUniqueOrThrow({ where: { id: 1 } })).deliveryDailyLimit).toBe(37);
  } finally {
    await prisma.setting.update({ where: { id: 1 }, data: { deliveryDailyLimit: before.deliveryDailyLimit, workHours: before.workHours } });
    invalidateSettingsCache();
  }
});
