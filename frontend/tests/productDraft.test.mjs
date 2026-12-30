import "./helpers/tsImports.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";

const { productBody, productProblem, seedProduct, withTyped } = await import("../features/catalog/productDraft.ts");
const draft = (extra = {}) => ({ ...seedProduct(null, "cat"), name: "Ширээ", ...extra });

test("хоосон тайлбар шинэ бараанд явахгүй, өмнө байсныг арилгасан бол явна", () => {
  assert.equal(productBody(draft({ description: "  " }), []).description, undefined);
  assert.equal(productBody(draft({ description: "" }), [], true).description, "");
  assert.equal(productBody(draft({ description: " Модон " }), [], true).description, "Модон");
});

test("бичээд нэмээгүй утга алга болохгүй, давхардахгүй", () => {
  const options = [{ name: "Өнгө", values: ["Хар"] }, { name: "Урт", values: [] }];
  assert.deepEqual(withTyped(options, ["Хар, Цагаан"]), [{ name: "Өнгө", values: ["Хар", "Цагаан"] }, options[1]]);
  assert.deepEqual(productBody(draft({ options }), []).options, [{ name: "Өнгө", values: ["Хар"] }], "зураг оруулахын өмнөх урьдчилсан хүсэлтэд утгагүй төрөл явахгүй");
});

test("нэртэй боловч утгагүй төрлийг чимээгүй хаяхгүй: юу хийхийг нэрээр нь хэлнэ", () => {
  const color = { name: "Өнгө", values: ["Хар"] };
  for (const values of [[], [""], ["  "]]) assert.equal(productProblem(draft({ options: [color, { name: " Материал ", values }] })), "«Материал» төрөлд утга нэмнэ үү эсвэл хасна уу.");
  assert.equal(productProblem(draft({ options: withTyped([color, { name: "Материал", values: [] }], [undefined, "Мод"]) })), null, "бичээд нэмээгүй утга тооцогдоно");
  assert.equal(productProblem(draft({ options: [color, { name: "", values: [] }] })), null, "нэр, утга хоёулаа хоосон мөрөнд бичсэн зүйл алга");
});

test("бөглөөгүй хүснэгтийн мөр хадгалалтыг зогсоохгүй, хагас бөглөснийг хэлнэ", () => {
  const empty = { size: "", heightRange: "", chestCm: "" };
  assert.deepEqual(productBody(draft({ sizeChart: [empty, { ...empty, size: "S" }] }), []).sizeChart, [{ ...empty, size: "S" }]);
  assert.match(productProblem(draft({ sizeChart: [{ ...empty, heightRange: "150" }] })), /хэмжээгээ/);
});

test("серверийн хязгаарыг өмнө нь хэлнэ", () => {
  assert.equal(productProblem(draft()), null);
  assert.match(productProblem(draft({ name: " " })), /нэрээ/);
  assert.match(productProblem(draft({ categoryId: "" })), /Ангиллаа/);
  assert.match(productProblem(draft({ options: [{ name: "", values: ["Хар"] }] })), /нэр өгнө үү/);
  assert.match(productProblem(draft({ options: [{ name: "Өнгө", values: ["Хар"] }, { name: "Өнгө", values: ["Улаан"] }] })), /Ижил нэртэй/);
  assert.match(productProblem(draft({ options: [{ name: "Өнгө", values: ["х".repeat(41)] }] })), /хэт урт/);
});

test("хуучин хэмжээ, өнгийг сонголт болгоно", () => {
  assert.deepEqual(seedProduct({ name: "Куртик", options: [], sizes: ["110"], colors: ["Ягаан"] }, "cat").options, [{ name: "Хэмжээ", values: ["110"] }, { name: "Өнгө", values: ["Ягаан"] }]);
});
