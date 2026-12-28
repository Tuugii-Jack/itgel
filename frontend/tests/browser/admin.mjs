/** Үндсэн админы хуурамч сервер. Эрх, шүүлт, хуудаслалт нь жинхэнэ API-тай ижил хэлбэртэй (backend/src/routes/admin). */
import { ADMIN, shopApi } from "./shop.mjs";

export const NAMES = ["Б. Болор", "Э. Анужин", "Д. Номин", "С. Ганзориг", "Ч. Мишээл", "Н. Билгүүн", "О. Сувд", "Б. Саруул", "Х. Энэрэл"];
const LABEL = { NEW: "Төлөөгүй", CONFIRMED: "Захиалсан", IN_BATCH: "Захиалсан", IN_TRANSIT: "Замд", ARRIVED: "Ирсэн", HANDED_OVER: "Олгосон", CANCELLED: "Цуцлагдсан" };
const STATE = { NEW: "UNPAID", CONFIRMED: "ORDERED", IN_BATCH: "ORDERED", IN_TRANSIT: "ON_THE_WAY", ARRIVED: "ARRIVED", HANDED_OVER: "TAKEN", CANCELLED: "CANCELLED" };
const batch = { id: "b1", name: "12-р сарын 3-р ачаа", stage: "IN_TRANSIT", stageLabel: "Зам дээр" };
export const day = (back, hour = 4) => new Date(Date.now() - back * 86_400_000 - hour * 60_000).toISOString();

/** Төлбөрийн гурван байдал: төлөөгүй, шилжүүлсэн гэсэн, бүрэн төлсөн. */
export const row = (i, status, pay = "paid", extra = {}) => {
  const subtotal = [550000, 285000, 148500, 266000, 320000, 598000, 265000][i % 7];
  const paidAmount = pay === "paid" ? subtotal : 0;
  return {
    id: `o${i}`, code: `PH-${String(i).padStart(3, "0")}ABC`, status, statusLabel: LABEL[status], states: [{ state: STATE[status], qty: 1 }], customer: { id: `c${i}`, name: NAMES[i % NAMES.length], phone: `99${String(100000 + i)}`, email: null }, itemCount: 1 + (i % 3),
    subtotal, deliveryFee: 0, storageFee: 0, cargoFee: 0, paidAmount, refundedAmount: 0, dueAmount: subtotal - paidAmount, paymentState: pay === "paid" ? "PAID" : "UNPAID", isLeasing: false, leasingFee: 0,
    paymentClaimedAt: pay === "claimed" ? day(0) : null, profit: 0, fulfilment: null, batch: ["IN_BATCH", "IN_TRANSIT", "ARRIVED"].includes(status) ? batch : null, createdAt: day(i / 3), deletedAt: null, daysLeft: null, ...extra,
  };
};
const FEW = [
  row(0, "NEW", "claimed"), row(1, "NEW", "unpaid"), row(2, "CONFIRMED"), row(3, "IN_BATCH"), row(4, "IN_TRANSIT", "unpaid", { isLeasing: true, leasingFeePaid: true, leasingFee: 32000, paidAmount: 112000, dueAmount: 240000, leasingPrincipalDue: 240000, paymentState: "PARTIAL" }),
  row(5, "ARRIVED", "paid", { cargoFee: 18000, dueAmount: 18000, paymentState: "PARTIAL", fulfilment: "PICKUP" }), row(6, "ARRIVED", "paid", { fulfilment: "DELIVERY" }), row(7, "CANCELLED"), row(8, "HANDED_OVER"),
];
/** `n` захиалга: төлөв бүр тэнцүү тархсан. */
export const many = (n) => Array.from({ length: n }, (_, i) => row(i, Object.keys(LABEL)[i % 7], ["paid", "claimed", "unpaid"][i % 3]));

export const picture = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><rect width="9" height="9" fill="#d6cdc0"/><rect x="2" y="2" width="5" height="5" fill="#8c6f55"/></svg>')}`;
export const item = (id, name, total, extra = {}) => ({ id, productId: id, roundId: id, name, image: picture, qty: 1, unitPrice: total, total, size: null, color: null, selections: {}, cancelled: false, cancelledAt: null, cancelReason: null, arrivedAt: null, handedOverAt: null, itemStatus: "waiting", costPriceSnapshot: 0, profit: 0, ...extra });

