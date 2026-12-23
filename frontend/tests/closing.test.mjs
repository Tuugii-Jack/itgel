import assert from "node:assert/strict";
import { test } from "node:test";
import { closingClock, closingLabel, isClosed } from "../lib/closing.ts";

const now = Date.parse("2026-12-23T00:00:00Z");
const after = (ms) => new Date(now + ms).toISOString();
const H = 3_600_000;

test("the card label changes once a day, then hourly, then by the minute", () => {
  assert.equal(closingLabel(after(52 * H), now), "2 өдөр үлдлээ");
  assert.equal(closingLabel(after(24 * H), now), "1 өдөр үлдлээ");
  assert.equal(closingLabel(after(24 * H - 1), now), "23 цаг үлдлээ");
  assert.equal(closingLabel(after(12 * 60_000), now), "12 минут үлдлээ");
  assert.equal(closingLabel(after(5_000), now), "1 минут үлдлээ");
  assert.equal(closingLabel(after(0), now), "Хаагдсан");
});

test("the product clock shows seconds only on the last day", () => {
  assert.equal(closingClock(after(52 * H + 12 * 60_000 + 9_000), now), "2 өдөр 04:12");
  assert.equal(closingClock(after(4 * H + 12 * 60_000 + 9_000), now), "04:12:09");
  assert.equal(closingClock(after(-1), now), "Хаагдсан");
  assert.equal(isClosed(after(1), now), false);
  assert.equal(isClosed(after(0), now), true);
});
