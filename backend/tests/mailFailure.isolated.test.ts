import { createServer, type Server } from 'node:net';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startApp } from './helpers/httpApp.js';

/** Gmail нууц үг татгалзсан, хүлээн авагч байхгүй гэх мэт: жинхэнэ холболтоор, хуурамч SMTP серверээс. */
const TLS_FREE = { SMTP_HOST: '127.0.0.1', SMTP_USER: 'shop-mailbox@itgel.test', SMTP_PASS: 'very-secret-pass', SMTP_FROM: 'shop-mailbox@itgel.test' };
const GMAIL = '535-5.7.8 Username and Password not accepted. For more information, go to\r\n535 5.7.8  https://support.google.com/mail/?p=BadCredentials shop-mailbox@itgel.test - gsmtp\r\n';
let smtp: Server;
let reply: { auth: string; rcpt: string };
let app: Awaited<ReturnType<typeof startApp>> | undefined;
const logs: string[] = [];

beforeEach(async () => {
  reply = { auth: '235 ok\r\n', rcpt: '250 ok\r\n' };
  smtp = createServer((socket) => {
    let data = false, letter = '';
    socket.on('error', () => undefined);
    socket.write('220 fake ESMTP\r\n');
    socket.on('data', (chunk) => {
      const line = chunk.toString();
      if (data) {
        letter = (letter + line).slice(-line.length - 5);
        if (letter.endsWith('\r\n.\r\n')) { data = false; socket.write('250 queued\r\n'); }
        return;
      }
      if (/^EHLO/i.test(line)) socket.write('250-fake\r\n250 AUTH PLAIN LOGIN\r\n');
      else if (/^AUTH/i.test(line)) socket.write(reply.auth);
      else if (/^RCPT/i.test(line)) socket.write(reply.rcpt);
      else if (/^DATA/i.test(line)) { data = true; socket.write('354 go\r\n'); }
      else if (/^QUIT/i.test(line)) socket.end('221 bye\r\n');
      else socket.write('250 ok\r\n');
    });
  });
  await new Promise<void>((done) => smtp.listen(0, '127.0.0.1', done));
  vi.resetModules();
  for (const [key, value] of Object.entries(TLS_FREE)) vi.stubEnv(key, value);
  vi.stubEnv('SMTP_PORT', String((smtp.address() as AddressInfo).port));
  logs.length = 0;
  for (const level of ['error', 'warn', 'info', 'log'] as const) vi.spyOn(console, level).mockImplementation((...args) => { logs.push(args.map(String).join(' ')); });
});
afterEach(async () => {
  await app?.close();
  app = undefined;
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await new Promise((done) => smtp.close(done));
});

const secretFree = (text: string) => { for (const word of ['itgel.test', 'secret', 'google', 'Username', 'gsmtp', '@']) expect(text).not.toContain(word); };

/** И-мэйлээ солихыг хүссэн хэрэглэгчид очих хариу. */
async function change(email: string) {
  const http = await import('./helpers/httpApp.js');
  const { prisma } = await import('../src/prisma.js');
  const { signCustomerToken } = await import('../src/lib/jwt.js');
  const { phonePool } = await import('./helpers/phones.js');
  const customer = await prisma.customer.create({ data: { phone: (await phonePool('9'))(), name: 'Туршилт' } });
  app = await http.startApp();
  const response = await fetch(`${app.url}/api/me/email/change`, {
    method: 'POST', body: JSON.stringify({ email }),
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${signCustomerToken({ sub: customer.id, email: null, phone: customer.phone, tv: customer.tokenVersion })}` },
  });
  return { status: response.status, body: (await response.json()) as any, pending: await prisma.emailOtp.count({ where: { customerId: customer.id } }) };
}

describe('и-мэйл илгээж чадаагүй үед', () => {
  it('нэвтрэлт татгалзвал ойлгомжтой монгол мессеж, SMTP-ийн бичвэргүй; логт зөвхөн код', async () => {
    reply.auth = GMAIL;
    const { status, body, pending } = await change(`a${Date.now()}@itgel.test`);
    expect(status).toBe(400);
    expect(body.error.message).toBe('И-мэйл илгээх үйлчилгээ түр ажиллахгүй байна. Дараа дахин оролдоно уу.');
    secretFree(JSON.stringify(body));
    expect(pending, 'код илгээгдээгүй бол хүсэлт үүсэхгүй').toBe(0);
    const mail = logs.filter((line) => line.includes('[mail]'));
    expect(mail).toEqual(['[mail] илгээгдсэнгүй: EAUTH 535']);
    secretFree(logs.join('\n'));
  });

  it('хаяг нь байхгүй бол хаягаа шалгахыг хэлнэ', async () => {
    reply.rcpt = '550 5.1.1 The email account that you tried to reach does not exist: x@itgel.test\r\n';
    const { body } = await change(`b${Date.now()}@itgel.test`);
    expect(body.error.message).toBe('Энэ и-мэйл хаяг руу илгээж чадсангүй. Хаягаа шалгаад дахин оролдоно уу.');
    expect(logs.filter((line) => line.includes('[mail]'))).toEqual(['[mail] илгээгдсэнгүй: EENVELOPE 550']);
  });

  it('сервер холбогдохгүй, танихгүй алдаанд ч бичвэр нь гарахгүй', async () => {
    const { mailFailure } = await import('../src/services/mail.js');
    expect(mailFailure(Object.assign(new Error('connect ECONNREFUSED 10.0.0.1:465'), { code: 'ESOCKET' }))).toEqual({ error: 'И-мэйл илгээх үйлчилгээ түр ажиллахгүй байна. Дараа дахин оролдоно уу.', code: 'ESOCKET' });
    expect(mailFailure(Object.assign(new Error('x'), { code: 'user@itgel.test:pass', responseCode: 'a@b' })).code).toBe('UNKNOWN');
    expect(mailFailure(null).code).toBe('UNKNOWN');
  });

  it('ажиллаж байвал код өмнөх шигээ илгээгдэнэ', async () => {
    const { status, pending } = await change(`c${Date.now()}@itgel.test`);
    expect([status, pending]).toEqual([200, 1]);
    expect(logs.filter((line) => line.includes('[mail]'))).toEqual([]);
  });
});