/** Хэт урт нэрс: утсанд картыг, хуудсыг өргөсгөж болохгүй. Хоосон зайгүй үг ч орно. */
export const LONG = { batch: "Гуанжоу Байюнь агуулахын 12-р сарын 3-р ачаа (том оврын тавилга, гэр ахуйн цахилгаан бараа)", name: "Пүрэвсүрэнгийн Энхболдбаатархүүгийн Мөнх-Эрдэнэсайханбилэгтүвшинжаргалан", product: "Хоёр хаалгатай, гурван шүүгээтэй, толин нүүртэй хувцасны өлгүүр тавиур ӨРГӨТГӨДӨГЗАГВАРЫНХИЙГАРХУВИЛБАР-2026" };
export const longRow = (i, status, pay) => { const base = row(i, status, pay); return { ...base, customer: { ...base.customer, name: LONG.name }, batch: base.batch && { ...base.batch, name: LONG.batch } }; };

/** `more(server, { full, refuse, write })` — бусад хуудасны зам: `stock.mjs`. */
export function adminServer({ role = "ADMIN", orders = FEW, more } = {}) {
  const server = { role, orders: orders.map((order) => ({ ...order })), qpayRows: { count: 0, rows: [] }, productName: "Хувцасны өлгүүр тавиур", delay: 0, fail: null, ledgers: {}, payKeys: new Set(), alerts: [
    { id: "a1", label: "Цуцлагдсан захиалгад орсон төлбөр", amount: 265000, note: "Захиалга цуцлагдсаны дараа мөнгө орсон.", reference: null, createdAt: day(0), settlement: false, actions: ["RESTORE", "REFUND", "CLOSE"], order: { id: "o7", code: "PH-007ABC", statusLabel: "Цуцлагдсан", deleted: false, customerName: "Б. Саруул" } },
    { id: "a2", label: "Төлбөр орсон, үлдэгдэл хүрэлцээгүй", amount: 39900, note: "Итали хос ширээ: үлдэгдэл хүрэлцэхгүй. Төлбөр бүртгэгдсэн.", reference: null, createdAt: day(1), settlement: false, actions: ["CLOSE"], order: { id: "o1", code: "PH-001ABC", statusLabel: "Шинэ", deleted: false, customerName: "Э. Анужин" } },
  ] };
  const full = role === "ADMIN" || role === "OWNER";
  const refuse = (status, message, details) => ({ status, body: { error: { code: "CONFLICT", message, details } } });
  /** `server.lose` — бичигдсэн ч хариу нь замдаа тасарна. */
  const write = (reply) => {
    if (server.fail) return { delay: server.delay, ...server.fail };
    const done = reply();
    if (!server.lose) return { delay: server.delay, ...done };
    server.lose -= 1;
    return { drop: true };
  };
  const refunds = new Set();
  const user = { id: role, name: "Т. Админ", email: "admin@example.test", role, hasLoginPhone: true, loginPhones: ["99000001"], destinations: ["shop"] };
  /** Дүрэм нь backend/src/modules/orders/completion.ts-тэй ижил: бүгд очсон, бүрэн төлсөн бол дууссан. */
  const completion = (order) => {
    if (order.status === "CANCELLED") return null;
    const handed = order.status === "HANDED_OVER", done = handed && order.dueAmount <= 0;
    return { done, handed, completedAt: done ? order.handedOverAt ?? order.createdAt : null, by: handed ? order.by ?? "PICKUP" : null, courierName: order.courier ?? null };
  };
  const inStage = (order, stage) => !stage || (order.status === "CANCELLED" ? "cancelled" : completion(order).done ? "done" : "active") === stage;
  const list = (query) => {
    const q = new URLSearchParams(query);
    const text = (q.get("q") ?? "").toLowerCase();
    const found = server.orders.map((order) => ({ ...order, completion: completion(order) })).filter((order) => inStage(order, q.get("stage")) && Boolean(order.deletedAt) === (q.get("deleted") === "true") && (!q.get("status") || order.status === q.get("status")) && (!q.get("batch") || order.batch?.id === q.get("batch"))
      && (q.get("claimed") !== "true" || (order.paymentClaimedAt && order.dueAmount > 0)) && (!text || `${order.code} ${order.customer.name} ${order.customer.phone}`.toLowerCase().includes(text)));
    const page = Number(q.get("page") ?? 1), size = Number(q.get("pageSize") ?? 30);
    return { delay: server.delay, body: { data: found.slice((page - 1) * size, page * size), meta: { total: found.length, page, pageSize: size, pages: Math.ceil(found.length / size) } } };
  };
  const detail = (order) => ({
    ...order, completion: order.status === "CANCELLED" ? null : { ...completion(order), missing: order.missing ?? (order.dueAmount > 0 ? [{ kind: "SHOP_DUE", amount: order.dueAmount }] : []) }, items: [item(`${order.id}-1`, server.productName, order.subtotal - 100000, { selections: { Хэмжээ: "160 см", Өнгө: "хар, модон" } }), item(`${order.id}-2`, "Итали хос ширээ", 100000)],
    total: order.subtotal, netPaid: order.paidAmount, paymentStateLabel: order.dueAmount > 0 ? "Төлөгдөөгүй" : "Бүрэн төлсөн", payeeKind: "SHOP", writtenOffAmount: 0, debtClosedAt: null, isResale: false, payPlan: order.payPlan ?? null, qpayInvoiceId: "INV-1", qpayInvoiceAt: order.createdAt, note: "Орой 6 цагаас хойш залгана уу.", delivery: null,
    timeline: [{ key: "placed", label: "Захиалга үүссэн", at: order.createdAt, status: "done" }],
  });
  const count = (status) => server.orders.filter((order) => order.status === status && !order.deletedAt).length;
  const card = (key, label, n, amount = null, href = "/workspace/shop") => ({ key, label, count: n, amount, href });
  const extra = more?.(server, { full, refuse, write });
  const dynamic = ({ method, path, query, body, key }) => {
    if (path === "/admin/auth/me") return { body: { data: user } };
    if (!full && /^\/admin\/(payment-alerts|reports|settings|products|leasing-settlements)/.test(path)) return { status: 403, body: { error: { code: "FORBIDDEN", message: "Хандах эрхгүй." } } };
    if (server.offline && method === "GET") return { drop: true };
    const own = server.hook?.({ method, path, query, body, key, refuse, write }) ?? extra?.({ method, path, query, body, key });
    if (own) return own;
    if (path === "/admin/work/today" && !query.includes("card=")) return { delay: server.delay, body: { data: { day: new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10), cards: [
      card("collected_today", "Өнөөдөр орсон төлбөр", 9, 1284000), card("arrived_unhanded", "Ирсэн, олгоогүй", 14, 19, "/workspace/shop/handover"),
      ...(full ? [card("money_exception", "Шалгах төлбөр", server.alerts.length, null, "/workspace/shop/payment-alerts"), card("short_cargo", "Дутуу ачаа", 1, null, "/workspace/shop/batches?progress=mismatch"), card("unlinked_batch", "Холбоос дутуу багц", 0), card("unpaid_itgel", "Итгэлд төлөөгүй тооцоо", 0, 0)] : []),
      card("sms_failed", "Амжилтгүй SMS", 3), card("sms_unknown", "Төлөв тодорхойгүй SMS", 0),
    ] } } };
    if (path === "/admin/work/today") return { delay: server.delay, body: { data: server.orders.slice(0, 5).map((order) => ({ id: order.id, code: order.code, amount: 2, label: order.customer.name, href: `/workspace/shop/handover?code=${order.code}`, at: order.createdAt })), meta: { total: 14, page: 1, pageSize: 30, pages: 1 } } };
    if (path === "/admin/payment-alerts") return { delay: server.delay, body: { data: server.alerts, meta: { total: server.alerts.length, page: 1, pageSize: 30, pages: 1 } } };
    const alert = /^\/admin\/payment-alerts\/(\w+)\/resolve$/.exec(path);
    if (alert) return write(() => { server.alerts = server.alerts.filter((entry) => entry.id !== alert[1]); return { body: { data: { id: alert[1], orderId: null } } }; });
    if (path === "/admin/reports/summary") return { body: { data: { newOrders: count("NEW"), inTransit: count("IN_TRANSIT"), arrived: count("ARRIVED"), pendingDeliveries: 6, activeProducts: 3, paymentClaims: server.orders.filter((order) => order.paymentClaimedAt && order.dueAmount > 0).length } } };
    if (path === "/admin/batches") return { body: { data: [batch], meta: { total: 1, page: 1, pages: 1 } } };
    if (path === "/admin/orders" && method === "GET") return list(query);
    if (path === "/admin/orders" && method === "POST") return write(() => {
      if (!server.orders.some((order) => order.id === "o900")) server.orders.push({ ...row(900, "NEW", "unpaid"), id: "o900" });
      return { status: 201, body: { data: detail(server.orders.find((order) => order.id === "o900")) } };
    });
    if (path === "/admin/orders/bulk-status") return write(() => {
      const failed = [];
      for (const id of body.ids) {
        const order = server.orders.find((entry) => entry.id === id);
        if (body.status === "CONFIRMED" && order.dueAmount > 0) failed.push({ id, code: order.code, message: `Төлбөр дутуу: ${order.dueAmount}₮ ороогүй байна.` });
        else Object.assign(order, { status: body.status, statusLabel: LABEL[body.status], states: [{ state: STATE[body.status], qty: 1 }] });
      }
      return { body: { data: { requested: body.ids.length, succeeded: body.ids.length - failed.length, failed, status: body.status } } };
    });
    const at = /^\/admin\/orders\/(\w+)(\/.*)?$/.exec(path);
    const order = at && server.orders.find((entry) => entry.id === at[1]);
    if (!order) return null;
    const rest = at[2] ?? "";
    const totals = { subtotal: order.subtotal, deliveryFee: 0, storageFee: 0, cargoFee: order.cargoFee, leasingFee: 0, total: order.subtotal + order.cargoFee, paidAmount: order.paidAmount, refundedAmount: order.refundedAmount, netPaid: order.paidAmount - order.refundedAmount, writtenOffAmount: 0, dueAmount: order.dueAmount };
    if (rest === "" && method === "GET") return { delay: server.delay, body: { data: detail(order) } };
    const first = order.paidAmount ? [{ id: `p-${order.id}`, kind: "PAYMENT", amount: order.paidAmount, signedAmount: order.paidAmount, method: "QPAY", payeeKind: "SHOP", reference: "INV-1", note: null, actor: "system:qpay", createdAt: order.createdAt }] : [];
    const rows = (server.ledgers[order.id] ??= first);
    if (rest === "/payments" && method === "GET") {
      const fixed = new Set(rows.map((payment) => payment.correctsId).filter(Boolean));
      const payments = rows.map((payment) => ({ ...payment, corrected: fixed.has(payment.id), correctable: role === "ADMIN" && payment.kind === "PAYMENT" && payment.method !== "QPAY" && !fixed.has(payment.id) }));
      return { delay: server.delay, body: { data: { payments, totals, paymentState: order.paymentState, paymentStateLabel: order.dueAmount > 0 ? "Төлөгдөөгүй" : "Бүрэн төлсөн", maxRefundable: full ? order.paidAmount - order.refundedAmount : 0, manualPayment: { allowed: role === "ADMIN" && order.dueAmount > 0 && order.status !== "CANCELLED", recipients: server.recipients?.(order) ?? [{ payeeKind: "SHOP", label: "Итгэл — бараа, карго, агуулах", dueAmount: order.dueAmount }], referenceRequired: true } } } };
    }
    /** Сервертэй ижил: түлхүүр давтагдвал нэг мөр, үлдэгдэл зөрвөл 409. */
    if (rest === "/payments") return write(() => {
      if (!server.payKeys.has(key)) {
        if (body.due !== (server.recipients?.(order) ?? [{ payeeKind: "SHOP", dueAmount: order.dueAmount }]).find((row) => row.payeeKind === body.payeeKind).dueAmount) return refuse(409, "Төлөх үлдэгдэл өөрчлөгдсөн байна. Төлбөр бүртгээгүй. Шинэ дүнг хараад дахин бүртгэнэ үү.", { code: "DUE_CHANGED", due: order.dueAmount });
        server.payKeys.add(key);
        rows.push({ id: `m${rows.length}`, kind: "PAYMENT", amount: body.amount, signedAmount: body.amount, method: body.method, payeeKind: body.payeeKind, reference: body.reference ?? null, note: null, actor: `admin:${role}`, by: user.name, createdAt: new Date().toISOString() });
        Object.assign(order, { paidAmount: order.paidAmount + body.amount, dueAmount: order.dueAmount - body.amount });
      }
      return { status: 201, body: { data: {} } };
    });
    const wrong = rows.find((payment) => rest === `/payments/${payment.id}/correction`);
    const effect = wrong && { amount: wrong.amount, method: wrong.method, paidAmount: order.paidAmount, dueAmount: order.dueAmount, dueAfter: order.dueAmount + wrong.amount, handedQty: 0, courierQty: 0, settled: false, ...server.effect };
    if (wrong && method === "GET") return { delay: server.delay, body: { data: effect } };
    if (wrong) return write(() => {
      if (server.payKeys.has(key)) return { status: 201, body: { data: {} } };
      if (["dueAfter", "handedQty", "courierQty", "settled"].some((name) => body.seen[name] !== effect[name])) return refuse(409, "Захиалга энэ хооронд өөрчлөгдсөн байна. Залруулаагүй. Дахин шалгана уу.", { code: "CORRECTION_CHANGED" });
      server.payKeys.add(key);
      rows.push({ ...wrong, id: `m${rows.length}`, kind: "REFUND", signedAmount: -wrong.amount, reference: null, note: body.reason, correctsId: wrong.id, createdAt: new Date().toISOString() });
      Object.assign(order, { paidAmount: order.paidAmount - wrong.amount, dueAmount: order.dueAmount + wrong.amount });
      return { status: 201, body: { data: {} } };
    });
    if (rest === "/payments/refunds") return write(() => { if (refunds.has(key)) return { status: 201, body: { data: {} } }; refunds.add(key); order.refundedAmount += body.amount; order.dueAmount += body.amount; return { status: 201, body: { data: {} } }; });
    if (rest === "/qpay") return { body: { data: { enabled: true, ready: true, account: "shop", invoiceId: "INV-1", invoiceAt: order.createdAt, dueAmount: order.dueAmount, paidAmount: order.paidAmount, orderCode: order.code } } };
    if (rest === "/qpay/payments") return { ...server.qpayRows, body: { data: { count: server.qpayRows.rows.length, rows: server.qpayRows.rows } } };
    if (rest === "/qpay/check") return write(() => ({ body: { data: { paid: false, paidAmount: 0, recorded: false } } }));
    if (rest === "/status") return write(() => {
      if (body.status === "CONFIRMED" && order.dueAmount > 0 && !body.force) return refuse(409, "Төлбөр бүрэн ороогүй байна.", { missing: order.dueAmount });
      Object.assign(order, { status: body.status, statusLabel: LABEL[body.status], states: [{ state: STATE[body.status], qty: 1 }] });
      return { body: { data: {} } };
    });
    return write(() => ({ body: { data: {} } }));
  };
  const products = ["Хувцасны өлгүүр тавиур", "Итали хос ширээ", "Үүдний өлгүүртэй гутлын шүүгээ"].map((name, i) => ({ id: `p${i}`, name, images: [picture], options: i === 0 ? [{ name: "Өнгө", values: ["Хар", "Цагаан"] }] : [], rounds: [{ id: `r${i}`, roundNo: 1, status: "ACTIVE", type: i === 1 ? "ready" : "order", stock: i === 1 ? 6 : null, skuStocks: [], optionPrices: [], sellPrice: [285000, 265000, 148500][i], closeAt: i === 1 ? null : day(-7), deletedAt: null, ownerKind: "SHOP" }] }));
  const customer = { id: "c1", name: "Б. Болор", phone: "99112233", email: null, orderCount: 4, totalSpent: 0, lastOrderAt: null, createdAt: day(30) };
  server.api = shopApi({ dynamic, "GET /admin/products": () => ({ body: { data: products, meta: { total: 3, page: 1, pages: 1 } } }), "GET /admin/customers": () => ({ body: { data: [customer], meta: { total: 1 } } }), "GET /admin/customers/c1": () => ({ body: { data: customer } }) });
  return server;
}

export { ADMIN };
