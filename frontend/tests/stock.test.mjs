import assert from "node:assert/strict";
import { test } from "node:test";
import "./helpers/tsImports.mjs";

const { dayAfter, parseDays, parseMonth, shiftMonth } = await import("../lib/month.ts");
const { fromCount } = await import("../lib/format.ts");
const { formatPlaceLine, placeZone } = await import("../lib/locations.ts");
const { sameRecipients } = await import("../lib/smsConfirm.ts");
const { currentPayoutDay, groupReturns, maskAccount } = await import("../features/returns/utils.ts");
const { areasText, courierKey, filterDeliveries, groupByCourier, NO_COURIER, printable, waitingPlaces } = await import("../features/deliveries/utils.ts");
const { deliveriesHtml } = await import("../lib/printing/printDeliveries.ts");
const { addedLines, correctedLines, draftKey, draftValid, fullDraft } = await import("../features/batches/arrivals.ts");
const { createReadGuard } = await import("../lib/readGuard.ts");
const { progressLine, smsStage, unpaidQty } = await import("../features/batches/stage.ts");
const { closingText } = await import("../features/orders/productOrderView.ts");
const { customerTarget, dueParts, orderTarget } = await import("../features/handover/target.ts");

test("сар, өдөр URL-аас: буруу утгыг хаяна, сар солих жил дамжина", () => {
  assert.deepEqual(parseMonth("2026-03", "2026-12-24"), { year: 2026, month: 3, key: "2026-03" });
  for (const raw of ["", "2026-13", "26-3", "2026-3", "<x>"]) assert.equal(parseMonth(raw, "2026-12-24").key, "2026-12");
  assert.equal(shiftMonth("2026-12", 1), "2027-01");
  assert.equal(shiftMonth("2026-01", -1), "2025-12");
  assert.equal(dayAfter("2026-12-30", 3), "2027-01-02");
  assert.deepEqual(parseDays("2026-12-20,2026-12-10,2026-12-20,no,2026-99-99"), ["2026-12-10", "2026-12-20"]);
});

test("тооны «-аас» нөхцөл", () => {
  assert.deepEqual([1, 2, 3, 4, 6, 7, 9, 10, 12, 20, 40, 50, 100].map(fromCount), ["1-ээс", "2-оос", "3-аас", "4-өөс", "6-аас", "7-оос", "9-өөс", "10-аас", "12-оос", "20-иос", "40-өөс", "50-иас", "100-аас"]);
});

test("Сүхбаатар дүүрэг аймаг болж харагдахгүй, аймаг нь хэвээр", () => {
  assert.equal(placeZone("Сүхбаатар"), "city");
  assert.equal(formatPlaceLine("Сүхбаатар", "8-р хороо"), "Сүхбаатар, 8-р хороо");
  assert.equal(placeZone("Сүхбаатар аймаг"), "aimag");
  assert.equal(formatPlaceLine("Архангай аймаг", "1-р сум"), "Архангай аймаг, 1-р сум");
});

test("SMS: асуултад харсан хүмүүс, бичвэртэй яг ижил үед л явна", () => {
  const a = { orderId: "o1", text: "ирлээ" }, b = { orderId: "o2", text: "ирлээ" };
  assert.ok(sameRecipients([a, b], [b, a]));
  assert.ok(!sameRecipients([a], [a, b]), "нэг хүн нэмэгдсэн");
  assert.ok(!sameRecipients([a, b], [a]));
  assert.ok(!sameRecipients([a], [{ ...a, text: "өөр" }]));
});

test("буцаалт: одоогийн өдөр, дансны товчлол, барааны нэгтгэл", () => {
  const days = ["2026-12-10", "2026-12-20", "2026-12-30"];
  assert.equal(currentPayoutDay(days, "2026-12-24"), "2026-12-20");
  assert.equal(currentPayoutDay(days, "2026-12-20"), "2026-12-20");
  assert.equal(currentPayoutDay(days, "2026-12-03"), "2026-12-10");
  assert.equal(currentPayoutDay(days, "2027-02-01"), "2026-12-30");
  assert.equal(currentPayoutDay([], "2026-12-03"), "");
  assert.equal(maskAccount("5012344417"), "50•• •• 4417");
  assert.equal(maskAccount("12345"), "12345");
  const row = (name, qty, size) => ({ productId: name, name, qty, amount: qty * 100, selections: { Хэмжээ: size }, size, color: null });
  assert.deepEqual(groupReturns([row("Б", 1, "S"), row("А", 2, "M"), row("Б", 3, "L")]).map((group) => [group.name, group.qty, group.amount, group.variants.length]), [["А", 2, 200, 1], ["Б", 4, 400, 2]]);
});

