/** Нээлтийн curl шалгалт: горим, түгжээ, хамгаалалт, жинхэнэ алдааг ялгана. Хуурамч сервер, гадагш хүсэлтгүй. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../../backend/scripts/check-live.sh', import.meta.url));
const listen = (handler) => new Promise((resolve) => { const server = http.createServer(handler).listen(0, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() })); });
const send = (res, status, headers = {}, body = '') => { res.writeHead(status, headers); res.end(body); };
const DENY = { 'x-vercel-mitigated': 'deny' }, CHALLENGE = { 'x-vercel-mitigated': 'challenge' };

const api = ({ mode = 'verify', fallback = true, locked = false } = {}) => listen((req, res) => {
  if (locked) return send(res, 403, DENY);
  if (req.url === '/health') return send(res, 200, {}, '{"ok":true}');
  if (req.url === '/api/auth/methods') return mode ? send(res, 200, {}, JSON.stringify({ data: { customer: mode, codeFallback: fallback, operatorFee: 150 } })) : send(res, 404);
  if (req.url === '/api/store') return send(res, 200, { 'access-control-allow-origin': req.headers.origin }, '{"data":{"qpay":{"enabled":true,"ready":true}}}');
  return send(res, 401);
});
/** reply: дэлгүүр энгийн хүсэлтэд юу өгөх вэ. */
const web = (reply) => listen((req, res) => {
  if ((req.headers['user-agent'] ?? '').startsWith('Go-http') || req.url.startsWith('/shop')) return send(res, 403, DENY);
  if (reply === 'open') return send(res, req.url === '/p/bhgui' ? 404 : 200, { 'content-security-policy': "default-src 'self'" }, 'ok');
  return reply === 'challenge' ? send(res, 429, CHALLENGE) : reply === 'deny' ? send(res, 403, DENY) : send(res, 500);
});
const check = async ({ apiOptions, shop = 'open', admin = 'open', env = {} }) => {
  const [a, s, w] = await Promise.all([api(apiOptions), web(shop), web(admin)]);
  const child = spawn('sh', [script], { env: { PATH: process.env.PATH, TMPDIR: process.env.TMPDIR ?? '/tmp', API: a.url, SHOP: s.url, ADMIN: w.url, ...env } });
  let output = ''; child.stdout.on('data', (d) => { output += d; }); child.stderr.on('data', (d) => { output += d; });
  const code = await new Promise((resolve) => child.on('close', resolve));
  a.close(); s.close(); w.close();
  return { code, output };
};

test('verify, code хоёр горимд давна; хүссэн горимоос өөр бол унана', async () => {
  for (const mode of ['verify', 'code']) {
    const right = await check({ apiOptions: { mode }, env: { AUTH: mode } });
    assert.equal(right.code, 0, right.output);
    assert.match(right.output, new RegExp(`горим: ${mode}`));
    const any = await check({ apiOptions: { mode } });
    assert.equal(any.code, 0, any.output);
  }
  const wrong = await check({ apiOptions: { mode: 'code' }, env: { AUTH: 'verify' } });
  assert.equal(wrong.code, 1, wrong.output);
  const noFallback = await check({ apiOptions: { mode: 'verify', fallback: false }, env: { AUTH: 'verify' } });
  assert.equal(noFallback.code, 1, noFallback.output);
  assert.match(noFallback.output, /нөөц код/);
  const old = await check({ apiOptions: { mode: null } });
  assert.equal(old.code, 1, old.output);
});

test('дэлгүүр түгжээтэй үе: дэлгүүр 403 зөв, админ нээлттэй байх ёстой', async () => {
  const locked = await check({ shop: 'deny', admin: 'challenge', env: { LOCKED: '1' } });
  assert.equal(locked.code, 0, locked.output);
  assert.match(locked.output, /✓ Дэлгүүр түгжээтэй/);
  const mine = await check({ shop: 'open', env: { LOCKED: '1' } });
  assert.equal(mine.code, 0, mine.output);
  assert.match(mine.output, /◦ Дэлгүүр энэ сүлжээнээс нээлттэй/);
  const adminClosed = await check({ shop: 'deny', admin: 'deny', env: { LOCKED: '1' } });
  assert.equal(adminClosed.code, 1, adminClosed.output);
  assert.match(adminClosed.output, /✗ .*[Аа]дмин/);
});

test('нээсний дараа: challenge алдаа биш, харин 403 deny нь түгжээ үлдсэн гэсэн үг', async () => {
  const guarded = await check({ shop: 'challenge', admin: 'challenge' });
  assert.equal(guarded.code, 0, guarded.output);
  assert.match(guarded.output, /хөтчөөр/);
  const forgotten = await check({ shop: 'deny' });
  assert.equal(forgotten.code, 1, forgotten.output);
  assert.match(forgotten.output, /Launch block/);
  const broken = await check({ shop: 'broken' });
  assert.equal(broken.code, 1, broken.output);
  const apiLocked = await check({ apiOptions: { locked: true } });
  assert.equal(apiLocked.code, 1, apiLocked.output);
});
