/** Лизингийн порталын мөнгө, бараа, тохиргоо, SMS: `admin.mjs`-ийн хуурамч серверт нэмэгдэх замууд. Дүрэм нь backend/src/routes/leasing-тэй ижил. */
import { createHash } from "node:crypto";
import { adminServer, day, LONG, NAMES, picture } from "./admin.mjs";
import { COLOR, combos, round } from "./catalog.mjs";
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

/* --- Бэлэн бараа (backend/src/routes/leasing/products.ts) --- */
const READY_CATEGORIES = ["Гэр ахуйн тавилга", "Цахилгаан бараа"].map((name, i) => ({ id: `cat${i}`, name, isActive: true, sortOrder: i }));
const goods = (id, name, options, extra) => ({ id, name, description: "Шинэ, задлаагүй.", categoryId: "cat0", images: [`${picture}#${id}`], options, sizeChart: [], ownerKind: "LEASING", createdAt: day(20), updatedAt: day(20), deletedAt: null, rounds: [round(`r${id}`, 1, { ownerKind: "LEASING", ...extra })] });
export const READY = () => [
  goods("g1", "Ус буцалгагч", [], { sellPrice: 289000, stock: 2, note: "Лизингийн захиалгаас шилжүүлсэн бэлэн бараа" }),
  goods("g2", "Модон ор", [], { sellPrice: 250000, stock: 3, reserved: 1 }),
  goods("g3", "Хээтэй шкаф", [COLOR], { sellPrice: 320000, stock: 5, skuStocks: combos([COLOR]).map((selections, i) => ({ selections, stock: 3 - i })) }),
  goods("g4", "Хуучин ширээ", [], { sellPrice: 90000, stock: 1, status: "HIDDEN" }),
];
export const manyReady = (n) => Array.from({ length: n }, (_, i) => goods(`x${i}`, `Бараа ${String(i + 1).padStart(3, "0")}`, [], { sellPrice: 25000, stock: 1 + (i % 7), status: i % 5 === 4 ? "HIDDEN" : "ACTIVE", createdAt: day(i / 10) }));

