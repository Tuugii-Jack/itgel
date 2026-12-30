/** Олголт, хүргэлт, буцаалт, бараагаар: `admin.mjs`-ийн хуурамч серверт нэмэгдэх замууд. Дүрэм нь backend/src/routes/admin-тай ижил. */
import { createHash } from "node:crypto";
import { adminServer, item, LONG, NAMES, picture, row } from "./admin.mjs";

const HOUR = 3_600_000;
/** Улаанбаатарын өдөр: «2026-12-23». `ahead` хоногоор. */
export const ubDay = (ahead = 0) => new Date(Date.now() + 8 * HOUR + ahead * 24 * HOUR).toISOString().slice(0, 10);
const noon = (day) => new Date(`${day}T12:00:00+08:00`).toISOString();
const monthOf = (query) => `${query.get("year")}-${query.get("month").padStart(2, "0")}`;
const sum = (rows, of) => rows.reduce((total, entry) => total + of(entry), 0);

/* --- Олголт --- */
const KETTLE = "Ус буцалгагч";
/** Нэг захиалгын бараа: нэг нь 1 ш, нэг нь 3 ш ирсэн, гурав дахь нь зам дээр. */
const goodsOf = (order) => [
  item(`${order.id}-a`, KETTLE, 89000, { selections: { Өнгө: "Цэнхэр" }, qty: 1, arrivedQty: 1, handedOverQty: 0 }),
  item(`${order.id}-b`, KETTLE, 267000, { selections: { Өнгө: "Цагаан" }, qty: 3, unitPrice: 89000, arrivedQty: 3, handedOverQty: 0 }),
  item(`${order.id}-c`, "Модон ор", 266000, { qty: 1, arrivedQty: 0, handedOverQty: 0 }),
];
const goodsView = (goods) => ({
  ...goods, pickableQty: goods.arrivedQty - goods.handedOverQty, waitingQty: goods.qty - goods.arrivedQty,
  itemStatus: goods.handedOverQty >= goods.qty ? "handed_over" : goods.arrivedQty > goods.handedOverQty ? "arrived" : "waiting",
});
/** `n` ирсэн захиалга. 0 — төлсөн, 1 — карго дутуу, 2 — төлсөн, 3 — лизинг дутуу. */
export const arrived = (n) => Array.from({ length: n }, (_, i) => row(i, "ARRIVED", "paid", [
  { fulfilment: "PICKUP" }, { cargoFee: 18000, dueAmount: 18000, shopDueAmount: 18000, paymentState: "PARTIAL", fulfilment: "PICKUP" }, {},
  { isLeasing: true, leasingFeePaid: true, leasingFee: 30000, leasingPrincipalDue: 60000, leasingDueAmount: 60000, shopDueAmount: 0, dueAmount: 60000, paymentState: "PARTIAL" },
][i % 4]));

/* --- Хүргэлт --- */
const PLACES = [["Баянзүрх", "26-р хороо", "Хүннү хотхон, 312-р байр, 5 давхар, 41 тоот"], ["Баянзүрх", "14-р хороо", "Нарны зам, 22-р байр, 8 тоот"], ["Сүхбаатар", "8-р хороо", "5-р байр, 2 орц, 17 тоот"], ["Хан-Уул", "11-р хороо", "Ривер гарден, 204-р байр, 63 тоот"], ["Баянзүрх", "3-р хороо", "41-р байр, 9 тоот"], ["Архангай аймаг", "1-р сум", null]];
export const drop = (i, ahead = 0, extra = {}) => ({
  id: `d${i}`, scheduledDay: noon(ubDay(ahead)), district: PLACES[i % 6][0], khoroo: PLACES[i % 6][1], addressText: PLACES[i % 6][2], courierId: i % 6 < 2 ? "k1" : null, courierName: i % 6 < 2 ? "Б. Жолооч" : null, courierManual: false, status: i % 6 > 3 ? "DELIVERED" : i % 6 < 2 ? "ASSIGNED" : "PENDING",
  chosenAt: new Date(Date.now() - (Math.max(0, -ahead) * 24 + 6 - (i % 6)) * HOUR).toISOString(),
  order: { id: `o${i}`, code: `PH-${String(i).padStart(3, "0")}DEL`, status: "ARRIVED", dueAmount: 0, shopDueAmount: 0, cargoFee: 0, note: i % 6 === 0 ? "Орой 18 цагаас хойш" : null, customer: { name: NAMES[(i + 3) % NAMES.length], phone: `88${String(110000 + i)}` }, items: [{ name: `Тавиур ${String(i).padStart(3, "0")}DEL`, itemId: `d${i}-1`, qty: 1, selections: {}, size: null, color: null }] }, ...extra,
});
const deliveriesOf = (n) => [...Array.from({ length: n }, (_, i) => drop(i)), drop(1002, 1), drop(1003, 1), drop(1004, -1, { status: "DELIVERED", courierId: "k1", courierName: "Б. Жолооч" })];
/** Хүргэгчид. Дүрэм нь backend/src/modules/deliveries/couriers.ts-тэй ижил: нэг газар нэг хүнд, гараар сонгосон нь дагахгүй. */
const couriersOf = () => [
  { id: "k1", name: "Б. Жолооч", phone: "88001122", isActive: true, areas: ["Баянзүрх"] },
  { id: "k2", name: "Т. Унаа", phone: "88003344", isActive: true, areas: [] },
  { id: "k3", name: "А. Амарсан", phone: "88005566", isActive: false, areas: [] },
];
const CITY = ["Багануур", "Багахангай", "Баянгол", "Баянзүрх", "Налайх", "Сонгинохайрхан", "Сүхбаатар", "Хан-Уул", "Чингэлтэй"];
const AIMAG = ["Архангай", "Баян-Өлгий", "Баянхонгор", "Булган", "Говь-Алтай", "Говьсүмбэр", "Дархан-Уул", "Дорноговь", "Дорнод", "Дундговь", "Завхан", "Орхон", "Өвөрхангай", "Өмнөговь", "Сүхбаатар", "Сэлэнгэ", "Төв", "Увс", "Ховд", "Хөвсгөл", "Хэнтий"].map((name) => `${name} аймаг`);

