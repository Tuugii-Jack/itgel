import { expect, it, vi } from 'vitest';

// Санамсаргүй тоо үргэлж ижил гарсан хамгийн муу тохиолдол: дугаар нь санамсаргүй тооноос хамаарах ёсгүй.
vi.mock('node:crypto', async (original) => ({ ...(await original<typeof import('node:crypto')>()), randomInt: () => 1_234_567 }));

it('тестийн хэрэглэгч, ажилтны утасны дугаар хэзээ ч давхцахгүй', async () => {
  const { prisma } = await import('../src/prisma.js');
  const seed = await import('./helpers/seedAdmin.js');
  const made = await Promise.all(Array.from({ length: 20 }, () => seed.seedCatalog()));
  await Promise.all(Array.from({ length: 5 }, () => seed.seedAdmin('STAFF')));
  expect(new Set(made.map((row) => row.customer.phone)).size).toBe(20);
  expect(await prisma.customer.count({ where: { id: { in: made.map((row) => row.customer.id) } } })).toBe(20);
});
