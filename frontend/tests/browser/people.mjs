/** Хэрэглэгчид, тайлан, архив, лизингийн тооцоо: `admin.mjs`-ийн хуурамч серверт нэмэгдэх замууд. Дүрэм нь backend/src/routes/admin-тай ижил. */
import { adminServer, day, item, LONG, NAMES, picture, row } from "./admin.mjs";

const HOUR = 3_600_000;
/** Улаанбаатарын өдөр: «2026-12-23». `ahead` хоногоор. */
export const ubDay = (ahead = 0) => new Date(Date.now() + 8 * HOUR + ahead * 24 * HOUR).toISOString().slice(0, 10);
const noon = (date) => new Date(`${date}T12:00:00+08:00`).toISOString();
const sum = (rows, of) => rows.reduce((total, entry) => total + of(entry), 0);
const text = (value) => String(value ?? "").toLowerCase();

/* --- Хэрэглэгчид --- */
export const personOf = (i, extra = {}) => ({
  id: `c${i}`, email: i % 4 === 1 ? `user${i}@example.test` : null, phone: `99${String(100000 + i)}`, name: NAMES[i % NAMES.length], emailVerified: i % 4 === 1, phoneVerified: i % 5 !== 4,
  address: { district: "Хан-Уул", khoroo: "5-р хороо", addressText: "12-р байр, 40 тоот" }, notifications: { payment: true, arrival: true, promo: false },
  bank: { name: "Хаан банк", accountNumber: `50${String(10000000 + i)}`, accountName: NAMES[i % NAMES.length], defaultPayout: false }, createdAt: "2026-09-03T04:00:00.000Z", orders: ordersOf(i), ...extra,
});
/** Нэг хүний захиалга: дутуу, өгсөн, цуцлагдсан. `n`-ээс хамаарч тоо нь өөр. */
function ordersOf(i) {
  const one = (k, status, pay, name, qty = 1) => ({ ...row(i * 10 + k, status, pay), items: [{ ...item(`c${i}-${k}`, name, 100000, { qty }), image: null }], statusLabel: "" });
  return [one(0, "NEW", "unpaid", "Хувцасны өлгүүр тавиур", 2), one(1, "HANDED_OVER", "paid", "Ус буцалгагч"), one(2, "CANCELLED", "unpaid", "Модон ор")].slice(0, 1 + (i % 3));
}
const live = (person) => person.orders.filter((order) => order.status !== "CANCELLED");
const publicPerson = (person, full) => Object.fromEntries(Object.entries(person).filter(([key]) => key !== "orders" && (full || key !== "bank")));
const listed = (person, full) => ({ ...publicPerson(person, full), orderCount: live(person).length, totalSpent: sum(live(person), (order) => order.subtotal), lastOrderAt: person.orders[0]?.createdAt ?? null });
const opened = (person, full) => ({
  ...publicPerson(person, full),
  stats: { orderCount: live(person).length, totalSpent: sum(live(person), (order) => order.subtotal), handedOver: person.orders.filter((order) => order.status === "HANDED_OVER").length, cancelled: person.orders.length - live(person).length, lastOrderAt: person.orders[0]?.createdAt ?? null },
  orders: person.orders.map(({ id, code, status, statusLabel, isLeasing, subtotal, dueAmount, fulfilment, items, createdAt }) => ({ id, code, status, statusLabel, isLeasing, subtotal, dueAmount, fulfilment, items, createdAt })),
});

/* --- Тайлан --- */
const GOODS = ["Хувцасны өлгүүр тавиур", "Модон ор", "Хээтэй цагаан шкаф", "Итали хос ширээ", "Ус буцалгагч", "Үүдний өлгүүртэй гутлын шүүгээ"];
const reportRow = (i, name) => {
  const soldQty = Math.max(0, 40 - i * 3), sellPrice = [285000, 266000, 320000, 265000, 299000, 148500][i % 6], returnedQty = i % 3 === 0 ? 2 : 0;
  return { productId: `p${i}`, name, category: "Тавилга", soldQty, soldAmount: soldQty * sellPrice, returnedQty, returnedAmount: returnedQty * sellPrice, sellPrice, netQty: soldQty - returnedQty, netAmount: (soldQty - returnedQty) * sellPrice };
};
export const monthKeys = (n) => Array.from({ length: n }, (_, i) => { const at = Number(ubDay().slice(0, 4)) * 12 + Number(ubDay().slice(5, 7)) - n + i; return `${Math.floor(at / 12)}-${String((at % 12) + 1).padStart(2, "0")}`; });
const revenueOf = (period, ids, rows) => {
  const share = ids.length ? sum(rows.filter((entry) => ids.includes(entry.productId)), (entry) => entry.soldAmount) / Math.max(1, sum(rows, (entry) => entry.soldAmount)) : 1;
  const series = monthKeys({ "3m": 3, "6m": 6, "1y": 12 }[period]).map((month, i) => ({ month, sold: Math.round((18_400_000 + i * 2_300_000) * share), returned: Math.round((600_000 + i * 90_000) * share), net: 0, orders: 20 + i, soldQty: 60 + i, returnedQty: 2 }));
  const sold = sum(series, (entry) => entry.sold), returned = sum(series, (entry) => entry.returned);
  return { period, series, totals: { sold, returned, net: sold - returned, orders: sum(series, (entry) => entry.orders), soldQty: sum(series, (entry) => entry.soldQty), returnedQty: sum(series, (entry) => entry.returnedQty) } };
};

