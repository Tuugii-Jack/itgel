import assert from "node:assert/strict";
import { test } from "node:test";
import "./helpers/tsImports.mjs";

const { orderPayLine } = await import("../lib/orderPayLine.ts");
const { recentLabel } = await import("../lib/format.ts");
const { forgetCounts, readCounts, refreshCounts, rememberCounts } = await import("../lib/workspaceCounts.ts");

const order = (extra) => ({ status: "NEW", subtotal: 100_000, paidAmount: 0, refundedAmount: 0, dueAmount: 100_000, cargoFee: 0, storageFee: 0, paymentClaimedAt: null, isLeasing: false, debtClosedAt: null, ...extra });

test("жагсаалтын төлбөрийн мөр: байдал бүр өөр үг, өнгөтэй", () => {
  const line = (extra) => Object.values(orderPayLine(order(extra)));
  assert.deepEqual(line({}), ["Төлөөгүй", "warn"]);
  assert.deepEqual(line({ paymentClaimedAt: "2026-12-24T00:00:00Z" }), ["Шилжүүлсэн гэсэн", "info"]);
  assert.deepEqual(line({ paidAmount: 100_000, dueAmount: 0 }), ["Бүрэн төлсөн", "ok"]);
  // Мэдэгдэл хуучирсан: мөнгө нь орсон бол «шилжүүлсэн гэсэн» биш.
  assert.deepEqual(line({ paidAmount: 100_000, dueAmount: 0, paymentClaimedAt: "2026-12-24T00:00:00Z" }), ["Бүрэн төлсөн", "ok"]);
  assert.deepEqual(line({ paidAmount: 40_000, dueAmount: 60_000 }), ["60,000₮ дутуу", "warn"]);
  assert.deepEqual(line({ status: "ARRIVED", paidAmount: 100_000, cargoFee: 18_000, dueAmount: 18_000 }), ["Карго 18,000₮ дутуу", "warn"]);
  assert.deepEqual(line({ status: "ARRIVED", paidAmount: 100_000, cargoFee: 18_000, storageFee: 2_000, dueAmount: 20_000 }), ["Хураамж 20,000₮ дутуу", "warn"]);
  assert.deepEqual(line({ paidAmount: 120_000, dueAmount: -20_000 }), ["Илүү төлсөн, 20,000₮", "info"]);
  assert.deepEqual(line({ isLeasing: true, leasingFeePaid: false, dueAmount: 110_000 }), ["Лизинг, шимтгэл төлөөгүй", "warn"]);
  assert.deepEqual(line({ isLeasing: true, leasingFeePaid: true, leasingPrincipalDue: 100_000, paidAmount: 10_000, dueAmount: 100_000 }), ["Лизинг, үлдсэн 100,000₮", "warn"]);
  assert.deepEqual(line({ status: "CANCELLED", paidAmount: 100_000, dueAmount: 0 }), ["Мөнгө үлдсэн, 100,000₮", "danger"]);
  assert.deepEqual(line({ status: "CANCELLED", paidAmount: 100_000, refundedAmount: 100_000 }), ["Буцаасан", "neutral"]);
  assert.deepEqual(line({ debtClosedAt: "2026-12-24T00:00:00Z" }), ["Өр хаасан", "neutral"]);
});

test("өнөөдөр, өчигдөр Улаанбаатарын цагаар", () => {
  const now = new Date("2026-12-24T16:30:00Z"); // UB 25-ны 00:30
  assert.equal(recentLabel("2026-12-24T16:05:00Z", now), "Өнөөдөр 00:05");
  assert.equal(recentLabel("2026-12-24T15:59:00Z", now), "Өчигдөр 23:59");
  assert.equal(recentLabel("2026-12-23T15:59:00Z", now), "12-р сарын 23");
  assert.equal(recentLabel("2025-12-24T16:05:00Z", now), "12-р сарын 25", "жилийн өмнөх ижил өдөр «өнөөдөр» биш");
});

test("цэсний тоо 10 минутын дараа, хүн солигдоход алга болно", () => {
  rememberCounts({ alerts: 2, handover: undefined, newOrders: 0 }, 0);
  assert.deepEqual(readCounts(), { alerts: 2, newOrders: 0 });
  rememberCounts({ newOrders: 5 }, 9 * 60_000);
  refreshCounts(11 * 60_000);
  assert.deepEqual(readCounts(), { newOrders: 5 });
  forgetCounts();
  assert.deepEqual(readCounts(), {});
});
