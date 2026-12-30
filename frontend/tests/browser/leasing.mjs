/** Лизингийн портал: захиалга, өнөөдрийн ажил, хэрэглэгч, борлуулалт. `admin.mjs`-ийн хуурамч серверт нэмэгдэх `/leasing/*` замууд.
 * Дүрэм нь backend/src/routes/leasing, modules/work/today.ts, lib/leasing.ts-тэй ижил. */
import { createHash } from "node:crypto";
import { adminServer, day, item, LONG, picture, titleOf } from "./admin.mjs";

const HOUR = 3_600_000;
/** Улаанбаатарын өдөр: «2026-12-23». `ahead` хоногоор. */
export const ubDay = (ahead = 0) => new Date(Date.now() + 8 * HOUR + ahead * 24 * HOUR).toISOString().slice(0, 10);
const sum = (rows, of) => rows.reduce((total, entry) => total + of(entry), 0);
const text = (value) => String(value ?? "").toLowerCase();
export const cash = (value) => `${value.toLocaleString("en-US")}₮`;
export const GAPS = [5, 8, 8];
export const PEOPLE = ["Ч. Мишээл", "Э. Анужин", "Г. Содон", "Ж. Оюун", "А. Хулан", "Р. Уянга", "Б. Энхээ", "Л. Даваа", "Н. Билгүүн"];
const LABEL = { NEW: "Төлөөгүй", CONFIRMED: "Захиалсан", IN_BATCH: "Захиалсан", IN_TRANSIT: "Замд", ARRIVED: "Ирсэн", HANDED_OVER: "Олгосон", CANCELLED: "Цуцлагдсан" };
const STATE = { NEW: "UNPAID", CONFIRMED: "ORDERED", IN_BATCH: "ORDERED", IN_TRANSIT: "ON_THE_WAY", ARRIVED: "ARRIVED", HANDED_OVER: "TAKEN", CANCELLED: "CANCELLED" };
const ARRIVED = ["ARRIVED", "HANDED_OVER"];
const batch = { id: "b1", name: "12-р сарын 3-р ачаа", stage: "IN_TRANSIT", stageLabel: "Зам дээр" };

/** buildLeasingPayPlan: шимтгэл, дараа нь үндсэн төлбөрийг хуваарийн тоогоор хуваана. */
const planOf = (back, subtotal, fee, net) => {
  let left = net, days = 0;
  const base = Math.floor(subtotal / GAPS.length);
  const steps = [{ kind: "FEE", index: 0, daysFromStart: 0, amount: fee, isLast: false }, ...GAPS.map((gap, i) => ({ kind: "INSTALLMENT", index: i + 1, daysFromStart: (days += gap), amount: base + (i === GAPS.length - 1 ? subtotal - base * GAPS.length : 0), isLast: i === GAPS.length - 1 }))].map((step) => {
    const paidAmount = Math.min(left, step.amount), remaining = step.amount - paidAmount, ahead = step.daysFromStart - back;
    left -= paidAmount;
    return { ...step, dueDay: ubDay(ahead), paidAmount, remaining, status: remaining <= 0 ? "paid" : ahead < 0 ? "overdue" : ahead === 0 ? "due_today" : "upcoming" };
  });
  return { gaps: GAPS, totalDays: days, steps, overdue: steps.some((step) => step.status === "overdue"), dueToday: steps.some((step) => step.status === "due_today"), nextAmount: steps.find((step) => step.remaining > 0)?.remaining ?? 0 };
};
const refresh = (order) => {
  const { back, subtotal, leasingFee: fee, cargoFee } = order, net = order.paidAmount - order.refundedAmount;
  const principal = Math.min(subtotal, Math.max(0, net - fee));
  order.dueAmount = order.status === "CANCELLED" ? 0 : subtotal + fee + cargoFee - net - order.writtenOffAmount;
  order.paymentState = net <= 0 ? "UNPAID" : order.dueAmount > 0 ? "PARTIAL" : order.dueAmount < 0 ? "OVERPAID" : "PAID";
  if (!order.isLeasing) return Object.assign(order, { payPlan: null });
  const payPlan = planOf(back, subtotal, fee, net);
  return Object.assign(order, { leasingFeePaid: net >= fee, leasingFeePaidAmount: Math.min(net, fee), leasingPrincipalPaid: principal, leasingPrincipalDue: subtotal - principal, leasingDueAmount: Math.max(0, fee - net) + subtotal - principal, nextPayKind: net < fee ? "FEE" : principal < subtotal ? "PRINCIPAL" : "BALANCE", nextPayAmount: payPlan.nextAmount, payPlan });
};
/** `back` хоногийн өмнөх лизинг, үндсэнээс `paid` төлсөн. 5, 13, 21 дэх хоногт хуваарь нь таарна. */
export const lease = (i, back, status, subtotal, paid, extra = {}) => {
  const leasingFee = Math.round(subtotal * 0.12);
  return refresh({ id: `l${i}`, code: `PH-L${String(i).padStart(2, "0")}GXD`, title: titleOf(`PH-L${String(i).padStart(2, "0")}GXD`, day(back)), status, statusLabel: LABEL[status], states: [{ state: STATE[status], qty: 1 }], customer: { id: `c${i}`, name: PEOPLE[i % PEOPLE.length], phone: `99${String(200000 + i)}`, email: null }, itemCount: 1, subtotal, deliveryFee: 0, storageFee: 0, cargoFee: 0, paidAmount: leasingFee + paid, refundedAmount: 0, isLeasing: true, leasingFee,
    payeeKind: "LEASING", isResale: false, mixedOwnership: false, attributedMoney: false, unallocatedPaid: 0, unallocatedRefunded: 0, writtenOffAmount: 0, debtClosedAt: null, paymentClaimedAt: null, profit: 0, fulfilment: null, batch: ["IN_BATCH", "IN_TRANSIT", "ARRIVED"].includes(status) ? batch : null, createdAt: day(back), deletedAt: null, back, qty: 1, ...extra });
};
/** Лизингийн бэлэн борлуулалт: шимтгэл, хуваарьгүй. */
export const resale = (i, back, status, subtotal, paid, extra = {}) => refresh({ ...lease(i, back, status, subtotal, 0), isLeasing: false, isResale: true, leasingFee: 0, paidAmount: paid, batch: null, ...extra });

