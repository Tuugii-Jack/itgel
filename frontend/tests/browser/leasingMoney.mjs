/** Лизингийн порталын мөнгө, бараа, тохиргоо, SMS: `admin.mjs`-ийн хуурамч серверт нэмэгдэх замууд. Дүрэм нь backend/src/routes/leasing-тэй ижил. */
import { adminServer, LONG } from "./admin.mjs";
import { lineOf, paymentOf, ubDay } from "./people.mjs";

const sum = (rows, of) => rows.reduce((total, entry) => total + of(entry), 0);
const lower = (value) => String(value ?? "").toLowerCase();
const problem = (status, message, code = "CONFLICT") => ({ status, body: { error: { code, message } } });

/* --- Итгэлд төлөх (backend/src/services/itgelSettlementPay.ts) --- */
const OPEN = { status: "OPEN", lockPaymentId: null, selectable: true, lockedReason: null };
const LOCK = { QPAY: { status: "INVOICED", displayStatus: "QPAY_PENDING", statusLabel: "QPay хүлээгдэж байна", lockedReason: "QPay нэхэмжлэл хүлээгдэж байна." }, BANK_TRANSFER: { status: "PENDING_BANK", displayStatus: "BANK_PENDING", statusLabel: "Дансны баталгаа хүлээж байна", lockedReason: "Дансны баталгаа хүлээгдэж байна." } };
const invoiceOf = (id, amount) => ({ invoiceId: `INV-${id}`, qrText: `qr-${id}`, qrImage: null, shortUrl: "https://s.qpay.mn/abc", amount, urls: [{ name: "Khan", description: "Хаан банк", logo: null, link: "khanbank://q" }, { name: "bad", description: "Муу холбоос", logo: null, link: "javascript:alert(1)" }] });