/* --- Архив --- */
const archived = (i, status, extra = {}) => {
  const base = row(i, status, i % 3 === 1 ? "unpaid" : "paid");
  return { id: base.id, code: base.code, status, statusLabel: "", createdAt: base.createdAt, deleted: false, customer: { id: base.customer.id, name: base.customer.name, phone: base.customer.phone }, subtotal: base.subtotal, paidAmount: base.paidAmount, refundedAmount: 0, dueAmount: base.dueAmount, paymentState: base.paymentState, batch: base.batch && { id: "b1", name: base.batch.name },
    items: [{ id: `ai${i}`, roundId: "r1", productId: "p1", name: "Ус буцалгагч", selections: { Өнгө: "Цэнхэр" }, size: null, color: null, qty: 2, unitPrice: 89000, total: 178000, cancelled: false, cancelReason: null }, { id: `aj${i}`, roundId: "r1", productId: "p2", name: "Модон ор", selections: {}, size: null, color: null, qty: 1, unitPrice: 266000, total: 266000, cancelled: i % 2 === 0, cancelReason: null }], ...extra };
};
export const archiveDays = (month) => ["09", "10", "11"].map((d, i) => ({ date: `${month}-${d}`, orders: 4 + i, revenue: 1248400 + i * 100000 }));
const dayView = (date, rows) => { const own = rows.filter((order) => !order.deleted && order.status !== "CANCELLED"); return { date, summary: { orderCount: own.length, customerCount: own.length, qty: own.length * 2, revenue: sum(own, (order) => order.subtotal), cancelledCount: rows.length - own.length }, orders: rows }; };

/* --- Лизингийн тооцоо --- */
const FINE = { orderMissing: false, itemMissing: false, orderCode: false, qty: false, unitPrice: false, ledger: false };
export const lineOf = (i, extra = {}) => {
  const amount = [758000, 285000, 299000, 266000][i % 4], paidAmount = i % 4 === 0 ? 430000 : 0;
  return { id: `s${i}`, ownerAdminId: "op1", ownerName: "Л. Админ", orderId: `o${i}`, orderItemId: `i${i}`, orderCode: `PH-${String(i).padStart(3, "0")}ABC`, orderCodeSnapshot: "", customerId: `c${i}`, customerName: NAMES[i % NAMES.length], customerNameSnapshot: "", customerPhone: null, productName: ["Сунадаг төмөр ор", "Өлгүүр тавиур", "Ус буцалгагч", "Модон ор"][i % 4], sku: "", qty: 1, unitPrice: amount, amount, confirmedAt: noon(ubDay(-3 - i)), day: ubDay(-3 - i), status: "OPEN", displayStatus: paidAmount ? "PARTIAL" : "UNPAID", statusLabel: paidAmount ? "Хэсэгчлэн төлсөн" : "Төлөөгүй", paidAmount, remainingAmount: amount - paidAmount, readyTransferId: null, lockPaymentId: null, selectable: true, lockedReason: null, mismatch: FINE, ...extra };
};
export const paymentOf = (id, method, status, lines, extra = {}) => ({ id, ownerAdminId: "op1", ownerName: "Л. Админ", method, amount: sum(lines, (line) => line.amount), status, qpayInvoiceId: null, invoice: null, invoicePending: false, bankRef: method === "QPAY" ? null : "ХААН 240112", bankDate: method === "QPAY" ? null : noon(ubDay(-1)), receiptUrl: null, claimedBy: "admin", confirmedBy: null, confirmedAt: status === "CONFIRMED" ? noon(ubDay(-1)) : null, rejectedReason: null, note: null, createdAt: day(1), lines: lines.map((settlement) => ({ amount: settlement.remainingAmount, settlement })), ...extra });

