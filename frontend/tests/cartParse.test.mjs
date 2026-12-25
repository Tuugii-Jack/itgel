import assert from "node:assert/strict";
import { test } from "node:test";
import { applyCartQuotes, keepShown, mergeCartLine, parseCartJson, parsePrices, pricesOf, sameCartLine, subtractOrdered, withPrices } from "../lib/cartParse.ts";

test("keeps a valid v2 cart and drops broken rows", () => {
  const lines = parseCartJson(
    JSON.stringify([
      {
        productId: "p1",
        name: "Цамц",
        price: 1000,
        qty: 2,
        ownerKind: "LEASING",
        type: "ready",
        stock: 3,
      },
      { productId: "bad" },
    ]),
  );
  assert.equal(lines.length, 1);
  assert.equal(lines[0].ownerKind, "LEASING");
  assert.equal(lines[0].type, "ready");
  assert.equal(lines[0].qty, 2);
});

test("rebuilds size and color selections from the v1 shape", () => {
  const [line] = parseCartJson(
    JSON.stringify([{ productId: "p1", name: "Цамц", price: 1, size: "M", color: "Хар" }]),
  );
  assert.deepEqual(line.selections, { Хэмжээ: "M", Өнгө: "Хар" });
  assert.equal(line.size, "M");
  assert.equal(line.color, "Хар");
  assert.equal(line.ownerKind, "SHOP");
});

test("returns an empty cart for missing or corrupt storage", () => {
  assert.deepEqual(parseCartJson(null), []);
  assert.deepEqual(parseCartJson("{"), []);
  assert.deepEqual(parseCartJson(JSON.stringify({ productId: "p1" })), []);
});

test("does not let a ready line exceed remaining stock when merging", () => {
  const merged = mergeCartLine(
    [
      {
        productId: "p1",
        name: "Цамц",
        price: 1,
        image: null,
        type: "ready",
        selections: {},
        size: null,
        color: null,
        qty: 2,
        arriveFrom: "",
        arriveTo: "",
        stock: 3,
        ownerKind: "SHOP",
      },
    ],
    {
      productId: "p1",
      name: "Цамц",
      price: 1,
      image: null,
      type: "ready",
      selections: {},
      size: null,
      color: null,
      qty: 5,
      arriveFrom: "",
      arriveTo: "",
      stock: 3,
      ownerKind: "SHOP",
    },
  );
  assert.equal(merged[0].qty, 3);
});

const cart = () => parseCartJson(JSON.stringify([
  { productId: "p1", name: "Куртка", price: 265000, qty: 2, selections: { Өнгө: "Хар", Хэмжээ: "XL" } },
  { productId: "p1", name: "Куртка", price: 250000, qty: 1, selections: { Өнгө: "Хар", Хэмжээ: "M" } },
  { productId: "p2", name: "Аяга", price: 25000, qty: 1, type: "ready", stock: 9 },
]));

test("a refreshed cart takes the new price per option and remembers the one shown before", () => {
  const lines = applyCartQuotes(cart(), [
    { productId: "p1", selections: { Хэмжээ: "XL", Өнгө: "Хар" }, price: 280000, available: true, stock: null },
    { productId: "p1", selections: { Хэмжээ: "M", Өнгө: "Хар" }, price: 250000, available: true, stock: null },
    { productId: "p2", selections: {}, price: 25000, available: true, stock: 3 },
  ]);
  assert.deepEqual(lines.map((l) => [l.price, l.priceWas]), [[280000, 265000], [250000, undefined], [25000, undefined]]);
  assert.equal(lines[2].stock, 3);

  // Дараагийн шинэчлэлт өөрчлөлтгүй ирэхэд мэдэгдэл алга болохгүй.
  const again = applyCartQuotes(lines, [{ productId: "p1", selections: { Хэмжээ: "XL", Өнгө: "Хар" }, price: 280000 }]);
  assert.equal(again[0].priceWas, 265000);
});

test("an unsellable line is marked and keeps its price, others are untouched", () => {
  const before = cart();
  const lines = applyCartQuotes(before, [{ productId: "p2", selections: {}, price: null, available: false, stock: null }]);
  assert.equal(lines[2].unavailable, true);
  assert.equal(lines[2].price, 25000);
  assert.equal(lines[0], before[0]);
  assert.equal(applyCartQuotes(lines, [{ productId: "p2", selections: {}, price: 25000, available: true, stock: 1 }])[2].unavailable, false);
});

