/** Олголт, хүргэлт, буцаалт, багц, бараагаар: `admin.mjs`-ийн хуурамч серверт нэмэгдэх замууд. Дүрэм нь backend/src/routes/admin-тай ижил. */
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

/* --- Багц --- */
const variant = (label, orderedQty, arrivedQty, cargoFee = 5000) => ({ key: label, label, selections: label === "Үндсэн" ? {} : { Сонголт: label }, orderedQty, arrivedQty, remainingQty: orderedQty - arrivedQty, waitingCustomers: orderedQty - arrivedQty, handedOverQty: 0, cargoFee });
const goods = (id, name, variants) => ({ roundId: id, roundNo: 1, productId: id, name, image: picture, sellPrice: 285000, costPrice: 0, cargoFee: 5000, status: "CLOSED", closeAt: noon(ubDay(-4)), orderedQty: 0, customerCount: 0, variants });
const PROGRESS = { in_transit: "Замд яваа", partial: "Хэсэгчлэн ирсэн", complete: "Бүрэн ирсэн", mismatch: "Зөрүүтэй" };
const NEXT = { IN_TRANSIT: "AT_WAREHOUSE", AT_WAREHOUSE: "DONE", DONE: null }, BACK = { IN_TRANSIT: null, AT_WAREHOUSE: "IN_TRANSIT", DONE: "AT_WAREHOUSE" };
const STAGE = { IN_TRANSIT: "Зам дээр", AT_WAREHOUSE: "Агуулахад", DONE: "Дууссан" };
const batchOf = (id, name, stage, products, extra = {}) => ({ id, name, stage, cargoRef: "MN-2412", deadline: null, closedAt: null, weightKg: 412, etaFrom: noon(ubDay(9)), etaTo: noon(ubDay(14)), createdAt: noon(ubDay(-4)), products, unlinked: 0, notes: [], ...extra });
const batchesOf = (n) => [
  batchOf("b2", "12-р сарын 2-р ачаа", "AT_WAREHOUSE", [goods("g1", "Хувцасны өлгүүр тавиур", [variant("160 см, хар", 12, 8), variant("200 см, хар", 6, 3), variant("120 см, цагаан", 5, 5)]), goods("g2", "Үүдний өлгүүртэй гутлын шүүгээ", [variant("Үндсэн", 18, 10)]), goods("g3", KETTLE, [variant("Цэнхэр", 15, 9), variant("Цагаан", 8, 6)])]),
  batchOf("b1", "12-р сарын 3-р ачаа", "IN_TRANSIT", [goods("g4", "Модон ор", [variant("160 × 200", 40, 0), variant("180 × 200", 32, 0)])]),
  batchOf("b4", "12-р сарын 4-р ачаа", "IN_TRANSIT", [goods("g5", "Итали хос ширээ", [variant("Үндсэн", 27, 0)])], { unlinked: 3 }),
  batchOf("b0", "12-р сарын 1-р ачаа", "DONE", [goods("g6", "Охидын ягаан куртик", [variant("110", 66, 66)])]),
  ...Array.from({ length: n }, (_, i) => batchOf(`x${i}`, `${11 - (i % 11)}-р сарын ${i}-р ачаа`, "DONE", [goods(`gx${i}`, "Модон ор", [variant("Үндсэн", 4, 4)])])),
];
const batchView = (batch) => {
  const all = batch.products.flatMap((product) => product.variants);
  const linkedQty = sum(all, (v) => v.orderedQty), arrivedQty = sum(all, (v) => v.arrivedQty);
  const progress = batch.unlinked ? "mismatch" : arrivedQty === 0 ? "in_transit" : arrivedQty < linkedQty ? "partial" : "complete";
  const head = { ...batch, products: undefined, unlinked: undefined, notes: undefined };
  return { ...head, stageLabel: STAGE[batch.stage], nextStage: NEXT[batch.stage], previousStage: BACK[batch.stage], orderedQty: linkedQty + batch.unlinked, linkedQty, unlinkedQty: batch.unlinked, arrivedQty, remainingQty: linkedQty - arrivedQty, progress, progressLabel: PROGRESS[progress], totalValue: 0 };
};
/** backend/src/modules/batches/ship.ts `shipmentsOf`. */
const shipmentsOf = (server, batch) => [...server.shipments].filter(([, row]) => row.batchId === batch.id).reverse().map(([id, row]) => {
  const here = server.rounds.filter((round) => row.rounds.includes(round.roundId) && round.batch?.id === batch.id), arrived = here.filter((round) => round.arrivedQty > 0);
  const reason = row.undoneAt ? null : here.length === 0 ? "Бараа нь энэ ачаанаас аль хэдийн гарсан." : arrived.length > 0 ? `${arrived.map((round) => `«${round.name}»`).join(", ")} ирсэн гэж бүртгэгдсэн тул буцаахгүй.` : null;
  return { id, createdAt: row.createdAt, by: "Т. Админ", goods: row.rounds.length, pieces: row.pieces, left: here.length, undoneAt: row.undoneAt, reason };
});
const passenger = (i, stage) => ({
  ...row(i, stage === "IN_TRANSIT" ? "IN_TRANSIT" : "ARRIVED", i % 5 === 1 ? "unpaid" : "paid"), paymentStateLabel: "", batchOmittedAt: null, arrivedPieces: stage === "IN_TRANSIT" ? 0 : 1, handedOverPieces: 0, warehouseArrived: stage !== "IN_TRANSIT", notified: false, handedOver: false, handedOverPartial: false,
});
/** backend/src/lib/smsPreview: илгээх хүмүүс, бичвэрийн хээ. */
export const smsToken = (rows) => createHash("sha256").update(["shop", "order", ...rows.map((entry) => `${entry.orderId}\n${entry.text}`).sort()].join("\n--\n")).digest("hex");

