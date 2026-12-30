import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { prisma } from '../src/prisma.js';
import { phonePool } from './helpers/phones.js';
import { smsPreviewToken } from '../src/lib/smsCompose.js';
import { seedAdmin } from './helpers/seedAdmin.js';
import { startApp } from './helpers/httpApp.js';

const phoneOf = await phonePool();

const state = vi.hoisted(() => ({ sent: [] as string[], status: 'sent' }));
vi.mock('../src/services/sms.js', async (original) => ({
  ...await original<typeof import('../src/services/sms.js')>(),
  smsProviderOf: () => ({
    name: 'mock', tracksDelivery: true,
    send: async ({ text }: { text: string }) => {
      state.sent.push(text);
      return { accepted: true, status: state.status, id: randomUUID() };
    },
  }),
}));

let server: Awaited<ReturnType<typeof startApp>>;
beforeAll(async () => { server = await startApp(); });
afterAll(async () => { await server.close(); });
beforeEach(() => { state.sent = []; });

/** Чөлөөт мессежийг нэг дугаарт илгээнэ. */
async function sender() {
  const admin = await seedAdmin('LEASING');
  const phone = phoneOf();
  return async (text: string, sendKey: string) => {
    const previewToken = smsPreviewToken([{ id: phone, text }], { channel: 'leasing' });
    const response = await fetch(`${server.url}/api/leasing/sms`, { method: 'POST', headers: admin.headers, body: JSON.stringify({ phones: [phone], text, previewToken, sendKey }) });
    return response.status;
  };
}

it.each(['queued', 'pending', 'sent', 'unknown'])('өмнөх мессеж нь «%s» төлөвтэй хүнд өөр мессеж илгээхэд заавал явна', async (status) => {
  state.status = status;
  const send = await sender();
  expect(await send('1-r medegdel', randomUUID())).toBe(200);
  expect(await send('2-r medegdel', randomUUID())).toBe(200);
  expect(state.sent).toEqual(['1-r medegdel', '2-r medegdel']);
});

it('нэг илгээлтийг хариу нь тасарсны дараа давтахад дахин явахгүй', async () => {
  state.status = 'sent';
  const send = await sender();
  const key = randomUUID();
  await Promise.all([send('medegdel', key), send('medegdel', key)]);
  expect(await send('medegdel', key)).toBe(200);
  expect(state.sent).toEqual(['medegdel']);
});
