import assert from "node:assert/strict";
import { test } from "node:test";
import "./helpers/tsImports.mjs";

const { partsText, payText, subOf, tabOf, toHand, whenText } = await import("../features/orders/lib/people.ts");
const { DEFAULT_ORDER_EXPORT_SELECTION, loadOrderExportSelection, ORDER_EXPORT_COLUMNS, saveOrderExportSelection } = await import("../lib/printing/orderExport.ts");
const now = new Date("2026-12-28T04:00:00.000Z");

test("цэс, дэд шүүлт: танихгүй, өөр цэсний утга анхдагч руу", () => {
  assert.deepEqual(["", "arrived", "HANDED"].map(tabOf), ["ordered", "arrived", "ordered"]);
  assert.deepEqual([subOf("ordered", "transit"), subOf("arrived", "transit"), subOf("taken", "pickup")], ["transit", null, null]);
});

test("төлөв тоотойгоо, хэзээ", () => {
  assert.equal(partsText({ parts: [{ key: "waiting", qty: 2 }, { key: "transit", qty: 1 }], pieces: 3 }), "2 замд гараагүй, 1 замд");
  assert.equal(partsText({ parts: [], pieces: 4 }), "4 ширхэг");
  assert.deepEqual([whenText("arrived", "2026-12-25T10:00:00.000Z", now), whenText("arrived", "2026-12-28T01:00:00.000Z", now)], ["3 хоног хүлээсэн", "Өнөөдөр ирсэн"]);
  assert.match(whenText("ordered", "2026-12-28T01:00:00.000Z", now), /^Захиалсан өнөөдөр 09:00$/);
  assert.equal(whenText("taken", "2026-12-01T01:00:00.000Z", now), "Олгосон 12-р сарын 1");
});

test("үлдэгдэл: лизингийнхийг дэлгүүрийнхтэй хольж нэрлэхгүй", () => {
  assert.deepEqual(payText({ due: 0, shopDue: 0, leasingDue: 0 }), { label: "Бүрэн төлсөн", owes: false });
  assert.deepEqual(payText({ due: 5000, shopDue: 5000, leasingDue: 0 }), { label: "Үлдэгдэл 5,000₮", owes: true });
  assert.deepEqual(payText({ due: 60000, shopDue: 0, leasingDue: 60000 }), { label: "Лизингийн үлдэгдэл 60,000₮", owes: true });
  assert.deepEqual([toHand({ parts: [{ key: "delivery", qty: 1 }] }), toHand({ parts: [{ key: "delivery", qty: 1 }, { key: "none", qty: 1 }] })], [false, true]);
});

test("Excel: «Дотоод дугаар» анхдагчаар унтраастай; өмнө хадгалсан сонголтоос авахгүй, шинээр сонгосныг санана", () => {
  const saved = new Map([["itgel.admin.orderExportColumns", JSON.stringify({ orderCode: true, note: false })]]);
  globalThis.window = { localStorage: { getItem: (key) => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) } };
  try {
    assert.equal(ORDER_EXPORT_COLUMNS.find((row) => row.key === "orderCode").label, "Дотоод дугаар");
    assert.deepEqual([DEFAULT_ORDER_EXPORT_SELECTION.orderCode, DEFAULT_ORDER_EXPORT_SELECTION.customerName], [false, true]);
    const first = loadOrderExportSelection();
    assert.deepEqual([first.orderCode, first.note], [false, false]);
    saveOrderExportSelection({ ...first, orderCode: true });
    assert.equal(loadOrderExportSelection().orderCode, true);
  } finally { delete globalThis.window; }
});
