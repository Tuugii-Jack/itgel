import assert from "node:assert/strict";
import { test } from "node:test";
import "./helpers/tsImports.mjs";

const { blockedText, changeLine, etaOf, piecesOf, roundTabOf, seenRounds, shipmentName, splitRows } = await import("../features/orders/lib/ship.ts");
const row = (name, state, extra = {}) => ({ roundId: name, name, state, qty: 3, byVariant: [{ selections: { Өнгө: "Хар" }, size: null, color: "Хар", qty: 3 }], closeAt: null, leadMinDays: 10, leadMaxDays: 15, ...extra });
const now = new Date("2026-12-28T04:00:00.000Z");

test("хэсэг: хаягаас, хуучин `closed` холбоосоос; анхдагч нь «Замд гараагүй»", () => {
  assert.deepEqual([roundTabOf(""), roundTabOf("transit"), roundTabOf("", "all"), roundTabOf("", "open"), roundTabOf("", "closed"), roundTabOf("буруу")], ["waiting", "transit", "all", "open", "waiting", "waiting"]);
});

test("замд болох, болохгүй нь: шалтгаанаар бүлэглэнэ", () => {
  const { ready, blocked } = splitRows([row("Ор", "waiting"), row("Сандал", "open"), row("Ширээ", "open"), row("Толь", "ready"), row("Хивс", "transit"), row("Гэрэл", "arrived")]);
  assert.deepEqual(ready.map((one) => one.name), ["Ор"]);
  assert.deepEqual(blockedText(blocked), ["Сандал, Ширээ: захиалга авч байгаа", "Толь: бэлэн бараа", "Хивс: аль хэдийн замд", "Гэрэл: бүрэн ирсэн"]);
  assert.equal(blockedText(Array.from({ length: 8 }, (_, i) => ({ name: `Б${i}`, reason: "бэлэн бараа" })))[0], "Б0, Б1, Б2, Б3, Б4 болон 3 бараа: бэлэн бараа");
  assert.equal(piecesOf([row("А", "open"), row("Б", "open")]), 6);
});

test("ачааны нэр өнөөдрөөр, ирэх өдөр гаргалтын хоногоор", () => {
  assert.deepEqual([shipmentName(now), shipmentName(new Date("2026-12-31T20:00:00.000Z"))], ["12-р сарын 28-ны ачаа", "1-р сарын 1-ний ачаа"]);
  // Хаагдсанаас 10–15 хоног; өнгөрсөн бол өнөөдрөөс; олон бараанд хамгийн эрт, хамгийн сүүл.
  assert.deepEqual(etaOf([row("А", "waiting", { closeAt: "2026-12-25T04:00:00.000Z" })], now), { from: "2027-01-04", to: "2027-01-09" });
  assert.deepEqual(etaOf([row("А", "waiting", { closeAt: "2026-11-01T04:00:00.000Z" })], now), { from: "2027-01-07", to: "2027-01-12" });
  assert.deepEqual(etaOf([row("А", "waiting", { closeAt: "2026-12-25T04:00:00.000Z" }), row("Б", "waiting", { closeAt: "2026-12-27T04:00:00.000Z", leadMaxDays: 30 })], now), { from: "2027-01-04", to: "2027-01-26" });
  assert.deepEqual(etaOf([row("А", "waiting", { closeAt: "2026-12-14T04:00:00.000Z" })], now), { from: "2026-12-28", to: "2026-12-29" }, "эхлэх өдөр өнгөрсөн бол өнөөдөр");
  assert.deepEqual(etaOf([], now), { from: "", to: "" });
});

test("хүсэлтэд харсан тоо, зөрүүгийн бичвэр", () => {
  assert.deepEqual(seenRounds([row("А", "waiting")]), [{ roundId: "А", qty: 3, variants: [{ selections: { Өнгө: "Хар" }, qty: 3 }] }]);
  assert.equal(changeLine({ roundId: "А", name: "Ор", label: "Хар", seen: 2, now: 3 }), "Ор, Хар: 2 ш байсан, одоо 3 ш");
  assert.equal(changeLine({ roundId: "А", name: "Ор", label: "", seen: 2, now: 0 }), "Ор: 2 ш байсан, одоо 0 ш");
});
