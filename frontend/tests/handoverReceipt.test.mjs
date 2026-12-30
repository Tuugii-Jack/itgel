import assert from "node:assert/strict";
import { test } from "node:test";
import "./helpers/tsImports.mjs";

const { receiptRows } = await import("../features/handover/target.ts");
const line = (id, more) => ({ id, pickable: 0, handed: 0, ready: false, delivery: false, ...more });
const lines = [line("a", { pickable: 4, handed: 3, ready: true }), line("b", { handed: 2 }), line("c", { pickable: 1, delivery: true }), line("d", { pickable: 5, ready: true }), line("e")];

test("нэг захиалгын баримтад өмнө авсан ба одоо өгөх тоо л гарна, захиалсан бүх тоо биш", () => {
  assert.deepEqual(receiptRows(lines, { single: true, giving: new Map([["a", 1]]), ticked: new Set() }), [{ id: "a", qty: 4 }, { id: "b", qty: 2 }]);
});

test("олон захиалгатай хүний баримтад сонгосон мөр; өмнө авсныг чагталбал нэмэгдэнэ", () => {
  assert.deepEqual(receiptRows(lines, { single: false, giving: new Map([["a", 2], ["d", 5]]), ticked: new Set() }), [{ id: "a", qty: 2 }, { id: "d", qty: 5 }]);
  assert.deepEqual(receiptRows(lines, { single: false, giving: new Map([["a", 2]]), ticked: new Set(["a", "b"]) }), [{ id: "a", qty: 5 }, { id: "b", qty: 2 }]);
});

test("юу ч сонгоогүй бол дэлгүүрээс авах боломжтой, авсан бүх мөр: хүргэлтээр явах нь орохгүй", () => {
  for (const single of [true, false]) assert.deepEqual(receiptRows(lines.filter((row) => row.id !== "b"), { single, giving: new Map(), ticked: new Set() }), single ? [{ id: "a", qty: 3 }] : [{ id: "a", qty: 7 }, { id: "d", qty: 5 }]);
  assert.deepEqual(receiptRows([line("d", { pickable: 5, ready: true })], { single: true, giving: new Map(), ticked: new Set() }), [{ id: "d", qty: 5 }]);
});