/* --- Буцаалт --- */
const BANKS = [["Хаан банк", "5012344417"], ["Голомт банк", "1100220926"], ["ХХБ", "4500117731"], ["", ""]];
const payout = (i, day, extra = {}) => ({ day, customerId: `r${i}`, name: NAMES[i % NAMES.length], phone: `95${String(200000 + i)}`, email: null, bankName: BANKS[i % 4][0], bankAccountNumber: BANKS[i % 4][1], bankAccountName: BANKS[i % 4][1] ? NAMES[i % NAMES.length] : "", amount: [148500, 299000, 39900, 265000][i % 4], qty: 1, paidAmount: 0, goods: [`Тавиур ${String(i).padStart(3, "0")}RET`], paid: false, paidAt: null, ...extra });
/** Энэ сарын 10-нд бүгд буцаасан, 20-нд `n` хүн, 30-нд 2 хүн. */
const payoutsOf = (n) => [payout(900, "10", { paid: true }), ...Array.from({ length: n }, (_, i) => payout(i, "20")), payout(901, "30"), payout(902, "30")];

/** backend/src/lib/smsPreview: илгээх хүмүүс, бичвэрийн хээ. */
export const smsToken = (rows) => createHash("sha256").update(["shop", "order", ...rows.map((entry) => `${entry.orderId}\n${entry.text}`).sort()].join("\n--\n")).digest("hex");

/* --- Бараагаар --- */
const PRODUCTS = ["Хувцасны өлгүүр тавиур", "Үүдний өлгүүртэй гутлын шүүгээ", "Модон ор", "Охидын ягаан куртик"];
const roundOf = (i) => {
  const closed = i % 4 < 2, closeAt = noon(ubDay(closed ? -3 - (i % 40) : 5 + (i % 9)));
  const byVariant = i % 4 === 1 ? [{ selections: {}, size: null, color: null, qty: 18 }] : [["160 см", 21], ["200 см", 12], ["120 см", 13]].map(([size, qty]) => ({ selections: { Хэмжээ: size, Өнгө: "хар" }, size, color: "хар", qty }));
  const qty = sum(byVariant, (entry) => entry.qty);
  return { roundId: `k${i}`, roundNo: 1 + (i % 7), productId: `k${i}`, name: i < 4 ? PRODUCTS[i] : `${PRODUCTS[i % 4]} ${i}`, image: picture, status: closed ? "CLOSED" : "ACTIVE", closed, shipped: false, arrivedQty: 0, closeAt, createdAt: noon(ubDay(-20)), daysOpen: 12, daysSinceClose: closed ? 3 : null, sellPrice: 285000, customerCount: 38, orderCount: 39, qty, revenue: qty * 285000, byKind: [{ kind: "Хэмжээ", rows: [{ value: "160 см", qty: 21 }] }], byVariant };
};
const buyersOf = (round) => Array.from({ length: round.customerCount }, (_, i) => {
  const { customer, code, status, statusLabel, paymentState, dueAmount, paymentClaimedAt, createdAt, id } = row(i, round.closed ? "CONFIRMED" : "NEW", ["paid", "claimed", "unpaid"][i % 3]);
  return { orderId: id, code, status, statusLabel, paymentState, dueAmount, paymentClaimedAt, createdAt, customer: round.name === LONG.product ? { ...customer, name: LONG.name } : customer, selections: round.byVariant[i % round.byVariant.length].selections, size: null, color: null, qty: 1 + (i % 2), unitPrice: 285000, total: 285000, cancelled: i === 7, ordered: i !== 8, cancelReason: null };
});

