/** Хөтчийн тестийн дэлгүүр: ганц хэрэглэгч, хоёр бараа, админ. Бүх утга зохиомол. */
export const COAT = "c000000000000000000000001";
export const CUP = "c000000000000000000000002";
const stamp = () => `${Date.now() + 9_000_000}.test`;

const base = {
  roundNo: 1, description: "Тайлбар", categoryId: "cat", category: { id: "cat", name: "Гэр ахуй" }, optionPrices: [], skuStocks: [],
  leadMinDays: 0, leadMaxDays: 0, arriveFrom: "", arriveTo: "", images: [], options: [], sizes: [], colors: [], sizeChart: [],
  ownerKind: "SHOP", createdAt: "2026-12-01T00:00:00.000Z",
};
export const products = [
  { ...base, id: COAT, productId: "a", name: "Хувцасны өлгүүр", type: "order", status: "ACTIVE", price: 285000, priceMax: 285000, stock: 0, closeAt: "2099-01-01T00:00:00.000Z" },
  { ...base, id: CUP, productId: "b", name: "Аяга", type: "ready", status: "ACTIVE", price: 25000, priceMax: 25000, stock: 4, closeAt: null, arriveFrom: "2026-12-01T00:00:00.000Z", arriveTo: "2026-12-01T00:00:00.000Z" },
];
const list = (rows) => ({ data: rows, meta: { total: rows.length, page: 1, pageSize: 20, pages: 1 } });
export const store = {
  storeName: "Итгэл", phone: "70000000", address: "Туршилтын хаяг", workHours: "10:00–19:00", facebookUrl: "", deliveryDistricts: ["Хан-Уул"],
  deliveryFees: [], bank: null, leasingBank: null, qpay: { enabled: true, ready: true }, leasingQpay: { enabled: false, ready: false },
  unpaidCancelHours: 12, storageFreeDays: 7, storageFeePerDay: 1000, leasingContact: null,
  leasing: { feeTiers: [{ minAmount: 0, ratePercent: 10 }], payGaps: [5, 8, 8], choiceHint: "", termsTitle: "", termsBody: "" },
};
export const me = {
  id: "customer", email: null, phone: "99000000", name: "Болор", emailVerified: false, createdAt: "2026-12-01T00:00:00.000Z",
  address: { district: null, khoroo: null, addressText: null }, notifications: { payment: true, arrival: true, promo: false },
  bank: { name: "", accountNumber: "", accountName: "", defaultPayout: false }, workspace: null,
};
export const settings = {
  id: 1, storeName: "Итгэл", phone: "70000000", address: "Туршилтын хаяг", workHours: "10:00–19:00", facebookUrl: "", defaultLeadMinDays: 7,
  defaultLeadMaxDays: 14, smsOnArrival: false, autoCloseOnDeadline: true, deliveryFees: { "Хан-Уул": 0 }, deliveryDailyLimit: 20, bankName: "",
  bankAccountNumber: "", bankAccountName: "", paymentNote: "", unpaidCancelHours: 12, storageFreeDays: 7, storageFeePerDay: 1000,
  leasingFeeTiers: [], leasingChoiceHint: "", leasingTermsTitle: "", leasingTermsBody: "", leasingPayGaps: [5, 8, 8], leasingSmsDueToday: "",
  leasingSmsOverdue: "", leasingSmsArrivedUnpaid: "", leasingSettlementAdminId: null, updatedAt: "2026-12-01T00:00:00.000Z",
};

/** `at`: 0 төлөөгүй, 1 захиалсан, 2 замд, 3 ирсэн, 4 авсан. */
const stages = (at) => ["Захиалсан", "Замд", "Ирсэн", "Авсан"].map((label, i) => (
  { key: ["placed", "transit", "arrived", "handed"][i], label, reached: i < at, current: i === at - 1 }));
