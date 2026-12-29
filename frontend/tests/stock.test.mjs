import assert from "node:assert/strict";
import { test } from "node:test";
import "./helpers/tsImports.mjs";

const { dayAfter, parseDays, parseMonth, shiftMonth } = await import("../lib/month.ts");
const { fromCount } = await import("../lib/format.ts");
const { formatPlaceLine, placeZone } = await import("../lib/locations.ts");
const { sameRecipients } = await import("../lib/smsConfirm.ts");
const { currentPayoutDay, groupReturns, maskAccount } = await import("../features/returns/utils.ts");
const { areasText, courierKey, groupByCourier, NO_COURIER } = await import("../features/deliveries/utils.ts");
const { ageOf, ageText, asPrintable, findDeliveries, givable, giveBody, hoursSince, leftOutText, reprintTitle, stillOut, tripGroups } = await import("../features/deliveries/stages.ts");
const { deliveriesHtml } = await import("../lib/printing/printDeliveries.ts");
const { addedLines, correctedLines, draftKey, draftValid, fullDraft } = await import("../features/batches/arrivals.ts");
const { createReadGuard } = await import("../lib/readGuard.ts");
const { progressLine, smsStage, unpaidQty } = await import("../features/batches/stage.ts");
const { closingText } = await import("../features/orders/productOrderView.ts");
const { counterWays, duesOf, payableLines, seesCashbox } = await import("../features/handover/counter.ts");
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

const drop = (code, extra = {}) => ({ id: code, status: "PENDING", scheduledDay: "2026-12-27T00:00:00.000Z", district: "Баянгол", khoroo: null, addressText: null, courierId: null, courierName: null, courierManual: false, order: { code, note: null, items: [], customer: { name: "Сарнай", phone: "99112233" } }, ...extra });
const by = (id, name) => ({ courierId: id, courierName: name, status: "ASSIGNED" });

test("хүргэгчээр бүлэглэх: нэрээр, хуваарилаагүй нь төгсгөлд; өмнө бичсэн нэр тусдаа", () => {
  const rows = [drop("1"), drop("2", by("k2", "Өлзий")), drop("3", by("k1", "Орхон")), drop("4", { courierName: " Хуучин " }), drop("5", { district: "Архангай" }), drop("6", { district: "Архангай аймаг" }), drop("7", { status: "DELIVERED" })];
  assert.deepEqual(groupByCourier(rows, [{ id: "k9", name: "Яримаа" }]).map((group) => [group.key, group.name, group.rows.length]), [["k1", "Орхон", 1], ["k2", "Өлзий", 1], ["name:Хуучин", "Хуучин", 1], ["k9", "Яримаа", 0], [NO_COURIER, "Хуваарилаагүй", 4]]);
  assert.equal(courierKey(rows[3]), "name:Хуучин");
  assert.equal(areasText(["Сүхбаатар", "Ховд аймаг", "Увс аймаг"], ["Ховд аймаг", "Увс аймаг"]), "Сүхбаатар, бүх аймаг");
  assert.equal(areasText(["Сүхбаатар", "Сүхбаатар аймаг"], ["Сүхбаатар аймаг", "Увс аймаг"]), "Сүхбаатар, Сүхбаатар аймаг");
});

