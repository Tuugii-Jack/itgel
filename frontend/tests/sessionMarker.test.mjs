import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import {
  dropLegacyTokens,
  endSession,
  readSession,
  startSession,
  watchOtherTabs,
} from "../lib/api/sessionMarker.ts";

const store = new Map();
const listeners = new Map();
let cookies = [];
globalThis.window = {
  localStorage: {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => void store.set(key, String(value)),
    removeItem: (key) => void store.delete(key),
  },
  location: { protocol: "https:" },
  addEventListener: (type, fn) => listeners.set(type, fn),
  removeEventListener: (type) => listeners.delete(type),
};
globalThis.document = { set cookie(value) { cookies.push(value); } };

beforeEach(() => {
  endSession("admin");
  endSession("customer");
  store.clear();
  listeners.clear();
  cookies = [];
});

test("each sign-in gets a new marker, so cached data of the previous person is never reused", () => {
  startSession("customer");
  const first = readSession("customer");
  startSession("customer");
  const second = readSession("customer");
  assert.ok(first && second);
  assert.notEqual(first, second);
});

test("each sign-out clears only its own marker: shop and staff stay signed in side by side", () => {
  startSession("customer");
  startSession("admin");
  endSession("customer");
  assert.equal(readSession("customer"), null);
  assert.ok(readSession("admin"));
  assert.match(cookies.at(-1), /^itgel_admin_session=1; /);
  startSession("customer");
  endSession("admin");
  assert.ok(readSession("customer"));
  assert.equal(readSession("admin"), null);
  assert.match(cookies.at(-1), /^itgel_admin_session=; Path=\/; Max-Age=0;/);
});

test("the workspace cookie and the admin marker last seven days", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_800_000_000_000 });
  startSession("admin");
  startSession("customer");
  assert.equal(cookies[0], "itgel_admin_session=1; Path=/; Max-Age=604800; SameSite=Lax; Secure");
  t.mock.timers.setTime(1_800_000_000_000 + 7 * 24 * 60 * 60 * 1000 - 1);
  assert.ok(readSession("admin"));
  t.mock.timers.setTime(1_800_000_000_000 + 7 * 24 * 60 * 60 * 1000);
  assert.equal(readSession("admin"), null);
  assert.ok(readSession("customer"));
});

test("tokens saved by the previous version are deleted and never read", () => {
  store.set("itgel.customer.token", "customer-jwt");
  store.set("itgel.admin.token", "admin-jwt");
  assert.equal(readSession("customer"), null);
  assert.equal(readSession("admin"), null);
  dropLegacyTokens();
  assert.equal(store.size, 0);
});

test("another tab signing in, out or switching person is noticed once; this tab's own changes are not", () => {
  startSession("customer");
  const mine = [...store.entries()];
  let changes = 0;
  const stop = watchOtherTabs(["customer", "admin"], () => { changes += 1; });
  const fromOtherTab = (key, value) => {
    if (value === null) store.delete(key); else store.set(key, value);
    listeners.get("storage")();
  };

  startSession("customer");
  fromOtherTab("itgel.cart", "[]");
  assert.equal(changes, 0);

  const [key, value] = mine[0];
  fromOtherTab(key, value.replace(/\.\w+$/, ".otherperson"));
  assert.equal(changes, 1);
  listeners.get("pageshow")();
  assert.equal(changes, 1);
  fromOtherTab(key, null);
  assert.equal(changes, 2);

  stop();
  assert.equal(listeners.size, 0);
});
