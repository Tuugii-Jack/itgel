import assert from "node:assert/strict";
import { test } from "node:test";
import { chartScale, inUnit } from "../features/reports/scale.ts";

test("the axis uses round steps and always covers the tallest bar", () => {
  assert.deepEqual(chartScale(46_200_000), { unit: 1_000_000, name: "сая ₮", ticks: [0, 10, 20, 30, 40, 50], top: 50_000_000 });
  assert.deepEqual(chartScale(1_100_000).ticks, [0, 0.25, 0.5, 0.75, 1, 1.25]);
  assert.equal(chartScale(480_000).name, "мянган ₮");
  assert.equal(chartScale(480_000).top, 500_000);
  for (const max of [0, 1, 7, 999, 10_000, 99_999, 1_000_000, 3_333_333, 12_345_678, 1_351_300_000]) {
    const { ticks, top } = chartScale(max);
    assert.ok(top >= max, String(max));
    assert.ok(ticks.length >= 2 && ticks.length <= 7, `${max}: ${ticks}`);
  }
  assert.equal(inUnit(46_200_000, 1_000_000), "46.2");
});