export const myOrder = (code, at = 1) => ({
  code, status: "CONFIRMED", statusLabel: "Захиалсан", subtotal: 285000, deliveryFee: 0, storageFee: 0, cargoFee: 0, paidAmount: 285000,
  refundedAmount: 0, dueAmount: 0, paymentState: "PAID", isLeasing: false, leasingFee: 0, itemCount: 1, items: [], timeline: [], payPlan: null,
  canChooseFulfilment: false, fulfilment: null, delivery: null, contact: null, createdAt: "2026-12-20T04:00:00.000Z", splitOrders: [], customer: { name: "Болор", phone: "9900****" },
  nextAction: { key: "wait", title: "Одоо юу хийх вэ?", detail: "Бэлтгэж байна.", cta: null, nextPayAmount: null, nextPayAt: null, etaFrom: null, etaTo: null, pickupQr: null, progress: stages(at) },
});
export const adminOrder = {
  id: "order1", code: "PH-ADM111", status: "NEW", statusLabel: "Төлөөгүй", states: [{ state: "UNPAID", qty: 1 }], customer: { id: "c", name: "Туршилт", phone: "99000000", email: null }, items: [],
  subtotal: 240000, deliveryFee: 0, storageFee: 0, cargoFee: 0, cargoPayMethod: null, paidAmount: 0, refundedAmount: 0, dueAmount: 240000, total: 240000,
  netPaid: 0, paymentState: "UNPAID", paymentStateLabel: "Төлөгдөөгүй", payeeKind: "SHOP", writtenOffAmount: 0, debtClosedAt: null, isResale: false,
  isLeasing: false, leasingFee: 0, leasingFeePaid: false, payPlan: null, paymentClaimedAt: null, qpayInvoiceId: "INV", qpayInvoiceAt: null, fulfilment: null,
  note: null, batch: null, delivery: null, timeline: [], payments: [], createdAt: "2026-12-20T04:00:00.000Z",
};

export const SHOPPER = { "itgel.customer.session": stamp() };
export const ADMIN = { storage: { "itgel.admin.session": stamp() }, cookies: { itgel_admin_session: "1" } };
export const cartOf = (...items) => ({
  "itgel.cart.v2": JSON.stringify(items.map((p) => ({
    productId: p.id, name: p.name, price: p.price, image: null, type: p.type, selections: {}, size: null, color: null, qty: 1, arriveFrom: p.arriveFrom, arriveTo: p.arriveTo, stock: p.stock, ownerKind: "SHOP",
  }))),
});

const isUnpaid = (order) => order.status === "NEW" && order.paidAmount < order.subtotal;
/** `GET /me/cart`-ийн нэг захиалга (backend/src/modules/orders/cart.ts). Лизингийн шимтгэл 10%. */
export const cartOrder = (order) => ({
  code: order.code, createdAt: order.createdAt, items: order.items.map((item) => ({ ...item, stock: products.find((p) => p.id === item.roundId)?.type === "ready" ? 4 + item.qty : null })), subtotal: order.subtotal, paidAmount: order.paidAmount, dueAmount: order.dueAmount, isLeasing: Boolean(order.isLeasing), leasingFee: order.isLeasing ? order.subtotal / 10 : 0,
  payAmount: order.isLeasing ? order.subtotal / 10 : order.dueAmount, payeeKind: order.payeeKind ?? "SHOP", canSwitch: order.paidAmount === 0 && order.payeeKind !== "OWNED", blocked: order.blocked ?? null, removable: order.paidAmount === 0,
  /** `typed` — админ шивсэн захиалга: бүхэлд нь л хасна. */
  editable: order.paidAmount === 0 && !order.typed,
});