/** `people`, `lines` г.м-ийг тест өөрөө солино. `server.fail`, `server.delay` бичих хүсэлтэд; `server.reads[path]` унших хүсэлтийн саатал. */
export function peopleServer({ role = "ADMIN", people = Array.from({ length: 9 }, (_, i) => personOf(i)), lines = [0, 1, 2, 3].map((i) => lineOf(i)), long = false, ...rest } = {}) {
  const name = (value) => (long ? LONG.name : value);
  const product = (value) => (long ? LONG.product : value);
  return adminServer({ role, ...rest, more: (server, { full, refuse, write }) => {
    Object.assign(server, {
      people: people.map((person) => ({ ...person, name: person.name && name(person.name), orders: person.orders.map((order) => ({ ...order, items: order.items.map((goods) => ({ ...goods, name: product(goods.name) })) })) })),
      goods: GOODS.map((entry, i) => reportRow(i, product(entry))), stock: [{ id: "p0", name: product(GOODS[0]) }, { id: "p99", name: product("Ханын толь") }],
      archive: [archived(0, "CANCELLED"), archived(1, "CONFIRMED"), archived(2, "HANDED_OVER"), archived(3, "ARRIVED", { deleted: true })].map((order) => ({ ...order, customer: { ...order.customer, name: name(order.customer.name) }, items: order.items.map((goods) => ({ ...goods, name: product(goods.name) })) })),
      lines: lines.map((line) => ({ ...line, customerName: name(line.customerName), productName: product(line.productName) })), operators: [{ id: "op1", name: "Л. Админ", email: "l@example.test", isActive: true }, { id: "op2", name: "Х. Хуучин", email: "x@example.test", isActive: false }],
      missing: [], exceptions: [], holds: 0, pageOf: 50, slow: () => 0,
    });
    server.pending = [paymentOf("pay1", "BANK_TRANSFER", "PENDING", [server.lines[0]].filter(Boolean))];
    server.history = [paymentOf("old1", "BANK_TRANSFER", "CONFIRMED", [server.lines[1]].filter(Boolean)), paymentOf("old2", "QPAY", "SUPERSEDED", [server.lines[2]].filter(Boolean))];
    return ({ method, path, query: raw, body }) => {
      const query = new URLSearchParams(raw);
      const reply = (data, meta) => ({ delay: server.slow(path, query), body: { data, ...(meta ? { meta } : {}) } });
      const denied = { status: 403, body: { error: { code: "FORBIDDEN", message: "Хандах эрхгүй." } } };
      if (!full && (path.startsWith("/admin/archive") || (path.startsWith("/admin/customers") && method !== "GET"))) return denied;

      if (path === "/admin/customers" && method === "GET") {
        const q = text(query.get("q")), found = server.people.filter((person) => (query.get("phone") !== "unverified" || !person.phoneVerified) && (!q || `${text(person.name)} ${text(person.phone)} ${text(person.email)}`.includes(q)));
        const page = Number(query.get("page") ?? 1), size = Number(query.get("pageSize") ?? 20);
        return reply(found.slice((page - 1) * size, page * size).map((person) => listed(person, full)), { total: found.length, page, pageSize: size, pages: Math.ceil(found.length / size) });
      }
      if (path === "/admin/customers") return write(() => {
        if (server.people.some((person) => person.email === body.email)) return refuse(409, "Энэ и-мэйлээр бүртгэл байна.");
        const person = personOf(900, { id: "c900", ...body, phoneVerified: Boolean(body.phone), address: { district: null, khoroo: null, addressText: null }, bank: { name: "", accountNumber: "", accountName: "", defaultPayout: false }, orders: [] });
        server.people.unshift(person);
        return { status: 201, body: { data: publicPerson(person, full) } };
      });
      const who = /^\/admin\/customers\/(\w+)$/.exec(path);
      if (who) {
        const person = server.people.find((entry) => entry.id === who[1]);
        if (!person) return { status: 404, body: { error: { code: "NOT_FOUND", message: "Хэрэглэгч олдсонгүй." } } };
        if (method === "GET") return reply(opened(person, full));
        return write(() => {
          // zod: хоосон и-мэйл хаяг биш.
          if (body.email !== undefined && !/^\S+@\S+\.\S+$/.test(body.email ?? "")) return { status: 400, body: { error: { code: "VALIDATION", message: "Мэдээлэл буруу байна." } } };
          const keys = Object.keys(body);
          if (keys.length === 0) return { status: 400, body: { error: { code: "BAD_REQUEST", message: "Өөрчлөх талбар алга." } } };
          for (const key of ["name", "email", "emailVerified"]) if (key in body) person[key] = body[key];
          if ("phone" in body) Object.assign(person, { phone: body.phone, phoneVerified: Boolean(body.phone) });
          for (const key of ["district", "khoroo", "addressText"]) if (key in body) person.address = { ...person.address, [key]: body[key] };
          for (const [key, at] of [["bankName", "name"], ["bankAccountNumber", "accountNumber"], ["bankAccountName", "accountName"]]) if (key in body) person.bank = { ...person.bank, [at]: body[key] ?? "" };
          return { body: { data: publicPerson(person, full) } };
        });
      }

      if (path === "/admin/reports/products") return reply(server.goods, { total: server.goods.length });
      if (path === "/admin/reports/revenue") return reply(revenueOf(query.get("period"), (query.get("productIds") ?? "").split(",").filter(Boolean), server.goods));
      if (path === "/admin/products") return reply(server.stock.map((entry) => ({ ...entry, images: [picture], category: { name: "Тавилга" }, options: [], rounds: [], currentRound: { sellPrice: 285000 } })), { total: server.stock.length, page: 1, pages: 1 });

      if (path === "/admin/archive/calendar") { const month = `${query.get("year")}-${query.get("month").padStart(2, "0")}`; return reply({ year: Number(query.get("year")), month: Number(query.get("month")), days: archiveDays(month), total: 15 }); }
      if (path === "/admin/archive/day") return reply(dayView(query.get("date"), server.archive.map((order) => ({ ...order, code: `${order.code}${query.get("date").slice(8)}`, createdAt: noon(query.get("date")) }))));
      if (path === "/admin/archive/search") return reply({ products: GOODS.filter((entry) => text(entry).includes(text(query.get("q")))).map((entry, i) => ({ id: `p${i}`, name: product(entry), image: picture, deleted: i === 0, roundCount: 2 })), customers: server.people.filter((person) => `${text(person.name)} ${person.phone}`.includes(text(query.get("q")))).map((person) => ({ id: person.id, name: person.name, phone: person.phone, orderCount: person.orders.length })) });
      const goods = /^\/admin\/archive\/product\/(\w+)$/.exec(path);
      if (goods) return reply({
        product: { id: goods[1], name: product(goods[1] === "p0" ? GOODS[4] : GOODS[1]), category: "Гэр ахуй", images: [picture], deleted: true, createdAt: day(90) },
        rounds: [{ id: "r1", roundNo: 1, status: "ARCHIVED", deleted: true, sellPrice: 89000, costPrice: 0, closeAt: day(40), createdAt: day(60), customerCount: 2, qty: 3, revenue: 267000 }],
        summary: { roundCount: 1, customerCount: 2, orderCount: 2, qty: 3, revenue: 267000, profit: 0 },
        buyers: server.archive.slice(0, 3).map((order, i) => ({ ...order.items[0], id: `b${i}`, cancelled: i === 0, roundNo: 1, orderId: order.id, code: order.code, status: order.status, statusLabel: "", orderDeleted: false, createdAt: day(30 + i), customer: order.customer })),
      });
      const past = /^\/admin\/archive\/customer\/(\w+)$/.exec(path);
      if (past) { const person = server.people.find((entry) => entry.id === past[1]); return reply({ customer: { id: person.id, name: person.name, phone: person.phone, ...person.address, createdAt: person.createdAt }, summary: { orderCount: 3, cancelledCount: 1, qty: 6, spent: 700000, dueTotal: 285000, firstOrderAt: day(90), lastOrderAt: day(1) }, topProducts: [{ productId: "p1", name: product(GOODS[4]), qty: 4, total: 356000 }], orders: server.archive }); }

      const settle = path.startsWith("/admin/leasing-settlements") ? path.slice(26) : path.startsWith("/leasing/finance/itgel") ? path.slice(22) : null;
      if (settle === null) return null;
      const open = server.lines.filter((line) => line.remainingAmount > 0);
      const bank = server.pending.filter((payment) => payment.method === "BANK_TRANSFER");
      if (settle === "/operators") return reply(server.operators);
      if (settle === "/unpaid-ready-holds") return reply({ unpaidCancelHours: 12, count: server.holds, reservedQty: server.holds, consumedOrLegacyQty: 0, rows: [] });
      if (settle === "/exceptions") return reply(server.exceptions);
      if (settle === "/missing-owners") return reply({ orderCount: server.missing.length, amount: sum(server.missing, (order) => order.amount), orders: server.missing });
      if (settle === "/missing-owners/assign") return write(() => { server.missing = server.missing.filter((order) => !body.orderIds.includes(order.id)); return { body: { data: { created: body.orderIds.length, orders: body.orderIds.length } } }; });
      if (settle === "/payment-options") return reply({ recipientName: "Итгэл", qpayReady: true, manualBankAllowed: role === "ADMIN", maxSettlements: 50 });
      if (settle === "/summary") return reply({ day: query.get("day"), totalUnpaidRemaining: sum(open, (line) => line.remainingAmount), totalUnpaidCount: open.length, createdOnDayAmount: 285000, createdOnDayCount: 1, createdOnDayOrders: 1, paidOnDayAmount: 90000, paidOnDayCount: 2, paidUnknownAmount: 0, paidUnknownCount: 0, pendingBankAmount: sum(bank, (payment) => payment.amount), pendingBankCount: bank.length, pendingQpayAmount: 0, pendingQpayCount: 0, orderCount: 1, lineCount: 1, amount: 0, paidAmount: 0, remainingAmount: 0, priorUnpaidAmount: 0, priorUnpaidCount: 0, lines: [], unpaidTodayIds: [] });
      if (settle === "/settlements") {
        const q = text(query.get("q")), found = open.filter((line) => (!query.get("ownerAdminId") || line.ownerAdminId === query.get("ownerAdminId")) && (!query.get("status") || line.displayStatus === query.get("status")) && (!q || `${text(line.orderCode)} ${text(line.customerName)} ${text(line.productName)}`.includes(q)));
        const at = Number(query.get("cursor") ?? 0), rows = found.slice(at, at + server.pageOf);
        return reply(rows, { nextCursor: at + server.pageOf < found.length ? String(at + server.pageOf) : null, totals: { count: found.length, remainingAmount: sum(found, (line) => line.remainingAmount), amount: 0, paidAmount: 0 } });
      }
      if (settle === "/pending") return reply(server.pending);
      if (settle === "/payments") { const rows = query.get("status") === "PENDING" ? server.pending : server.history.filter((payment) => !query.get("status") || payment.status === query.get("status")); return reply(rows, { nextCursor: null, totals: { count: rows.length, amount: sum(rows, (payment) => payment.amount) } }); }
      if (settle === "/bank-payment") return write(() => {
        if (server.pending.some((payment) => payment.bankRef === body.bankRef)) return refuse(409, "Энэ гүйлгээний дугаар бүртгэгдсэн байна.");
        const payment = paymentOf(`pay${server.pending.length + 1}`, "BANK_TRANSFER", "PENDING", server.lines.filter((line) => body.settlementIds.includes(line.id)), { amount: body.amount, bankRef: body.bankRef });
        server.pending.push(payment);
        return { status: 201, body: { data: { payment: { id: payment.id, amount: payment.amount, status: "PENDING" }, invoice: null, invoicePending: false } } };
      });
      if (settle === "/preview") return write(() => ({ body: { data: { ownerAdminId: "op1", amount: body.amount, remainingTotal: 0, allocations: body.settlementIds.slice(0, 1).map((id) => { const line = server.lines.find((entry) => entry.id === id); return { settlementId: id, orderId: line.orderId, orderCode: line.orderCode, productName: line.productName, remainingAmount: line.remainingAmount, amount: body.amount }; }) } } }));
      if (settle === "/pay") return write(() => ({ body: { data: { payment: { id: "q1", amount: body.amount ?? 0, status: "PENDING", method: "QPAY", qpayInvoiceId: "INV" }, invoice: { invoiceId: "INV", qrText: "qr-text", qrImage: null, shortUrl: null, urls: [{ name: "Khan", description: "Хаан банк", logo: null, link: "khanbank://q" }], amount: body.amount ?? 758000 }, invoicePending: false } } }));
      const act = /^\/payments\/(\w+)\/(confirm|reject|resume|verify|cancel)$/.exec(settle);
      if (act) return write(() => {
        const payment = server.pending.find((entry) => entry.id === act[1]);
        if (act[2] === "verify") return { body: { data: { id: act[1], status: "PENDING", amount: 0 } } };
        if (act[2] === "resume") return { body: { data: { payment: { id: act[1], amount: 1, status: "PENDING", method: "QPAY", qpayInvoiceId: "INV" }, invoice: null, invoicePending: true } } };
        if (!payment) return refuse(409, "Төлөв өөрчлөгдсөн байна.");
        server.pending = server.pending.filter((entry) => entry !== payment);
        server.history.unshift({ ...payment, status: act[2] === "confirm" ? "CONFIRMED" : "REJECTED", rejectedReason: body?.reason ?? null, confirmedAt: noon(ubDay()) });
        return { body: { data: { ok: true } } };
      });
      return null;
    };
  } });
}