const FEW = () => [
  lease(1, 5, "IN_TRANSIT", 320000, 46666), lease(2, 13, "ARRIVED", 758000, 430000), lease(3, 5, "CONFIRMED", 266000, 0), lease(4, 13, "ARRIVED", 285000, 142500), lease(5, 5, "ARRIVED", 299000, 50000),
  lease(6, 15, "IN_BATCH", 758000, 252666), lease(7, 24, "ARRIVED", 598000, 465500, { cargoFee: 24000 }), lease(8, 30, "HANDED_OVER", 148500, 148500), resale(9, 1, "CONFIRMED", 289000, 289000), resale(10, 4, "NEW", 578000, 0, { qty: 2 }),
];
/** `n` захиалга, бүгд өнөөдөр төлөх. */
export const dueMany = (n) => Array.from({ length: n }, (_, i) => lease(i + 1, 5, "CONFIRMED", 300000 + i * 3000, 0));

const TEMPLATES = { smsDueToday: "itgel: {ner}, {dun}₮ төлөх өдөр өнөөдөр ({ognoo}).", smsOverdue: "itgel: {ner}, {dun}₮ төлөлт {honog} хоног хоцорсон.", smsArrivedUnpaid: "itgel: {ner}, бараа ирлээ. Үлдэгдэл {dun}₮." };
const FIELD = { due_today: "smsDueToday", overdue: "smsOverdue", arrived_unpaid: "smsArrivedUnpaid" };
const dateOf = (key) => `${Number(key.slice(5, 7))}-р сарын ${Number(key.slice(8))}`;
/** previewScheduleSms: хуваарийн дүн, огноо, хоногийг серверийн тоогоор. */
const remind = (kind, order, template) => {
  const steps = order.payPlan?.steps.filter((step) => step.status === kind && step.remaining > 0) ?? [];
  if (kind !== "arrived_unpaid" && steps.length === 0) return null;
  const amount = kind === "arrived_unpaid" ? order.dueAmount : sum(steps, (step) => step.remaining);
  return template.replaceAll("{ner}", order.customer.name?.trim() || "харилцагч").replaceAll("{dun}", amount.toLocaleString("en-US")).replaceAll("{ognoo}", steps[0] ? dateOf(steps[0].dueDay) : "").replaceAll("{honog}", kind === "overdue" ? String(Math.max(...steps.map((step) => order.back - step.daysFromStart))) : "");
};
const tokenOf = (rows) => createHash("sha256").update(["leasing", "order", ...rows.map((row) => `${row.id}\n${row.text}`).sort()].join("\n--\n")).digest("hex");