const partsOf = (order, item) => {
  if (item.cancelled || order.status === "CANCELLED") return [{ state: "CANCELLED", qty: item.qty }];
  const taken = item.handedOverQty ?? (item.itemStatus === "handed_over" ? item.qty : 0), here = item.pickableQty ?? 0;
  return [{ state: "TAKEN", qty: taken }, { state: "ARRIVED", qty: here }, { state: item.onTheWay ? "ON_THE_WAY" : "ORDERED", qty: item.qty - taken - here }].filter((part) => part.qty > 0);
};
const WORDS = { ORDERED: "Захиалсан", ON_THE_WAY: "Замд", ARRIVED: "Ирсэн", TAKEN: "Авсан", CANCELLED: "Цуцлагдсан" }, STEP = { ORDERED: 1, ON_THE_WAY: 2, ARRIVED: 3, TAKEN: 4, CANCELLED: 0 };
export const wordsOf = (parts) => (parts.length === 1 ? WORDS[parts[0].state] : parts.map((part) => `${part.qty} нь ${WORDS[part.state].toLowerCase()}`).join(", "));
/** Авах аргаа сонгоод QPay-ээр төлөхөөр болсон ч төлөөгүй: дээд картын нэг QR-т. */
const paysNow = (order) => order.status === "ARRIVED" && order.cargoPayMethod === "QPAY" && !order.isLeasing && order.dueAmount > 0 && order.items.some((item) => item.fulfilment && (item.pickableQty ?? 0) > 0);
const balancesOf = (order) => {
  const goods = order.isLeasing ? 0 : Math.max(0, order.subtotal - order.paidAmount), base = { orderCode: order.code, name: order.items.length > 1 ? `${order.items[0].name} ба ${order.items.length - 1} бараа` : order.items[0]?.name, late: false, dueDay: null };
  const chosen = order.items.some((item) => item.fulfilment && (item.pickableQty ?? 0) > 0), cargo = chosen && !order.isLeasing ? order.dueAmount - goods : 0;
  if (paysNow(order)) return [];
  return [...(goods > 0 ? [{ ...base, kind: "GOODS", amount: goods }] : []), ...(order.isLeasing && order.leasingPrincipalDue > 0 ? [{ ...base, kind: "LEASING", amount: order.leasingPrincipalDue }] : []), ...(cargo > 0 ? [{ ...base, kind: "CARGO", amount: cargo, atStore: order.cargoPayMethod === "CASH" }] : [])];
};
/** `GET /me/goods` (backend/src/modules/orders/goods.ts): төлөөгүй захиалга орохгүй. */
export function goodsReply(orders, query = "", more = {}) {
  const search = new URLSearchParams(query), state = search.get("state") ?? "all", page = Number(search.get("page") ?? 1), pageSize = Number(search.get("pageSize") ?? 20);
  const rows = orders.filter((order) => !isUnpaid(order)).flatMap((order) => order.items.map((item) => {
    const states = partsOf(order, item), last = states.at(-1).state, courier = order.withCourier?.[item.id] ?? 0, ship = item.fulfilment === "DELIVERY" ? (item.pickableQty ?? 0) : 0;
    return {
      id: item.id, orderCode: order.code, name: item.name, image: item.image ?? null, selections: item.selections ?? {}, size: null, color: null, qty: item.qty, states, state: last, step: STEP[last], stateLabel: wordsOf(states),
      at: item.at ?? order.createdAt, eta: last === "ON_THE_WAY" && order.nextAction?.etaFrom ? { from: order.nextAction.etaFrom, to: order.nextAction.etaTo } : null, delivery: ship > 0 ? { qty: ship, out: courier } : null,
      method: item.fulfilment ?? null, canRechoose: Boolean(item.fulfilment) && (item.pickableQty ?? 0) > 0 && courier === 0,
      refundPayoutOn: item.refundPayoutOn ?? null, refundPaid: Boolean(item.refundPaid), orderedAt: order.createdAt,
    };
  }));
  const has = { all: () => true, ordered: (row) => row.states.some((part) => part.state === "ORDERED" || part.state === "ON_THE_WAY"), arrived: (row) => row.states.some((part) => part.state === "ARRIVED"), taken: (row) => row.states.some((part) => part.state === "TAKEN") };
  const counts = Object.fromEntries(Object.entries(has).map(([key, test]) => [key, rows.filter(test).length])), shown = rows.filter(has[state]);
  const open = orders.filter((order) => order.canChooseFulfilment && !(order.isLeasing && order.leasingPrincipalDue > 0)), choosable = open.flatMap((order) => order.items.filter((item) => (item.pickableQty ?? 0) > 0 && !item.fulfilment));
  const owed = orders.filter(paysNow), toPay = owed.length > 0 ? { amount: owed.reduce((sum, order) => sum + order.dueAmount, 0), codes: owed.map((order) => order.code) } : null;
  return { toPay, data: shown.slice((page - 1) * pageSize, page * pageSize), meta: { total: shown.length, page, pageSize, pages: Math.max(1, Math.ceil(shown.length / pageSize)), counts }, arrived: { images: choosable.slice(0, 3).map((item) => item.image ?? null), count: choosable.length, cargo: choosable.reduce((sum, item) => sum + (item.cargoFee ?? 0), 0) }, balances: orders.filter((order) => !isUnpaid(order) && order.status !== "CANCELLED").flatMap((order) => balancesOf(order)), ...more };
}

