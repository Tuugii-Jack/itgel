import assert from "node:assert/strict";
import { test } from "node:test";
import { safeNextPath, staffLoginPath, workspaceHome } from "../lib/safeNext.ts";

test("safe next keeps internal workspace/profile paths", () => {
  assert.equal(safeNextPath("/workspace/shop"), "/workspace/shop");
  assert.equal(safeNextPath("/profile"), "/profile");
  assert.equal(safeNextPath("/checkout"), "/checkout");
});

test("safe next rejects open redirects and retired admin paths", () => {
  assert.equal(safeNextPath("https://evil.test"), null);
  assert.equal(safeNextPath("//evil.test"), null);
  assert.equal(safeNextPath("/admin"), null);
  assert.equal(safeNextPath("/admin/login"), null);
  assert.equal(safeNextPath("/leasing/login"), null);
});

test("staff login keeps the wanted page and never points at itself", () => {
  assert.equal(staffLoginPath("/workspace/shop?tab=new"), "/workspace/login?next=%2Fworkspace%2Fshop%3Ftab%3Dnew");
  assert.equal(staffLoginPath("/workspace/login?next=/workspace"), "/workspace/login");
  assert.equal(staffLoginPath("https://evil.test"), "/workspace/login");
});

test("workspace home follows role without picking a higher one", () => {
  assert.equal(workspaceHome("LEASING"), "/workspace/leasing/today");
  assert.equal(workspaceHome("STAFF"), "/workspace/shop/today");
  assert.equal(workspaceHome("ADMIN"), "/workspace/shop/today");
  assert.equal(workspaceHome("OWNER"), "/workspace");
});
