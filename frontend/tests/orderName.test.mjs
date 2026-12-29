import assert from "node:assert/strict";
import test from "node:test";
import "./helpers/tsImports.mjs";


const { goodsLabel, orderName, orderNames } = await import("../lib/orderName.ts");
const order = (code, names, createdAt = "2026-12-20T04:00:00.000Z") => ({ code, createdAt, items: names.map((name) => (typeof name === "string" ? { name } : name)) });

test("захиалгыг бараагаар нь нэрлэнэ: олон бараа тоотойгоо, ижил нэр нэг, цуцалсан нь орохгүй", () => {
  assert.equal(goodsLabel(order("a", ["Модон ор"])), "Модон ор");
  assert.equal(goodsLabel(order("a", ["Модон ор", "Ширээ"])), "Модон ор ба 1 бараа");
  assert.equal(goodsLabel(order("a", ["Модон ор", "Модон ор", "Ширээ", "Сандал"])), "Модон ор ба 2 бараа");
  assert.equal(goodsLabel(order("a", [{ name: "Модон ор", cancelled: true }, "Ширээ"])), "Ширээ");
  assert.equal(goodsLabel(order("a", [{ name: "Модон ор", cancelled: true }])), "Модон ор", "бүгд цуцлагдсан");
  assert.equal(goodsLabel(order("a", [])), "Бараа");
  assert.equal(orderName(order("a", ["Модон ор"])), "Модон ор, 12-р сарын 20");
});

test("зэрэгцсэн захиалга өдрөөр, ижил өдрийнх цагаар ялгагдана", () => {
  const rows = [order("a", ["Ор"], "2026-12-20T02:05:00.000Z"), order("b", ["Ор"], "2026-12-20T06:30:00.000Z"), order("c", ["Ор"], "2026-12-21T06:30:00.000Z"), order("d", ["Ширээ"])];
  assert.deepEqual([...orderNames(rows).values()], ["Ор, 12-р сарын 20, 10:05", "Ор, 12-р сарын 20, 14:30", "Ор, 12-р сарын 21", "Ширээ, 12-р сарын 20"]);
});
