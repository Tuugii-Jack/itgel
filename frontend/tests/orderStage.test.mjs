import assert from "node:assert/strict";
import { test } from "node:test";
import "./helpers/tsImports.mjs";

const { gotBy, missingText, owes, stageOf, stageParam } = await import("../features/orders/lib/stage.ts");
const asked = (extra = {}) => ({ stage: "", status: "", batch: "", q: "", deleted: false, ...extra });

test("анхдагч нь Идэвхтэй; хайлт, багц, өмнөх төлөвийн холбоос бүх захиалгаас хайдаг хэвээр", () => {
  assert.equal(stageOf(asked()), "active");
  for (const status of ["NEW", "CONFIRMED", "IN_BATCH", "IN_TRANSIT", "ARRIVED"]) assert.equal(stageOf(asked({ status })), "active");
  assert.equal(stageOf(asked({ status: "CANCELLED" })), "cancelled");
  for (const old of [{ status: "HANDED_OVER" }, { q: "PH-1" }, { batch: "b1" }, { deleted: true, stage: "done" }]) assert.equal(stageOf(asked(old)), "all", JSON.stringify(old));
  assert.equal(stageOf(asked({ stage: "active", status: "HANDED_OVER" })), "active");
  assert.equal(stageOf(asked({ stage: "done", q: "PH-1" })), "done");
  assert.equal(stageOf(asked({ stage: "хог" })), "active");
});

test("хаягт хэрэгтэй үед л `stage` бичигдэнэ, буцааж уншихад яг тэр хэсэг", () => {
  assert.equal(stageParam("active", { status: "", batch: "", q: "" }), null);
  assert.equal(stageParam("active", { status: "HANDED_OVER", batch: "", q: "" }), "active");
  assert.equal(stageParam("cancelled", { status: "", batch: "", q: "" }), "cancelled");
  for (const next of ["active", "done", "cancelled"]) for (const more of [{}, { q: "x" }, { batch: "b" }, { status: "HANDED_OVER" }]) {
    const rest = { status: "", batch: "", q: "", ...more };
    assert.equal(stageOf(asked({ ...rest, stage: stageParam(next, rest) ?? "" })), next, JSON.stringify([next, more]));
  }
});

test("яаж авсан, юу дутууг нэг өгүүлбэрээр", () => {
  const done = { done: true, handed: true, completedAt: null, courierName: null };
  assert.equal(gotBy({ ...done, by: "PICKUP" }), "Дэлгүүрээс");
  assert.equal(gotBy({ ...done, by: "DELIVERY", courierName: "Б. Болд" }), "Хүргэлтээр, Б. Болд");
  assert.equal(gotBy({ ...done, by: "BOTH", courierName: "Б. Болд" }), "Дэлгүүрээс, хүргэлтээр, Б. Болд");
  assert.deepEqual([owes({ completion: { ...done, done: false } }), owes({ completion: done }), owes({ completion: null }), owes({})], [true, false, false, false]);
  assert.deepEqual([{ kind: "WAITING", name: "Сандал", qty: 4 }, { kind: "TO_HAND", name: "Сандал", qty: 2 }, { kind: "TO_DELIVER", name: "Ор", qty: 1 }, { kind: "SHOP_DUE", amount: 5000 }, { kind: "LEASING_DUE", amount: 60000 }].map(missingText),
    ["Сандал: 4 ширхэг ирээгүй", "Сандал: 2 ширхэг өгөөгүй", "Ор: 1 ширхэг хүргэгдээгүй", "Төлбөр 5,000₮ дутуу", "Лизингийн үлдэгдэл 60,000₮ дутуу"]);
});
