import "./helpers/tsImports.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";

const { draftProblem, effectivePrices, EVERY_COMBO, optionCounts, priceByOf, rebaseStock, reseedStock, roundAmounts, seedDraft, seenStock, shownPrice, splitPrices } = await import("../features/catalog/roundDraft.ts");
const SIZE = { name: "Урт", values: ["120 см", "160 см"] };
const COLOR = { name: "Өнгө", values: ["Хар", "Цагаан"] };
const price = (selections, sellPrice) => ({ selections, price: sellPrice, sellPrice });
const byLength = [["120 см", "Хар", 245000], ["120 см", "Цагаан", 245000], ["160 см", "Хар", 285000], ["160 см", "Цагаан", 285000]].map(([a, b, p]) => price({ Урт: a, Өнгө: b }, p));

test("бүгд нэг үнэтэй барааны үндсэн үнийг солиход сонголт бүр дагана", () => {
  const draft = seedDraft([COLOR], { sellPrice: 299000, optionPrices: COLOR.values.map((value) => price({ Өнгө: value }, 299000)) }, false);
  assert.equal(draft.priceBy, "");
  const body = roundAmounts({ ...draft, sell: "310000" }, false, true);
  assert.equal(body.sellPrice, 310000);
  assert.deepEqual(body.optionPrices.map((row) => row.sellPrice), [310000, 310000]);
});

test("өмнө нь үнэ тавиагүй бараанд сонголтын мөр зохиож илгээхгүй", () => {
  const draft = seedDraft([COLOR], null, false);
  assert.deepEqual(roundAmounts({ ...draft, sell: "39,900" }, false, true), { costPrice: 0, sellPrice: 39900, stock: 0, optionPrices: [], skuStocks: [] });
});

test("үнэ юунаас хамаарахыг өмнөх үнээс таньна", () => {
  const draft = seedDraft([SIZE, COLOR], { sellPrice: 285000, optionPrices: byLength }, false);
  assert.equal(draft.priceBy, "Урт");
  assert.equal(priceByOf([SIZE, COLOR], [...draft.prices.slice(0, 3), { ...draft.prices[3], sell: "1" }], "285000"), EVERY_COMBO);
  assert.deepEqual(shownPrice(roundAmounts(draft, false, true)), { price: 245000, priceMax: 285000 });
});

test("сонголтоор өөр үнэтэй болгоход хоосон нүд үндсэн үнээр эхэлнэ, буцаахад бичсэн үнэ мартагдахгүй", () => {
  const draft = splitPrices({ ...seedDraft([SIZE], null, false), sell: "285000" }, "Урт");
  assert.deepEqual(draft.prices.map((row) => row.sell), ["285000", "285000"]);
  const typed = { ...draft, prices: [{ ...draft.prices[0], sell: "245000" }, draft.prices[1]] };
  assert.deepEqual(effectivePrices(splitPrices(typed, "")).map((row) => row.sell), ["285000", "285000"]);
  assert.deepEqual(splitPrices(splitPrices(typed, ""), "Урт").prices.map((row) => row.sell), ["245000", "285000"]);
});

test("үлдэгдэл: сонголттой бол хослолын нийлбэр, урьдчилсан захиалгад үлдэгдэл явахгүй", () => {
  const draft = seedDraft([COLOR], { sellPrice: 1000, stock: 7, skuStocks: [{ selections: { Өнгө: "Хар" }, stock: 4 }, { selections: { Өнгө: "Цагаан" }, stock: 3 }] }, true);
  assert.equal(roundAmounts(draft, true, true).stock, 7);
  assert.deepEqual(roundAmounts(draft, false, true).skuStocks, []);
  assert.equal(roundAmounts(draft, false, true).stock, 0);
  assert.deepEqual(seedDraft([COLOR], { sellPrice: 1000, skuStocks: [{ selections: { Өнгө: "Хар" }, stock: 4 }] }, false).skus.map((row) => row.stock), ["", ""], "шинэ гаргалтад хуучин үлдэгдэл хуулагдахгүй");
});

test("буруу тоог зөвхөн харагдаж байгаа талбараас хэлнэ", () => {
  const draft = { ...seedDraft([COLOR], { sellPrice: 1000 }, false), stock: "1.5" };
  assert.equal(draftProblem(draft, false, false), null);
  assert.match(draftProblem(draft, true, false), /Үлдэгдлийг/);
  assert.match(draftProblem({ ...draft, sell: "12.5" }, false, true), /Үнийг/);
  assert.match(draftProblem({ ...draft, prices: Array(401).fill(draft.prices[0]) }, false, true), /Хослол хэт олон/);
});