const sale = (i, back, goods, paid, extra = {}) => {
  const total = sum(goods, (entry) => entry.total), dueAmount = total - paid;
  return { id: `l${i}`, code: `PH-S${String(i).padStart(2, "0")}WKN`, status: "CONFIRMED", createdAt: day(back), customer: { id: `c${i}`, name: PEOPLE[i % PEOPLE.length], phone: `99${String(200000 + i)}` }, items: goods.map((entry, k) => (k ? entry : { ...entry, name: `Тавиур S${String(i).padStart(2, "0")}WKN` })), paidAmount: paid, refundedAmount: 0, dueAmount, unallocatedPaid: 0, unallocatedRefunded: 0, attributedMoney: false, mixedOwnership: false, paymentState: dueAmount < 0 ? "OVERPAID" : dueAmount === 0 ? "PAID" : paid > 0 ? "PARTIAL" : "UNPAID", sourceTransfer: null, ...extra };
};
const sold = (id, name, unitPrice, qty = 1) => ({ id, name, qty, unitPrice, total: unitPrice * qty, cancelled: false, transferredAt: null });
const SALES = () => [
  sale(9, 1, [sold("s1", "Ус буцалгагч", 289000)], 289000), sale(10, 4, [sold("s2", "Модон ор", 250000)], 0, { status: "NEW", sourceTransfer: { id: "t1", sourceOrderId: "l3", paidKeptAmount: 90000 } }),
  sale(11, 11, [sold("s3", "Ус буцалгагч", 289000, 2)], 300000), sale(12, 19, [sold("s4", "Куртик", 35000)], 35000, { refundedAmount: 35000 }),
];
/** `n` борлуулалт. */
export const saleMany = (n) => Array.from({ length: n }, (_, i) => sale(i + 1, i / 9, [sold(`s${i}`, "Ус буцалгагч", 100000 + i)], i % 3 ? 100000 + i : 0));

const personOf = (order, orders) => {
  const own = orders.filter((entry) => entry.customer.id === order.customer.id), live = own.filter((entry) => entry.status !== "CANCELLED");
  return { person: { ...order.customer, emailVerified: false, address: { district: null, khoroo: null, addressText: null }, createdAt: day(order.back + 3) }, own, live };
};

