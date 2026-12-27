import "./helpers/tsImports.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";

const { carryCombos, comboBody, comboCount, comboInfo, comboProblem, comboValues, editCombos, seedCombos } = await import("../features/catalog/comboDraft.ts");
const { productBody, seedProduct } = await import("../features/catalog/productDraft.ts");
const { optionValueMissing, selectionImage } = await import("../lib/options.ts");
const { linkImage, withRename } = await import("../features/catalog/optionImages.ts");

const COLOR = { name: "Өнгө", values: ["Хар", "Цагаан"] };
const SIZE = { name: "Хэмжээ", values: ["S", "M"] };
const of = (color, size) => ({ Өнгө: color, Хэмжээ: size });
const SAVED = [{ selections: of("Хар", "S"), price: 60000, image: "a" }, { selections: of("Хар", "M"), unavailable: true }];
const base = [COLOR, SIZE];
const rows = () => seedCombos(base, SAVED);
const body = (options, list) => comboBody(options, list, ["a", "b"]);

test("хадгалсан хослолууд маягтад орж, өөрчлөөгүй бол яг хэвээрээ буцаж явна", () => {
  assert.deepEqual(body(base, rows()), SAVED);
  assert.deepEqual(comboInfo(rows(), ["Цагаан", "S"]), { price: "", image: null, unavailable: false });
  assert.deepEqual(comboValues(base), [["Хар", "S"], ["Хар", "M"], ["Цагаан", "S"], ["Цагаан", "M"]]);
  assert.deepEqual(seedCombos([COLOR], SAVED), [], "сонголттойгоо таарахгүй хуучин мөр орохгүй");
});

test("утга, төрлийн нэрийг солиход үнэ, зураг, тэмдэг дагана", () => {
  const renamed = withRename(base, { index: 0, from: "Хар", to: "Хар мат" });
  assert.deepEqual(body(renamed, carryCombos(rows(), base, renamed)).map((row) => row.selections), [of("Хар мат", "S"), of("Хар мат", "M")]);
  // Нэрийг үсэг үсгээр бичдэг: дундаа хоосон, өөр төрөлтэй ижил болсон ч алдагдахгүй.
  let options = base, list = rows();
  for (const name of ["Хэмжэ", "", "Өнгө", "Размер"]) {
    const next = options.map((option, i) => (i === 1 ? { ...option, name } : option));
    list = carryCombos(list, options, next);
    options = next;
  }
  assert.deepEqual(body(options, list)[0], { selections: { Өнгө: "Хар", Размер: "S" }, price: 60000, image: "a" });
  const linked = base.map((option, i) => (i === 0 ? linkImage(option, "Хар", "b") : option));
  assert.deepEqual(body(linked, carryCombos(rows(), base, linked)), SAVED, "утгад зураг холбоход хөндөгдөхгүй");
});

test("утга нэмэх, хасах: нэмсэн нь хоосон, хассаных нь арилна, бусад нь хэвээр", () => {
  const more = [COLOR, { ...SIZE, values: ["S", "M", "L"] }], fewer = [COLOR, { ...SIZE, values: ["S"] }];
  assert.deepEqual(body(more, carryCombos(rows(), base, more)), SAVED);
  assert.deepEqual(body(fewer, carryCombos(rows(), base, fewer)), [SAVED[0]]);
});

test("шинэ төрөл нэмэхэд бичсэн нь утга бүрд хуулагдана; хасахад бүгдэд ижил нь л үлдэнэ", () => {
  const added = [...base, { name: "Материал", values: [] }], filled = [...base, { name: "Материал", values: ["Мод", "Төмөр"] }];
  const waiting = carryCombos(rows(), base, added);
  assert.deepEqual(body(added, waiting), SAVED, "утгагүй төрөл хослолд орохгүй");
  const both = carryCombos(waiting, added, filled);
  assert.deepEqual(body(filled, both).map((row) => [row.selections.Материал, row.price ?? null, row.unavailable ?? false]), [["Мод", 60000, false], ["Төмөр", 60000, false], ["Мод", null, true], ["Төмөр", null, true]]);
  assert.deepEqual(body(base, carryCombos(both, filled, filled.slice(0, 2))), SAVED);
  const changed = editCombos(both, [["Хар", "S", "Мод"]], { price: "70000" });
  assert.deepEqual(body(base, carryCombos(changed, filled, filled.slice(0, 2)))[0], { selections: of("Хар", "S"), image: "a" }, "үнэ нь зөрсөн бол таамаглахгүй, зураг нь ижил");
});