/* --- Бараагаар --- */
const PRODUCTS = ["Хувцасны өлгүүр тавиур", "Үүдний өлгүүртэй гутлын шүүгээ", "Модон ор", "Охидын ягаан куртик"];
const roundOf = (i) => {
  const closed = i % 4 < 2, closeAt = noon(ubDay(closed ? -3 - (i % 40) : 5 + (i % 9)));
  const byVariant = i % 4 === 1 ? [{ selections: {}, size: null, color: null, qty: 18 }] : [["160 см", 21], ["200 см", 12], ["120 см", 13]].map(([size, qty]) => ({ selections: { Хэмжээ: size, Өнгө: "хар" }, size, color: "хар", qty }));
  const qty = sum(byVariant, (entry) => entry.qty);
  return { roundId: `k${i}`, roundNo: 1 + (i % 7), productId: `k${i}`, name: i < 4 ? PRODUCTS[i] : `${PRODUCTS[i % 4]} ${i}`, image: picture, status: closed ? "CLOSED" : "ACTIVE", closed, batch: null, arrivedQty: 0, leadMinDays: 10, leadMaxDays: 15, closeAt, createdAt: noon(ubDay(-20)), daysOpen: 12, daysSinceClose: closed ? 3 : null, sellPrice: 285000, customerCount: 38, orderCount: 39, qty, revenue: qty * 285000, byKind: [{ kind: "Хэмжээ", rows: [{ value: "160 см", qty: 21 }] }], byVariant };
};
const buyersOf = (round) => Array.from({ length: round.customerCount }, (_, i) => {
  const { customer, code, status, statusLabel, paymentState, dueAmount, paymentClaimedAt, createdAt, id } = row(i, round.closed ? "CONFIRMED" : "NEW", ["paid", "claimed", "unpaid"][i % 3]);
  return { orderId: id, code, status, statusLabel, paymentState, dueAmount, paymentClaimedAt, createdAt, customer: round.name === LONG.product ? { ...customer, name: LONG.name } : customer, selections: round.byVariant[i % round.byVariant.length].selections, size: null, color: null, qty: 1 + (i % 2), unitPrice: 285000, total: 285000, cancelled: i === 7, cancelReason: null };
});

