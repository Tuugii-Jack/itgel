import "./helpers/tsImports.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";

const { hasStarted, startClock, startsOn, startsText } = await import("../lib/starting.ts");
const { canDelay, canStartNow, untilNextClose, waits } = await import("../features/catalog/releases.ts");
const { roundAmounts, seedDraft, shownPrice } = await import("../features/catalog/roundDraft.ts");
/** Улаанбаатарын 2026-12-30 23:30. */
const NOW = Date.parse("2026-12-30T23:30:00+08:00"), at = (text) => new Date(`${text}+08:00`).toISOString();
const round = (extra) => ({ id: "r", status: "ACTIVE", closeAt: at("2027-01-10T18:00:00"), startAt: null, stock: 0, orderedQty: 0, createdAt: at("2026-12-20T10:00:00"), ...extra });

test("эхлэх яг мөчдөө эхэлсэнд тооцно", () => {
  const start = at("2026-12-31T10:00:00"), ms = Date.parse(start);
  assert.equal(hasStarted(start, ms - 1_000), false);
  assert.equal(hasStarted(start, ms - 1), false);
  assert.equal(hasStarted(start, ms), true);
  assert.equal(hasStarted(start, ms + 1_000), true);
});

test("«Маргааш» нь Улаанбаатарын өдрөөр: шөнө дундаас өмнө, хойно, жил солигдоход", () => {
  assert.equal(startsText(at("2026-12-30T23:45:00"), NOW), "Өнөөдөр 23:45-д эхэлнэ");
  assert.equal(startsText(at("2026-12-31T00:15:00"), NOW), "Маргааш 00:15-д эхэлнэ");
  assert.equal(startsText(at("2026-12-31T10:00:00"), NOW), "Маргааш 10:00-д эхэлнэ");
  assert.equal(startsText(at("2027-01-01T10:00:00"), NOW), "1-р сарын 1, 10:00-д эхэлнэ");
  assert.equal(startsText(at("2027-01-01T10:00:00"), NOW + 3_600_000), "Маргааш 10:00-д эхэлнэ");
  assert.equal(startsOn(at("2026-12-31T10:00:00")), "12-р сарын 31, 10:00-д эхэлнэ", "кэшлэгдэх HTML-д «маргааш» гэж бичихгүй");
});

test("эхлэхэд үлдсэн хугацаа", () => {
  assert.equal(startClock(at("2026-12-31T10:00:00"), NOW), "10:30:00");
  assert.equal(startClock(at("2027-01-02T00:35:05"), NOW), "2 өдөр 01:05");
  assert.equal(startClock(at("2026-12-30T23:30:09"), NOW), "00:00:09");
  assert.equal(startClock(at("2026-12-30T10:00:00"), NOW), "00:00:00");
});

test("админ: захиалга орсон гаргалтад цаг тавихгүй, эхлээгүй ба ноорогийг одоо эхлүүлнэ", () => {
  const now = new Date(NOW), later = { startAt: at("2026-12-31T10:00:00") };
  assert.equal(waits(round(later), now), true);
  assert.equal(waits(round({ startAt: at("2026-12-30T10:00:00") }), now), false);
  assert.equal(canDelay(round()), true);
  assert.equal(canDelay(round({ orderedQty: 1 })), false);
  assert.equal(canDelay(round({ unpaidQty: 1 })), false, "төлөөгүй захиалга ч гэсэн захиалга");
  assert.equal(canStartNow(round(), now), false);
  assert.equal(canStartNow(round(later), now), true);
  assert.equal(canStartNow(round({ status: "DRAFT" }), now), true);
  assert.equal(untilNextClose([{ round: round(later) }], NOW), 10.5 * 3_600_000, "эхлэх мөчид мөр нь шинэчлэгдэнэ");
});

test("харагдах үнэ эхлэх цагаа дагуулна", () => {
  const amounts = { ...roundAmounts(seedDraft([], { sellPrice: 1000 }, false), false, false) };
  assert.equal("startAt" in shownPrice(amounts), false);
  assert.equal(shownPrice({ ...amounts, startAt: at("2026-12-31T10:00:00") }).startAt, at("2026-12-31T10:00:00"));
});
