/** «Бараа солих» хуурамч сервер. Дүрэм нь backend/src/modules/orders/swap.ts, modules/batches/wrongColour.ts-тэй ижил. */
import { day, item } from "./admin.mjs";
import { COLOR, editServer } from "./orderEdit.mjs";
import { cargoServer, good, variant } from "./cargo.mjs";

export const WAITERS = [{ name: "О. Сувд", orderedAt: "2026-12-10T04:00:00.000Z", qty: 1 }, { name: "Б. Болор", orderedAt: "2026-12-12T04:00:00.000Z", qty: 2 }];
const round = (id, type, sellPrice, extra = {}) => ({ id, roundNo: type === "ready" ? 2 : 1, status: type === "ready" ? "ACTIVE" : "CLOSED", type, closeAt: type === "ready" ? null : "2026-12-01T04:00:00.000Z", sellPrice, costPrice: 1, stock: 9, available: 9, deletedAt: null, ownerKind: "SHOP", optionPrices: [], skuStocks: [], ...extra });
const chair = (dear) => ({ id: "chair", name: "Модон сандал", images: [], options: [COLOR], combos: [], sizes: [], colors: [], sizeChart: [], roundCount: 2, rounds: [
  round("r-pre", "preorder", 20_000, { optionPrices: dear ? [{ selections: { Өнгө: "Цагаан" }, sellPrice: 26_000, costPrice: 1 }] : [] }),
  round("r-shelf", "ready", 20_000, { optionPrices: dear ? [{ selections: { Өнгө: "Цагаан" }, sellPrice: 26_000, costPrice: 1 }] : [], skuStocks: COLOR.values.map((value) => ({ skuKey: value, selections: { Өнгө: value }, stock: 4, available: 4 })) }),
] });

/** Нэг захиалга (o1), 3 ширхэг хар сандал, 2 нь ирсэн. `dear` — цагаан нь үнэтэй. */
export function swapServer({ role = "ADMIN", dear = false, readyBlocked = null, waiting = [], swaps = {}, arrived = 2 } = {}) {
  const goods = chair(dear);
  const own = (id, color, qty, came, unitPrice) => item(id, goods.name, unitPrice * qty, { productId: "chair", roundId: "r-pre", qty, unitPrice, arrivedQty: came, selections: { Өнгө: color } });
  const server = editServer({ role, paid: 60_000, items: [own("i1", "Хар", 3, arrived, 20_000), item("i2", "Арьсан цүнх", 45_000, { productId: "bag", roundId: "r-bag" })] });
  server.products.push(goods);
  Object.assign(server.state, { swaps: { i1: null, i2: null, ...swaps }, paid: 105_000, waiting, readyBlocked });
  const { state } = server, sum = (list) => list.reduce((total, line) => total + line.unitPrice * line.qty, 0);
  const money = (list) => ({ subtotal: sum(list), cargoFee: 0, storageFee: 0, total: sum(list), netPaid: state.paid, dueAmount: sum(list) - state.paid });
  const view = ({ name, selections, unitPrice }, qty) => ({ name, selections, qty, unitPrice });
  const plan = (swap, refuse) => {
    const old = state.items.find((line) => line.id === swap.itemId), color = swap.selections.Өнгө, current = dear && color === "Цагаан" ? 26_000 : 20_000;
    if (current !== old.unitPrice && !swap.price) return { refused: refuse(409, "Үнэ нь өөр байна. Аль үнээр солихоо сонгоно уу.", { code: "PRICE_CHOICE" }) };
    const unitPrice = swap.price === "ORIGINAL" ? old.unitPrice : current, moved = Math.max(0, swap.qty - (old.qty - old.arrivedQty)), here = swap.arrival === "HERE";
    const fresh = own(swap.qty === old.qty ? old.id : `n${state.version}`, color, swap.qty, here ? swap.qty : 0, unitPrice);
    const rest = swap.qty === old.qty ? [] : [own(old.id, old.selections.Өнгө, old.qty - swap.qty, old.arrivedQty - moved, old.unitPrice)];
    const next = state.items.flatMap((line) => (line.id === old.id ? [...rest, fresh] : [line]));
    return { next, changes: [{ from: view(old, swap.qty), to: [view(fresh, swap.qty)] }], before: money(state.items), after: money(next), swap: { reason: swap.reason, arrival: swap.arrival, price: current === old.unitPrice ? null : swap.price, old: swap.old ?? null, oldArrived: moved, waiting: here ? state.waiting : [] } };
  };
  server.hook = ({ method, path, body, key, refuse }) => {
    const stale = () => refuse(409, "Захиалга энэ хооронд өөрчлөгдсөн байна. Шинэ байдлыг нь хараад дахин засна уу.", { code: "ORDER_CHANGED" });
    if (method === "GET" && path === "/admin/orders/o1/swap/i1") { const line = state.items.find((one) => one.id === "i1"); return { delay: server.delay, body: { data: { version: `v${state.version}`, blocked: null, qty: line.qty, arrivedQty: line.arrivedQty, readyBlocked: state.readyBlocked, rounds: [{ id: "r-shelf", roundNo: 2, own: false, ready: true, shipped: false }, { id: "r-pre", roundNo: 1, own: true, ready: false, shipped: true }] } } }; }
    if (path === "/admin/orders/o1/swap/preview") {
      if (body.version !== `v${state.version}`) return stale();
      const { refused, changes, before, after, swap } = plan(body.swap, refuse);
      return refused ?? { delay: server.delay, body: { data: { changes, before, after, swap } } };
    }
    if (path === "/admin/orders/o1/swap") {
      if (!state.saved.has(key)) {
        if (body.version !== `v${state.version}` || body.expected.waiting !== (body.swap.arrival === "HERE" ? state.waiting.length : 0)) return stale();
        const { refused, next, changes, before, after, swap } = plan(body.swap, refuse);
        if (refused) return refused;
        state.edits = [{ id: `s${state.version}`, at: day(0, 0), by: "Т. Админ", reason: body.note ?? null, changes, totalFrom: before.total, totalTo: after.total, dueTo: after.dueAmount, swap: { ...swap, waiting: undefined } }, ...state.edits];
        Object.assign(state, { items: next, version: state.version + 1, swaps: Object.fromEntries(next.map((line) => [line.id, null])) });
        state.saved.set(key, body);
        if (state.drop) { state.drop -= 1; return { drop: true }; }
      }
      return { delay: server.delay, body: { data: {} } };
    }
    return null;
  };
  return server;
}