const feesOf = (order) => {
  const sum = (key) => order.items.filter((item) => !item.cancelled).reduce((total, item) => total + (item[key] ?? 0), 0), goods = Math.max(0, order.subtotal - order.paidAmount), credit = Math.max(0, order.paidAmount - order.subtotal);
  return { goods: order.isLeasing ? 0 : goods, cargo: sum("cargoFee"), of: (storage) => Math.max(0, (order.isLeasing ? 0 : goods) + sum("cargoFee") + storage - (order.isLeasing ? (order.shopPaid ?? 0) : credit)) };
};
/** `GET /me/goods/arrived` (backend/src/modules/orders/collect.ts). `item.storage` — өөрөө авбал агуулахын хураамж. */
export function arrivedReply(orders, address) {
  const rows = orders.filter((order) => order.status === "ARRIVED" && !(order.isLeasing && order.leasingPrincipalDue > 0)).flatMap((order) => {
    const lines = order.items.filter((item) => !item.cancelled && (item.pickableQty ?? 0) > 0 && (!item.fulfilment || !order.withCourier?.[item.id])), fees = feesOf(order);
    return lines.length === 0 ? [] : [{
      code: order.code, createdAt: order.createdAt, account: order.payeeKind === "LEASING" && !order.isLeasing ? "LEASING" : "SHOP", goodsDue: fees.goods, payAtStore: order.cargoPayMethod === "CASH",
      due: { PICKUP: fees.of(lines.reduce((sum, item) => sum + (item.storage ?? 0), 0)), DELIVERY: fees.of(0) },
      place: order.delivery ? { district: order.delivery.district, khoroo: order.delivery.khoroo, addressText: order.delivery.addressText } : null,
      preparing: order.items.filter((item) => !item.cancelled && item.fulfilment === "DELIVERY" && (item.pickableQty ?? 0) > (order.withCourier?.[item.id] ?? 0)).map((item) => ({ id: item.id, name: item.name })),
      lines: lines.map((item) => ({ id: item.id, name: item.name, image: item.image ?? null, selections: item.selections ?? {}, size: null, color: null, qty: item.qty, arrivedQty: item.arrivedQty, pickableQty: item.pickableQty, cargo: item.cargoFee ?? 0, storage: item.storage ?? 0, method: item.fulfilment ?? null })),
    }];
  });
  const place = rows.find((row) => row.place && row.preparing.length > 0)?.place ?? (address?.district ? address : null);
  return { orders: rows, place, freeDaysLeft: 7 };
}

/**
 * Авах аргаа сонгох, нэг QR (backend/src/modules/orders/{chooseFulfilment,combinedQr}.ts): бүгд эсвэл аль нь ч үгүй; шинэ QR хуучныг хаана.
 * `server.orders` — захиалгууд, `server.qrs` — гарсан QR-ууд, `server.payQr(id)` — банкнаас төлсөн.
 */
export function collectApi(server) {
  server.qrs = [];
  const conflict = (message, details) => ({ status: 409, body: { error: { code: "CONFLICT", message, details } } });
  server.payQr = (qr) => {
    qr.paid = true;
    for (const order of server.orders.filter((row) => qr.codes.includes(row.code))) Object.assign(order, { shopPaid: (order.shopPaid ?? 0) + (order.shopDue ?? order.dueAmount), paidAmount: order.paidAmount + order.dueAmount, dueAmount: 0, shopDue: 0, paymentState: "PAID", ...(order.status === "NEW" && { status: "CONFIRMED", statusLabel: "Захиалсан" }) });
  };
  return ({ method, path, body }) => {
    if (method === "POST" && path === "/me/goods/fulfilment") {
      if (server.fail) return { delay: server.delay, ...server.fail };
      const own = server.orders.filter((row) => row.items.some((it) => body.itemIds.includes(it.id))), pay = body.type === "DELIVERY" || body.payMethod === "QPAY" ? "QPAY" : body.payMethod === "STORE" ? "CASH" : null;
      const same = own.every((row) => row.items.every((it) => !body.itemIds.includes(it.id) || it.fulfilment === body.type) && (!pay || row.dueAmount <= 0 || row.cargoPayMethod === pay));
      const taken = own.find((row) => row.items.some((it) => body.itemIds.includes(it.id) && it.fulfilment && !body.changing?.includes(it.id)));
      if (taken && !same) return conflict(`«${taken.items[0].name}»: "${taken.items[0].name}" аль хэдийн авах аргатай эсвэл ирээгүй байна. Хуудсаа шинэчлээд дахин сонгоно уу.`, { code: "ORDER_CHANGED", orderCode: taken.code });
      for (const row of own) {
        row.items = row.items.map((it) => (body.itemIds.includes(it.id) ? { ...it, fulfilment: body.type } : it));
        const ship = row.items.some((it) => it.fulfilment === "DELIVERY");
        row.cargoFee = feesOf(row).cargo;
        row.storageFee = row.items.filter((it) => it.fulfilment !== "DELIVERY").reduce((sum, it) => sum + (it.storage ?? 0), 0);
        row.dueAmount = row.shopDue = feesOf(row).of(row.storageFee);
        Object.assign(row, { unpaidCargoFee: Math.min(row.cargoFee, row.dueAmount), paymentState: row.dueAmount > 0 ? "PARTIAL" : "PAID", fulfilment: ship ? "DELIVERY" : "PICKUP", cargoPayMethod: row.dueAmount > 0 && pay ? pay : (row.cargoPayMethod ?? null), canRechoose: true, canChooseFulfilment: row.items.some((it) => it.pickableQty > 0 && !it.fulfilment) });
        if (body.type === "DELIVERY") row.delivery = { district: body.district, khoroo: body.khoroo, addressText: body.address, status: "PENDING", scheduledDay: row.createdAt, courierName: null };
        if (!ship) row.delivery = null;
      }
      if (server.lose) { server.lose -= 1; return { drop: true }; }
      return { delay: server.delay, body: { data: { orders: own.map((row) => ({ code: row.code, fulfilment: row.fulfilment, canChooseFulfilment: row.canChooseFulfilment, toPay: row.dueAmount, account: "SHOP" })) } } };
    }
    if (method === "POST" && path === "/me/qpay/invoice") {
      const own = server.orders.filter((row) => body.codes.includes(row.code)), dueOf = (row) => row.shopDue ?? row.dueAmount;
      if (own.some((row) => dueOf(row) <= 0)) return conflict("Төлөгдсөн байна. Хуудсаа шинэчилнэ үү.", { code: "ORDER_CHANGED" });
      for (const qr of server.qrs) qr.open = false;
      const qr = { id: `ALL${server.qrs.length + 1}`, codes: body.codes, amount: own.reduce((sum, row) => sum + dueOf(row), 0), open: true, paid: false };
      server.qrs.push(qr);
      return { body: { data: { invoiceId: qr.id, qrText: "qr", qrImage: null, shortUrl: null, urls: [{ name: "Хаан", description: "Хаан банк", logo: null, link: "app://khan" }], amount: qr.amount, createdAt: null, shares: own.map((row) => ({ code: row.code, name: row.items[0]?.name ?? "Бараа", amount: dueOf(row) })) } } };
    }
    const qr = method === "POST" && /^\/me\/qpay\/(.+)\/verify$/.exec(path);
    if (qr) {
      const found = server.qrs.find((row) => row.id === qr[1]);
      return { body: { data: { paid: found.paid, paidAmount: found.paid ? found.amount : 0, open: found.open && !found.paid } } };
    }
    return null;
  };
}