test("хэвлэлт: хүргэгч бүр тусдаа хуудас, нэр, өдөр, нийт тоо; дүүрэг, хороо тоогоороо", () => {
  const rows = [
    drop("PH-B10", { ...by("k1", "Болд"), khoroo: "10-р хороо" }), drop("PH-D1", by("k2", "Дорж")), drop("PH-B2", { ...by("k1", "Болд"), khoroo: "2-р хороо" }),
    drop("PH-BA", { ...by("k1", "Болд"), district: "Сүхбаатар аймаг", khoroo: "1-р сум" }), drop("PH-BS", { ...by("k1", "Болд"), district: "Сүхбаатар", khoroo: "3" }), drop("PH-N"),
  ];
  const html = deliveriesHtml(rows, { days: ["2026-12-27"] }, "2026-12-27T04:00:00.000Z"), pages = html.split('<section class="courier">').slice(1);
  assert.deepEqual(pages.map((page) => /<h1>(.*?)<\/h1>/.exec(page)[1]), ["Болд", "Дорж", "Хуваарилаагүй"]);
  assert.match(html, /\.courier \{ break-before: page;/);
  assert.match(pages[0], /<div class="sub">12-р сарын 27 · 4 хүргэлт · /);
  assert.match(pages[1], /12-р сарын 27 · 1 хүргэлт · /);
  // Байр сууриар нь: 2-р, 10-р хороо, Сүхбаатар дүүрэг, аймаг. Дотоод код цаасанд гарахгүй.
  assert.deepEqual([...pages[0].matchAll(/<article class="card">[^]*?<div class="addr">(.*?)<\/div>/g)].map((m) => /\d+/.exec(m[1])[0]), ["2", "10", "3", "1"]);
  assert.ok(!html.includes("PH-"));
  assert.deepEqual([...pages[0].matchAll(/<span class="idx">(.*?)<\/span>/g)].map((m) => m[1]), ["1", "2", "3", "4"]);
  assert.ok(!html.includes("Дахин хэвлэсэн"));
  assert.match(pages[0], /Сүхбаатар аймаг, 1-р сум/);
  assert.ok(!deliveriesHtml(rows.slice(1, 2)).includes("Болд"));
});

const staged = (id, extra = {}) => ({ id, stage: "prepare", chosenAt: "2026-12-24T03:00:00.000Z", givenAt: null, deliveredAt: null, batchId: null, courierId: "k1", courierName: "Болд", courierManual: false, door: id, district: "Баянгол", khoroo: "4", addressText: "5-р байр", ...extra, order: { id: `o${id}`, code: `PH-${id}`, status: "ARRIVED", dueAmount: 0, shopDueAmount: 0, cargoFee: 0, note: null, customer: { name: "Сарнай", phone: "99112233" }, items: [{ itemId: `${id}-1`, name: "Сандал", qty: 2, selections: {}, size: null, color: null, image: null }], ...extra.order } });

test("хүргэлтийн тооллого: сонгосон яг цагаас, 48 цагаас шар, 72 цагаас улаан", () => {
  const chosen = "2026-12-24T03:00:00.000Z", after = (hours, minutes = 0) => Date.parse(chosen) + (hours * 60 + minutes) * 60_000;
  assert.deepEqual([[0, 0], [0, 59], [1, 0], [47, 59], [48, 0], [71, 59], [72, 0], [100, 0]].map(([h, m]) => { const hours = hoursSince(chosen, after(h, m)); return [hours, ageOf(hours)]; }),
    [[0, "ok"], [0, "ok"], [1, "ok"], [47, "ok"], [48, "warn"], [71, "warn"], [72, "late"], [100, "late"]]);
  assert.equal(hoursSince(chosen, after(0) - 5_000), 0, "төхөөрөмжийн цаг хоцорсон ч сөрөг гарахгүй");
  assert.deepEqual([0, 1, 73].map(ageText), ["1 цаг болоогүй", "1 цаг болсон", "73 цаг болсон"]);
});

test("жолоочид өгөх: хүргэгчгүй, төлбөр дутуу нь орохгүй, яг хэвлэсэн ширхэг, хаяг илгээнэ", () => {
  const owing = { order: { shopDueAmount: 5000 } };
  const rows = [staged("a"), staged("b", { courierId: null, courierName: null }), staged("c", { courierId: null, courierName: "Хуучин" }), staged("d", owing), staged("e", { courierId: null, courierName: null, ...owing })];
  assert.equal(leftOutText(rows), "хүргэгчгүй 1, төлбөр дутуу 2 нь орохгүй");
  assert.deepEqual([leftOutText(rows.slice(0, 2)), leftOutText(rows.slice(3)), leftOutText([rows[0]])], ["хүргэгчгүй 1 нь орохгүй", "төлбөр дутуу 2 нь орохгүй", ""]);
  const place = { district: "Баянгол", khoroo: "4", addressText: "5-р байр" };
  assert.deepEqual(givable(rows).map((row) => row.id), ["a", "c"]);
  assert.deepEqual(giveBody(givable(rows)), [{ id: "a", courierId: "k1", ...place, items: [{ itemId: "a-1", qty: 2 }] }, { id: "c", courierId: null, ...place, items: [{ itemId: "c-1", qty: 2 }] }]);
});

test("жолоочид өгсөн: хамт өгснөөр, хүргэгчээр бүлэглэнэ; дахин хэвлэхэд одоо байгаа нь л орно", () => {
  const out = (id, batchId, more = {}) => staged(id, { stage: "out", batchId, givenAt: batchId === "x" ? "2026-12-27T01:00:00.000Z" : "2026-12-27T05:00:00.000Z", ...more });
  const rows = [out("a", "x"), out("b", "y"), out("c", "x", { courierId: "k2", courierName: "Дорж" }), out("d", "x"), out("e", "x", { courierId: null, courierName: "Хуучин" })];
  assert.deepEqual(tripGroups(rows).map((group) => [group.name, group.givenAt.slice(11, 13), group.rows.map((row) => row.id).join("")]), [["Болд", "01", "ad"], ["Болд", "05", "b"], ["Дорж", "01", "c"], ["Хуучин", "01", "e"]]);
  assert.deepEqual(stillOut(rows.slice(0, 3), [rows[0], rows[3], { ...rows[2], order: { ...rows[2].order, status: "CANCELLED" } }]).map((row) => row.id), ["a"]);
});

test("дахин хэвлэсэн хуудас бүрийн дээд талд огноо, цаг; анхных дээр байхгүй", () => {
  assert.equal(reprintTitle(new Date("2026-12-27T06:05:00.000Z")), "Дахин хэвлэсэн, 12-р сарын 27, 14:05");
  const rows = asPrintable([staged("A"), staged("B", { courierId: "k2", courierName: "Дорж" })]), html = deliveriesHtml(rows, { heading: "Хүргэлт", reprint: reprintTitle(new Date("2026-12-27T06:05:00.000Z")) });
  for (const page of html.split('<section class="courier">').slice(1)) assert.match(page.trim(), /^<div class="reprint">Дахин хэвлэсэн, 12-р сарын 27, 14:05<\/div><h1>/);
  assert.match(html, /<div class="sub">Хүргэлт · 1 хүргэлт · /);
  assert.match(html, /Хугацаа эхэлсэн: 12-р сарын 24, 11:00/);
  assert.ok(!deliveriesHtml(rows, { heading: "Хүргэлт" }).includes('class="reprint"'));
});

test("хүргэлт хайх: код, нэр, утас, хаяг, хүргэгч, бараагаар", () => {
  const rows = [staged("a"), staged("b", { courierName: "Дорж", addressText: "Нарны зам", order: { customer: { name: "Оюун", phone: "88001122" } } })];
  for (const [q, ids] of [["", "ab"], ["ph-A", "a"], ["оюун", "b"], ["8800", "b"], ["НАРНЫ", "b"], ["дорж", "b"], ["сандал", "ab"], ["байхгүй", ""]]) assert.equal(findDeliveries(rows, q).map((row) => row.id).join(""), ids, q);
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
  const person = customerTarget({ id: "c", name: "Болд", phone: null, email: null, totals: { items: 2, waiting: 0, arrived: 2, handedOver: 0, dueAmount: 18 }, orders: [], items: [{ ...item("a"), orderCode: "PH-1", orderTitle: "Ор, 12-р сарын 1", canPick: true }, { ...item("b"), orderCode: "PH-2", orderTitle: "Ор, 12-р сарын 5", canPick: false }] });
  assert.deepEqual(person.lines.map((line) => [line.orderCode, line.ordered, line.ready, line.give]), [["PH-1", "12-р сарын 1-ний захиалга", true, true], ["PH-2", "12-р сарын 5-ны захиалга", true, false]]);
});

test("дэлгүүрт авах төлбөр: эрхээрээ, бүтэн үлдэгдэл, хүргэлт ба лизингийн үлдэгдэлтэйд үгүй", () => {
  assert.deepEqual([counterWays("ADMIN"), counterWays("STAFF"), counterWays("OWNER"), counterWays("LEASING"), counterWays()], [["QPAY", "CARD", "CASH", "BANK_TRANSFER"], ["QPAY", "CARD", "CASH"], ["QPAY"], ["QPAY"], ["QPAY"]]);
  const item = (id, extra = {}) => ({ id, name: id, selections: {}, size: null, color: null, qty: 2, arrivedQty: 1, pickableQty: 1, handedOverQty: 0, waitingQty: 1, cancelled: false, fulfilment: null, ...extra });
  const order = (extra = {}, items = [item("a")]) => orderTarget({ id: "o1", code: "PH-1", status: "ARRIVED", customer: { name: null, phone: null }, canHandOver: false, blockReason: null, subtotal: 10, deliveryFee: 0, storageFee: 0, cargoFee: 18, paidAmount: 10, dueAmount: 18, shopDueAmount: 18, items, ...extra });
  assert.deepEqual([...order().counter], [["PH-1", { orderId: "o1", amount: 18 }]]);
  assert.deepEqual([order().lines[0].give, payableLines(order())[0].give], [false, true]);
  assert.equal(order({ shopDueAmount: 0, dueAmount: 0 }).counter.size, 0);
  const mixed = order({}, [item("a"), item("b", { fulfilment: "DELIVERY" })]);
  assert.deepEqual([...mixed.counter], [["PH-1", { orderId: "o1", amount: 18 }]], "заримыг нь хүргүүлэх захиалга бүтэн үлдэгдлээ төлнө");
  assert.deepEqual(payableLines(mixed).map((line) => [line.id, line.give]), [["a", true], ["b", false]], "хүргэлтийн бараа олгогдохгүй");
  assert.equal(order({}, [item("b", { fulfilment: "DELIVERY" })]).counter.size, 0, "зөвхөн хүргэлт");
  assert.equal(order({}, [item("a", { pickableQty: 0 }), item("b", { fulfilment: "DELIVERY" })]).counter.size, 0, "дэлгүүрээс авах бараа нь ирээгүй");
  assert.deepEqual(["ADMIN", "OWNER", "STAFF", "LEASING", undefined].map(seesCashbox), [true, true, true, false, false]);
  assert.equal(order({ isLeasing: true, leasingFeePaid: true, leasingPrincipalDue: 60 }).counter.size, 0, "лизингийн үлдэгдэл");
  const counter = new Map([["PH-1", { orderId: "o1", amount: 18 }], ["PH-2", { orderId: "o2", amount: 7 }]]);
  assert.deepEqual(duesOf([{ orderCode: "PH-1" }, { orderCode: "PH-1" }, { orderCode: "PH-3" }], counter), [{ orderId: "o1", amount: 18 }], "зөвхөн сонгосон барааны захиалга, нэг удаа");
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
  const batch = (...unpaid) => ({ products: unpaid.map((unpaidQty) => ({ unpaidQty })) });
  assert.deepEqual([unpaidQty(batch(6)), unpaidQty(batch(1, 2)), unpaidQty(batch(0)), unpaidQty({ products: [{}] })], [6, 3, 0, 0]);
});