test("сонголтын товч бичиг", () => {
  assert.equal(optionCounts([SIZE, COLOR]), "2 урт, 2 өнгө");
  assert.equal(optionCounts([]), "Сонголтгүй");
});

test("энэ хооронд зарагдсан бол хөндөөгүй нүд шинэ тоогоо авна, бичсэн нь хэвээр", () => {
  const round = { sellPrice: 1000, stock: 7, skuStocks: [{ selections: { Өнгө: "Хар" }, stock: 4 }, { selections: { Өнгө: "Цагаан" }, stock: 3 }] };
  const draft = seedDraft([COLOR], round, true);
  const typed = { ...draft, skus: [draft.skus[0], { ...draft.skus[1], stock: "9" }] };
  const now = { stock: 4, skuStocks: [{ selections: { Өнгө: "Хар" }, stock: 2 }, { selections: { Өнгө: "Цагаан" }, stock: 2 }] };
  assert.deepEqual(rebaseStock(typed, seenStock(round), now).skus.map((row) => row.stock), ["2", "9"]);
  assert.equal(rebaseStock({ ...draft, stock: "7" }, seenStock(round), now).stock, "4");
  assert.equal(rebaseStock({ ...draft, stock: "12" }, seenStock(round), now).stock, "12");
});

test("сонголт нэмэхэд бичсэн тоо үлдэж, шинэ хослол хоосон", () => {
  const draft = seedDraft([COLOR], { stock: 5, skuStocks: [{ selections: { Өнгө: "Цагаан" }, stock: 2 }] }, true);
  const typed = draft.skus.map((row, i) => (i === 0 ? { ...row, stock: "9" } : row));
  assert.deepEqual(reseedStock([{ name: "Өнгө", values: [...COLOR.values, "Ногоон"] }], typed).map((row) => row.stock), ["9", "2", ""]);
  assert.deepEqual(reseedStock([COLOR], [], [{ selections: { Өнгө: "Хар" }, stock: 4 }]).map((row) => row.stock), ["4", ""]);
});

test("гаргалт засах бие: хамт утгатай талбарууд хамтдаа, өөрчлөөгүй нь явахгүй", async () => {
  const { changedOf } = await import("../features/catalog/roundDraft.ts");
  const opened = { costPrice: 0, sellPrice: 100, stock: 3, optionPrices: [], skuStocks: [], closeAt: null, status: "ACTIVE", note: null, batchId: "b1" };
  const ready = { ...opened, batchId: undefined }; delete ready.batchId;
  assert.deepEqual(changedOf(opened, ready, true), { stock: 3, skuStocks: [] }, "үлдэгдлийг сервер `seen`-тэй тулгана");
  assert.deepEqual(changedOf(opened, opened, false), {});
  assert.deepEqual(changedOf(opened, { ...opened, sellPrice: 120 }, false), { sellPrice: 120, optionPrices: [] });
  assert.deepEqual(changedOf(opened, { ...opened, batchId: null, status: "HIDDEN" }, false), { batchId: null, status: "HIDDEN" });
  assert.deepEqual(changedOf(opened, opened, false, new Set(["sellPrice", "status"])), { sellPrice: 100, optionPrices: [], status: "ACTIVE" }, "өмнөх оролдлогод явсан талбар буцаасан ч дахин явна");
});

test("409-ийн дараа маягтын мэдэхгүй сонголт «харсан» болохгүй", async () => {
  const { seenAfter } = await import("../features/catalog/roundDraft.ts");
  const round = { sellPrice: 1000, stock: 7, skuStocks: [{ selections: { Өнгө: "Хар" }, stock: 4 }, { selections: { Өнгө: "Цагаан" }, stock: 3 }] };
  const draft = seedDraft([COLOR], round, true), sold = [{ selections: { Өнгө: "Хар" }, stock: 2 }, { selections: { Өнгө: "Цагаан" }, stock: 3 }];
  assert.deepEqual(seenAfter(seenStock(round), { stock: 5, skuStocks: sold }, draft), { seen: { stock: 5, skuStocks: sold }, unknown: [] });
  assert.deepEqual(seenAfter(seenStock(round), { stock: 10, skuStocks: [...sold, { selections: { Өнгө: "Ногоон" }, stock: 5 }] }, draft), { seen: { stock: 10, skuStocks: sold }, unknown: ["Ногоон"] });
});
