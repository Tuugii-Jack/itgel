import "./helpers/tsImports.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";

const { linkImage, renameValue, valueImage, valuesWith, withRename } = await import("../features/catalog/optionImages.ts");
const { productBody, seedProduct } = await import("../features/catalog/productDraft.ts");
const { selectionImage } = await import("../lib/options.ts");
const color = { name: "Өнгө", values: ["Хар", "Цагаан"], images: { Хар: "a" } };
const optionsOf = (options, images) => productBody({ ...seedProduct(null, "cat"), name: "Ор", options }, images).options;

test("нэг зургийг олон утгад холбож, авч болно; нэр засахад зураг нь дагана", () => {
  const both = linkImage(color, "Цагаан", "a");
  assert.deepEqual(both.images, { Хар: "a", Цагаан: "a" });
  assert.deepEqual(valuesWith([both], "a"), ["Хар", "Цагаан"]);
  assert.deepEqual(linkImage(both, "Хар", null).images, { Цагаан: "a" });
  assert.deepEqual(renameValue(both, "Хар", "Тас хар"), { name: "Өнгө", values: ["Тас хар", "Цагаан"], images: { "Тас хар": "a", Цагаан: "a" } });
  assert.deepEqual(renameValue({ name: "Урт", values: ["1"] }, "1", "2"), { name: "Урт", values: ["2"] });
  // Өмнө хассан ижил нэртэй утгын зураг шинэ нэрэнд наалдахгүй.
  assert.deepEqual(renameValue({ ...color, values: ["Цагаан"] }, "Цагаан", "Хар").images, {});
});

test("бичиж дуусаагүй нэр хадгалахад орно; хоосон, давхардсан, өөр төрлийнх бол хуучнаараа", () => {
  const rename = (to, index = 0, from = "Хар") => withRename([color], { index, from, to })[0].values;
  assert.deepEqual(rename(" Тас хар "), ["Тас хар", "Цагаан"]);
  for (const kept of [rename("  "), rename("Цагаан"), rename("x", 1), rename("x", 0, "Алга"), withRename([color], null)[0].values]) assert.deepEqual(kept, color.values);
});

test("илгээх бие: зурагт хүрээгүй бараанд талбар нэмэгдэхгүй, барааны зургаас хассан, хасагдсан утгын холбоос явахгүй", () => {
  assert.deepEqual(optionsOf([{ name: "Өнгө", values: ["Хар"] }], ["a"]), [{ name: "Өнгө", values: ["Хар"] }]);
  assert.deepEqual(optionsOf([color], ["a"]), [color]);
  assert.deepEqual(optionsOf([color], []), [{ ...color, images: {} }]);
  assert.deepEqual(optionsOf([{ ...color, values: [" Цагаан "], images: { Хар: "a", " Цагаан ": "b" } }], ["a", "b"]), [{ name: "Өнгө", values: ["Цагаан"], images: { Цагаан: "b" } }]);
  const seeded = seedProduct({ name: "Ор", options: [color] }, "cat").options[0];
  assert.deepEqual(seeded, color);
  assert.notEqual(seeded.images, color.images);
  assert.equal(valueImage(color, "Хар", ["b"]), null);
});

test("сагсны зураг: сонгосон утгынх, хоёр төрөл бол эхнийх, байхгүй бол эхний зураг", () => {
  const product = { images: ["first", "a", "b"], options: [{ name: "Урт", values: ["1"] }, color, { name: "Код", values: ["K"], images: { K: "b" } }] };
  assert.equal(selectionImage(product, { Урт: "1", Өнгө: "Хар", Код: "K" }), "a");
  assert.equal(selectionImage(product, { Урт: "1", Өнгө: "Цагаан", Код: "K" }), "b");
  assert.equal(selectionImage(product, { Урт: "1", Өнгө: "Цагаан" }), "first");
  assert.equal(selectionImage({ images: [], options: [] }, {}), null);
});
