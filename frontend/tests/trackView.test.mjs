import assert from "node:assert/strict";
import { test } from "node:test";
import "./helpers/tsImports.mjs";

const { headlineOf, itemStateOf, timelineOf } = await import("../features/orders/lib/trackView.ts");

const at = "2026-12-24T04:00:00.000Z";
const steps = ["placed", "confirmed", "sent_to_supplier", "in_transit", "arrived"].map((key) => ({ key, label: key, at, status: key === "arrived" ? "current" : "done" }));
const order = (stages) => ({ status: "ARRIVED", items: [], timeline: steps, nextAction: { progress: stages.map((key) => ({ key })) } });

test("бэлэн барааны явцад «Нийлүүлэгчид захиалсан», «Замд гарсан» гарахгүй, огноотой байсан ч", () => {
  assert.deepEqual(timelineOf(order(["placed", "confirmed", "arrived", "handed"])).map((step) => step.label), ["Захиалга өгсөн", "Төлбөр баталгаажсан", "Дэлгүүрт ирсэн"]);
});

test("захиалгын бараанд бүх шат хэвээр", () => {
  assert.equal(timelineOf(order(["placed", "confirmed", "transit", "arrived", "handed"])).length, 5);
});

const parts = (...items) => ({ ...order(["placed", "confirmed", "transit", "arrived", "handed"]), paymentState: "PAID", dueAmount: 0, items });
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

test("лизингийн үлдэгдэл дутуу үед ирсэн барааг «Авахад бэлэн» гэхгүй", () => {
  assert.equal(itemStateOf(here).text, "Авахад бэлэн");
  assert.deepEqual(itemStateOf(here, true), { tone: "warn", text: "Ирсэн, төлбөр дутуу" });
  assert.equal(itemStateOf({ ...here, qty: 3, arrivedQty: 2, pickableQty: 2, waitingQty: 1 }, true).text, "Ирсэн 2/3, төлбөр дутуу, 1 нь ирээгүй");
});
