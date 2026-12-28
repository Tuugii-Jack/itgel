import assert from "node:assert/strict";
import { test } from "node:test";
import "./helpers/tsImports.mjs";

const { balanceText, canPick, deliveryLine, GOODS_STEPS, GOODS_TABS, goodsLine, goodsTabOf, movedGoods } = await import("../features/orders/lib/goods.ts");
const { stepOf } = await import("../features/orders/lib/states.ts");

const row = (state, stateLabel, extra = {}) => ({ state, stateLabel, states: [{ state, qty: 1 }], at: "2026-12-27T04:00:00.000Z", eta: null, refundPayoutOn: null, refundPaid: false, ...extra });
const item = (id, extra = {}) => ({ id, name: id, qty: 1, selections: {}, cancelled: false, itemStatus: "arrived", arrivedQty: 1, handedOverQty: 0, pickableQty: 1, waitingQty: 0, fulfilment: null, ...extra });
const order = (items, extra = {}) => ({ code: "A", status: "ARRIVED", canChooseFulfilment: true, dueAmount: 0, items, ...extra });

test("дөрвөн нүд: танихгүй утга «Бүгд»", () => {
  assert.deepEqual(GOODS_TABS.map((tab) => tab.label), ["Бүгд", "Захиалсан", "Ирсэн", "Авсан"]);
  assert.deepEqual(["ordered", "arrived", "taken", "all", "", "цуцлагдсан"].map(goodsTabOf), ["ordered", "arrived", "taken", "all", "all", "all"]);
  assert.deepEqual([...GOODS_STEPS], ["Захиалсан", "Замд", "Ирсэн", "Авсан"]);
});

test("төлөв, огноо нэг мөрөнд; ирэх хугацаа мэдэгдэж байвал тэрийг", () => {
  assert.deepEqual(goodsLine(row("ORDERED", "Захиалсан")), { tone: "info", text: "Захиалсан, 12-р сарын 27" });
  assert.deepEqual(goodsLine(row("ON_THE_WAY", "Замд", { eta: { from: "2027-01-05T04:00:00.000Z", to: null } })), { tone: "info", text: "Замд, 1-р сарын 5-нд ирнэ" });
  assert.equal(goodsLine(row("ARRIVED", "Ирсэн", { at: null })).text, "Ирсэн");
  assert.equal(goodsLine(row("TAKEN", "Авсан")).text, "Авсан, 12-р сарын 27");
  // Ширхэг нь өөр төлөвтэй бол нэг огноо бүгдэд хамаарахгүй.
  assert.equal(goodsLine(row("ON_THE_WAY", "2 нь ирсэн, 1 нь замд", { states: [{ state: "ARRIVED", qty: 2 }, { state: "ON_THE_WAY", qty: 1 }] })).text, "2 нь ирсэн, 1 нь замд");
  assert.equal(goodsLine(row("CANCELLED", "Цуцлагдсан")).tone, "neutral");
  assert.equal(goodsLine(row("CANCELLED", "Цуцлагдсан", { refundPayoutOn: "2026-12-30", refundPaid: true })).tone, "ok");
});

test("хүргэлт: бэлдэж байгаа, жолоочид өгсөн, холимог", () => {
  assert.deepEqual([null, { qty: 2, out: 0 }, { qty: 2, out: 2 }, { qty: 3, out: 1 }].map((delivery) => deliveryLine({ delivery })), [null, "Хүргэлтэд бэлдэж байна", "Жолоочид өгсөн", "1 нь жолоочид өгсөн, 2 нь бэлдэгдэж байна"]);
});

test("үлдэгдэл: барааны зөрүү, лизингийн төлөлт", () => {
  const due = (extra) => balanceText({ orderCode: "A", name: "Ширээ", kind: "GOODS", amount: 6000, late: false, dueDay: null, ...extra });
  assert.deepEqual(due(), { title: "Төлөх үлдэгдэл", amount: "6,000₮" });
  assert.equal(due({ kind: "CARGO" }).title, "Карго, хураамж");
  assert.equal(due({ kind: "LEASING", dueDay: "2027-01-05" }).title, "Лизингийн төлөлт, 1-р сарын 5");
  assert.equal(due({ kind: "LEASING", late: true }).title, "Лизингийн төлөлт, хугацаа хэтэрсэн");
});

test("явцын зурвас хамгийн хоцорсон ширхгээр", () => {
  assert.deepEqual([[], [["UNPAID", 1]], [["ARRIVED", 2], ["ON_THE_WAY", 1]], [["TAKEN", 1]], [["CANCELLED", 1]]].map((states) => stepOf(states.map(([state, qty]) => ({ state, qty })))), [0, 0, 2, 4, -1]);
});

test("авах аргаа сонгож болох мөр: ирсэн, арга сонгоогүй, лизингийн үлдэгдэлгүй", () => {
  assert.equal(canPick(order([]), item("x")), true);
  assert.equal(canPick(order([]), item("x", { fulfilment: "PICKUP" })), false);
  assert.equal(canPick(order([], { canChooseFulfilment: false }), item("x")), false);
  assert.equal(canPick(order([], { isLeasing: true, leasingFeePaid: true, leasingPrincipalDue: 60_000 }), item("x")), false);
});

test("шинэ хаяг бичвэл гараагүй бараа л хамт очно; ижил хаяг, хүргэлтгүй бол хоосон", () => {
  const delivery = { district: "Хан-Уул", khoroo: "5", addressText: "Байр 1" }, place = { district: "Хан-Уул", khoroo: "5", address: "Байр 2" };
  const ship = (extra) => order([item("бэлдэж", { fulfilment: "DELIVERY" }), item("гарсан", { fulfilment: "DELIVERY" }), item("очиж", { fulfilment: "PICKUP" })], { delivery, withCourier: { гарсан: 1 }, ...extra });
  assert.deepEqual(movedGoods(ship(), place), ["бэлдэж"]);
  assert.deepEqual([movedGoods(ship(), { ...place, address: " Байр 1 " }), movedGoods(ship({ delivery: null }), place)], [[], []]);
});