function ready(server, { refuse }) {
  /** `net`: "ok" | "lost" — хийгдсэн ч хариу нь тасарна. */
  const write = (reply) => {
    if (server.fail) return { delay: server.delay, ...server.fail };
    const done = reply();
    return { delay: server.delay, ...(server.net === "lost" ? { drop: true } : done) };
  };
  const category = (id) => READY_CATEGORIES.find((entry) => entry.id === id) ?? { id, name: "Устсан" };
  const view = (row, listed) => {
    // Жагсаалтад сонголт, хослолын үлдэгдэл ирдэггүй: засахын өмнө барааг өөрийг нь татна.
    const options = listed ? [] : row.options, rounds = row.rounds.map((own) => ({ ...own, productId: row.id, name: row.name, images: row.images, options, skuStocks: listed ? [] : own.skuStocks }));
    return { ...row, options, category: category(row.categoryId), rounds, roundCount: rounds.length, currentRound: rounds.find((r) => r.status === "ACTIVE") ?? rounds[0] ?? null };
  };
  const template = (body) => Object.fromEntries(["name", "description", "categoryId", "images", "options"].filter((key) => body[key] !== undefined).map((key) => [key, body[key]]));
  const amounts = (own, body) => {
    const patch = Object.fromEntries(["sellPrice", "stock", "status"].filter((key) => body[key] !== undefined).map((key) => [key, body[key]]));
    if (body.skuStocks) Object.assign(patch, { skuStocks: body.skuStocks, ...(body.skuStocks.length && { stock: sum(body.skuStocks, (row) => row.stock) }) });
    return round(own.id, own.roundNo, { ...own, ...patch });
  };
  /** backend/src/lib/skuStock.ts `keepSoldStock`: харснаас хойш өөрчлөгдсөн тоог буцаахгүй. */
  const settled = (found, body) => {
    const key = (selections) => JSON.stringify(Object.entries(selections).sort()), by = (rows) => new Map((rows ?? []).map((row) => [key(row.selections), row.stock]));
    const now = by(found.skuStocks), was = by(body.seen.skuStocks), sentKeys = by(body.skuStocks), changed = [];
    const settle = (label, current, before, next) => { if (current === undefined || before === undefined || current === before || next === current) return next; if (next !== before) changed.push(`${label && `«${label}» `}одоо ${current} ш`); return current; };
    const skuStocks = body.skuStocks?.map((row) => ({ ...row, stock: settle(Object.values(row.selections).join(", "), now.get(key(row.selections)), was.get(key(row.selections)), row.stock) }));
    if (body.skuStocks) for (const row of found.skuStocks) if (row.stock > 0 && !sentKeys.has(key(row.selections)) && !was.has(key(row.selections))) changed.push(`«${Object.values(row.selections).join(", ")}» одоо ${row.stock} ш`);
    const stock = skuStocks?.length || body.stock === undefined ? body.stock : settle("", found.stock, body.seen.stock, body.stock);
    return changed.length ? { refused: refuse(409, `Үлдэгдэл энэ хооронд өөрчлөгдсөн: ${changed.join(", ")}. Шалгаад дахин хадгална уу.`, { code: "STOCK_CHANGED", stock: found.stock, skuStocks: found.skuStocks }) } : { ...body, stock, skuStocks };
  };
  return ({ method, path, query, body }) => {
    if (path === "/leasing/finance/ready/stock") { const all = server.goods.flatMap((row) => row.rounds); return { body: { data: { onHand: sum(all, (r) => r.stock), reserved: sum(all, (r) => r.reserved), available: sum(all, (r) => r.available), roundCount: all.length } } }; }
    if (!path.startsWith("/leasing/products")) return null;
    const at = path.slice(17);
    if (at === "/categories") return { body: { data: READY_CATEGORIES } };
    if (at === "/owners") return { body: { data: server.role === "OWNER" ? server.operators.filter((entry) => entry.isActive) : [] } };
    if (at === "" && method === "GET") {
      const q = lower(query.get("q")), found = server.goods.filter((row) => !q || lower(row.name).includes(q)), pageAt = Number(query.get("page") ?? 1), size = Number(query.get("pageSize") ?? 20);
      return { delay: server.slow(path, query), body: { data: found.slice((pageAt - 1) * size, pageAt * size).map((row) => view(row, true)), meta: { total: found.length, page: pageAt, pageSize: size, pages: Math.ceil(found.length / size) } } };
    }
    if (at === "") return write(() => {
      if (server.role === "OWNER" && !body.ownerAdminId) return problem(400, "Лизингийн эзэмшигч сонгоно уу.", "BAD_REQUEST");
      const made = { ...goods(`made${++server.made}`, "", [], {}), description: null, ...template(body), createdAt: new Date().toISOString(), ownerAdminId: body.ownerAdminId };
      made.rounds = [amounts(round(`rmade${server.made}`, 1, { ownerKind: "LEASING", status: "DRAFT" }), body)];
      server.goods.unshift(made);
      return { status: 201, body: { data: view(made) } };
    });
    const own = /^\/rounds\/(\w+)$/.exec(at);
    if (own) return write(() => {
      const row = server.goods.find((entry) => entry.rounds.some((r) => r.id === own[1])), found = row?.rounds.find((r) => r.id === own[1]);
      if (!found) return problem(404, "Тойрог олдсонгүй.", "NOT_FOUND");
      const sent = body.seen ? settled(found, body) : body;
      if (sent.refused) return sent.refused;
      const next = amounts(found, sent);
      if (next.stock < found.reserved) return refuse(409, `Нөөцлөгдсөн ${found.reserved} ширхэгээс бага үлдэгдэл тавих боломжгүй.`);
      row.rounds = row.rounds.map((r) => (r === found ? next : r));
      return { body: { data: next } };
    });
    const one = /^\/(\w+)(\/.*)?$/.exec(at), row = one && server.goods.find((entry) => entry.id === one[1]);
    if (!row) return problem(404, "Бараа олдсонгүй.", "NOT_FOUND");
    if (method === "GET") return { delay: server.slow(path, query), body: { data: view(row) } };
    if (one[2] === "/images/upload") { const n = ++server.uploaded, bad = server.uploads(n); return bad ?? write(() => ({ body: { data: { publicUrl: `${picture}#up${n}`, key: `up${n}` } } })); }
    if (one[2] === "/images") return write(() => { row.images = body.images; return { body: { data: { images: body.images } } }; });
    return write(() => { Object.assign(row, template(body)); return { body: { data: view(row) } }; });
  };
}