test("price and availability notes are not restored from storage", () => {
  const [line] = parseCartJson(JSON.stringify([{ productId: "p1", name: "Цамц", price: 1, priceWas: 2, unavailable: true }]));
  assert.equal(line.priceWas, undefined);
  assert.equal(line.unavailable, undefined);
});

test("a paid order takes only its own lines and quantities out of the cart", () => {
  const row = (productId, qty, selections = {}) => ({ productId, name: "x", price: 1, image: null, type: "order", selections, size: null, color: null, qty, arriveFrom: "", arriveTo: "", stock: 0 });
  const item = (roundId, qty, selections = {}, cancelled = false) => ({ roundId, qty, selections, cancelled });
  const cart = [row("a", 3), row("b", 1, { Өнгө: "Хар", Хэмжээ: "M" }), row("b", 1, { Өнгө: "Улаан", Хэмжээ: "M" }), row("c", 1)];
  const left = subtractOrdered(cart, [item("a", 1), item("b", 1, { Хэмжээ: "M", Өнгө: "Хар" }), item("c", 1, {}, true), item("gone", 5)]);
  assert.deepEqual(left.map((line) => [line.productId, line.qty, line.selections.Өнгө]), [["a", 2, undefined], ["b", 1, "Улаан"], ["c", 1, undefined]]);
  assert.deepEqual(subtractOrdered([row("a", 1)], [item("a", 2)]), []);
});

const row = (extra) => ({ productId: "p1", name: "Цамц", price: 1000, qty: 1, selections: { Хэмжээ: "M", Өнгө: "Хар" }, stock: 0, type: "order", ...extra });

test("the same goods are recognised whatever order the options were saved in", () => {
  const other = row({ selections: { Өнгө: "Хар", Хэмжээ: "M" }, qty: 2 });
  assert.equal(sameCartLine(row(), other), true);
  assert.equal(sameCartLine(row(), row({ selections: { Өнгө: "Цагаан", Хэмжээ: "M" } })), false);
  assert.deepEqual(parseCartJson(JSON.stringify([row(), other])).map((line) => line.qty), [3]);
});

test("the cart from another window keeps what this page already told the person", () => {
  const shown = [row({ price: 1200, priceWas: 1000 }), row({ productId: "p2", unavailable: true }), row({ productId: "gone" })];
  const [first, second, ...rest] = keepShown([row({ price: 1200, qty: 4 }), row({ productId: "p2" }), row({ productId: "new" })], shown);
  assert.deepEqual([first.qty, first.priceWas], [4, 1000]);
  assert.equal(second.unavailable, true);
  assert.deepEqual(rest.map((line) => line.productId), ["new"], "хассан бараа буцаж ирэхгүй");
  assert.equal(keepShown([row({ price: 1500 })], [row({ price: 1200 })])[0].priceWas, 1200, "нөгөө цонхонд өөрчлөгдсөн үнэ чимээгүй солигдохгүй");
});

test("a price reply is remembered apart from the cart and laid over whatever the cart holds by then", () => {
  const shown = [row({ price: 1500, stock: 3 }), row({ productId: "p2", unavailable: true }), row({ productId: "p3" })];
  const quotes = [{ productId: "p1", selections: { Өнгө: "Хар", Хэмжээ: "M" }, price: 1500, stock: 3 }, { productId: "p2", selections: row().selections, price: null, available: false }];
  const known = pricesOf(shown, quotes);
  assert.equal(Object.keys(known).length, 1, "асуугаагүй, боломжгүй барааны үнийг мэдсэн гэж тооцохгүй");
  const [line, other] = withPrices([row({ qty: 7 }), row({ productId: "p3", qty: 2 })], parsePrices(JSON.stringify(known)));
  assert.deepEqual([line.qty, line.price, line.stock, other.qty, other.price], [7, 1500, 3, 2, 1000]);
});

test("broken saved prices are ignored", () => {
  for (const raw of [null, "{", "null", "[]", '{"a":null,"b":{"price":"1"},"c":{"price":5}}']) assert.deepEqual(parsePrices(raw), {}, String(raw));
});
