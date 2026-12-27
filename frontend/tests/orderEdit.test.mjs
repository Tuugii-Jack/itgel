import "./helpers/tsImports.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";

const { changeText, draftProblem, draftsOf, draftTotal, goodsOf, isEdited, maxQty, newDraft, requestLines, swapped } = await import("../features/orders/lib/orderEdit.ts");

const COLOR = { name: "Өнгө", values: ["Хар", "Цагаан", "Улаан"] };
const of = (value) => ({ Өнгө: value });
const round = (id, sellPrice, extra = {}) => ({ id, roundNo: 1, sellPrice, optionPrices: [], skuStocks: [], type: "ready", status: "ACTIVE", ...extra });
const product = (id, rounds, extra = {}) => ({ id, name: `Бараа ${id}`, options: [COLOR], images: [], rounds, ...extra });
const item = (id, extra = {}) => ({ id, productId: "a", roundId: "ra", name: "Бараа a", selections: of("Хар"), qty: 2, unitPrice: 20_000, total: 40_000, cancelled: false, ...extra });
const products = { a: product("a", [round("ra", 25_000, { optionPrices: [{ skuKey: "x", selections: of("Улаан"), sellPrice: 30_000 }] })], { combos: [{ selections: of("Цагаан"), unavailable: true }] }), b: product("b", [round("rb", 7_000)]) };
const other = { product: products.b, round: products.b.rounds[0] };
const [draft] = draftsOf([item("i1")]);
const goods = goodsOf(draft, products);

test("өөрчлөөгүй, цуцлагдсан мөр илгээгдэхгүй; буцаагаад байсан шигээ болговол өөрчлөгдөөгүйд тооцно", () => {
  assert.equal(draftsOf([item("i1"), item("i2", { cancelled: true })]).length, 1);
  assert.equal(isEdited(draft), false);
  assert.deepEqual(requestLines([draft, { ...draft, selections: of("Хар"), qty: 2 }, swapped(swapped(draft, other), goods)]), []);
});

test("тоо солиход зөвхөн тоо, сонголт эсвэл бараа солиход бүтнээр, шинэ бараа id-гүй явна", () => {
  assert.deepEqual(requestLines([{ ...draft, qty: 3 }]), [{ itemId: "i1", qty: 3 }]);
  assert.deepEqual(requestLines([{ ...draft, selections: of("Улаан") }]), [{ itemId: "i1", productId: "ra", selections: of("Улаан"), qty: 2 }]);
  assert.deepEqual(requestLines([swapped(draft, other), newDraft(other)]), [{ itemId: "i1", productId: "rb", selections: of("Хар"), qty: 2 }, { productId: "rb", selections: of("Хар"), qty: 1 }]);
});

test("дүн: хөндөөгүй ба багасгасан нь хуучин үнээр, нэмсэн ширхэг, сольсон нь одоогийн үнээр", () => {
  const total = (patch, at = goods) => draftTotal({ ...draft, ...patch }, at);
  assert.deepEqual([total({}), total({ qty: 1 }), total({ qty: 3 }), total({ selections: of("Улаан") })], [40_000, 20_000, 65_000, 60_000]);
  assert.equal(draftTotal(swapped(draft, other), other), 14_000);
  // Одоогийн үнийг уншаагүй байхад буруу дүн харуулахгүй.
  assert.deepEqual([total({ qty: 3 }, null), total({ qty: 1 }, null), total({}, null)], [null, 20_000, 40_000]);
});

test("буруу сонголтыг хэлнэ; багасгах, хөндөөгүй мөрд юу ч шаардахгүй", () => {
  assert.equal(draftProblem({ ...draft, selections: of("Цагаан") }, goods), "Ийм хослол байхгүй. Өөр сонголт авна уу.");
  assert.equal(draftProblem({ ...draft, selections: {} }, goods), "Өнгө сонгоно уу.");
  const gone = { ...draft, item: item("i1", { selections: of("Цагаан") }), selections: of("Цагаан") };
  assert.deepEqual([draftProblem(gone, goods), draftProblem({ ...gone, qty: 1 }, null)], [null, null]);
  assert.match(draftProblem({ ...gone, qty: 3 }, goods), /байхгүй/);
  assert.match(draftProblem({ ...draft, qty: 3 }, goodsOf(draft, { a: null })), /олдсонгүй/);
  assert.deepEqual([maxQty(draft), maxQty({ ...draft, item: item("i1", { qty: 80 }) })], [50, 80]);
});

test("түүхийн бичвэр юуг юу болгосныг хэлнэ", () => {
  const line = (extra = {}) => ({ name: "Гутал", selections: of("Хар"), qty: 2, unitPrice: 20_000, ...extra });
  assert.equal(changeText({ from: null, to: [line()] }), "Нэмсэн: Гутал, Хар, 2 ширхэг");
  assert.equal(changeText({ from: line(), to: [line({ qty: 3 })] }), "Гутал, Хар: 2 → 3 ширхэг");
  assert.match(changeText({ from: line(), to: [line(), line({ qty: 3, unitPrice: 25_000 })] }), /^Гутал, Хар: 2 → 5 ширхэг \(нэмсэн 3 нь 25,000\s?₮-өөр\)$/);
  assert.equal(changeText({ from: line(), to: [line({ selections: of("Цагаан"), qty: 1 })] }), "Гутал, Хар, 2 ширхэг → Гутал, Цагаан, 1 ширхэг");
  assert.equal(changeText({ from: line({ selections: {} }), to: [line({ name: "Цүнх", selections: {}, qty: 1 })] }), "Гутал, 2 ширхэг → Цүнх, 1 ширхэг");
});
