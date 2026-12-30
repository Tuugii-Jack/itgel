import "./helpers/tsImports.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";

const { canArchive, closesIn, releaseRows, tabOf, untilNextClose } = await import("../features/catalog/releases.ts");
const NOW = Date.parse("2026-12-24T12:00:00Z"), now = new Date(NOW), HOUR = 3_600_000;
const at = (hours) => new Date(NOW + hours * HOUR).toISOString();
const round = (extra) => ({ id: "r", status: "ACTIVE", closeAt: null, stock: 5, orderedQty: 0, createdAt: at(-1), ...extra });

test("гаргалт цаг нь болоход өөрөө «Хаагдсан» руу шилжинэ", () => {
  assert.equal(tabOf(round({ closeAt: at(1) }), now), "open");
  assert.equal(tabOf(round({ closeAt: at(-1) }), now), "closed");
  assert.equal(tabOf(round({ status: "HIDDEN" }), now), "open");
  assert.equal(tabOf(round({ status: "SOLD_OUT" }), now), "closed");
  assert.equal(tabOf(round({ status: "ARCHIVED", closeAt: at(-1) }), now), "archived");
});

test("захиалгагүй ажиллаж буй гаргалтыг архивлахгүй, дууссан бэлэн барааг архивлана", () => {
  assert.equal(canArchive(round(), true, now), false);
  assert.equal(canArchive(round({ stock: 0 }), true, now), true);
  assert.equal(canArchive(round({ stock: 0 }), false, now), false);
  assert.equal(canArchive(round({ orderedQty: 1 }), false, now), true);
  assert.equal(canArchive(round({ status: "ARCHIVED", orderedQty: 1 }), true, now), false);
});

test("урьдчилсан, бэлнийг хаах огноогоор нь ялгаж, шинээс нь эрэмбэлнэ", () => {
  const products = [{ rounds: [round({ id: "a", closeAt: at(5), createdAt: at(-9) }), round({ id: "b" })] }, { rounds: [round({ id: "c", closeAt: at(2), createdAt: at(-3) })] }];
  assert.deepEqual(releaseRows(products, false).map((row) => row.round.id), ["c", "a"]);
  assert.deepEqual(releaseRows(products, true).map((row) => row.round.id), ["b"]);
  assert.equal(untilNextClose(releaseRows(products, false), NOW), 2 * HOUR);
  assert.equal(untilNextClose(releaseRows(products, true), NOW), null);
});

test("хаагдах хугацааны бичиг", () => {
  assert.equal(closesIn(at(6.5), NOW), "6 цагийн дараа");
  assert.equal(closesIn(at(24 * 7 + 1), NOW), "7 өдрийн дараа");
  assert.equal(closesIn(at(0.2), NOW), "12 минутын дараа");
  assert.equal(closesIn(at(-1), NOW), "Хаагдсан");
});
