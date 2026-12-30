import assert from "node:assert/strict";
import { test } from "node:test";
import { orderAttempts, orderReplyLost } from "../lib/orderAttempt.ts";

const form = (qty) => ({ customerId: "c1", items: [{ productId: "r1", qty, selections: {} }] });

test("ижил маягт нэг түлхүүртэй, өөрчлөгдвөл шинэ, буцаавал анхных", () => {
  let next = 0;
  const attempts = orderAttempts(() => `key-${(next += 1)}`);
  assert.equal(attempts.keyFor(form(1)), "key-1");
  assert.equal(attempts.keyFor(form(1)), "key-1");
  assert.equal(attempts.keyFor(form(2)), "key-2");
  assert.equal(attempts.keyFor(form(1)), "key-1");
});

test("хоёр tab нь хоёр маягт: түлхүүр нь давхцахгүй", () => {
  assert.notEqual(orderAttempts().keyFor(form(1)), orderAttempts().keyFor(form(1)));
});

test("хариу тасарсан, сервер унасныг бусад алдаанаас ялгана", () => {
  for (const status of [0, 500, 503]) assert.equal(orderReplyLost({ status }), true, String(status));
  for (const error of [{ status: 409 }, { status: 400 }, new Error("x"), null, undefined]) assert.equal(orderReplyLost(error), false);
});