/** Хүн, бараа, багц, сонголт, хаяг, банк бүрийг урт болгоно. */
function stretch(server) {
  const customer = (order) => { order.customer = { ...order.customer, name: LONG.name, email: `${"a".repeat(48)}@example.test` }; };
  server.orders.forEach(customer);
  server.deliveries.forEach((entry) => { customer(entry.order); Object.assign(entry, { addressText: LONG.name, khoroo: LONG.name, courierName: entry.courierName && LONG.name }); entry.order.items[0].name = LONG.product; entry.order.note &&= LONG.name; });
  server.payouts.forEach((entry) => Object.assign(entry, { name: LONG.name, bankName: entry.bankName && LONG.name, bankAccountName: entry.bankName && LONG.name, goods: ["Тавиур 000RET", "Тавиур 001RET", "Тавиур 002RET", "Тавиур 003RET"] }));
  server.batches.forEach((batch) => { batch.name = LONG.batch; batch.cargoRef = LONG.batch; batch.products.forEach((product) => { product.name = LONG.product; product.variants.forEach((v) => { v.label = LONG.name; }); }); });
  server.rounds.forEach((round) => { round.name = LONG.product; round.byVariant.forEach((v) => { v.selections = { Хэмжээ: LONG.name }; }); });
}

export function stockServer({ role = "ADMIN", long = false, arrivedCount = 4, deliveries = 6, payouts = 4, batches = 0, riders = 12, rounds = 9, orders = arrived(arrivedCount) } = {}) {
  return adminServer({ role, orders, more: (server, { full, refuse, write }) => {
    Object.assign(server, { goods: new Map(), deliveries: deliveriesOf(deliveries), trips: [], busy: false, refuseTrip: {}, couriers: couriersOf(), payouts: payoutsOf(payouts), batches: batchesOf(batches), riders: new Map(), rounds: Array.from({ length: rounds }, (_, i) => roundOf(i)), shipKeys: new Map(), shipments: new Map(), sms: new Set(), smsExtra: 0, smsDraft: null, smsReply: null, slow: {} });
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
    const ridersOf = (batch) => {
      if (!server.riders.has(batch.id)) server.riders.set(batch.id, Array.from({ length: riders }, (_, i) => { const order = passenger(i, batch.stage); if (long) order.customer.name = LONG.name; return order; }));
      return server.riders.get(batch.id);
    };
    const smsRows = (batch, text) => [...ridersOf(batch).filter((order) => !order.batchOmittedAt), ...Array.from({ length: server.smsExtra }, (_, i) => passenger(500 + i, batch.stage))].filter((order) => !server.sms.has(order.id))
      .map((order) => ({ orderId: order.id, customerId: order.customer.id, name: order.customer.name, phone: order.customer.phone, orders: [{ id: order.id, goods: `Бараа ${order.id}`, orderedAt: order.createdAt }], text: (text || "itgel {utas} бараа ирлээ.").replaceAll("{utas}", order.customer.phone), chars: 30, segments: 1 }));
    const smsPreview = (batch, text) => {
      const recipients = smsRows(batch, text);
      const draft = { sender: "144773", channel: "shop", template: false, priceEach: 55, lowBalance: false, recipients, skipped: [...server.sms].map((id) => ({ orderId: id, customerId: `c-${id}`, name: `Илгээсэн ${id}`, phone: "99001122", orders: [{ id, goods: `Бараа ${id}`, orderedAt: noon(ubDay()) }], kind: "already_sent", reason: "Аль хэдийн илгээсэн", status: "sent" })), previewToken: smsToken(recipients) };
      return server.smsDraft?.(draft) ?? draft;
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
      const stateOf = (round) => round.state ?? (round.batch ? "transit" : round.closed ? "waiting" : "open"), viewOf = (round) => ({ ...round, state: stateOf(round) });
      if (path === "/admin/orders/by-product/dates") return reply(server.rounds.filter((round) => !query.get("state") || stateOf(round) === query.get("state")).map((round) => { const [year, month, date] = round.closeAt.slice(0, 10).split("-").map(Number); return { date: round.closeAt.slice(0, 10), year, month, day: date, count: 1 }; }).filter((row, i, all) => all.findIndex((other) => other.date === row.date) === i));
      if (path === "/admin/orders/by-product") {
        const text = (query.get("q") ?? "").toLowerCase(), size = Number(query.get("pageSize")), page = Number(query.get("page")), days = (query.get("days") ?? "").split(",").filter(Boolean).map(Number);
        const found = server.rounds.filter((round) => round.name.toLowerCase().includes(text) && (!query.get("month") || Number(round.closeAt.slice(5, 7)) === Number(query.get("month"))) && (days.length === 0 || days.includes(Number(round.closeAt.slice(8, 10))))).map(viewOf);
        const list = found.filter((round) => !query.get("state") || round.state === query.get("state")), counts = Object.fromEntries(["open", "waiting", "transit"].map((state) => [state, found.filter((round) => round.state === state).length]));
        return reply(list.slice((page - 1) * size, page * size), { total: list.length, page, pageSize: size, pages: Math.max(1, Math.ceil(list.length / size)), counts });
      }
      /* Замд болгох. Дүрэм нь backend/src/modules/batches/ship.ts-тэй ижил: тоо зөрвөл юу ч өөрчлөхгүй, ижил түлхүүрт анхны хариу. */
      if (path === "/admin/batches/ship") return write(() => {
        if (!full) return denied;
        if (server.shipKeys.has(key)) return { status: 201, body: { data: server.shipKeys.get(key) } };
        const own = body.rounds.map((row) => ({ seen: row, round: server.rounds.find((round) => round.roundId === row.roundId) }));
        const busy = own.filter(({ round }) => stateOf(round) !== "waiting");
        if (busy.length > 0) return refuse(409, `Замд болгоогүй. ${busy.map(({ round }) => `«${round.name}»: аль хэдийн «${round.batch?.name}»-нд орсон`).join(". ")}.`, { code: "NOT_SHIPPABLE", rounds: [] });
        const label = (selections) => Object.values(selections).filter(Boolean).join(", ");
        const count = (variants, name) => sum(variants.filter((entry) => label(entry.selections) === name), (entry) => entry.qty);
        const changes = own.flatMap(({ seen, round }) => [...new Set(round.byVariant.map((variant) => label(variant.selections)))].flatMap((name) => { const was = count(seen.variants, name), now = count(round.byVariant, name); return was === now ? [] : [{ roundId: round.roundId, name: round.name, label: name, seen: was, now }]; }));
        if (changes.length > 0) return refuse(409, "Хэвлэснээс хойш тоо өөрчлөгдсөн. Замд болгоогүй.", { code: "COUNT_CHANGED", changes });
        const old = body.batchId && server.batches.find((batch) => batch.id === body.batchId), batch = old || batchOf(`s${server.shipKeys.size + 1}`, body.name, "IN_TRANSIT", [], { etaFrom: body.etaFrom && noon(body.etaFrom), etaTo: body.etaTo && noon(body.etaTo) });
        if (!old) server.batches.unshift(batch);
        for (const { round } of own) round.batch = { id: batch.id, name: batch.name, etaFrom: batch.etaFrom, etaTo: batch.etaTo };
        const result = { shipmentId: `sh${server.shipKeys.size + 1}`, batch: { id: batch.id, name: batch.name, etaFrom: batch.etaFrom, etaTo: batch.etaTo }, rounds: own.length, pieces: sum(own, ({ round }) => round.qty), orders: own.length };
        server.shipKeys.set(key, result);
        server.shipments.set(result.shipmentId, { batchId: batch.id, createdBatch: !old, rounds: own.map(({ round }) => round.roundId), pieces: result.pieces, createdAt: new Date().toISOString(), undoneAt: null });
        return { status: 201, body: { data: result } };
      });
      const undone = /^\/admin\/batches\/shipments\/(\w+)\/undo$/.exec(path);
      if (undone) return write(() => {
        const shipment = server.shipments.get(undone[1]), own = server.rounds.filter((round) => shipment.rounds.includes(round.roundId) && round.batch?.id === shipment.batchId), here = own.filter((round) => round.arrivedQty > 0);
        if (here.length > 0) return refuse(409, `«${here[0].name}» ирсэн гэж бүртгэгдсэн тул буцаахгүй.`, { code: "ALREADY_ARRIVED" });
        for (const round of own) round.batch = null;
        shipment.undoneAt = new Date().toISOString();
        const batchRemoved = shipment.createdBatch && !server.rounds.some((round) => round.batch?.id === shipment.batchId);
        if (batchRemoved) server.batches = server.batches.filter((batch) => batch.id !== shipment.batchId);
        return { body: { data: { rounds: own.length, batchRemoved, already: false } } };
      });
      const round = /^\/admin\/rounds\/(k\w+)\/orders$/.exec(path);
      if (round) {
        const own = server.rounds.find((entry) => entry.roundId === round[1]), list = buyersOf(own);
        return reply({ round: { id: own.roundId, roundNo: own.roundNo, productId: own.productId, name: own.name, sellPrice: own.sellPrice, costPrice: 0, status: own.status, closeAt: own.closeAt, closed: own.closed, daysOpen: 12, daysSinceClose: own.daysSinceClose }, summary: { customerCount: own.customerCount, orderCount: own.orderCount, qty: own.qty, revenue: own.revenue, profit: 0, unpaidCount: 20, cancelledCount: 1, byStatus: {}, byVariant: own.byVariant, byKind: own.byKind }, orders: list });
      }
      /* Багц */
      if (path === "/admin/batches" && method === "GET") {
        const text = (query.get("q") ?? "").toLowerCase(), size = Number(query.get("pageSize") ?? 20), page = Number(query.get("page") ?? 1);
        const all = server.batches.filter((batch) => batch.name.toLowerCase().includes(text) && (!query.get("stage") || batch.stage === query.get("stage"))).map((batch) => ({ ...batchView(batch), orderCount: ridersOf(batch).length }));
        const list = all.filter((batch) => !query.get("progress") || batch.progress === query.get("progress"));
        const summary = Object.fromEntries(Object.keys(PROGRESS).map((key) => [key, all.filter((batch) => batch.progress === key).length]));
        return reply(list.slice((page - 1) * size, page * size), { total: list.length, page, pageSize: size, pages: Math.max(1, Math.ceil(list.length / size)), summary });
      }
      if (path === "/admin/batches") return write(() => { const batch = batchOf("bn", body.name, "IN_TRANSIT", [], { cargoRef: body.cargoRef ?? null, createdAt: new Date().toISOString() }); server.batches.unshift(batch); return { status: 201, body: { data: batchView(batch) } }; });
      if (path === "/admin/batches/eligible-months") return reply([{ year: 2026, month: 12, key: "2026-12", count: 2 }]);
      if (path === "/admin/batches/eligible-rounds") return reply([{ ...goods("n1", "Ханын толь", []), orderedQty: 4, customerCount: 4 }, { ...goods("n2", "Ширээний чийдэн", []), orderedQty: 6, customerCount: 5 }]);
      const at = /^\/admin\/batches\/(\w+)(\/.*)?$/.exec(path), batch = at && server.batches.find((entry) => entry.id === at[1]);
      if (!batch) return null;
      const rest = at[2] ?? "", spot = (line) => batch.products.find((product) => product.roundId === line.roundId)?.variants.find((v) => JSON.stringify(v.selections) === JSON.stringify(line.selections));
      if (rest === "" && method === "GET") {
        const own = query.get("slim") ? [] : ridersOf(batch);
        return reply({ ...batchView(batch), products: batch.products, arrivalNotes: batch.notes, shipments: shipmentsOf(server, batch), orders: own.filter((order) => !order.batchOmittedAt), omittedOrders: own.filter((order) => order.batchOmittedAt), totalCargo: 0, totalDue: 0 });
      }
      if (rest === "") return write(() => { Object.assign(batch, body); const view = batchView(batch); return { body: { data: { id: view.id, name: view.name, stage: view.stage, stageLabel: view.stageLabel, deadline: view.deadline, closedAt: null, weightKg: view.weightKg, etaFrom: view.etaFrom, etaTo: view.etaTo, cargoRef: view.cargoRef } } }; });
      if (rest === "/audit") return reply([{ id: "l1", actor: "admin:Т. Админ", action: "BATCH_ARRIVAL", entity: "Batch", entityId: batch.id, before: null, after: { allocated: 3, lines: [{ selections: { Өнгө: "хар" }, addQty: 3, arrivedQty: 8 }], allocations: [{ orderCode: "PH-001ABC", add: 3 }] }, title: null, createdAt: noon(ubDay(-1)) }]);
      if (rest === "/advance") return write(() => { if (body?.from && body.from !== batch.stage) return refuse(409, "Багц аль хэдийн өөр шатанд байна."); batch.stage = NEXT[batch.stage]; return { body: { data: batchView(batch) } }; });
      if (rest === "/stage/revert") return write(() => { batch.stage = BACK[batch.stage]; return { body: { data: batchView(batch) } }; });
      if (rest === "/arrivals/preview") return write(() => ({ body: { data: {
        fifoNote: "Түрүүлж захиалсан захиалгад эхлээд хуваарилна. Энэ дарааллыг өөрчлөхгүй.",
        lines: body.lines.map((line) => { const v = spot(line); return { ...line, label: v.label === "Үндсэн" ? "" : v.label, currentArrived: v.arrivedQty, orderedQty: v.orderedQty, allocations: Array.from({ length: line.addQty }, (_, i) => ({ orderId: `o${i}`, name: NAMES[i % NAMES.length], add: 1, remainingAfter: i === line.addQty - 1 && i % 2 ? 1 : 0, fullyArrived: !(i === line.addQty - 1 && i % 2) })), stillWaiting: line.addQty < v.remainingQty ? [{ orderId: "o9", name: "Б. Есүй", remaining: v.remainingQty - line.addQty }] : [] }; }),
        expected: body.lines.map((line) => ({ roundId: line.roundId, selections: line.selections, arrivedQty: spot(line).arrivedQty })),
      } } }));
      if (rest === "/arrivals") return write(() => {
        const stale = body.seen?.find((line) => spot(line).arrivedQty !== line.arrivedQty);
        if (stale) return refuse(409, `Өөр ажилтан энэ хооронд тоог өөрчилсөн: одоо ${spot(stale).arrivedQty} ирсэн байна. Шалгаад дахин хадгална уу.`);
        let allocated = 0, released = 0;
        for (const line of body.lines) { const v = spot(line), next = line.addQty != null ? v.arrivedQty + line.addQty : line.arrivedQty; if (next > v.arrivedQty) allocated += next - v.arrivedQty; else released += v.arrivedQty - next; v.arrivedQty = next; v.remainingQty = v.orderedQty - next; }
        return { body: { data: { allocated, released, unused: 0, ordersArrived: allocated, ordersReverted: released } } };
      });
      if (rest === "/cargo-fees") return write(() => { for (const own of body.items) { const product = batch.products.find((entry) => entry.roundId === own.roundId); product.cargoFee = own.cargoFee; for (const line of own.variants ?? []) spot({ roundId: own.roundId, ...line }).cargoFee = line.cargoFee; } return { body: { data: { saved: body.items.length, ordersUpdated: 7 } } }; });
      const product = /^\/products\/(\w+)$/.exec(rest);
      if (product) return write(() => { batch.products = batch.products.filter((entry) => entry.roundId !== product[1]); return { body: { data: { removed: true, unlinked: true } } }; });
      if (rest === "/products") return write(() => { const added = body.roundIds.map((id) => goods(id, id === "n1" ? "Ханын толь" : "Ширээний чийдэн", [variant("Үндсэн", 4, 0)])); batch.products.push(...added); return { status: 201, body: { data: added } }; });
      const rider = /^\/orders\/(\w+)\/(omit|reinstate)$/.exec(rest);
      if (rider) return write(() => { ridersOf(batch).find((order) => order.id === rider[1]).batchOmittedAt = rider[2] === "omit" ? noon(ubDay()) : null; return { body: { data: { omitted: rider[2] === "omit" } } }; });
      if (rest === "/arrival-sms/preview") return reply(smsPreview(batch, body?.commonText));
      if (rest === "/arrival-sms") return write(() => {
        const now = smsRows(batch, body.commonText), own = body.orderIds ? now.filter((entry) => body.orderIds.includes(entry.orderId)) : now;
        if (body.previewToken !== smsToken(own)) return refuse(409, "Хүлээн авагч эсвэл бичвэр өөрчлөгдсөн. Дахин шалгана уу.");
        const go = body.orderId ? own.filter((entry) => entry.orderId === body.orderId) : own;
        for (const entry of go) server.sms.add(entry.orderId);
        return { body: { data: { sent: go.length, skipped: 0, pending: go.length, failed: [], spent: go.length * 55, ...server.smsReply?.(go) } } };
      });
      return null;
    };
  } });
}
