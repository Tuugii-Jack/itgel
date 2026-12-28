/** Захиалга засах хуурамч сервер: нэг захиалга (o1), хоёр мөр. Дүн, үнэ, хувилбар нь жинхэнэ API-тай ижил дүрмээр (backend/src/modules/orders/edit.ts). */
import { adminServer, day, item, picture, row } from "./admin.mjs";

export const COLOR = { name: "Өнгө", values: ["Хар", "Цагаан", "Улаан"] };
export const SIZE = { name: "Хэмжээ", values: ["M", "L"] };
const round = (id, sellPrice, extra = {}) => ({ id, roundNo: 1, status: "ACTIVE", type: "ready", closeAt: null, sellPrice, costPrice: 1, stock: 9, available: 9, deletedAt: null, ownerKind: "SHOP", optionPrices: [], skuStocks: [], ...extra });
const product = (id, name, options, own, extra = {}) => ({ id, name, images: [picture], options, combos: [], sizes: [], colors: [], sizeChart: [], rounds: [own], currentRound: own, roundCount: 1, ...extra });

export function editServer({ role = "ADMIN", paid = 0, rules = {}, items } = {}) {
  const products = [
    product("shirt", "Хөвөн цамц", [COLOR, SIZE], round("r-shirt", 26_000), { combos: [{ selections: { Өнгө: "Улаан", Хэмжээ: "L" }, unavailable: true }] }),
    product("bag", "Арьсан цүнх", [], round("r-bag", 45_000)),
    product("shoe", "Өвлийн гутал", [COLOR], round("r-shoe", 80_000)),
  ];
  const state = { version: 1, edits: [], saved: new Map(), refuse: null, drop: 0, paid, rules, items: items ?? [
    item("i1", "Хөвөн цамц", 40_000, { productId: "shirt", roundId: "r-shirt", qty: 2, unitPrice: 20_000, selections: { Өнгө: "Хар", Хэмжээ: "M" } }),
    item("i2", "Арьсан цүнх", 45_000, { productId: "bag", roundId: "r-bag" }),
  ] };
  const view = ({ name, selections, qty, unitPrice }) => ({ name, selections, qty, unitPrice });
  const sum = (list) => list.reduce((total, line) => total + line.unitPrice * line.qty, 0);
  const money = (list) => ({ subtotal: sum(list), cargoFee: 0, storageFee: 0, total: sum(list), netPaid: state.paid, dueAmount: sum(list) - state.paid });
  const goods = (roundId) => products.find((entry) => entry.rounds[0].id === roundId);
  const plan = (lines) => {
    const next = state.items.map((line) => ({ ...line })), changes = [];
    for (const line of lines) {
      const at = next.findIndex((entry) => entry.id === line.itemId), old = next[at], target = line.productId && goods(line.productId), price = (id) => goods(id).rounds[0].sellPrice;
      const fresh = () => item(line.itemId ?? `n${state.version}-${changes.length}`, target.name, price(line.productId) * line.qty, { productId: target.id, roundId: line.productId, qty: line.qty, unitPrice: price(line.productId), selections: line.selections ?? {} });
      if (!old) { const made = fresh(); next.push(made); changes.push({ from: null, to: [view(made)] }); continue; }
      if (target) { next[at] = fresh(); changes.push({ from: view(old), to: [view(next[at])] }); continue; }
      const extra = line.qty - old.qty, now = extra > 0 ? price(old.roundId) : 0;
      if (extra > 0 && now !== old.unitPrice) { const more = { ...old, id: `${old.id}x`, qty: extra, unitPrice: now, total: now * extra }; next.push(more); changes.push({ from: view(old), to: [view(old), view(more)] }); continue; }
      next[at] = { ...old, qty: line.qty, total: old.unitPrice * line.qty }; changes.push({ from: view(old), to: [view(next[at])] });
    }
    return { next, changes, before: money(state.items), after: money(next) };
  };
  const more = (server, { refuse }) => ({ method, path, body, key }) => {
    const edited = () => refuse(409, "Захиалга энэ хооронд өөрчлөгдсөн байна. Шинэ байдлыг нь хараад дахин засна уу.", { code: "ORDER_CHANGED" });
    const detail = () => {
      const base = row(1, state.items.some((line) => line.arrivedQty) ? "ARRIVED" : "NEW", "unpaid"), { total, dueAmount } = money(state.items);
      return { ...base, items: state.items, subtotal: total, total, paidAmount: state.paid, netPaid: state.paid, dueAmount, batch: null, paymentState: dueAmount < 0 ? "OVERPAID" : dueAmount === 0 ? "PAID" : state.paid ? "PARTIAL" : "UNPAID", paymentStateLabel: "Төлбөр", payeeKind: "SHOP", writtenOffAmount: 0, debtClosedAt: null, isResale: false, payPlan: null, qpayInvoiceId: null, qpayInvoiceAt: null, note: null, delivery: null, timeline: [{ key: "placed", label: "Захиалга үүссэн", at: base.createdAt, status: "done" }],
        edit: role !== "ADMIN" ? null : { version: `v${state.version}`, blocked: null, addBlocked: null, ...state.rules, lines: Object.fromEntries(state.items.map((line) => [line.id, state.rules.lines?.[line.id] ?? null])), swaps: state.swaps ?? {} }, edits: state.edits };
    };
    if (path === "/admin/orders/o1" && method === "GET") return { delay: server.delay, body: { data: detail() } };
    if (path === "/admin/orders/o1/payments" && method === "GET") { const now = money(state.items); return { body: { data: { payments: [], paymentState: "UNPAID", paymentStateLabel: "Төлбөр", maxRefundable: state.paid, manualPayment: { allowed: false, recipients: [] }, totals: { ...now, deliveryFee: 0, leasingFee: 0, paidAmount: state.paid, refundedAmount: 0, writtenOffAmount: 0 } } } }; }
    if (path === "/admin/orders/o1/edit/preview") {
      if (state.refuse?.preview) return refuse(409, state.refuse.preview);
      if (body.version !== `v${state.version}`) return edited();
      const { changes, before, after } = plan(body.lines);
      return { delay: server.delay, body: { data: { changes, before, after } } };
    }
    if (path === "/admin/orders/o1/edit") {
      const done = () => ({ delay: server.delay, body: { data: detail() } });
      if (state.saved.has(key)) return done();
      if (state.refuse?.save) return refuse(409, state.refuse.save.message, { code: state.refuse.save.code });
      if (body.version !== `v${state.version}`) return edited();
      const { next, changes, before, after } = plan(body.lines);
      state.edits = [{ id: `e${state.version}`, at: day(0, 0), by: "Т. Админ", reason: body.reason ?? null, changes, totalFrom: before.total, totalTo: after.total, dueTo: after.dueAmount }, ...state.edits];
      Object.assign(state, { items: next, version: state.version + 1 });
      state.saved.set(key, body);
      if (state.drop) { state.drop -= 1; return { drop: true }; }
      return done();
    }
    if (path === "/admin/products" && method === "GET") return { body: { data: products, meta: { total: products.length, page: 1, pages: 1 } } };
    const one = /^\/admin\/products\/(\w+)$/.exec(path);
    if (one && method === "GET") { const found = products.find((entry) => entry.id === one[1]); return found ? { delay: server.delay, body: { data: found } } : { status: 404, body: { error: { code: "NOT_FOUND", message: "Бараа олдсонгүй." } } }; }
    return null;
  };
  return Object.assign(adminServer({ role, more }), { state, products });
}
