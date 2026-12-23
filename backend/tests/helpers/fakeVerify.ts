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
  const state = { always: null as Fault | null, statusChecks: [] as string[] };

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
      if (req.headers.authorization !== `Bearer ${VERIFY_KEY}`) return fail(401, 'UNAUTHORIZED');
      const path = req.url ?? '';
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
        const message = messages.get(id);
        return message ? send(200, reply(message)) : fail(404, 'NOT_FOUND');
      }
      return fail(404, 'NOT_FOUND');
    })();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

  return {
    url, calls, messages, faults, state,
    to: (phone: string) => calls.filter((call) => call.phone === phone),
    /** Нэг хүнд яг хэдэн SMS үүссэн бэ. */
    delivered: (phone: string) => [...messages.values()].filter((m) => m.phone === phone).length,
    stubEnv: () => {
      vi.stubEnv('VERIFY_API_KEY', VERIFY_KEY);
      vi.stubEnv('VERIFY_API_URL', url);
    },
    reset: () => { calls.length = 0; faults.length = 0; state.always = null; state.statusChecks.length = 0; },
    close: () => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }),
  };
}