/** `server.orders`, `server.sales`, `server.template` г.м-ийг тест өөрөө солино. `server.sentSms` — жинхэнэ гарсан мессеж: ижил түлхүүрээр давхардахгүй. */
export function leasingServer({ role = "LEASING", orders = FEW(), sales = SALES(), long = false, ...rest } = {}) {
  const name = (value) => (long ? LONG.name : value), product = (value) => (long ? LONG.product : value);
  return adminServer({ role, orders: [], ...rest, more: (server, { refuse, write }) => {
    Object.assign(server, {
      orders: orders.map((order) => ({ ...order, customer: { ...order.customer, name: order.customer.name && name(order.customer.name) }, batch: order.batch && { ...order.batch, name: long ? LONG.batch : order.batch.name } })),
      sales: sales.map((entry) => ({ ...entry, customer: { ...entry.customer, name: name(entry.customer.name) }, items: entry.items.map((goods) => ({ ...goods, name: product(goods.name) })) })), stock: { onHand: 6, reserved: 1, available: 5, roundCount: 1 },
      settings: { feeTiers: [{ minAmount: 0, ratePercent: 12 }], suggestedFeeTiers: [], payGaps: GAPS, choiceHint: "", termsTitle: "", termsBody: "", ...TEMPLATES, updatedAt: day(1) }, settingsFail: null,
      goodsName: product("Хээтэй цагаан шкаф"), sentSms: [], qpayRows: { count: 0, rows: [] }, transfers: [], payments: {}, unpaidItgel: { count: 4, amount: 1042000 }, exceptions: [], smsFailed: [{ id: "sms1", purpose: "leasing_schedule", status: "failed", relatedId: "l1", relatedType: "order", createdAt: day(1), error: "Дугаар идэвхгүй" }], slow: () => 0,
    });
    const LEASE = (order) => order.isLeasing, live = (order) => order.status !== "CANCELLED";
    // «Бэлэн борлуулалт» нь ирсэн, ирээгүй, бүгд дотор ч орно. Хуваарийн хоёр жагсаалтад л орохгүй.
    const GOODS = {
      all: () => true, resale: (order) => order.isResale, arrived: (order) => ARRIVED.includes(order.status), not_arrived: (order) => live(order) && !ARRIVED.includes(order.status),
      arrived_unpaid: (order) => ARRIVED.includes(order.status) && order.dueAmount > 0,
      pay_due_today: (order) => LEASE(order) && live(order) && order.dueAmount > 0 && !order.debtClosedAt && order.payPlan.dueToday, pay_overdue: (order) => LEASE(order) && live(order) && order.dueAmount > 0 && !order.debtClosedAt && order.payPlan.overdue,
    };
    const paged = (rows, query, size0) => { const page = Number(query.get("page") ?? 1), size = Number(query.get("pageSize") ?? size0); return [rows.slice((page - 1) * size, page * size), { total: rows.length, page, pageSize: size, pages: Math.ceil(rows.length / size) }]; };
    const deliver = (sendKey, order, message) => { if (!server.sentSms.some((row) => row.sendKey === sendKey && row.id === order.id)) server.sentSms.push({ sendKey, id: order.id, phone: order.customer.phone, text: message }); };
    const draftOf = (body) => {
      const found = server.orders.filter((order) => body.orderIds.includes(order.id) && LEASE(order) && live(order) && order.dueAmount > 0 && !order.debtClosedAt);
      const texts = found.map((order) => ({ order, message: body.overrides?.find((row) => row.orderId === order.id)?.text ?? remind(body.kind, order, body.template?.trim() || server.settings[FIELD[body.kind]]) }));
      const recipients = texts.filter((row) => row.message && row.order.customer.phone).map(({ order, message }) => ({ orderId: order.id, name: order.customer.name, title: order.title, phone: order.customer.phone, text: message, chars: [...message].length, segments: 1 }));
      return { sender: "144773", channel: "leasing", recipients, skipped: texts.filter((row) => !row.message).map(({ order }) => ({ orderId: order.id, name: order.customer.name, title: order.title, reason: "Мессеж хоосон" })), failed: [], previewToken: tokenOf(recipients.map((row) => ({ id: row.orderId, text: row.text }))) };
    };
    const stale = () => refuse(409, "Preview-ийн дараа хүлээн авагч эсвэл мессеж өөрчлөгдсөн. Дахин шалгана уу.");
    const single = (order, message) => { const body = message ?? remind("due_today", order, server.settings.smsDueToday) ?? remind("overdue", order, server.settings.smsOverdue) ?? `itgel ${order.title} үлдэгдэл ${cash(order.dueAmount)}.`; return { sender: "144773", channel: "leasing", text: body, phone: order.customer.phone, name: order.customer.name, amount: order.dueAmount, chars: [...body].length, segments: 1, previewToken: tokenOf([{ id: order.id, text: body }]) }; };
    const goodsOf = (order) => ({ ...item(`${order.id}-1`, server.goodsName, order.subtotal, { qty: order.qty, unitPrice: order.subtotal / order.qty, selections: { Хэмжээ: "3 хаалга" }, image: picture, cancelled: order.transferred === true, transferredAt: order.transferred ? day(0) : null }), arrivedQty: ARRIVED.includes(order.status) ? order.qty : 0, handedOverQty: order.status === "HANDED_OVER" ? order.qty : 0, handedOverAt: order.status === "HANDED_OVER" ? day(0) : null, itgel: order.isLeasing ? { statusLabel: "Төлөөгүй", amount: order.subtotal, paidAmount: 0, remainingAmount: order.subtotal, confirmedAt: ubDay(-order.back) } : null });
    const paymentsOf = (order) => [...(server.payments[order.id] ?? []), ...(order.paidAmount ? [{ id: `p-${order.id}`, kind: "PAYMENT", amount: order.paidAmount, signedAmount: order.paidAmount, method: "QPAY", payeeKind: "LEASING", reference: "INV-1", note: null, actor: "system:qpay", createdAt: order.createdAt }] : [])];

    const refunds = new Set();
    return ({ method, path, query: raw, body, key }) => {
      if (!path.startsWith("/leasing/")) return null;
      const query = new URLSearchParams(raw), reply = (data, meta) => ({ delay: server.slow(path, query), body: { data, ...(meta ? { meta } : {}) } });
      if (role !== "LEASING" && role !== "OWNER") return { status: 403, body: { error: { code: "FORBIDDEN", message: "Хандах эрхгүй." } } };

      if (path === "/leasing/orders/summary") { const n = (key) => server.orders.filter(GOODS[key]).length; return reply({ total: server.orders.length, notArrived: n("not_arrived"), arrivedUnpaid: n("arrived_unpaid"), arrivedPaid: n("arrived") - n("arrived_unpaid"), payDueToday: n("pay_due_today"), payOverdue: n("pay_overdue"), resaleCount: n("resale") }); }
      if (path === "/leasing/orders") { const q = text(query.get("q")); return reply(...paged(server.orders.filter(GOODS[query.get("goods") ?? "arrived_unpaid"]).filter((order) => !q || `${text(order.code)} ${text(order.customer.name)} ${text(order.customer.phone)}`.includes(q)), query, 20)); }
      if (path === "/leasing/orders/sms-reminders/preview") return write(() => ({ body: { data: draftOf(body) } }));
      if (path === "/leasing/orders/sms-reminders") return write(() => {
        const draft = draftOf(body);
        if (draft.previewToken !== body.previewToken) return stale();
        for (const row of draft.recipients) deliver(body.sendKey, server.orders.find((order) => order.id === row.orderId), row.text);
        return { body: { data: { sent: draft.recipients.length, skipped: draft.skipped.length, pending: draft.recipients.length, delivered: 0, unknown: 0, failed: [] } } };
      });

      if (path === "/leasing/settings") return method === "GET" ? { ...reply(server.settings), ...(server.settingsFail ?? {}) } : write(() => ({ body: { data: Object.assign(server.settings, body) } }));

      if (path === "/leasing/work/today" && !query.has("card")) {
        const due = server.orders.filter((order) => LEASE(order) && live(order) && order.payPlan.steps.some((step) => step.dueDay === ubDay())), steps = due.flatMap((order) => order.payPlan.steps.filter((step) => step.dueDay === ubDay()));
        const card = (key, label, count, amount, href, extra) => ({ key, label, count, amount, href, ...extra });
        return { delay: server.delay || server.slow(path, query), body: { data: { day: ubDay(), cards: [
          card("due_today", "Өнөөдөр төлөгдөх ёстой", due.length, sum(steps, (step) => step.amount), "/workspace/leasing?goods=pay_due_today", { paidAmount: sum(steps, (step) => step.paidAmount), remainingAmount: sum(steps, (step) => step.remaining) }),
          card("collected_today", "Өнөөдөр орсон төлбөр", 2, 142000, "/workspace/leasing"), card("unpaid_itgel", "Итгэлд төлөөгүй тооцоо", server.unpaidItgel.count, server.unpaidItgel.amount, "/workspace/shop/leasing-settlements?remaining=1"),
          card("money_exception", "Шалгах төлбөр", server.exceptions.length, null, "/workspace/shop/leasing-settlements?tab=exceptions"), card("sms_failed", "Амжилтгүй SMS", server.smsFailed.length, null, "/workspace/leasing/today?card=sms_failed"), card("sms_unknown", "Төлөв тодорхойгүй SMS", 0, null, "/workspace/leasing/today?card=sms_unknown"),
        ] } } };
      }
      if (path === "/leasing/work/today") {
        const rows = {
          due_today: () => server.orders.filter((order) => LEASE(order) && live(order)).flatMap((order) => { const steps = order.payPlan.steps.filter((step) => step.dueDay === ubDay()); return steps.length ? [{ id: order.id, title: order.customer.name, label: order.title, amount: sum(steps, (step) => step.amount), paidAmount: sum(steps, (step) => step.paidAmount), remainingAmount: sum(steps, (step) => step.remaining), href: `/workspace/leasing?order=${order.id}` }] : []; }),
          collected_today: () => server.orders.slice(0, 2).map((order) => ({ id: `p-${order.id}`, title: order.customer.name, label: order.title, amount: 71000, at: day(0), href: `/workspace/leasing?order=${order.id}` })),
          unpaid_itgel: () => server.orders.slice(0, 4).map((order) => ({ id: `s-${order.id}`, title: order.customer.name, amount: order.subtotal, label: server.goodsName === LONG.product ? server.goodsName : order.title, href: "/workspace/shop/leasing-settlements?remaining=1" })),
          money_exception: () => server.exceptions, sms_failed: () => server.smsFailed, sms_unknown: () => [],
        }[query.get("card")]();
        return { ...reply(...paged(rows, query, 30)), delay: server.delay || server.slow(path, query) };
      }

      if (path === "/leasing/customers") {
        const q = text(query.get("q")), seen = new Map(server.orders.map((order) => [order.customer.id, personOf(order, server.orders)]));
        return reply(...paged([...seen.values()].filter(({ person }) => !q || `${text(person.name)} ${text(person.phone)} ${text(person.email)}`.includes(q)).map(({ person, live: own }) => ({ ...person, orderCount: own.length, totalSpent: sum(own, (order) => order.subtotal), dueAmount: sum(own, (order) => order.dueAmount) })), query, 20));
      }
      const who = /^\/leasing\/customers\/(\w+)$/.exec(path);
      if (who) {
        const order = server.orders.find((entry) => entry.customer.id === who[1]);
        if (!order) return { status: 404, body: { error: { code: "NOT_FOUND", message: "Хэрэглэгч олдсонгүй." } } };
        const { person, own, live: active } = personOf(order, server.orders);
        return reply({ ...person, stats: { orderCount: active.length, totalSpent: sum(active, (entry) => entry.subtotal), handedOver: own.filter((entry) => entry.status === "HANDED_OVER").length, cancelled: own.length - active.length, lastOrderAt: own[0].createdAt }, orders: own.map((entry) => ({ id: entry.id, title: entry.title, status: entry.status, statusLabel: entry.statusLabel, subtotal: entry.subtotal, dueAmount: entry.dueAmount, fulfilment: null, isLeasing: entry.isLeasing, leasingFee: entry.leasingFee, leasingFeePaid: entry.leasingFeePaid, payPlan: entry.payPlan, items: [{ ...goodsOf(entry), image: null }], createdAt: entry.createdAt })) });
      }

      if (path === "/leasing/finance/ready/stock") return reply(server.stock);
      if (path === "/leasing/finance/ready/sales") {
        const from = query.get("from") ?? "", to = query.get("to") || "9999", at = (entry) => new Date(Date.parse(entry.createdAt) + 8 * HOUR).toISOString().slice(0, 10);
        const found = server.sales.filter((entry) => at(entry) >= from && at(entry) <= to && (!query.get("status") || entry.status === query.get("status")));
        const [rows, meta] = paged(found, query, 20), received = sum(found, (entry) => entry.paidAmount), refunded = sum(found, (entry) => entry.refundedAmount);
        return reply({ totals: { received, refunded, net: received - refunded, receivable: sum(found, (entry) => entry.dueAmount), unallocatedPaid: sum(found, (entry) => entry.unallocatedPaid), unallocatedRefunded: 0 }, rows }, meta);
      }
      if (path === "/leasing/finance/itgel/operators") return reply(role === "OWNER" ? [{ id: "op1", name: "Л. Админ", email: "l@example.test", isActive: true }] : []);

      const at = /^\/leasing\/orders\/(\w+)(\/.*)?$/.exec(path), order = at && server.orders.find((entry) => entry.id === at[1]), rest = at?.[2] ?? "";
      if (!order) return { status: 404, body: { error: { code: "NOT_FOUND", message: "Захиалга олдсонгүй." } } };
      const move = (status) => refresh(Object.assign(order, { status, statusLabel: LABEL[status] }));
      if (rest === "") return reply({ ...order, items: [goodsOf(order)], total: order.subtotal + order.leasingFee + order.cargoFee, netPaid: order.paidAmount - order.refundedAmount, paymentStateLabel: "Хэсэгчлэн төлсөн", note: order.note ?? null, qpayInvoiceId: "INV-1", qpayInvoiceAt: order.createdAt, delivery: null, timeline: [{ key: "placed", label: "Захиалга үүссэн", at: order.createdAt, status: "done" }] });
      if (rest === "/payments") return reply({ payments: paymentsOf(order), totals: { subtotal: order.subtotal, deliveryFee: 0, storageFee: 0, cargoFee: order.cargoFee, leasingFee: order.leasingFee, total: order.subtotal + order.leasingFee + order.cargoFee, paidAmount: order.paidAmount, refundedAmount: order.refundedAmount, netPaid: order.paidAmount - order.refundedAmount, writtenOffAmount: 0, dueAmount: order.dueAmount }, paymentState: order.paymentState, paymentStateLabel: "Хэсэгчлэн төлсөн", maxRefundable: order.mixedOwnership && role !== "OWNER" ? 0 : order.paidAmount - order.refundedAmount, manualPayment: { allowed: false, recipients: [], referenceRequired: true } });
      if (rest === "/payments/refunds") return write(() => { if (refunds.has(key)) return { status: 201, body: { data: {} } }; refunds.add(key); order.refundedAmount += body.amount; (server.payments[order.id] ??= []).push({ id: `r${server.payments[order.id].length}`, kind: "REFUND", amount: body.amount, signedAmount: -body.amount, method: body.method, payeeKind: "LEASING", reference: null, note: body.note ?? null, actor: "l", createdAt: day(0) }); refresh(order); return { status: 201, body: { data: {} } }; });
      if (rest === "/qpay") return reply({ enabled: true, ready: true, account: "leasing", invoiceId: "INV-1", invoiceAt: order.createdAt, dueAmount: order.dueAmount, paidAmount: order.paidAmount, orderCode: order.code });
      if (rest === "/qpay/payments") return reply({ count: server.qpayRows.rows.length, rows: server.qpayRows.rows });
      if (rest === "/sms") return method === "GET" ? { delay: server.delay, body: { data: single(order) } } : write(() => { const draft = single(order, body.text); if (draft.previewToken !== body.previewToken) return stale(); deliver(body.sendKey, order, draft.text); return { body: { data: { ok: true, amount: draft.amount, smsStatus: "queued" } } }; });
      if (rest === "/sms/preview") return write(() => ({ body: { data: single(order, body.text) } }));
      if (rest === "/status") return write(() => { move(body.status); return { body: { data: {} } }; });
      if (rest === "/status/revert") return write(() => { move("NEW"); return { body: { data: {} } }; });
      if (rest === "/ready-transfer" && method === "GET") return reply({ isLeasing: true, netPaid: order.paidAmount, dueAmount: order.dueAmount, writtenOffAmount: 0, debtClosedAt: null, items: [{ id: `${order.id}-1`, name: server.goodsName, qty: order.qty, availableQty: order.qty, eligible: order.qty > 0, reason: order.qty > 0 ? null : "Шилжүүлэх үлдэгдэл алга.", unitPrice: order.subtotal / Math.max(1, order.qty), selections: { Хэмжээ: "3 хаалга" }, cancelled: false, handedOver: false, transferred: false }], transfers: server.transfers });
      if (rest === "/ready-transfer/preview") return write(() => { const moved = sum(body.lines, (line) => line.qty); return { body: { data: { code: order.code, netPaid: order.paidAmount, paidKeptAmount: order.paidAmount, remainingActiveQty: order.qty - moved, remainingSubtotal: 0, dueAfterTransfer: 0, closeDebt: moved === order.qty, writeOffAmount: moved === order.qty ? order.dueAmount : 0, refund: false, notice: "Төлсөн мөнгө лизингт үлдэнэ.", reason: body.reason, lines: body.lines.map((line) => ({ ...line, name: server.goodsName, unitPrice: order.subtotal, selections: {}, lineTotal: line.qty * line.resaleUnitPrice })) } } }; });
      if (rest === "/ready-transfer") return write(() => { server.transfers.unshift({ id: `t${server.transfers.length + 1}`, reason: body.reason, paidKeptAmount: order.paidAmount, dueClosedAmount: 0, wroteOffDebt: false, remainingActiveQty: 0, createdAt: day(0) }); order.qty -= sum(body.lines, (line) => line.qty); return { status: 201, body: { data: { transferId: "t1", destRoundIds: ["r9"], order: {} } } }; });
      return write(() => ({ body: { data: {} } }));
    };
  } });
}
