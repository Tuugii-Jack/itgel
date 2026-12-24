import assert from "node:assert/strict";
import { test } from "node:test";
import "./helpers/tsImports.mjs";

const { timelineOf } = await import("../features/orders/lib/trackView.ts");

const at = "2026-12-24T04:00:00.000Z";
const steps = ["placed", "confirmed", "sent_to_supplier", "in_transit", "arrived"].map((key) => ({ key, label: key, at, status: key === "arrived" ? "current" : "done" }));
const order = (stages) => ({ status: "ARRIVED", items: [], timeline: steps, nextAction: { progress: stages.map((key) => ({ key })) } });

test("бэлэн барааны явцад «Нийлүүлэгчид захиалсан», «Замд гарсан» гарахгүй, огноотой байсан ч", () => {
  assert.deepEqual(timelineOf(order(["placed", "confirmed", "arrived", "handed"])).map((step) => step.label), ["Захиалга өгсөн", "Төлбөр баталгаажсан", "Дэлгүүрт ирсэн"]);
});

test("захиалгын бараанд бүх шат хэвээр", () => {
  assert.equal(timelineOf(order(["placed", "confirmed", "transit", "arrived", "handed"])).length, 5);
});