test("хүргэлт: шүүлт, хэвлэх жагсаалт", () => {
  const row = (id, status, extra = {}) => ({ id, status, district: "Баянзүрх", khoroo: null, addressText: "5-р байр", courierName: null, order: { code: `PH-${id}`, customer: { name: "Болд", phone: "99112233" } }, ...extra });
  const rows = [row("1", "PENDING"), row("2", "DELIVERED"), row("3", "ASSIGNED", { district: "Архангай аймаг", courierName: " Б. Жолооч " })];
  const ids = (filter) => filterDeliveries(rows, { status: "", zone: "", q: "", ...filter }, placeZone).map((entry) => entry.id).join("");
  assert.equal(ids({}), "123");
  assert.equal(ids({ status: "OPEN" }), "13");
  assert.equal(ids({ zone: "aimag" }), "3");
  assert.equal(ids({ q: "жолооч" }), "3");
  assert.deepEqual(printable(rows).map((entry) => entry.id), ["1", "3"]);
  assert.deepEqual(printable([rows[1]]).map((entry) => entry.id), ["2"]);
});

const drop = (code, extra = {}) => ({ id: code, status: "PENDING", overdue: false, scheduledDay: "2026-12-27T00:00:00.000Z", district: "Баянгол", khoroo: null, addressText: null, courierId: null, courierName: null, courierManual: false, order: { code, note: null, items: [], customer: { name: "Сарнай", phone: "99112233" } }, ...extra });
const by = (id, name) => ({ courierId: id, courierName: name, status: "ASSIGNED" });

test("хүргэгчээр бүлэглэх: нэрээр, хуваарилаагүй нь төгсгөлд; өмнө бичсэн нэр тусдаа; хүргэгчгүй газрын тоо", () => {
  const rows = [drop("1"), drop("2", by("k2", "Өлзий")), drop("3", by("k1", "Орхон")), drop("4", { courierName: " Хуучин " }), drop("5", { district: "Архангай" }), drop("6", { district: "Архангай аймаг" }), drop("7", { status: "DELIVERED" })];
  assert.deepEqual(groupByCourier(rows, [{ id: "k9", name: "Яримаа" }]).map((group) => [group.key, group.name, group.rows.length]), [["k1", "Орхон", 1], ["k2", "Өлзий", 1], ["name:Хуучин", "Хуучин", 1], ["k9", "Яримаа", 0], [NO_COURIER, "Хуваарилаагүй", 4]]);
  assert.equal(courierKey(rows[3]), "name:Хуучин");
  assert.deepEqual(waitingPlaces(rows), [{ place: "Архангай аймаг", count: 2 }, { place: "Баянгол", count: 1 }]);
  assert.equal(areasText(["Сүхбаатар", "Ховд аймаг", "Увс аймаг"], ["Ховд аймаг", "Увс аймаг"]), "Сүхбаатар, бүх аймаг");
  assert.equal(areasText(["Сүхбаатар", "Сүхбаатар аймаг"], ["Сүхбаатар аймаг", "Увс аймаг"]), "Сүхбаатар, Сүхбаатар аймаг");
});