/**
 * `POST /orders`-ийн жинхэнэ дүрэм (backend/src/routes/public/orders.ts): нэг түлхүүр — нэг захиалга, өөр агуулгатай
 * давтвал 409. `net` хариуг яаж хүргэхийг шийднэ: "ok" | "lost" (захиалга үүссэн, хариу тасарсан) | "offline" (огт хүрээгүй).
 */
export function orderServer() {
  /** `lines` — захиалгаас буцаж серверийн сагсанд үлдсэн бараа (backend/src/modules/orders/cartLines.ts). */
  const server = { orders: [], lines: [], net: "ok", delay: 0 };
  const saveLine = (item, qty) => {
    const same = server.lines.find((line) => line.productId === item.roundId && JSON.stringify(line.selections) === JSON.stringify(item.selections)), product = products.find((p) => p.id === item.roundId);
    if (same) same.qty += qty;
    else server.lines.push({ id: `L${item.id}-${server.lines.length}`, qty, productId: item.roundId, name: item.name, image: null, type: product?.type ?? "order", selections: item.selections, size: null, color: null, ownerKind: "SHOP", arriveFrom: "", arriveTo: "", price: item.total / item.qty, priceWas: null, stock: product?.type === "ready" ? 4 : 0, available: true, noCombo: false });
  };
  /** Захиалга цуцлагдахтай хамт бараа нь сагсанд буцна. `itemId`-ийн тоо `qty` болно, 0 бол хассан. */
  const giveBack = (order, itemId, qty) => { for (const item of order.items) { const next = item.id === itemId ? qty : item.qty; if (next > 0) saveLine(item, next); } };
  /** Хугацаа нь дуусаж өөрөө цуцлагдсан. */
  server.expire = (code) => { const order = server.orders.find((row) => row.code === code); server.cancel(code); giveBack(order); };
  const byKey = new Map();
  const send = (reply) => ({ delay: server.delay, ...(server.net === "ok" ? reply : { drop: true }) });
  server.routes = {
    "POST /orders": (body, { key }) => {
      if (server.net === "offline") return { drop: true };
      const text = JSON.stringify(body);
      const saved = byKey.get(key);
      if (saved && saved.text !== text) return send({ status: 409, body: { error: { code: "CONFLICT", message: "Энэ Idempotency-Key өөр захиалгад ашиглагдсан.", details: { code: "IDEMPOTENCY_KEY_REUSED", orderCode: saved.order.code, splitCodes: [] } } } });
      if (saved) return send({ status: 201, body: { data: saved.order } });
      const taken = (body.cartLines ?? []).map((ref) => server.lines.find((line) => line.id === ref.id && line.qty === ref.qty));
      if (taken.some((line) => !line)) return send({ status: 409, body: { error: { code: "CONFLICT", message: "Сагс тань өөр төхөөрөмж дээр өөрчлөгдсөн байна. Бараа, тоогоо шалгаад дахин дарна уу.", details: { code: "CART_CHANGED" } } } });
      server.lines = server.lines.filter((line) => !taken.includes(line));
      const order = {
        ...myOrder(`PH-NEW${server.orders.length + 1}`, 0), status: "NEW", statusLabel: "Төлөөгүй", paymentState: "UNPAID", paidAmount: 0,
        isLeasing: Boolean(body.leasing), payeeKind: body.leasing ? "LEASING" : "SHOP", items: body.items.map((item, i) => ({ id: `i${i}`, productId: item.productId, roundId: item.productId, qty: item.qty, selections: item.selections ?? {}, name: products.find((product) => product.id === item.productId)?.name ?? "Бараа", total: item.expectedPrice * item.qty, cancelled: false, itemStatus: "waiting" })),
      };
      order.subtotal = order.dueAmount = order.items.reduce((sum, item) => sum + item.total, 0);
      server.orders.push(order);
      if (key) byKey.set(key, { text, order, taken });
      return send({ status: 201, body: { data: order } });
    },
    "GET /me/orders": () => ({ body: { data: server.orders, meta: { totalSpent: 0, activeCount: server.orders.length } } }),
    // Сагс нээх нь `net`-ээс хамаарахгүй: туршилт захиалах хүсэлтийн хариуг л таслана.
    "GET /me/cart": (_, { key }) => ({ body: { data: { orders: server.orders.filter((row) => isUnpaid(row) && row.code !== server.removed).map(cartOrder).toReversed(), lines: server.lines, placed: byKey.has(key) ? [{ ...byKey.get(key).order, items: byKey.get(key).order.items.map((item) => ({ ...item, qty: item.qty - (byKey.get(key).taken.find((line) => line.productId === item.roundId)?.qty ?? 0) })).filter((item) => item.qty > 0) }] : [] } } }),
  };
  const change = (code, patch) => Object.assign(server.orders.find((row) => row.code === code), patch);
  /** Хугацаа нь дуусч устсан захиалга: 404 (backend/src/cron). */
  server.remove = (code) => { server.removed = code; };
  server.cancel = (code) => change(code, { status: "CANCELLED", statusLabel: "Цуцлагдсан" });
  /** Сагснаас хассан захиалгууд. `server.refuse` — төлбөр нь орчихсон г.м. татгалзал. */
  server.taken = [];
  server.pay = (code) => {
    const { subtotal } = server.orders.find((row) => row.code === code);
    change(code, { paymentState: "PAID", paidAmount: subtotal, dueAmount: 0, statusLabel: "Захиалсан" });
  };
  /** Хуваагдсан захиалгууд нэг QR-аар: `/me/qpay/invoice`. */
  const collect = collectApi(server);
  /** Хожуу үүссэн захиалгын зам: `/orders/PH-NEW1`, `/orders/PH-NEW1/pay-method`. */
  server.dynamic = ({ method, path, body }) => {
    const shared = collect({ method, path, body });
    if (shared) return shared;
    const line = /^\/me\/cart\/lines\/(.+)$/.exec(path);
    if (line) {
      const found = server.lines.find((row) => row.id === line[1]);
      if (method === "DELETE") server.lines = server.lines.filter((row) => row !== found); else if (found) found.qty = body.qty;
      return { delay: server.delay, body: { data: { changed: Boolean(found) } } };
    }
    if (method === "PATCH" && path.startsWith("/me/cart/")) {
      if (server.refuse) { server.refuse.effect?.(); return { status: 409, body: { error: { code: "CONFLICT", message: server.refuse.message, details: { code: "ALREADY_ORDERED" } } } }; }
      const order = server.orders.find((row) => row.code === path.split("/").at(-1)), open = order.status !== "CANCELLED";
      if (open) { server.cancel(order.code); giveBack(order, body.itemId, body.qty); }
      return server.loseChange ? { drop: true } : { delay: server.delay, body: { data: { changed: open, note: null } } };
    }
    if (method === "DELETE" && path.startsWith("/me/cart/")) {
      const code = path.split("/").at(-1);
      if (server.refuse) { server.refuse.effect?.(); return { status: 409, body: { error: { code: "CONFLICT", message: server.refuse.message, details: { code: "ALREADY_ORDERED" } } } }; }
      server.taken.push(code);
      server.cancel(code);
      return { body: { data: { removed: true } } };
    }
    const order = server.orders.find((row) => path.startsWith(`/orders/${row.code}`));
    if (!order) return null;
    if (order.code === server.removed) return { status: 404, body: { error: { code: "NOT_FOUND", message: "Захиалга олдсонгүй." } } };
    if (method === "PATCH") { order.isLeasing = body.leasing; order.payeeKind = body.leasing ? "LEASING" : "SHOP"; }
    if (path.endsWith("/qpay/invoice")) return { body: { data: { invoiceId: "INV", qrText: "qr", qrImage: null, shortUrl: null, urls: [], amount: order.dueAmount, createdAt: null } } };
    return { body: { data: order } };
  };
  return server;
}