/* --- Тохиргоо (backend/src/routes/leasing/settings.ts) --- */
export const leasingSettings = (long) => ({
  feeTiers: [{ minAmount: 500000, ratePercent: 11 }, { minAmount: 400000, ratePercent: 12 }, { minAmount: 0, ratePercent: 15 }], suggestedFeeTiers: [{ minAmount: 300000, ratePercent: 13 }, { minAmount: 0, ratePercent: 16 }], payGaps: [5, 8, 8],
  choiceHint: "Эхлээд {fee} шимтгэл төлнө.", termsTitle: long ? LONG.product.slice(0, 80) : "Лизингийн нөхцөл", termsBody: long ? `${LONG.product} ${LONG.product}` : "Шимтгэл нь {percent}%.", smsDueToday: long ? LONG.product : "Өнөөдөр {dun}₮ төлнө.", smsOverdue: "Хоцорсон {honog} хоног.", smsArrivedUnpaid: "Бараа ирлээ, {ner}.",
  bankName: long ? LONG.name : "Хаан банк", bankAccountNumber: "5000111222", bankAccountName: long ? LONG.name : "Итгэл лизинг", paymentNote: "", publicName: "Итгэл лизинг", contactPhone: "", chatUrl: "",
  settlementAdmin: { id: "op1", name: long ? LONG.name : "Л. Админ", email: long ? `${"l".repeat(60)}@example.test` : "l@example.test", isActive: true }, updatedAt: day(1),
});
const setup = (server, { write }) => ({ method, path, body }) => {
  if (path !== "/leasing/settings") return null;
  if (method === "GET") return server.reads[path] ?? { delay: server.slow(path), body: { data: server.settings } };
  return write(() => {
    if (body.contactPhone && !/^[5-9]\d{7}$/.test(body.contactPhone)) return problem(400, "Холбоо барих утас 8 оронтой монгол дугаар байх ёстой.", "BAD_REQUEST");
    server.settings = { ...server.settings, ...body, ...(body.feeTiers && { feeTiers: [...body.feeTiers].sort((a, b) => b.minAmount - a.minAmount) }) };
    return { body: { data: server.settings } };
  });
};