test("хэвлэлт: хүргэгч бүр тусдаа хуудас, нэр, өдөр, нийт тоо; дүүрэг, хороо тоогоороо; хоцорсон тэмдэгтэй", () => {
  const rows = [
    drop("PH-B10", { ...by("k1", "Болд"), khoroo: "10-р хороо" }), drop("PH-D1", by("k2", "Дорж")), drop("PH-B2", { ...by("k1", "Болд"), khoroo: "2-р хороо", overdue: true, scheduledDay: "2026-12-25T00:00:00.000Z" }),
    drop("PH-BA", { ...by("k1", "Болд"), district: "Сүхбаатар аймаг", khoroo: "1-р сум" }), drop("PH-BS", { ...by("k1", "Болд"), district: "Сүхбаатар", khoroo: "3" }), drop("PH-N"),
  ];
  const html = deliveriesHtml(rows, { days: ["2026-12-27"] }, "2026-12-27T04:00:00.000Z"), pages = html.split('<section class="courier">').slice(1);
  assert.deepEqual(pages.map((page) => /<h1>(.*?)<\/h1>/.exec(page)[1]), ["Болд", "Дорж", "Хуваарилаагүй"]);
  assert.match(html, /\.courier \{ break-before: page;/);
  assert.match(pages[0], /<div class="sub">12-р сарын 27 · 4 хүргэлт, үүнээс 1 хоцорсон · /);
  assert.match(pages[1], /12-р сарын 27 · 1 хүргэлт · /);
  assert.deepEqual([...pages[0].matchAll(/<span class="code">(.*?)<\/span>/g)].map((m) => m[1]), ["PH-B2", "PH-B10", "PH-BS", "PH-BA"]);
  assert.deepEqual([...pages[0].matchAll(/<span class="idx">(.*?)<\/span>/g)].map((m) => m[1]), ["1", "2", "3", "4"]);
  assert.deepEqual([...html.matchAll(/<span class="late">/g)].length, 1);
  assert.match(pages[0], /Сүхбаатар аймаг, 1-р сум/);
  assert.ok(!deliveriesHtml(rows.slice(1, 2)).includes("Болд"));
});

test("ирэлт: зөвхөн бичсэн мөр явна, бутархайг чимээгүй хаяхгүй, багасгасныг мэднэ", () => {
  const variant = (key, orderedQty, arrivedQty) => ({ key, label: key, selections: { Өнгө: key }, orderedQty, arrivedQty, remainingQty: orderedQty - arrivedQty });
  const product = { roundId: "r1", variants: [variant("хар", 12, 8), variant("цагаан", 5, 5)] };
  const batch = { products: [product] };
  const black = draftKey(product, product.variants[0]), white = draftKey(product, product.variants[1]);
  assert.deepEqual(addedLines(batch, { [black]: "3", [white]: "0" }), [{ roundId: "r1", selections: { Өнгө: "хар" }, addQty: 3 }]);
  assert.deepEqual(fullDraft(batch), { [black]: "4" });
  assert.equal(draftValid({ [black]: "3.5" }), false);
  assert.equal(draftValid({ [black]: "" }), true);
  assert.deepEqual(correctedLines(batch, { [black]: "8" }), { lines: [], seen: [], less: false });
  assert.equal(correctedLines(batch, { [black]: "9" }).less, false);
  // `seen` — дэлгэц дээр харсан тоо: өөр ажилтан өөрчилсөн бол сервер татгалзана.
  assert.deepEqual(correctedLines(batch, { [white]: "4" }), { lines: [{ roundId: "r1", selections: { Өнгө: "цагаан" }, arrivedQty: 4 }], seen: [{ roundId: "r1", selections: { Өнгө: "цагаан" }, arrivedQty: 5 }], less: true });
  // Хоосолсон нүд 0 биш: ирсэн барааг андуурч буцаахгүй.
  assert.deepEqual(correctedLines(batch, { [white]: "" }).lines, []);
});

test("багцын байдал нэг үгээр", () => {
  assert.deepEqual(progressLine({ progress: "partial", remainingQty: 23 }), { text: "23 ш дутуу", tone: "warn" });
  assert.deepEqual(progressLine({ progress: "mismatch", unlinkedQty: 3 }), { text: "Зөрүүтэй, 3 ш холбоогүй", tone: "danger" });
  assert.equal(progressLine({ progress: "complete" }).text, "Бүрэн ирсэн");
  // Хуучин «Цуглуулж байна» шаттай багцад сервер SMS-ийн жагсаалт өгөхгүй: асуух ч хэрэггүй.
  assert.deepEqual(["COLLECTING", "IN_TRANSIT", "AT_WAREHOUSE", "DONE"].map(smsStage), [false, false, true, true]);
});

test("бараа хэзээ хаагдахыг өдөр, цагаар", () => {
  const now = new Date("2026-12-24T00:00:00Z"), label = () => "12-р сарын 20";
  assert.equal(closingText({ closed: true, closeAt: "2026-12-20T00:00:00Z" }, label, now), "12-р сарын 20-нд хаагдсан");
  assert.equal(closingText({ closed: false, closeAt: "2026-12-29T05:00:00Z" }, label, now), "5 өдрийн дараа хаагдана");
  assert.equal(closingText({ closed: false, closeAt: "2026-12-24T06:30:00Z" }, label, now), "6 цагийн дараа хаагдана");
  assert.equal(closingText({ closed: false, closeAt: null }, label, now), "Бэлэн бараа");
});

const item = (id, extra = {}) => ({ id, name: "Ус буцалгагч", selections: { Өнгө: "Цэнхэр" }, size: null, color: null, qty: 3, arrivedQty: 3, handedOverQty: 1, pickableQty: 2, waitingQty: 0, itemStatus: "arrived", cancelled: false, fulfilment: null, ...extra });
const order = (extra = {}) => ({ id: "o1", code: "PH-ABC123", status: "ARRIVED", customer: { name: "Болд", phone: "99112233" }, subtotal: 100, paidAmount: 100, dueAmount: 0, deliveryFee: 0, storageFee: 0, cargoFee: 0, canHandOver: true, blockReason: null, pickableItemIds: ["a"], items: [item("a"), item("b", { fulfilment: "DELIVERY" }), item("c", { pickableQty: 0, arrivedQty: 0, waitingQty: 3, handedOverQty: 0, itemStatus: "waiting" }), item("d", { cancelled: true })], ...extra });

test("олголт: серверийн зөвшөөрсөн мөр л өгөгдөнө", () => {
  const lines = (value) => orderTarget(order(value)).lines.map((line) => [line.id, line.ready, line.give, line.waiting]);
  assert.deepEqual(lines(), [["a", true, true, 0], ["b", false, false, 0], ["c", false, false, 3], ["d", false, false, 0]]);
  assert.equal(orderTarget(order({ dueAmount: 18, cargoFee: 18, canHandOver: false })).lines[0].give, false, "үлдэгдэлтэй");
  assert.equal(orderTarget(order({ canHandOver: false, isLeasing: true, leasingFeePaid: true, leasingPrincipalDue: 60 })).leasingDue, 60);
  const person = customerTarget({ id: "c", name: "Болд", phone: null, email: null, totals: { items: 2, waiting: 0, arrived: 2, handedOver: 0, dueAmount: 18 }, orders: [], items: [{ ...item("a"), orderCode: "PH-1", canPick: true }, { ...item("b"), orderCode: "PH-2", canPick: false }] });
  assert.deepEqual(person.lines.map((line) => [line.orderCode, line.ready, line.give]), [["PH-1", true, true], ["PH-2", true, false]]);
});

test("олголт: юуны төлбөр дутууг нэрлэнэ", () => {
  const due = (extra) => dueParts([{ code: "PH-1", subtotal: 100, paidAmount: 100, dueAmount: 18, shopDueAmount: 18, deliveryFee: 0, storageFee: 0, cargoFee: 0, ...extra }]);
  assert.equal(due({ cargoFee: 18 }), "Карго");
  assert.equal(due({ cargoFee: 10, storageFee: 8 }), "Карго, Агуулахын хураамж");
  assert.equal(due({ paidAmount: 40, dueAmount: 60, shopDueAmount: 60 }), "Барааны үлдэгдэл");
  assert.equal(due({ shopDueAmount: 0, cargoFee: 18 }), "Үлдэгдэл");
});

test("шинэ агуулга гармагц дарагдсан давхар даралт батлахгүй", () => {
  let now = 1_000;
  const guard = createReadGuard(800, () => now);
  assert.ok(guard.ready(), "анх нээлттэй");
  guard.arm();
  now += 799;
  assert.ok(!guard.ready());
  now += 1;
  assert.ok(guard.ready());
});

test("төлбөр дутуу тул багцад ороогүй ширхэг", () => {
  const batch = (linkedQty, ...orderedQty) => ({ linkedQty, products: orderedQty.map((qty) => ({ orderedQty: qty })) });
  assert.equal(unpaidQty(batch(0, 6)), 6);
  assert.equal(unpaidQty(batch(5, 4, 2)), 1);
  assert.equal(unpaidQty(batch(6, 4, 2)), 0);
  assert.equal(unpaidQty(batch(7, 4)), 0);
});
