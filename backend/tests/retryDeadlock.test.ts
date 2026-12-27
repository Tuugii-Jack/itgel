import { Prisma } from '@prisma/client';
import { beforeEach, expect, it, vi } from 'vitest';
import { assertOutsideRetry, lockedTransaction, retryDeadlock } from '../src/lib/retryDeadlock.js';

const transaction = vi.hoisted(() => vi.fn());
vi.mock('../src/prisma.js', () => ({ prisma: { $transaction: transaction } }));
beforeEach(() => { transaction.mockReset(); vi.spyOn(console, 'warn').mockImplementation(() => {}); });

const known = (code: string, meta?: Record<string, unknown>) => new Prisma.PrismaClientKnownRequestError('x', { code, clientVersion: 'test', meta });
const DEADLOCKS = [known('P2034'), known('P2010', { code: '40P01' }), new Prisma.PrismaClientUnknownRequestError('ERROR: 40P01 deadlock detected', { clientVersion: 'test' })];

it('түгжрэлийн дараа transaction-ыг бүтнээр нь дахин ажиллуулна', async () => {
  for (const error of DEADLOCKS) {
    const run = vi.fn().mockRejectedValueOnce(error).mockResolvedValue('болсон');
    expect(await retryDeadlock(run)).toBe('болсон');
    expect(run).toHaveBeenCalledTimes(2);
  }
});

it('гурван удаа түгжирвэл алдаагаа гаргана', async () => {
  const run = vi.fn().mockRejectedValue(DEADLOCKS[0]);
  await expect(retryDeadlock(run)).rejects.toBe(DEADLOCKS[0]);
  expect(run).toHaveBeenCalledTimes(3);
});

it('өөр алдаанд дахин ажиллуулахгүй: татгалзал, давхардал, хугацаа хэтрэлт', async () => {
  for (const error of [new Error('үлдэгдэл хүрэлцэхгүй'), known('P2002'), known('P2028'), known('P2010', { code: '55P03' })]) {
    const run = vi.fn().mockRejectedValue(error);
    await expect(retryDeadlock(run)).rejects.toBe(error);
    expect(run).toHaveBeenCalledTimes(1);
  }
});

it('дотроос нь QPay, SMS дуудвал тестэд алдаа гарна, гадна нь зүгээр', async () => {
  expect(() => assertOutsideRetry('QPay')).not.toThrow();
  transaction.mockImplementation(async (run: (tx: unknown) => Promise<unknown>) => run({}));
  await expect(lockedTransaction(async () => { await Promise.resolve(); assertOutsideRetry('QPay'); })).rejects.toThrow('QPay');
  await lockedTransaction(async () => 'ок');
  expect(() => assertOutsideRetry('SMS')).not.toThrow();
});

it('production-д хэрэглэгчийн хүсэлтийг зогсоохгүй, логт үлдээнэ', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubEnv('NODE_ENV', 'production');
  await retryDeadlock(async () => assertOutsideRetry('SMS'));
  vi.unstubAllEnvs();
  expect(log).toHaveBeenCalledTimes(1);
});