/** `routes["POST /orders"] = (body, request) => ({ status, body, delay, drop })` — үлдсэн нь энгийн, амжилттай хариу. */
export function shopApi(routes = {}) {
  const defaults = {
    "GET /me": () => ({ body: { data: me } }),
    "GET /me/orders": () => ({ body: { data: [myOrder("PH-AAA111", 2), myOrder("PH-BBB222", 1)], meta: { totals: {} } } }),
    "GET /me/cart": () => ({ body: { data: { orders: [], placed: [] } } }),
    "GET /me/goods": (_, request) => ({ body: goodsReply((routes["GET /me/orders"] ?? defaults["GET /me/orders"])(undefined, request).body.data, request.query) }),
    "GET /store": () => ({ body: { data: store } }),
    "GET /home": () => ({ body: { data: { store, categories: [{ id: "cat", name: "Гэр ахуй", sortOrder: 0, productCount: 2 }], ads: [], order: list([products[0]]), ready: list([products[1]]) } } }),
    "GET /categories": () => ({ body: { data: [{ id: "cat", name: "Гэр ахуй", sortOrder: 0, productCount: 2 }] } }),
    "GET /products": () => ({ body: list(products) }),
    "GET /admin/auth/me": () => ({ body: { data: { id: "admin", name: "Туршилт Админ", email: "admin@example.test", role: "ADMIN", hasLoginPhone: true, loginPhones: ["99000001"], destinations: ["shop"] } } }),
    "GET /admin/settings": () => ({ body: { data: settings } }),
    "GET /admin/orders/order1": () => ({ body: { data: adminOrder } }),
    "GET /admin/orders/order1/payments": () => ({ body: { data: { payments: [], paymentState: "UNPAID", paymentStateLabel: "Төлөгдөөгүй", maxRefundable: 0, totals: { subtotal: 240000, deliveryFee: 0, storageFee: 0, cargoFee: 0, leasingFee: 0, total: 240000, paidAmount: 0, refundedAmount: 0, netPaid: 0, writtenOffAmount: 0, dueAmount: 240000 } } } }),
    "GET /admin/orders/order1/qpay": () => ({ body: { data: { enabled: true, ready: true, account: "shop", invoiceId: "INV", invoiceAt: null, dueAmount: 240000, paidAmount: 0, orderCode: adminOrder.code } } }),
    "GET /admin/orders/order1/qpay/payments": () => ({ body: { data: { rows: [{ paymentId: "PAY-1", status: "PAID", amount: 240000, wallet: "Khan", date: "2026-12-20" }] } } }),
  };
  const answer = (request) => {
    const { method, path, body } = request;
    const dynamic = routes.dynamic?.(request);
    if (dynamic) return dynamic;
    if (path === "/me/goods/arrived") {
      const ask = (at) => answer({ method: "GET", path: at, query: "" }).body.data, code = new URLSearchParams(request.query).get("code");
      return { body: { data: arrivedReply([ask(code ? `/orders/${code}` : "/me/orders")].flat(), ask("/me")?.address) } };
    }
    const product = method === "GET" && products.find((p) => path === `/products/${p.id}`);
    if (product) return { body: { data: product } };
    return (routes[`${method} ${path}`] ?? defaults[`${method} ${path}`] ?? (() => ({ body: { data: [] } })))(body, request);
  };
  /** `/me`-ийн улаан тоо жагсаалтынхтай нэг эхтэй: жинхэнэ сервер шиг. */
  return (request) => {
    const reply = answer(request), data = request.method === "GET" && request.path === "/me" ? reply?.body?.data : null;
    if (!data || data.arrivedCount !== undefined) return reply;
    return { ...reply, body: { ...reply.body, data: { ...data, arrivedCount: answer({ method: "GET", path: "/me/goods", query: "" })?.body?.meta?.counts?.arrived ?? 0 } } };
  };
}