/* --- SMS (backend/src/routes/leasing/sms.ts, services/smsDispatch.ts) --- */
export const people = (n, long) => Array.from({ length: n }, (_, i) => ({ id: `c${i}`, name: long ? LONG.name : NAMES[i % NAMES.length], phone: i === 4 ? "70112233" : `99${100000 + i}`, email: null }));
const tokenOf = (phones, text) => createHash("sha256").update(["leasing", "", ...phones.map((phone) => `${phone}\n${text}`).sort()].join("\n--\n")).digest("hex");
const texting = (server, { write }) => ({ path, query, body }) => {
  if (path === "/leasing/customers") {
    const q = lower(query.get("q")), found = server.people.filter((person) => !q || `${lower(person.name)} ${person.phone}`.includes(q));
    return { delay: server.slow(path, query), body: { data: found.slice(0, Number(query.get("pageSize"))), meta: { total: found.length, page: 1, pages: 1 } } };
  }
  if (!path.startsWith("/leasing/sms")) return null;
  // Сервер холбоосыг хасдаг: асуултад яг явах бичвэр нь харагдана.
  const text = body.text.replace(/https?:\/\/\S+/g, "").replace(/\s+/g, " ").trim(), chars = [...text].length;
  if (path === "/leasing/sms/preview") return write(() => ({ body: { data: { sender: "72720000", text, chars, segments: chars <= 70 ? 1 : Math.ceil(chars / 67), phones: body.phones, invalid: [], previewToken: tokenOf(body.phones, text) } } }));
  if (body.previewToken !== tokenOf(body.phones, body.text)) return problem(409, "Preview-ийн дараа мессеж эсвэл дугаар өөрчлөгдсөн. Дахин шалгана уу.");
  const deliver = () => {
    const failed = [];
    for (const phone of body.phones) {
      if (server.dead.has(phone)) { failed.push({ phone, error: "Дугаар ашиглалтад байхгүй." }); continue; }
      const key = `${body.sendKey}:${phone}`;
      if (!server.sms.some((row) => row.key === key)) server.sms.push({ key, phone, text: body.text });
    }
    const sent = body.phones.length - failed.length;
    return sent === 0 ? problem(400, failed[0].error, "BAD_REQUEST") : { body: { data: { ok: true, phone: body.phones[0], sent, pending: sent, delivered: 0, unknown: 0, failed, invalid: [] } } };
  };
  server.batches += 1;
  // `lostBatch` — энэ дугаартай хүсэлтийн хариу замдаа тасарсан ч мессеж явсан.
  if (server.batches === server.lostBatch) { deliver(); return { drop: true }; }
  return write(deliver);
};

/** `server.fail`, `server.delay` бичих хүсэлтэд; `server.reads[зам]` унших хүсэлтийн алдаа, `server.slow(зам, query)` саатал. */
export function leasingServer({ role = "LEASING", lines = [0, 1, 2, 3].map((i) => lineOf(i)), goods: products = READY(), long = false, ...rest } = {}) {
  return adminServer({ role, ...rest, more: (server, tools) => {
    Object.assign(server, {
      lines: lines.map((entry) => ({ ...entry, ...(long ? { customerName: LONG.name, productName: LONG.product } : {}) })), pending: [], received: new Set(), made: 0, lost: false, noInvoice: false, qpayReady: true, reads: {}, slow: () => 0, net: "ok", uploads: () => null, uploaded: 0, settings: leasingSettings(long), people: people(9, long), sms: [], batches: 0, lostBatch: 0, dead: new Set(),
      goods: products.map((row) => (long ? { ...row, name: LONG.product, options: row.options.map((option) => ({ name: LONG.name.slice(0, 40), values: option.values.map((_, i) => `${LONG.name.slice(0, 36)}${i}`) })) } : row)),
      operators: [{ id: "op1", name: long ? LONG.name : "Л. Админ", email: "l@example.test", isActive: true }, { id: "op2", name: "Х. Хуучин", email: "x@example.test", isActive: false }],
    });
    server.history = [paymentOf("old1", "BANK_TRANSFER", "CONFIRMED", [server.lines[1]].filter(Boolean)), paymentOf("old2", "QPAY", "SUPERSEDED", [server.lines[2]].filter(Boolean))];
    const itgel = settle(server, tools), stock = ready(server, tools), config = setup(server, tools), sms = texting(server, tools);
    return ({ method, path, query: raw, body }) => {
      const query = new URLSearchParams(raw);
      if (path.startsWith("/leasing/") && role !== "LEASING" && role !== "OWNER") return problem(403, "Хандах эрхгүй.", "FORBIDDEN");
      if (path.startsWith("/leasing/finance/itgel")) return itgel({ method, at: path.slice(22), query }, body);
      const known = stock({ method, path, query, body }) ?? config({ method, path, query, body }) ?? sms({ path, query, body });
      // Захиалга энэ серверт алга. Анхны хариу нь `[]`: жинхэнэ сервер захиалгын оронд жагсаалт хэзээ ч өгдөггүй.
      return known ?? (/^\/leasing\/orders\/o\d+/.test(path) ? problem(404, "Захиалга олдсонгүй.", "NOT_FOUND") : undefined);
    };
  } });
}

export { lineOf, ubDay };