/** «Ачаа», «2 Замд»: «Хувцасны өлгүүр», «160 см, хар» 4 дутуу, гурван захиалга хүлээж байна. */
export function wrongServer({ role = "ADMIN", dear = false, waiting = [] } = {}) {
  const goods = [good("g1", "Хувцасны өлгүүр тавиур", -8, [variant("160 см, хар", 12, 5000, 8), variant("200 см, хар", 6, 5000, 3), variant("120 см, цагаан", 5, 5000, 5)].map((v) => ({ ...v, selections: { Сонголт: v.label } })), { shipped: -3, batchId: "b2", productId: "g1" })];
  const server = cargoServer({ role, goods }), key = { name: "Сонголт", values: ["160 см, хар", "200 см, хар", "120 см, цагаан"] };
  const rack = { id: "g1", name: "Хувцасны өлгүүр тавиур", images: [], options: [key], combos: [], sizes: [], colors: [], sizeChart: [], roundCount: 1, rounds: [round("g1", "preorder", 285_000, { optionPrices: dear ? [{ selections: { Сонголт: "120 см, цагаан" }, sellPrice: 300_000, costPrice: 1 }] : [] })] };
  const wrong = Object.assign(server, { queue: [["A", "О. Сувд", 1, null], ["B", "Б. Болор", 2, null], ["C", "Д. Номин", 1, null], ["D", "Г. Тэмүүлэн", 1, "Жолоочид өгсөн барааг солихгүй."]].map(([id, name, qty, blocked]) => ({ itemId: `it${id}`, orderId: `or${id}`, name, orderedAt: "2026-12-10T04:00:00.000Z", qty, unitPrice: 285_000, blocked, version: "v1" })), refuseSwap: {}, swapped: new Map() });
  const money = (total, dueAmount) => ({ subtotal: total, cargoFee: 0, storageFee: 0, total, netPaid: total - dueAmount, dueAmount });
  server.hook = ({ path, body, key: once }) => {
    if (path === "/admin/products/g1") return { body: { data: rack } };
    const at = /^\/admin\/batches\/b2\/wrong-colour(\/\w+)?$/.exec(path);
    if (!at) return null;
    if (at[1] === "/candidates") return { delay: server.delay, body: { data: wrong.queue.filter((row) => row.qty > 0) } };
    const failed = (pick) => ({ itemId: pick.itemId, name: wrong.queue.find((row) => row.itemId === pick.itemId).name, message: wrong.refuseSwap[pick.itemId] });
    if (at[1] === "/preview") {
      const outcome = (pick) => { const now = dear && pick.price === "NEW" ? 300_000 : 285_000; return { changes: [], before: money(285_000 * pick.qty, 0), after: money(now * pick.qty, (now - 285_000) * pick.qty), swap: { reason: "WRONG", arrival: "HERE", price: pick.price ?? null, old: null, oldArrived: 0, waiting } }; };
      return { delay: server.delay, body: { data: { rows: body.picks.map((pick) => ({ itemId: pick.itemId, orderId: pick.orderId, outcome: outcome(pick) })), failed: [] } } };
    }
    if (!wrong.swapped.has(once)) {
      const bad = body.picks.filter((pick) => wrong.refuseSwap[pick.itemId]), good = body.picks.filter((pick) => !wrong.refuseSwap[pick.itemId]);
      for (const pick of good) wrong.queue.find((row) => row.itemId === pick.itemId).qty -= pick.qty;
      wrong.swapped.set(once, { done: good.map((pick) => pick.itemId), failed: bad.map(failed) });
      if (server.lose) { server.lose -= 1; return { drop: true }; }
    }
    return { delay: server.delay, body: { data: wrong.swapped.get(once) } };
  };
  return wrong;
}
