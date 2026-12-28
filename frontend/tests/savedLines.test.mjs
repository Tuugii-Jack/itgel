import assert from "node:assert/strict";
import { test } from "node:test";
import "./helpers/tsImports.mjs";

const { isSkipped, mergeSaved, splitQty } = await import("../features/checkout/savedLines.ts");
const local = (productId, qty, extra = {}) => ({ productId, name: productId, price: 100, image: null, type: "order", selections: {}, size: null, color: null, qty, arriveFrom: "", arriveTo: "", stock: 0, ...extra });
const saved = (productId, qty, extra = {}) => ({ ...local(productId, qty), id: `s-${productId}`, ownerKind: "SHOP", available: true, noCombo: false, priceWas: null, ...extra });

test("ижил бараа, ижил сонголт нэг мөр; үнэ, үлдэгдэл серверийнх", () => {
  const rows = mergeSaved([local("a", 2), local("b", 1, { selections: { Өнгө: "Хар" } })], [saved("a", 3, { price: 120, priceWas: 100 }), saved("b", 1), saved("c", 1, { available: false })]);
  assert.deepEqual(rows.map((row) => [row.productId, row.qty, row.own, row.saved?.qty ?? null, row.price, row.priceWas ?? null, Boolean(row.unavailable)]), [["a", 5, 2, 3, 120, 100, false], ["b", 1, 1, null, 100, null, false], ["b", 1, 0, 1, 100, null, false], ["c", 1, 0, 1, 100, null, true]]);
  assert.deepEqual(mergeSaved([local("a", 2)], [])[0], { ...local("a", 2), own: 2, saved: null });
});

test("нэмэхэд хөтчид, хасахад эхлээд хөтчийнхөөс, дараа нь серверээс", () => {
  const [both] = mergeSaved([local("a", 2)], [saved("a", 3)]), [mine] = mergeSaved([local("a", 2)], []);
  assert.deepEqual([6, 4, 3, 2, 0].map((qty) => splitQty(both, qty)), [{ own: 3, saved: null }, { own: 1, saved: null }, { own: 0, saved: null }, { own: 0, saved: 2 }, { own: 0, saved: 0 }]);
  assert.deepEqual([5, 0].map((qty) => splitQty(mine, qty)), [{ own: 5, saved: null }, { own: 0, saved: null }]);
});

test("захиалга нь хаагдсан, хослол нь байхгүй бараа захиалгад орохгүй; дууссан бэлэн барааг сервер шийднэ", () => {
  assert.deepEqual([local("a", 1), local("a", 1, { unavailable: true }), local("a", 1, { unavailable: true, type: "ready" }), local("a", 1, { unavailable: true, type: "ready", noCombo: true })].map(isSkipped), [false, true, false, true]);
});