function settle(server, { write }) {
  const line = (id) => server.lines.find((entry) => entry.id === id);
  const locked = (payment) => server.lines.filter((entry) => entry.lockPaymentId === payment.id);
  const relabel = (entry) => Object.assign(entry, OPEN, entry.paidAmount ? { displayStatus: "PARTIAL", statusLabel: "Хэсэгчлэн төлсөн" } : { displayStatus: "UNPAID", statusLabel: "Төлөөгүй" });
  const close = (payment, status) => {
    server.pending = server.pending.filter((entry) => entry !== payment);
    server.history.unshift({ ...payment, status, confirmedAt: status === "CONFIRMED" ? new Date().toISOString() : null });
  };
  /** Хэрэглэгч банкны апп-аараа төлөв: мөнгө орсон ч хуудас мэдээгүй. */
  server.receive = (id) => server.received.add(id);
  const confirm = (payment) => {
    for (const { amount, settlement } of payment.lines) {
      const entry = line(settlement.id);
      Object.assign(entry, { paidAmount: entry.paidAmount + amount, remainingAmount: entry.remainingAmount - amount });
      relabel(entry);
    }
    // Мөнгө хуваарилагдаагүй мөрүүд ч чөлөөлөгдөнө (backend settlementPartialRelease).
    for (const entry of locked(payment)) relabel(entry);
    close(payment, "CONFIRMED");
  };
  /** Тооцоо түгжигдсэн төлбөр үүсгэнэ: тест эхлэхэд ч хэрэглэнэ. */
  server.lock = (id, method, ids, amounts, { also = [], ...extra } = {}) => {
    const rows = ids.map(line);
    const payment = { ...paymentOf(id, method, "PENDING", rows), qpayInvoiceId: method === "QPAY" ? `INV-${id}` : null, lines: rows.map((entry, i) => ({ amount: amounts?.[i] ?? entry.remainingAmount, settlement: entry })), ownerAdminId: rows[0].ownerAdminId };
    payment.amount = sum(payment.lines, (row) => row.amount);
    if (method === "QPAY") payment.invoice = invoiceOf(id, payment.amount);
    Object.assign(payment, extra);
    for (const entry of [...rows, ...also]) Object.assign(entry, LOCK[method], { lockPaymentId: id, selectable: false });
    server.pending.unshift(payment);
    return payment;
  };
  const plan = (body) => {
    const rows = body.settlementIds.map(line);
    if (rows.some((entry) => !entry)) return problem(404, "Тооцоо олдсонгүй.", "NOT_FOUND");
    if (server.role === "OWNER" && !body.ownerAdminId) return problem(400, "Эзэн сонгоно уу. Өөр эзний өрийг нэгтгэхгүй.", "BAD_REQUEST");
    if (new Set(rows.map((entry) => entry.ownerAdminId)).size > 1) return problem(409, "Нэг эзний тооцоог хамтад нь төлнө.");
    let left = body.amount ?? sum(rows, (entry) => entry.remainingAmount);
    if (left > sum(rows, (entry) => entry.remainingAmount)) return problem(400, "Төлөх дүн үлдэгдлээс их байна.", "BAD_REQUEST");
    const amount = left;
    const order = [...rows].sort((a, b) => a.confirmedAt.localeCompare(b.confirmedAt));
    const parts = [];
    for (const entry of order) { const part = Math.min(left, entry.remainingAmount); left -= part; if (part > 0) parts.push({ entry, amount: part }); }
    return { rows, amount, parts };
  };
  const answer = (payment, resumed) => ({ body: { data: { payment: { id: payment.id, amount: payment.amount, status: payment.status, method: payment.method, qpayInvoiceId: payment.qpayInvoiceId }, invoice: payment.invoice, invoicePending: payment.invoicePending, resumed } } });

  return ({ method, at, query }, body) => {
    const reply = (data, meta) => ({ delay: server.slow(at, query), ...(server.reads[at] ?? { body: { data, ...(meta ? { meta } : {}) } }) });
    const own = (entry) => !query.get("ownerAdminId") || entry.ownerAdminId === query.get("ownerAdminId");
    const open = server.lines.filter((entry) => entry.remainingAmount > 0 && own(entry));
    if (at === "/operators") return reply(server.role === "OWNER" ? server.operators : []);
    if (at === "/payment-options") return reply({ recipientName: "Итгэл", qpayReady: server.qpayReady, manualBankAllowed: false, maxSettlements: 50 });
    if (at === "/summary") {
      const waiting = (kind) => sum(server.pending.filter((entry) => own(entry) && entry.method === kind), (entry) => entry.amount);
      return reply({ day: query.get("day"), totalUnpaidRemaining: sum(open, (entry) => entry.remainingAmount), totalUnpaidCount: open.length, createdOnDayAmount: 285000, createdOnDayCount: 1, createdOnDayOrders: 1, paidOnDayAmount: 90000, paidOnDayCount: 2, paidUnknownAmount: 0, paidUnknownCount: 1, pendingBankAmount: waiting("BANK_TRANSFER"), pendingBankCount: 0, pendingQpayAmount: waiting("QPAY"), pendingQpayCount: 0, orderCount: 1, lineCount: 1, amount: 0, paidAmount: 0, remainingAmount: 0, priorUnpaidAmount: 0, priorUnpaidCount: 0, lines: [], unpaidTodayIds: [] });
    }
    if (at === "/settlements") {
      const q = lower(query.get("q")), found = open.filter((entry) => (!query.get("status") || entry.displayStatus === query.get("status")) && (!query.get("from") || entry.day >= query.get("from")) && (!q || `${lower(entry.orderCode)} ${lower(entry.customerName)} ${lower(entry.productName)}`.includes(q)));
      const start = Number(query.get("cursor") ?? 0), rows = found.slice(start, start + 50);
      return reply(rows, { nextCursor: start + 50 < found.length ? String(start + 50) : null, totals: { count: found.length, remainingAmount: sum(found, (entry) => entry.remainingAmount), amount: 0, paidAmount: 0 } });
    }
    if (at === "/pending") return reply(server.pending.filter(own));
    if (at === "/payments") { const rows = [...server.pending, ...server.history].filter((entry) => own(entry) && (!query.get("status") || entry.status === query.get("status"))); return reply(rows, { nextCursor: null, totals: { count: rows.length, amount: 0 } }); }
    if (at === "/preview") return write(() => {
      const found = plan(body);
      return found.status ? found : { body: { data: { ownerAdminId: found.rows[0].ownerAdminId, amount: found.amount, remainingTotal: 0, allocations: found.parts.map(({ entry, amount }) => ({ settlementId: entry.id, orderId: entry.orderId, orderCode: entry.orderCode, productName: entry.productName, remainingAmount: entry.remainingAmount, amount })) } } };
    });
    if (at === "/pay") {
      const act = () => {
        const found = plan(body);
        if (found.status) return found;
        const id = found.rows[0].lockPaymentId, existing = id && found.rows.every((entry) => entry.lockPaymentId === id) && server.pending.find((entry) => entry.id === id);
        if (existing) return answer(existing, true);
        if (found.rows.some((entry) => entry.lockPaymentId)) return problem(409, "Эдгээр тооцоо өөр төлбөрт орсон байна.");
        const payment = server.lock(`q${++server.made}`, "QPAY", found.parts.map(({ entry }) => entry.id), found.parts.map(({ amount }) => amount), { also: found.rows, ...(server.noInvoice ? { invoice: null, invoicePending: true, qpayInvoiceId: null } : {}) });
        return { ...answer(payment, false), status: 201 };
      };
      // Хариу нь замдаа тасарсан ч сервер нэхэмжлэлээ үүсгэсэн.
      if (server.lost) { act(); return { drop: true }; }
      return write(act);
    }
    const act = /^\/payments\/(\w+)\/(resume|verify|cancel)$/.exec(at);
    if (act && method === "POST") return write(() => {
      const payment = server.pending.find((entry) => entry.id === act[1]);
      if (!payment) return problem(404, "Төлбөр олдсонгүй.", "NOT_FOUND");
      if (act[2] !== "cancel" && payment.method !== "QPAY") return problem(409, "Энэ төлбөр QPay биш.");
      if (act[2] === "resume") { if (!payment.invoice && !server.noInvoice) Object.assign(payment, { invoice: invoiceOf(payment.id, payment.amount), invoicePending: false }); return answer(payment, true); }
      const paid = server.received.has(payment.id);
      if (act[2] === "verify") { if (paid) confirm(payment); return { body: { data: { id: payment.id, status: paid ? "CONFIRMED" : "PENDING", amount: payment.amount } } }; }
      if (paid) { confirm(payment); return problem(409, "Төлбөр аль хэдийн орсон тул цуцлахгүй."); }
      for (const entry of locked(payment)) relabel(entry);
      close(payment, "SUPERSEDED");
      return { body: { data: { ok: true } } };
    });
    return null;
  };
}

