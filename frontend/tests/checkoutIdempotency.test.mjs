import assert from "node:assert/strict";
import { test } from "node:test";
import {
  checkoutIdempotencyKey,
  clearCheckoutIdempotencyKey,
} from "../lib/checkoutIdempotency.ts";

const store = new Map();
globalThis.sessionStorage = {
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => {
    store.set(key, String(value));
  },
  removeItem: (key) => {
    store.delete(key);
  },
};

test("double click and refresh reuse one checkout key", () => {
  clearCheckoutIdempotencyKey();
  store.clear();
  const first = checkoutIdempotencyKey();
  const second = checkoutIdempotencyKey();
  assert.equal(first, second);
  assert.match(first, /^[0-9a-f-]{36}$/i);
  assert.equal(store.get("itgel.checkout.idempotency"), first);
});

test("a completed checkout starts the next purchase with a new key", () => {
  clearCheckoutIdempotencyKey();
  store.clear();
  const first = checkoutIdempotencyKey();
  clearCheckoutIdempotencyKey();
  const second = checkoutIdempotencyKey();
  assert.notEqual(first, second);
});

test("once an order is confirmed the next one gets a new key", () => {
  clearCheckoutIdempotencyKey();
  store.clear();
  const first = checkoutIdempotencyKey();
  clearCheckoutIdempotencyKey();
  const rotated = checkoutIdempotencyKey();
  assert.notEqual(first, rotated);
  assert.equal(checkoutIdempotencyKey(), rotated);
});
