import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { vi } from 'vitest';

/**
 * verify.mn-ийн орлуулагч — зөвхөн 127.0.0.1, жинхэнэ үйлчилгээ рүү хүсэлт гарахгүй.
 * https://verify.mn/docs/send, /errors-ийн дүрэм: ижил түлхүүр+бие → өмнөх хариу, өөр бие → 422.
 */
export const VERIFY_KEY = 'vrf_isolated_test_key_0123456789';
export type NotifyCall = { key: string; raw: string; phone: string; type: string; data: Record<string, unknown> };
type Fault = { status: number; body?: Record<string, unknown> } | 'hang' | 'accept-then-hang';

export async function startFakeVerify() {
  const calls: NotifyCall[] = [];
  const messages = new Map<string, { id: string; key: string; raw: string; phone: string; status: string; reason?: string }>();
  /** Дараагийн POST /notify бүрд нэг нэгээр хэрэглэнэ. */
  const faults: Fault[] = [];
  const state = { always: null as Fault | null, statusChecks: [] as string[], statusHang: false };
  type Session = { id: string; phone: string; text: string; status: 'PENDING' | 'VERIFIED' | 'EXPIRED'; from: string | null };
  const sessions = new Map<string, Session>();
  const sessionCalls: { phone: string; text: string }[] = [];
  /** Дараагийн POST /sessions бүрд нэг нэгээр хэрэглэнэ. */
  const sessionFaults: Fault[] = [];
  /** GET /sessions… бүхэлдээ унасан эсэх. */
  const reads = { down: false };

  const server = http.createServer((req, res) => {
    void (async () => {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const send = (status: number, value: Record<string, unknown>) => {
        res.statusCode = status;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(value));
      };
      const fail = (status: number, code: string) => send(status, { statusCode: status, message: 'Туршилтын алдаа.', code });
      const path = req.url ?? '';
      const sessionPath = /^\/sessions\/([^/]+)(\/phone)?$/.exec(path);
      if (req.method === 'GET' && sessionPath && reads.down) return fail(503, 'STORE_UNAVAILABLE');
      // Төлөвийг түлхүүргүй асууна.
      if (req.method === 'GET' && sessionPath && !sessionPath[2]) {
        const session = sessions.get(sessionPath[1]!);
        if (!session) return fail(404, 'Not Found');
        return send(200, { sessionId: session.id, sessionStatus: session.status, callbackStatus: 'PENDING', verifiedAt: null, expiresAt: new Date().toISOString() });
      }
      if (req.headers.authorization !== `Bearer ${VERIFY_KEY}`) return fail(401, 'UNAUTHORIZED');
      if (req.method === 'GET' && sessionPath) {
        const session = sessions.get(sessionPath[1]!);
        if (!session) return fail(404, 'Not Found');
        if (session.status !== 'VERIFIED') return fail(409, 'NOT_VERIFIED');
        return send(200, { sessionId: session.id, phone: session.from, verifiedAt: new Date().toISOString() });
      }
      if (req.method === 'POST' && path === '/sessions') {
        const body = JSON.parse(raw) as { phone: string; text: string };
        sessionCalls.push(body);
        const fault = sessionFaults.shift();
        if (fault === 'hang') return;
        if (fault && fault !== 'accept-then-hang') return send(fault.status, { statusCode: fault.status, message: 'Туршилтын алдаа.', ...fault.body });
        if ([...sessions.values()].some((x) => x.phone === body.phone && x.text === body.text && x.status === 'PENDING')) return fail(409, 'Conflict');
        const session: Session = { id: randomUUID(), phone: body.phone, text: body.text, status: 'PENDING', from: null };
        sessions.set(session.id, session);
        if (fault === 'accept-then-hang') return;
        return send(201, {
          sessionId: session.id, phone: body.phone, shortcode: '144773', text: body.text, smsUri: `sms:144773?body=${encodeURIComponent(body.text)}`,
          displayInstruction: 'x', expiresAt: new Date(Date.now() + 300_000).toISOString(),
        });
      }
      const reply = (m: { id: string; status: string; reason?: string }) => ({
        requestId: m.id, status: m.status, provider: 'mobicom', shortcode: '144070', price: 70, charged: true,
        createdAt: new Date().toISOString(), ...(m.reason ? { reason: m.reason } : {}),
      });

      if (req.method === 'POST' && path === '/notify') {
        const body = JSON.parse(raw) as { phone: string; type: string; data: Record<string, unknown> };
        const key = String(req.headers['idempotency-key'] ?? '');
        calls.push({ key, raw, phone: body.phone, type: body.type, data: body.data });
        if (!key || key.length > 128) return fail(400, 'VALIDATION_FAILED');
        const fault = faults.shift() ?? state.always;
        if (fault === 'hang') return;
        if (fault && fault !== 'accept-then-hang') return send(fault.status, { statusCode: fault.status, message: 'Туршилтын алдаа.', ...fault.body });
        const seen = [...messages.values()].find((m) => m.key === key);
        if (seen && seen.raw !== raw) return fail(422, 'IDEMPOTENCY_CONFLICT');
        const message = seen ?? { id: randomUUID(), key, raw, phone: body.phone, status: 'QUEUED' };
        messages.set(message.id, message);
        if (fault === 'accept-then-hang') return;
        return send(202, reply(message));
      }
      if (req.method === 'GET' && path.startsWith('/notify/')) {
        const id = path.slice('/notify/'.length);
        state.statusChecks.push(id);
        if (state.statusHang) return;
        const message = messages.get(id);
        return message ? send(200, reply(message)) : fail(404, 'NOT_FOUND');
      }
      return fail(404, 'NOT_FOUND');
    })();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

  return {
    url, calls, messages, faults, state, sessions, sessionCalls, sessionFaults, reads,
    /** Хэрэглэгч мессежээ илгээв. */
    receive: (sessionId: string, from?: string) => {
      const session = sessions.get(sessionId)!;
      session.status = 'VERIFIED'; session.from = from ?? session.phone;
    },
    to: (phone: string) => calls.filter((call) => call.phone === phone),
    /** Нэг хүнд яг хэдэн SMS үүссэн бэ. */
    delivered: (phone: string) => [...messages.values()].filter((m) => m.phone === phone).length,
    stubEnv: () => {
      vi.stubEnv('VERIFY_API_KEY', VERIFY_KEY);
      vi.stubEnv('VERIFY_API_URL', url);
    },
    reset: () => { calls.length = 0; faults.length = 0; state.always = null; state.statusChecks.length = 0; sessionCalls.length = 0; sessionFaults.length = 0; reads.down = false; },
    close: () => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }),
  };
}
