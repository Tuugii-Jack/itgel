import assert from "node:assert/strict";
import { test } from "node:test";
import { canAccessWorkspacePage } from "../lib/admin-role.ts";
import { trimTrailingSlash } from "../lib/pathname.ts";

test("trailing slash is removed before comparing paths", () => {
  assert.equal(trimTrailingSlash("/cart/"), "/cart");
  assert.equal(trimTrailingSlash("/t/ABC123/"), "/t/ABC123");
  assert.equal(trimTrailingSlash("/cart"), "/cart");
  assert.equal(trimTrailingSlash("/"), "/");
});

test("staff page access is the same with a trailing slash", () => {
  const allowed = (path) => canAccessWorkspacePage("shop", "STAFF", trimTrailingSlash(path));
  assert.equal(allowed("/workspace/shop/"), true);
  assert.equal(allowed("/workspace/shop/orders/new/"), false);
  assert.equal(allowed("/workspace/shop/settings/"), false);
});
