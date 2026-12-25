import assert from "node:assert/strict";
import { test } from "node:test";
import "./helpers/tsImports.mjs";

const { khorooFor, UB_DISTRICTS } = await import("../lib/locations.ts");
const after = (from, to) => khorooFor(from, to, "3-р хороо", UB_DISTRICTS);

test("дүүргээс аймагт шилжихэд «3-р хороо» сум болж үлдэхгүй", () => {
  assert.equal(after("Баянгол", "Архангай аймаг"), "");
  assert.equal(after("Архангай аймаг", "Баянгол"), "");
  assert.equal(after("Архангай аймаг", "Дорнод аймаг"), "", "өөр аймгийн сум");
  assert.equal(after("Сүхбаатар", "Сүхбаатар аймаг"), "", "ижил нэртэй дүүрэг, аймаг");
  assert.equal(after("Баянгол", null), "", "сонголтоо арилгаад дараа нь аймаг сонгож болно");
});

test("бичсэн хороогоо шалтгаангүй алдахгүй", () => {
  assert.equal(after("Баянгол", "Сүхбаатар"), "3-р хороо");
  assert.equal(after(null, "Баянгол"), "3-р хороо", "хороогоо түрүүлж бичсэн");
  assert.equal(after("Архангай аймаг", "Архангай аймаг"), "3-р хороо");
});