test("олон хослолыг зэрэг засах, арилгах", () => {
  const all = editCombos(rows(), comboValues(base).filter((values) => values[1] === "S"), { price: "50000" });
  assert.deepEqual(body(base, all).map((row) => [row.price ?? null, row.image ?? null, row.unavailable ?? false]), [[50000, "a", false], [null, null, true], [50000, null, false]]);
  assert.deepEqual(editCombos(rows(), [["Хар", "M"]], { unavailable: false }).length, 1);
});

test("буруу үнэ, бүгд байхгүй бол хадгалахаас өмнө хэлнэ; хэт олон хослолыг зохиохгүй", () => {
  assert.equal(comboProblem(base, rows()), null);
  assert.match(comboProblem(base, editCombos(rows(), [["Цагаан", "S"]], { price: "12.5" })), /«Цагаан, S»/);
  assert.match(comboProblem(base, editCombos([], comboValues(base), { unavailable: true })), /Дор хаяж нэгийг/);
  const huge = Array.from({ length: 12 }, (_, i) => ({ name: `Т${i}`, values: Array.from({ length: 40 }, (_, j) => `${j}`) }));
  assert.ok(comboCount(huge) > 1e18);
  assert.deepEqual([comboValues(huge), body(huge, []), comboProblem(huge, [])], [[], [], null]);
});

test("барааны бие: бөглөөгүй бол талбар нь явахгүй, арилгасан бол хоосноор нь явна", () => {
  const product = { name: "Гутал", options: base, combos: SAVED, images: ["a"], sizeChart: [], categoryId: "c" };
  const draft = seedProduct(product, "c");
  assert.deepEqual(productBody(draft, ["a"]).combos, SAVED);
  assert.ok(!("combos" in productBody({ ...draft, combos: [] }, ["a"])));
  assert.deepEqual(productBody({ ...draft, combos: [] }, ["a"], false, true).combos, []);
  assert.equal(productBody(draft, []).combos[0].image, undefined, "барааны зургаас хассан бол холбохгүй");
});

test("дэлгүүр: сонгосонтой нь нийцэх хослолгүй утга л «Байхгүй»; зураг нь хослол, утга, эхний зураг", () => {
  const product = { images: ["front"], options: [{ ...COLOR, images: { Хар: "black" } }, SIZE], combos: [{ selections: of("Хар", "S"), image: "black-s" }, { selections: of("Хар", "M"), unavailable: true }] };
  assert.equal(optionValueMissing(product, {}, "Хэмжээ", "M"), false, "цагаан M байгаа");
  assert.equal(optionValueMissing(product, { Өнгө: "Хар" }, "Хэмжээ", "M"), true);
  assert.equal(optionValueMissing(product, { Өнгө: "Цагаан" }, "Хэмжээ", "M"), false);
  assert.equal(optionValueMissing(product, { Хэмжээ: "M" }, "Өнгө", "Хар"), true);
  assert.equal(optionValueMissing({ ...product, combos: [{ selections: of("Хар", "S"), unavailable: true }, { selections: of("Хар", "M"), unavailable: true }] }, {}, "Өнгө", "Хар"), true, "аль ч хэмжээгээр байхгүй");
  assert.deepEqual([of("Хар", "S"), of("Хар", "M"), of("Цагаан", "S"), { Өнгө: "Хар" }].map((row) => selectionImage(product, row)), ["black-s", "black", "front", "black"]);
});