/**
 * Нэвтрэх сервер (backend/src/routes/public/auth.ts) ба verify.mn-ийн орлуулагч. `receive()` — хэрэглэгч мессежээ илгээв.
 * `mode`: "code" | "verify". Жинхэнэ үйлчилгээ рүү хүсэлт гарахгүй.
 */
export function authServer({ mode = "verify", fallback = false, name = "Болор", life = 300_000 } = {}) {
  const server = { mode, starts: [], finishes: 0, codes: 0, polls: [], status: "PENDING", down: false, signedIn: false, name, staff: false, wrong: false, me: null, noCodes: false, resendAfterSec: 60 };
  const fail = (status, code, message) => ({ status, body: { error: { code, message } } });
  const customer = () => ({ ...me, name: server.name });
  const begin = (prefix) => ({ phone }) => {
    if (server.down) return fail(503, "VERIFY_UNAVAILABLE", "Түр боломжгүй байна. Дараа дахин оролдоно уу.");
    server.starts.push(phone);
    server.status = "PENDING";
    const n = server.starts.length;
    const text = `${prefix} 04829${n}`;
    return { delay: 200, body: { data: { id: `att${n}`, sessionId: `session-${n}`, phone, shortcode: "144773", text, smsUri: `sms:144773?body=${encodeURIComponent(text)}`, expiresAt: new Date(Date.now() + life).toISOString(), operatorFee: 150 } } };
  };
  const finish = () => {
    server.finishes += 1;
    if (server.status !== "VERIFIED") return { body: { data: { status: server.status } } };
    server.signedIn = true;
    return { delay: 200, body: { data: { status: "VERIFIED", customer: customer(), workspace: null } } };
  };
  const code = (delay = 200) => ({ phone }) => {
    if (server.noCodes) return { delay, ...fail(503, "SMS_UNAVAILABLE", "Код илгээж чадсангүй. Түр хүлээгээд дахин оролдоно уу.") };
    server.codes += 1;
    return { delay, body: { data: { phone, expiresInSec: 300, resendAfterSec: server.resendAfterSec, smsStatus: "queued" } } };
  };
  const user = { id: "staff", name: "Туршилт Ажилтан", email: "staff@example.test", role: "STAFF", hasLoginPhone: true, loginPhones: ["99000001"], destinations: ["shop"] };
  server.receive = () => { server.status = "VERIFIED"; };
  server.external = (url) => {
    if (url.origin !== "https://api.verify.mn") return null;
    if (server.blocked) return { drop: true };
    server.polls.push(Date.now());
    return { body: { sessionId: url.pathname.split("/").at(-1), sessionStatus: server.status } };
  };
  server.routes = {
    "GET /auth/methods": () => ({ body: { data: { customer: server.mode, codeFallback: fallback, operatorFee: 150 } } }),
    // `server.me` — /me-ийн саатал: { drop: true }, { status: 503, … }.
    "GET /me": () => server.me ?? (server.signedIn ? { body: { data: customer() } } : fail(401, "UNAUTHORIZED", "Нэвтэрнэ үү.")),
    "PATCH /me": (body) => { server.name = body.name; return { body: { data: customer() } }; },
    "POST /auth/phone/start": begin("itgelshop"), "POST /auth/phone/finish": finish,
    "POST /me/phone/start": begin("itgelshop dugaar"), "POST /me/phone/finish": finish,
    "POST /auth/otp": code(), "POST /me/phone/change": code(), "POST /me/phone/resend": code(),
    "POST /auth/verify": ({ code }) => {
      if (code !== "123456") return fail(401, "UNAUTHORIZED", "Код буруу байна.");
      server.signedIn = true;
      return { body: { data: { customer: customer(), workspace: null } } };
    },
    "POST /auth/staff/otp": code(),
    "POST /auth/staff/verify": ({ code }) => {
      if (code !== "123456") return fail(401, "UNAUTHORIZED", "Код буруу эсвэл хугацаа нь дууссан байна.");
      server.staff = true;
      return { body: { data: { workspace: { user } } } };
    },
    "GET /admin/auth/me": () => (server.staff ? { body: { data: user } } : fail(401, "UNAUTHORIZED", "Нэвтэрнэ үү.")),
  };
  return server;
}