/** `server.fail`, `server.delay` бичих хүсэлтэд; `server.reads[зам]` унших хүсэлтийн алдаа, `server.slow(зам, query)` саатал. */
export function leasingServer({ role = "LEASING", lines = [0, 1, 2, 3].map((i) => lineOf(i)), long = false, ...rest } = {}) {
  return adminServer({ role, ...rest, more: (server, tools) => {
    Object.assign(server, {
      lines: lines.map((entry) => ({ ...entry, ...(long ? { customerName: LONG.name, productName: LONG.product } : {}) })), pending: [], received: new Set(), made: 0, lost: false, noInvoice: false, qpayReady: true, reads: {}, slow: () => 0,
      operators: [{ id: "op1", name: long ? LONG.name : "Л. Админ", email: "l@example.test", isActive: true }, { id: "op2", name: "Х. Хуучин", email: "x@example.test", isActive: false }],
    });
    server.history = [paymentOf("old1", "BANK_TRANSFER", "CONFIRMED", [server.lines[1]].filter(Boolean)), paymentOf("old2", "QPAY", "SUPERSEDED", [server.lines[2]].filter(Boolean))];
    const itgel = settle(server, tools);
    return ({ method, path, query: raw, body }) => {
      const query = new URLSearchParams(raw);
      if (path.startsWith("/leasing/") && role !== "LEASING" && role !== "OWNER") return problem(403, "Хандах эрхгүй.", "FORBIDDEN");
      if (path.startsWith("/leasing/finance/itgel")) return itgel({ method, at: path.slice(22), query }, body);
      return null;
    };
  } });
}

export { lineOf, ubDay };