/** Хүн, бараа, багц, сонголт, хаяг, банк бүрийг урт болгоно. */
function stretch(server) {
  const customer = (order) => { order.customer = { ...order.customer, name: LONG.name, email: `${"a".repeat(48)}@example.test` }; };
  server.orders.forEach(customer);
  server.deliveries.forEach((entry) => { customer(entry.order); Object.assign(entry, { addressText: LONG.name, khoroo: LONG.name, courierName: entry.courierName && LONG.name }); entry.order.items[0].name = LONG.product; entry.order.note &&= LONG.name; });
  server.payouts.forEach((entry) => Object.assign(entry, { name: LONG.name, bankName: entry.bankName && LONG.name, bankAccountName: entry.bankName && LONG.name, goods: ["Тавиур 000RET", "Тавиур 001RET", "Тавиур 002RET", "Тавиур 003RET"] }));
  server.rounds.forEach((round) => { round.name = LONG.product; round.byVariant.forEach((v) => { v.selections = { Хэмжээ: LONG.name }; }); });
}

export function stockServer({ role = "ADMIN", long = false, arrivedCount = 4, deliveries = 6, payouts = 4, rounds = 9, orders = arrived(arrivedCount) } = {}) {
  return adminServer({ role, orders, more: (server, { full, refuse, write }) => {
    Object.assign(server, { goods: new Map(), deliveries: deliveriesOf(deliveries), trips: [], busy: false, refuseTrip: {}, couriers: couriersOf(), payouts: payoutsOf(payouts), rounds: Array.from({ length: rounds }, (_, i) => roundOf(i)), shipKeys: new Map(), shipments: new Map(), slow: {} });
    if (long) stretch(server);
    const reply = (data, meta) => ({ delay: server.delay, body: { data, ...(meta && { meta }) } });
    Object.assign(server, { cash: [], counterDone: new Map(), qpayPaid: false });
    server.deliver = (id, items) => { for (const entry of goodsFor(server.orders.find((row) => row.id === id))) if (items.includes(entry.id)) entry.fulfilment = "DELIVERY"; };
    const goodsFor = (order) => { if (!server.goods.has(order.id)) server.goods.set(order.id, goodsOf(order).map((entry) => (long ? { ...entry, name: LONG.product, selections: { Өнгө: LONG.name } } : entry))); return server.goods.get(order.id); };
    const found = (order) => {
      const items = goodsFor(order).map(goodsView), pickable = items.filter((entry) => entry.pickableQty > 0 && entry.fulfilment !== "DELIVERY");
      const shopDueAmount = order.shopDueAmount ?? 0, held = (order.leasingPrincipalDue ?? 0) > 0;
      const blockReason = order.status === "HANDED_OVER" ? "Энэ захиалгыг аль хэдийн хүлээлгэн өгсөн байна." : held ? "Лизингийн үндсэн төлбөр дутуу. Лизингийн дансанд төлнө, дэлгүүрийн кассанд бүү ав." : shopDueAmount > 0 ? "Итгэлийн QPay-ээр үлдэгдлээ төлсний дараа бараагаа авна." : pickable.length === 0 ? "Авах боломжтой (ирсэн) бараа алга." : null;
      return { ...order, shopDueAmount, items, canHandOver: !blockReason, blockReason, pickableItemIds: pickable.map((entry) => entry.id) };
    };
    const person = (own) => {
      const views = own.map(found);
      const items = views.flatMap((order) => order.items.map((entry) => ({ ...entry, orderId: order.id, orderCode: order.code, orderTitle: order.title, orderStatus: order.status, orderStatusLabel: order.statusLabel, dueAmount: order.dueAmount, shopDueAmount: order.shopDueAmount, leasingDueAmount: order.leasingDueAmount ?? 0, isLeasing: order.isLeasing, storageFee: 0, deliveryFee: 0, paidAmount: order.paidAmount, subtotal: order.subtotal, canPick: entry.pickableQty > 0 && order.canHandOver })));
      const due = views.map((order) => ({ orderId: order.id, code: order.code, title: order.title, status: order.status, statusLabel: order.statusLabel, subtotal: order.subtotal, deliveryFee: 0, storageFee: 0, cargoFee: order.cargoFee, paidAmount: order.paidAmount, dueAmount: order.dueAmount, isLeasing: order.isLeasing, shopDueAmount: order.shopDueAmount, leasingDueAmount: order.leasingDueAmount ?? 0 }));
      const { id, name, phone, email } = own[0].customer;
      return { id, name, phone, email, totals: { items: items.length, waiting: items.filter((e) => e.itemStatus === "waiting").length, arrived: items.filter((e) => e.itemStatus === "arrived").length, handedOver: items.filter((e) => e.itemStatus === "handed_over").length, dueAmount: sum(due, (e) => e.shopDueAmount), shopDueAmount: sum(due, (e) => e.shopDueAmount), leasingDueAmount: sum(due, (e) => e.leasingDueAmount) }, orders: due, items };
    };
    const open = (entry) => entry.status !== "DELIVERED", follows = (entry) => open(entry) && !entry.courierManual;
    const ownerOf = (place) => server.couriers.find((row) => row.isActive && row.areas.includes(place));
    const given = (row) => ({ courierId: row?.id ?? null, courierName: row?.name ?? null, courierManual: false, status: row ? "ASSIGNED" : "PENDING" });
    const late = (entry) => open(entry) && deliveryDay(entry) < ubDay();
    /* Гурван шат. Дүрэм нь backend/src/modules/deliveries/trips.ts-тэй ижил: жолоочид өгсөн ширхэг Бэлдэх дотор гарахгүй. */
    const withCourier = (trip) => !trip.deliveredAt && !trip.returnedAt;
    const waitingItems = (entry) => { const gone = new Set(server.trips.filter((trip) => !trip.returnedAt).flatMap((trip) => trip.itemIds)); return entry.order.items.filter((it) => !gone.has(it.itemId)); };
    const stageRow = (entry, items, more) => ({ ...entry, scheduledDay: undefined, status: undefined, door: [entry.order.customer.phone, entry.district, entry.khoroo, entry.addressText].join("|"), givenAt: null, deliveredAt: null, batchId: null, ...more, order: { ...entry.order, items } });
    const tripRow = (trip) => { const entry = server.deliveries.find((row) => row.id === trip.deliveryId); return stageRow(entry, entry.order.items.filter((it) => trip.itemIds.includes(it.itemId)), { ...trip, stage: trip.deliveredAt ? "done" : "out" }); };
    const stageRows = { prepare: () => server.deliveries.filter(open).map((entry) => stageRow(entry, waitingItems(entry), { stage: "prepare" })).filter((row) => row.order.items.length > 0), out: () => server.trips.filter(withCourier).map(tripRow), done: () => server.trips.filter((trip) => trip.deliveredAt).map(tripRow) };
    const oldest = (rows) => { const first = new Map(); for (const row of rows) if (!first.has(row.door) || row.chosenAt < first.get(row.door)) first.set(row.door, row.chosenAt); return rows.sort((a, b) => first.get(a.door).localeCompare(first.get(b.door)) || a.door.localeCompare(b.door) || a.chosenAt.localeCompare(b.chosenAt)); };
    const denied = { status: 403, body: { error: { code: "FORBIDDEN", message: "Хандах эрхгүй." } } };
    const ref = (row) => (row ? { id: row.id, name: row.name } : null);
    const planOf = (mine, places, leaving) => {
      const changes = [...places.filter((place) => !mine.areas.includes(place)).map((place) => ({ place, from: ref(ownerOf(place)), to: ref(mine) })), ...mine.areas.filter((place) => !places.includes(place)).map((place) => ({ place, from: ref(mine), to: null }))]
        .map((row) => ({ ...row, deliveries: server.deliveries.filter((entry) => follows(entry) && entry.district === row.place).length }));
      const chosen = leaving ? server.deliveries.filter((entry) => open(entry) && entry.courierId === mine.id && entry.courierManual).length : 0, touched = new Set(changes.map((row) => row.place));
      return { changes, chosen, total: chosen + changes.reduce((sum, row) => sum + row.deliveries, 0), staying: server.deliveries.filter((entry) => open(entry) && entry.courierManual && touched.has(entry.district) && !(leaving && entry.courierId === mine.id)).length };
    };
    const deliveryDay = (entry) => new Date(new Date(entry.scheduledDay).getTime() + 8 * HOUR).toISOString().slice(0, 10);
    const returnsFor = (days) => {
      const own = server.payouts.filter((entry) => days.some((day) => day.endsWith(`-${entry.day}`)));
      const rows = own.map((entry) => ({ ...entry, day: undefined, ...(!full && { bankName: undefined, bankAccountNumber: undefined, bankAccountName: undefined }) }));
      return { days, products: rows.length ? [{ productId: "p1", name: "Гутлын шүүгээ", selections: {}, size: null, color: null, qty: 2, amount: 297000, orderCount: 2, customerCount: 2 }, { productId: "p2", name: "Охидын ягаан куртик", selections: { Хэмжээ: "110" }, size: "110", color: null, qty: 3, amount: 119700, orderCount: 3, customerCount: 3 }] : [], payouts: rows, summary: { qty: 5, amount: sum(rows, (e) => e.amount), productCount: 2, customerCount: rows.length, unpaidCustomerCount: rows.filter((e) => !e.paid).length } };
    };
    return ({ method, path, query: raw, body, key }) => {
      const query = new URLSearchParams(raw), wait = server.slow[query.get("id") ?? query.get("code") ?? query.get("days") ?? ""] ?? 0;
      /* Олголт */
      if (path === "/admin/handover/lookup") {
        const order = server.orders.find((entry) => entry.code === query.get("code"));
        return order ? { delay: wait || server.delay, body: { data: found(order) } } : { delay: server.delay, ...refuse(404, "Ийм кодтой захиалга олдсонгүй.") };
      }
      if (path === "/admin/handover/customer") {
        const q = query.get("q")?.toLowerCase(), scanned = query.get("id") ?? server.orders.find((order) => order.code === query.get("code"))?.customer.id, own = new Map();
        for (const order of server.orders) if (q ? `${order.customer.name} ${order.customer.phone}`.toLowerCase().includes(q) : order.customer.id === scanned) own.set(order.customer.id, [...(own.get(order.customer.id) ?? []), order]);
        return own.size ? { ...reply([...own.values()].slice(0, 10).map(person)), delay: wait || server.delay } : { delay: server.delay, ...refuse(404, "Хэрэглэгч олдсонгүй.") };
      }
      if (path === "/admin/handover/partial") return write(() => {
        const lines = body.items.map((line) => ({ line, goods: [...server.goods.values()].flat().find((entry) => entry.id === line.itemId) }));
        if (lines.some(({ line, goods: entry }) => entry.handedOverQty !== line.expectedHandedQty)) return refuse(409, "Энэ барааг өөр ажилтан саяхан олгосон байна.");
        for (const { line, goods: entry } of lines) entry.handedOverQty += line.qty;
        for (const order of server.orders) if (server.goods.has(order.id) && goodsFor(order).every((entry) => entry.handedOverQty >= entry.arrivedQty)) order.status = "HANDED_OVER";
        return { body: { data: { itemCount: lines.length, pieceCount: sum(body.items, (line) => line.qty), orderIds: [], completedOrderIds: [] } } };
      });
      // Дүрэм нь backend/src/modules/orders/counterPayment.ts-тэй ижил: бүтэн үлдэгдэл, төлбөр ба олголт хамт.
      if (path === "/admin/handover/pay") return write(() => {
        const again = server.counterDone.get(JSON.stringify(body));
        if (again) return again;
        if (role !== "ADMIN" && (role !== "STAFF" || body.method === "BANK_TRANSFER")) return { status: 403, body: { error: { code: "FORBIDDEN", message: "Хандах эрхгүй." } } };
        const due = body.dues.map((row) => ({ row, order: server.orders.find((entry) => entry.id === row.orderId) }));
        if (server.qpayPaid) { server.qpayPaid = false; for (const { order } of due) Object.assign(order, { shopDueAmount: 0, dueAmount: 0, cargoFee: 0, paymentState: "PAID" }); return refuse(409, "Энэ захиалгад QPay төлбөр орж, бүртгэгдлээ. Дахин мөнгө бүү ав. Үлдэгдлийг шинээр хараад олгоно уу."); }
        if (due.some(({ row, order }) => order.shopDueAmount !== row.amount)) return refuse(409, "Төлөх дүн өөрчлөгдсөн байна. Төлбөр бүртгээгүй, бараа олгоогүй. Шинэ дүнг хараад дахин дарна уу.");
        for (const { row, order } of due) { server.cash.push({ id: `c${server.cash.length}`, at: new Date().toISOString(), kind: "PAYMENT", method: body.method, amount: row.amount, by: "Т. Админ", orderId: order.id, title: order.title, name: order.customer.name }); Object.assign(order, { shopDueAmount: 0, dueAmount: 0, paymentState: "PAID" }); }
        const lines = body.items.map((line) => ({ line, goods: [...server.goods.values()].flat().find((entry) => entry.id === line.itemId) }));
        for (const { line, goods: entry } of lines) entry.handedOverQty += line.qty;
        for (const order of server.orders) if (server.goods.has(order.id) && goodsFor(order).every((entry) => entry.handedOverQty >= entry.arrivedQty)) order.status = "HANDED_OVER";
        const done = { body: { data: { itemCount: lines.length, pieceCount: sum(body.items, (line) => line.qty), orderIds: [], completedOrderIds: [], payments: due.length } } };
        server.counterDone.set(JSON.stringify(body), done);
        return done;
      });
      if (path === "/admin/handover/cashbox") {
        const sums = (rows) => ["CARD", "CASH", "BANK_TRANSFER", "QPAY"].map((method) => { const own = rows.filter((row) => row.method === method), of = (kind) => own.filter((row) => row.kind === kind); return { method, count: of("PAYMENT").length, amount: sum(of("PAYMENT"), (row) => row.amount), refundCount: of("REFUND").length, refundAmount: sum(of("REFUND"), (row) => row.amount) }; });
        const own = role === "STAFF", rows = own ? server.cash.filter((row) => row.by === "Т. Админ") : server.cash;
        return reply({ date: ubDay(), own, methods: sums(rows), people: own ? [] : [...new Set(rows.map((row) => row.by))].map((name) => ({ name, methods: sums(rows.filter((row) => row.by === name)) })), rows: rows.filter((row) => row.method !== "QPAY") });
      }
      if (path === "/admin/handover/history") {
        const month = monthOf(query), today = ubDay(), at = noon(today);
        const rows = [{ customerId: "c1", name: "О. Сувд", phone: "88005566", at, items: [{ name: KETTLE, selections: { Өнгө: "Цэнхэр" }, size: null, color: "Цэнхэр", qty: 1 }], cash: 18000, card: 0, bank: 0 }];
        const days = today.startsWith(month) ? [{ date: today, itemCount: 1, customerCount: 1, cash: 18000, card: 0, bank: 0, rows, unknownRecords: [] }] : [];
        return reply({ year: Number(query.get("year")), month: Number(query.get("month")), days, summary: { itemCount: days.length, customerCount: days.length, cash: 18000 * days.length, card: 0, bank: 0 } });
      }
      /* Хүргэлт */
      if (path === "/admin/deliveries") {
        const days = (query.get("days") ?? query.get("day") ?? "").split(",");
        return { delay: wait || server.delay, body: { data: server.deliveries.map((entry) => ({ ...entry, overdue: late(entry) })).filter((entry) => (days.includes(deliveryDay(entry)) || (query.get("overdue") === "1" && entry.overdue)) && (!query.get("status") || entry.status === query.get("status"))) } };
      }
      if (path === "/admin/deliveries/history") {
        const days = new Map();
        for (const entry of server.deliveries) {
          const date = deliveryDay(entry);
          if (!date.startsWith(monthOf(query))) continue;
          const at = days.get(date) ?? { date, total: 0, pending: 0, assigned: 0, delivered: 0, districts: [], couriers: [] };
          at.total += 1; at[entry.status.toLowerCase()] += 1;
          if (!at.districts.some((e) => e.name === entry.district)) at.districts.push({ name: entry.district, count: 1, delivered: 0 });
          if (entry.courierName && !at.couriers.some((e) => e.name === entry.courierName)) at.couriers.push({ name: entry.courierName, count: 1, delivered: 0 });
          days.set(date, at);
        }
        const list = [...days.values()].sort((a, b) => b.date.localeCompare(a.date));
        const total = (key) => sum(list, (entry) => entry[key]);
        return reply({ year: Number(query.get("year")), month: Number(query.get("month")), days: list, overdue: server.deliveries.filter(late).length, summary: { total: total("total"), pending: total("pending"), assigned: total("assigned"), delivered: total("delivered") } });
      }
      if (path === "/admin/deliveries/board") {
        const stage = query.get("stage"), rows = stageRows[stage]();
        return { delay: server.slow.board ?? server.delay, body: { data: stage === "done" ? rows.reverse() : [false, true].flatMap((owing) => oldest(rows.filter((row) => (stage === "prepare" && row.order.shopDueAmount > 0) === owing))), meta: { counts: Object.fromEntries(Object.entries(stageRows).map(([key, of]) => [key, of().length])), pages: 1, busy: server.busy } } };
      }
      if (path === "/admin/deliveries/busy") return write(() => (full ? { body: { data: { busy: (server.busy = body.busy) } } } : denied));
      if (path === "/admin/deliveries/give") return write(() => {
        if (!full) return denied;
        const givenAt = server.trips.find((trip) => trip.batchId === key)?.givenAt ?? new Date().toISOString(), done = [], failed = [];
        for (const { id, courierId, items, ...place } of body.deliveries) {
          const entry = server.deliveries.find((row) => row.id === id);
          if (server.trips.some((trip) => trip.deliveryId === id && trip.batchId === key)) { done.push(id); continue; }
          const message = server.refuseTrip[id] ?? (entry.courierId !== courierId ? `Хүргэгч нь ${entry.courierName} болж солигдсон байна. Дахин хэвлэж өгнө үү.` : ["district", "khoroo", "addressText"].some((key) => place[key] !== entry[key]) ? "Хаяг нь солигдсон. Дахин хэвлэнэ үү." : entry.order.shopDueAmount > 0 ? `Төлбөр ${entry.order.shopDueAmount.toLocaleString("en-US")}₮ дутуу байна. Бүрэн төлсний дараа жолоочид өгнө.` : items.some((it) => !waitingItems(entry).some((row) => row.itemId === it.itemId)) ? "Бараа нь аль хэдийн өгөгдсөн эсвэл өөрчлөгдсөн байна. Хуудсаа шинэчилнэ үү." : null);
          if (message) { failed.push({ id, name: entry.order.customer.name, message }); continue; }
          server.trips.push({ id: `t${server.trips.length + 1}`, deliveryId: id, batchId: key, givenAt, deliveredAt: null, returnedAt: null, chosenAt: entry.chosenAt, courierId: entry.courierId, courierName: entry.courierName, itemIds: items.map((it) => it.itemId) });
          done.push(id);
        }
        return { body: { data: { done, failed } } };
      });
      if (path === "/admin/deliveries/delivered") return write(() => {
        if (!full) return denied;
        const done = [], failed = [];
        for (const id of body.ids) {
          const trip = server.trips.find((row) => row.id === id), entry = server.deliveries.find((row) => row.id === trip.deliveryId), message = server.refuseTrip[id] ?? (trip.returnedAt ? "Буцаж ирсэн гэж тэмдэглэсэн байна. Хуудсаа шинэчилнэ үү." : null);
          if (message) { failed.push({ id, name: entry.order.customer.name, message }); continue; }
          trip.deliveredAt ??= new Date().toISOString();
          if (waitingItems(entry).length === 0) entry.status = "DELIVERED";
          done.push(id);
        }
        return { body: { data: { done, failed } } };
      });
      const returned = /^\/admin\/deliveries\/trips\/(\w+)\/returned$/.exec(path);
      if (returned) return write(() => { if (!full) return denied; server.trips.find((row) => row.id === returned[1]).returnedAt ??= new Date().toISOString(); return { body: { data: { returned: true } } }; });
      const delivery = /^\/admin\/deliveries\/(\w+)$/.exec(path);
      if (delivery) return write(() => {
        if (!full) return { status: 403, body: { error: { code: "FORBIDDEN", message: "Хандах эрхгүй." } } };
        const entry = server.deliveries.find((row) => row.id === delivery[1]), chosen = server.couriers.find((row) => row.id === body.courierId);
        if (body.courierId !== undefined) Object.assign(entry, chosen ? { ...given(chosen), courierManual: true } : given(ownerOf(entry.district)));
        if (body.status) entry.status = body.status;
        return { body: { data: entry } };
      });
      if (path === "/admin/couriers" && method === "GET") {
        const taken = new Set(server.couriers.flatMap((row) => row.areas)), waiting = (place) => server.deliveries.filter((entry) => open(entry) && waitingItems(entry).length > 0 && !entry.courierName && entry.district === place).length;
        return { delay: server.slowCouriers ?? server.delay, body: { data: { couriers: server.couriers.map((row) => ({ ...row, open: server.deliveries.filter((entry) => open(entry) && waitingItems(entry).length > 0 && entry.courierId === row.id).length, out: server.trips.filter((trip) => withCourier(trip) && trip.courierId === row.id).length })), places: { city: CITY, aimag: AIMAG }, unassigned: [...CITY, ...AIMAG].filter((place) => !taken.has(place)).map((place) => ({ place, open: waiting(place) })) } } };
      }
      if (path === "/admin/couriers") return write(() => { const made = { id: `n${server.couriers.length}`, name: body.name, phone: body.phone, isActive: true, areas: [] }; server.couriers.push(made); return { status: 201, body: { data: { id: made.id } } }; });
      const courier = /^\/admin\/couriers\/(\w+)(\/preview|\/areas)?$/.exec(path);
      if (courier) {
        const mine = server.couriers.find((row) => row.id === courier[1]), leaving = body.leaving || body.isActive === false;
        if (courier[2] === "/preview") return { delay: server.delay, body: { data: planOf(mine, leaving ? [] : body.places, leaving) } };
        return write(() => {
          const plan = planOf(mine, leaving ? [] : body.places ?? mine.areas, leaving);
          if ((courier[2] || leaving) && plan.total !== body.expected) return { status: 409, body: { error: { code: "CONFLICT", message: `Шилжих хүргэлт ${plan.total} болж өөрчлөгдлөө. Шалгаад дахин баталгаажуулна уу.`, details: { code: "MOVES_CHANGED", plan } } } };
          if (courier[2]) {
            server.couriers.forEach((row) => { row.areas = row === mine ? body.places : row.areas.filter((place) => !body.places.includes(place)); });
            const touched = new Set(plan.changes.map((row) => row.place));
            server.deliveries.filter((entry) => follows(entry) && touched.has(entry.district)).forEach((entry) => Object.assign(entry, given(ownerOf(entry.district))));
          } else {
            Object.assign(mine, body, leaving ? { areas: [] } : {});
            if (leaving) server.deliveries.filter((entry) => open(entry) && entry.courierId === mine.id).forEach((entry) => Object.assign(entry, given(ownerOf(entry.district))));
          }
          return { body: { data: { id: mine.id } } };
        });
      }
      /* Буцаалт */
      if (path === "/admin/returns/calendar") return reply({ year: Number(query.get("year")), month: Number(query.get("month")), days: ["10", "20", "30"].map((day) => ({ date: `${monthOf(query)}-${day}`, qty: 1, itemCount: 1, customerCount: server.payouts.filter((entry) => entry.day === day).length })) });
      if (path === "/admin/returns") return { delay: wait || server.delay, body: { data: returnsFor(query.get("days").split(",")) } };
      if (path === "/admin/returns/payouts") return write(() => {
        for (const entry of server.payouts) if (body.customerIds.includes(entry.customerId) && body.days.some((day) => day.endsWith(`-${entry.day}`))) entry.paid = true;
        return { body: { data: returnsFor(body.days) } };
      });
      /* Бараагаар */
      const stateOf = (round) => round.state ?? (!round.closed ? "open" : !round.shipped ? "waiting" : round.arrivedQty < round.qty ? "transit" : "arrived");
      const dayAt = (round) => (round.closeAt === null ? null : new Date(new Date(round.closeAt).getTime() + 8 * HOUR).toISOString().slice(0, 10));
      if (path === "/admin/orders/by-product/dates") {
        const days = server.rounds.filter((round) => round.closed === (query.get("tab") === "closed") && round.closeAt).map(dayAt);
        return reply([...new Set(days)].sort().reverse().map((date) => { const [year, month, day] = date.split("-").map(Number); return { date, year, month, day, count: days.filter((one) => one === date).length }; }));
      }
      /* Дүрэм нь backend/src/modules/orders/byProductDays.ts-тэй ижил. */
      if (path === "/admin/orders/by-product/days") {
        const text = (query.get("q") ?? "").toLowerCase(), good = query.get("good"), before = query.get("before"), days = (query.get("days") ?? "").split(",").filter(Boolean).map(Number), date = (round, i) => Number(dayAt(round)?.split("-")[i]);
        const found = server.rounds.filter((round) => (!good || round.roundId === good) && round.name.toLowerCase().includes(text) && (!query.get("year") || date(round, 0) === Number(query.get("year"))) && (!query.get("month") || date(round, 1) === Number(query.get("month"))) && (days.length === 0 || days.includes(date(round, 2))));
        const tab = good && found[0] ? (found[0].closed ? "closed" : "open") : query.get("tab"), closed = tab === "closed", mine = found.filter((round) => round.closed === closed);
        const order = [...new Set(mine.map(dayAt))].sort((a, b) => (a === null ? 1 : b === null ? -1 : closed ? b.localeCompare(a) : a.localeCompare(b))).filter((day) => !before || (day ?? "") < before), shown = closed ? order.slice(0, 30) : order;
        return reply({ days: shown.map((day) => { const own = mine.filter((round) => dayAt(round) === day); return { day, goods: own.map((round) => ({ id: round.roundId, qty: round.qty, total: round.revenue })), images: own.slice(0, 6).map((round, i) => `${round.image}${i ? `#${i}` : ""}`) }; }), more: order.length > shown.length, tab, counts: { open: found.filter((round) => !round.closed).length, closed: found.filter((round) => round.closed).length } });
      }
      if (path === "/admin/orders/by-product/goods") return reply(query.get("ids").split(",").flatMap((id) => { const own = server.rounds.find((round) => round.roundId === id); return own ? [{ ...own, state: stateOf(own) }] : []; }));
      /* Замд болгох. Дүрэм нь backend/src/modules/batches/ship.ts-тэй ижил: тоо зөрвөл юу ч өөрчлөхгүй, ижил түлхүүрт анхны хариу. */
      if (path === "/admin/cargo/ship") return write(() => {
        if (!full) return denied;
        if (server.shipKeys.has(key)) return { status: 201, body: { data: server.shipKeys.get(key) } };
        const own = body.rounds.map((row) => ({ seen: row, round: server.rounds.find((round) => round.roundId === row.roundId) }));
        const busy = own.filter(({ round }) => stateOf(round) !== "waiting");
        if (busy.length > 0) return refuse(409, `Замд болгоогүй. ${busy.map(({ round }) => `«${round.name}»: аль хэдийн замд`).join(". ")}.`, { code: "NOT_SHIPPABLE", rounds: [] });
        const label = (selections) => Object.values(selections).filter(Boolean).join(", ");
        const count = (variants, name) => sum(variants.filter((entry) => label(entry.selections) === name), (entry) => entry.qty);
        const changes = own.flatMap(({ seen, round }) => [...new Set(round.byVariant.map((variant) => label(variant.selections)))].flatMap((name) => { const was = count(seen.variants, name), now = count(round.byVariant, name); return was === now ? [] : [{ roundId: round.roundId, name: round.name, label: name, seen: was, now }]; }));
        if (changes.length > 0) return refuse(409, "Хэвлэснээс хойш тоо өөрчлөгдсөн. Замд болгоогүй.", { code: "COUNT_CHANGED", changes });
        for (const { round } of own) round.shipped = true;
        const result = { shipmentId: `sh${server.shipKeys.size + 1}`, goods: own.length, pieces: sum(own, ({ round }) => round.qty) };
        server.shipKeys.set(key, result);
        server.shipments.set(result.shipmentId, own.map(({ round }) => round));
        return { status: 201, body: { data: result } };
      });
      const undone = /^\/admin\/cargo\/shipments\/(\w+)\/undo$/.exec(path);
      if (undone) return write(() => {
        const own = server.shipments.get(undone[1]), here = own.find((round) => round.arrivedQty > 0);
        if (here) return refuse(409, `«${here.name}» ирсэн гэж бүртгэгдсэн тул буцаахгүй.`, { code: "ALREADY_ARRIVED" });
        for (const round of own) round.shipped = false;
        return { body: { data: { goods: own.length, already: false } } };
      });
      const round = /^\/admin\/rounds\/(k\w+)\/orders$/.exec(path);
      if (round) {
        const own = server.rounds.find((entry) => entry.roundId === round[1]), list = buyersOf(own);
        return reply({ round: { id: own.roundId, roundNo: own.roundNo, productId: own.productId, name: own.name, sellPrice: own.sellPrice, costPrice: 0, status: own.status, closeAt: own.closeAt, closed: own.closed, daysOpen: 12, daysSinceClose: own.daysSinceClose }, summary: { customerCount: own.customerCount, orderCount: own.orderCount, qty: own.qty, revenue: own.revenue, profit: 0, unpaidCount: 20, cancelledCount: 1, byStatus: {}, byVariant: own.byVariant, byKind: own.byKind }, orders: list });
      }
      return null;
    };
  } });
}
