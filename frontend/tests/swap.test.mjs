import assert from "node:assert/strict";
import { test } from "node:test";
import "./helpers/tsImports.mjs";

const { asksOld, movedArrived, pricesOf, sourcesOf, swapFacts, swapRequest } = await import("../features/orders/lib/swap.ts");

const info = { version: "v", blocked: null, qty: 5, arrivedQty: 3, readyBlocked: null, rounds: [{ id: "shelf", roundNo: 2, own: false, ready: true, shipped: false }, { id: "pre", roundNo: 1, own: true, ready: false, shipped: true }, { id: "far", roundNo: 3, own: false, ready: false, shipped: false }] };
const product = { id: "p", options: [{ name: "Өнгө", values: ["Хар", "Цагаан"] }] };
const round = (id, extra = {}) => ({ product, round: { id, sellPrice: 20_000, optionPrices: [{ selections: { Өнгө: "Цагаан" }, sellPrice: 26_000 }], available: 9, ...extra } });
const draft = (extra = {}) => ({ reason: "REQUEST", arrival: "HERE", qty: 1, other: null, roundId: null, selections: { Өнгө: "Цагаан" }, price: null, old: null, ...extra });

test("солих ширхгээс хэд нь ирсэн байсан: эхлээд ирээгүй нь", () => {
  assert.deepEqual([1, 2, 3, 5].map((qty) => movedArrived(info, qty)), [0, 0, 1, 3]);
  assert.deepEqual([asksOld(draft(), info), asksOld(draft({ qty: 3 }), info), asksOld(draft({ qty: 3, reason: "WRONG" }), info)], [false, true, false]);
});

test("шинэ бараа хаанаас: агуулахад бол бэлэн үлдэгдэл, замд гарсан ачаа; дараа бол зөвхөн урьдчилсан", () => {
  const rows = [round("shelf", { skuStocks: [{ selections: { Өнгө: "Цагаан" }, stock: 7, available: 4 }] }), round("pre"), round("far")];
  assert.deepEqual(sourcesOf(draft(), info, rows).map((row) => row.label), ["Бэлэн барааны үлдэгдлээс, 4 ширхэг байна", "Урьдчилсан захиалгын ачаанаас"]);
  assert.deepEqual(sourcesOf(draft({ arrival: "LATER" }), info, rows).map((row) => row.roundId), ["pre", "far"]);
  assert.deepEqual([sourcesOf(draft({ arrival: null }), info, rows), sourcesOf(draft({ reason: "WRONG", arrival: null }), info, rows).length], [[], 2]);
});

test("үнэ зөрвөл л асууна; хэрэггүй хариу серверт очихгүй", () => {
  assert.deepEqual([pricesOf(20_000, round("pre"), { Өнгө: "Цагаан" }), pricesOf(20_000, round("pre"), { Өнгө: "Хар" }), pricesOf(20_000, null, {})], [{ original: 20_000, current: 26_000 }, null, null]);
  assert.deepEqual(swapRequest("i", draft({ price: "NEW", old: "READY" }), info, "pre", false), { itemId: "i", roundId: "pre", selections: { Өнгө: "Цагаан" }, qty: 1, reason: "REQUEST", arrival: "HERE" });
  assert.deepEqual(swapRequest("i", draft({ price: "NEW", old: "READY", qty: 4 }), info, "pre", true), { itemId: "i", roundId: "pre", selections: { Өнгө: "Цагаан" }, qty: 4, reason: "REQUEST", arrival: "HERE", price: "NEW", old: "READY" });
});

test("түүхийн мөрүүд: шалтгаан, үнэ, хуучныг яасан", () => {
  assert.deepEqual(swapFacts({ reason: "WRONG", arrival: "HERE", price: null, old: null, oldArrived: 1 }), ["Шалтгаан: өөр өнгө ирсэн", "Шинэ бараа: ирсэн, авахад бэлэн", "Хуучин бараа: ирээгүй гэж тооцсон"]);
  assert.deepEqual(swapFacts({ reason: "REQUEST", arrival: "LATER", price: "ORIGINAL", old: "NOTE", oldArrived: 2 }), ["Шалтгаан: хэрэглэгч хүссэн", "Шинэ бараа: дараагийн ачаагаар ирнэ", "Үнэ: анхны үнээр", "Хуучин 2 ширхэг: зөвхөн тэмдэглэсэн"]);
});
