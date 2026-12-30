import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { vi } from 'vitest';

/**
 * QPay v2-ийн орлуулагч: зөвхөн 127.0.0.1 дээр ажиллана, жинхэнэ QPay руу хүсэлт гарахгүй.
 * Алдааны кодууд нь QPay-ийнх: INVOICE_PAID, INVOICE_ALREADY_CANCELED, INVOICE_NOTFOUND.
 */
export type FakeAccount = 'shop' | 'leasing';
export type FakeInvoice = {
  account: FakeAccount;
  amount: number;
  status: 'OPEN' | 'CANCELLED';
  paidAmount: number;
  paymentId: string | null;
  /** Банкны хуулгад гарах утга. */
  description?: string;
  /** Манай дотоод дугаар: хүнд харагдахгүй. */
  senderNo?: string;
};
type Hook = (invoiceId: string) => void | Promise<void>;

export async function startFakeQpay() {
  const invoices = new Map<string, FakeInvoice>();
  const calls: { op: 'token' | 'create' | 'check' | 'cancel' | 'payment' | 'refund'; invoiceId: string; account: FakeAccount | null }[] = [];
  /** ok | down (503) | hang (хариу өгөхгүй) */
  const state = { mode: 'ok' as 'ok' | 'down' | 'hang', hangOp: null as null | 'token' | 'create' | 'check' | 'cancel' | 'payment' | 'refund' };
  const hooks: { beforeCreate?: Hook; afterCreate?: Hook; beforeCheck?: Hook; beforeCancel?: Hook; afterCancel?: Hook } = {};

  const server = http.createServer((req, res) => {
    void (async () => {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const body = raw ? (JSON.parse(raw) as Record<string, any>) : {};
      const send = (status: number, value: unknown) => {
        res.statusCode = status;
        res.setHeader('Content-Type', 'application/json');
        res.end(typeof value === 'string' ? value : JSON.stringify(value));
      };
      const path = (req.url ?? '').replace(/^\/v2/, '');
      const auth = req.headers.authorization ?? '';
      const op = path.startsWith('/auth/')
        ? 'token'
        : path === '/payment/check'
          ? 'check'
          : req.method === 'DELETE' && path.startsWith('/invoice/')
            ? 'cancel'
            : path.startsWith('/payment/')
              ? req.method === 'DELETE' ? 'refund' : 'payment'
              : 'create';
      if (state.mode === 'hang' && (!state.hangOp || state.hangOp === op)) return;
      if (state.mode === 'down') return send(503, { error: 'SERVICE_UNAVAILABLE', message: 'SERVICE_UNAVAILABLE' });

      if (op === 'token') {
        const user = auth.startsWith('Basic ')
          ? Buffer.from(auth.slice(6), 'base64').toString().split(':')[0]!
          : auth.replace(/^Bearer (refresh|access)-/, '');
        calls.push({ op, invoiceId: '', account: user as FakeAccount });
        // Богино хугацаатай — дуудлага бүр токен шинэчилнэ, тиймээс токены зам ч шалгагдана.
        return send(200, { access_token: `access-${user}`, refresh_token: `refresh-${user}`, expires_in: 30 });
      }
      const account = auth.replace('Bearer access-', '') as FakeAccount;
      if (op === 'create') {
        const id = `fake-${randomUUID()}`;
        await hooks.beforeCreate?.(id);
        invoices.set(id, { account, amount: Number(body.amount), status: 'OPEN', paidAmount: 0, paymentId: null, description: body.invoice_description, senderNo: body.sender_invoice_no });
        calls.push({ op, invoiceId: id, account });
        await hooks.afterCreate?.(id);
        return send(200, { invoice_id: id, qr_text: `qr:${id}`, qr_image: null, urls: [] });
      }
      if (path === '/payment/list') {
        // Жинхэнэ QPay огнооны хязгааргүй хүсэлтийг хүлээж авдаггүй (production дээр 400).
        return body.start_date && body.end_date ? send(200, { count: 0, rows: [] }) : send(400, { error: 'INVALID_REQUEST', message: 'INVALID_REQUEST' });
      }
      if (op === 'payment' || op === 'refund') {
        // GET /payment/{id}, DELETE /payment/refund|cancel/{id}. Төлбөрийн дугаар нь pay-<нэхэмжлэл>.
        const paymentId = decodeURIComponent(path.split('/').at(-1)!);
        const invoiceId = paymentId.replace(/^pay-/, '');
        calls.push({ op, invoiceId, account });
        const invoice = invoices.get(invoiceId);
        if (!invoice || invoice.paymentId !== paymentId) return send(404, { error: 'PAYMENT_NOTFOUND', message: 'PAYMENT_NOTFOUND' });
        if (op === 'refund') return send(200, '{}');
        return send(200, { payment_id: paymentId, object_id: invoiceId, payment_status: 'PAID', payment_amount: invoice.paidAmount });
      }
      const id = op === 'check' ? String(body.object_id) : decodeURIComponent(path.slice('/invoice/'.length));
      calls.push({ op, invoiceId: id, account });
      if (op === 'check') await hooks.beforeCheck?.(id);
      else await hooks.beforeCancel?.(id);
      const invoice = invoices.get(id);
      if (op === 'check') {
        const paid = invoice && invoice.account === account ? invoice.paidAmount : 0;
        return send(200, {
          count: paid > 0 ? 1 : 0,
          paid_amount: paid,
          rows: paid > 0 ? [{ payment_id: invoice!.paymentId, invoice_id: id, payment_status: 'PAID', payment_amount: String(paid), payment_wallet: 'Банк' }] : [],
        });
      }
      const fail = (status: number, code: string) => send(status, { error: code, message: code });
      if (!invoice || invoice.account !== account) return fail(404, 'INVOICE_NOTFOUND');
      if (invoice.paidAmount > 0) return fail(400, 'INVOICE_PAID');
      if (invoice.status === 'CANCELLED') return fail(400, 'INVOICE_ALREADY_CANCELED');
      invoice.status = 'CANCELLED';
      await hooks.afterCancel?.(id);
      return send(200, '{}');
    })().catch((error) => {
      res.statusCode = 500;
      res.end(String(error));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('no address');
  const baseUrl = `http://127.0.0.1:${addr.port}/v2`;

  return {
    baseUrl,
    invoices,
    calls,
    state,
    hooks,
    /** env-ийг хуурамч сервер рүү чиглүүлнэ. Аппыг үүний ДАРАА import хийнэ. */
    stubEnv() {
      for (const prefix of ['', 'LEASING_']) {
        vi.stubEnv(`${prefix}QPAY_ENABLED`, 'true');
        vi.stubEnv(`${prefix}QPAY_BASE_URL`, baseUrl);
        vi.stubEnv(`${prefix}QPAY_INVOICE_CODE`, 'TEST');
        vi.stubEnv(`${prefix}QPAY_CALLBACK_URL`, 'http://127.0.0.1:9/callback');
      }
      vi.stubEnv('QPAY_USERNAME', 'shop');
      vi.stubEnv('QPAY_PASSWORD', 'test');
      vi.stubEnv('LEASING_QPAY_CLIENT_ID', 'leasing');
      vi.stubEnv('LEASING_QPAY_CLIENT_SECRET', 'test');
    },
    add(account: FakeAccount, amount: number): string {
      const id = `fake-${randomUUID()}`;
      invoices.set(id, { account, amount, status: 'OPEN', paidAmount: 0, paymentId: null });
      return id;
    },
    /** `amount` — банкнаас орсон нийт дүн: дутуу, илүү төлөлтийг дуурайна. */
    pay(invoiceId: string, amount?: number) {
      const invoice = invoices.get(invoiceId);
      if (!invoice) throw new Error(`Нэхэмжлэл алга: ${invoiceId}`);
      invoice.paidAmount = amount ?? invoice.amount;
      invoice.paymentId = `pay-${invoiceId}`;
    },
    status: (invoiceId: string) => invoices.get(invoiceId)?.status,
    reset() {
      state.mode = 'ok';
      state.hangOp = null;
      calls.length = 0;
      for (const key of Object.keys(hooks) as (keyof typeof hooks)[]) delete hooks[key];
    },
    async close() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
