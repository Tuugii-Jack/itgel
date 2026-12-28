import assert from "node:assert/strict";
import { test } from "node:test";
import "./helpers/tsImports.mjs";

const { headlineOf, itemHeadline, itemStateOf, itemTimeline, timelineOf } = await import("../features/orders/lib/trackView.ts");

const at = "2026-12-24T04:00:00.000Z";
const steps = ["placed", "confirmed", "in_transit", "arrived"].map((key) => ({ key, label: key === "confirmed" ? "Төлбөр орсон" : key, at, status: key === "arrived" ? "current" : "done" }));
const order = (stages) => ({ status: "ARRIVED", items: [], timeline: steps, nextAction: { progress: stages.map((key) => ({ key })) } });

test("бэлэн барааны явцад «Замд гарсан» гарахгүй, огноотой байсан ч", () => {
  assert.deepEqual(timelineOf(order(["placed", "arrived", "handed"])).map((step) => step.label), ["Захиалга өгсөн", "Төлбөр орсон", "Дэлгүүрт ирсэн"]);
});

test("захиалгын бараанд бүх шат хэвээр", () => {
  assert.equal(timelineOf(order(["placed", "transit", "arrived", "handed"])).length, 4);
  // ADMIN дутуу төлбөртэй оруулсан: сервер «Төлбөр орсон» гэхгүй.
  const placed = { ...order(["placed", "transit"]), timeline: [{ key: "confirmed", label: "Захиалсан", at, status: "done" }] };
  assert.equal(timelineOf(placed)[0].label, "Захиалсан");
});

const parts = (...items) => ({ ...order(["placed", "transit", "arrived", "handed"]), paymentState: "PAID", dueAmount: 0, items });
const taken = { qty: 1, itemStatus: "handed_over", arrivedQty: 1, handedOverQty: 1, pickableQty: 0, waitingQty: 0, fulfilment: "DELIVERY" };
const coming = { qty: 1, itemStatus: "waiting", arrivedQty: 0, handedOverQty: 0, pickableQty: 0, waitingQty: 1, fulfilment: null };
const here = { qty: 1, itemStatus: "arrived", arrivedQty: 1, handedOverQty: 0, pickableQty: 1, waitingQty: 0, fulfilment: null };

test("ирсэн хэсгээ авчихсан, үлдсэн нь замд: гарчиг «Бараа тань ирлээ» биш", () => {
  const { title, detail } = headlineOf(parts(taken, coming));
  assert.equal(title, "Үлдсэн бараа замд явж байна");
  assert.match(detail, /Ирмэгц утсанд тань мэдэгдэнэ/);
  // Нэг мөрийн зарим ширхэгийг нь авсан ч адил.
  assert.equal(headlineOf(parts({ ...coming, qty: 3, itemStatus: "arrived", arrivedQty: 1, handedOverQty: 1, waitingQty: 2, fulfilment: "DELIVERY" })).title, title);
  // Авах бараа байгаа бол хэвээр.
  assert.equal(headlineOf(parts(here, coming)).title, "Бараа тань ирлээ");
});

const state = (name, label, extra = {}) => ({ stateLabel: label, states: [{ state: name, qty: 1 }], ...extra });

test("барааны төлөв серверийнхээр; авах арга, лизингийн үлдэгдлийг нэмж хэлнэ", () => {
  const ready = { ...here, ...state("ARRIVED", "Ирсэн") };
  assert.deepEqual(itemStateOf(ready), { tone: "ok", text: "Ирсэн" });
  assert.deepEqual(itemStateOf({ ...ready, fulfilment: "DELIVERY" }), { tone: "ok", text: "Ирсэн, хүргэлт" });
  assert.deepEqual(itemStateOf(ready, true), { tone: "warn", text: "Ирсэн, төлбөр дутуу" });
  assert.deepEqual(itemStateOf({ ...coming, ...state("ON_THE_WAY", "Замд") }), { tone: "info", text: "Замд" });
  assert.deepEqual(itemStateOf({ ...taken, ...state("TAKEN", "Авсан") }), { tone: "neutral", text: "Авсан" });
});

test("нэг бараагаар нь орсон хуудас: гарчиг, явц нь тэр барааных", () => {
  const arrived = { ...here, ...state("ARRIVED", "Ирсэн"), arrivedAt: at }, waiting = { ...coming, ...state("ORDERED", "Захиалсан") };
  const mixed = { ...parts(arrived, waiting), status: "CONFIRMED" };
  assert.equal(itemHeadline(mixed, arrived).title, "Бараа тань ирлээ");
  assert.equal(itemHeadline(mixed, waiting).title, "Захиалсан");
  const some = { ...coming, stateLabel: "2 нь ирсэн, 1 нь замд", states: [{ state: "ARRIVED", qty: 2 }, { state: "ON_THE_WAY", qty: 1 }] };
  assert.equal(itemHeadline(parts(some, waiting), some).title, "2 нь ирсэн, 1 нь замд");
  const seen = (item) => itemTimeline(mixed, item).map((step) => `${step.label}:${step.state}`);
  assert.deepEqual(seen(arrived), ["Захиалга өгсөн:done", "Төлбөр орсон:done", "Замд гарсан:done", "Дэлгүүрт ирсэн:current"]);
  assert.deepEqual(seen(waiting), ["Захиалга өгсөн:done", "Төлбөр орсон:done", "Замд гарна:pending", "Дэлгүүрт ирнэ:pending"]);
});
