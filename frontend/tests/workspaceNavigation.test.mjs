import assert from "node:assert/strict";
import { test } from "node:test";
import { activeWorkspaceLink, normalizeWorkHref, searchWorkspaceLinks, workspaceHref, workspaceLinksFor } from "../lib/workspaceNavigation.ts";
import { canAccessWorkspacePage, canViewCustomerBank, canViewReports, destinationsFor, helperAdminCanAccess } from "../lib/admin-role.ts";

test("a cached destination list cannot grant access to another admin portal", () => {
  assert.deepEqual(destinationsFor("LEASING", ["shop", "leasing", "store"]), ["leasing"]);
  assert.deepEqual(destinationsFor("ADMIN", ["shop", "leasing"]), ["shop"]);
  assert.deepEqual(destinationsFor("CUSTOMER", ["shop", "leasing"]), []);
  for (const role of ["LEASING", "CUSTOMER", "UNKNOWN", null]) {
    assert.equal(canAccessWorkspacePage("shop", role, "/workspace/shop/today"), false);
    assert.equal(canAccessWorkspacePage("shop", role, "/workspace/shop/handover"), false);
  }
  assert.equal(canAccessWorkspacePage("shop", "STAFF", "/workspace/shop/orders/new"), false);
  assert.equal(canAccessWorkspacePage("shop", "STAFF", "/workspace/shop/handover"), true);
  assert.equal(canAccessWorkspacePage("leasing", "ADMIN", "/workspace/leasing"), false);
  assert.equal(canAccessWorkspacePage("leasing", "LEASING", "/workspace/leasing/itgel"), true);
});

test("customer bank details and reports are for full admins only", () => {
  for (const role of ["ADMIN", "OWNER"]) {
    assert.equal(canViewCustomerBank(role), true);
    assert.equal(canViewReports(role), true);
    assert.equal(canAccessWorkspacePage("shop", role, "/workspace/shop/reports"), true);
  }
  for (const role of ["STAFF", "LEASING", "CUSTOMER", null, undefined]) {
    assert.equal(canViewCustomerBank(role), false);
    assert.equal(canViewReports(role), false);
    assert.equal(canAccessWorkspacePage("shop", role, "/workspace/shop/reports"), false);
  }
});

test("late payment alerts are for full admins only", () => {
  const path = "/workspace/shop/payment-alerts";
  for (const role of ["ADMIN", "OWNER"]) assert.equal(canAccessWorkspacePage("shop", role, path), true);
  for (const role of ["STAFF", "LEASING", "CUSTOMER", null]) assert.equal(canAccessWorkspacePage("shop", role, path), false);
  assert.equal(activeWorkspaceLink(path, workspaceLinksFor("shop", "ADMIN"))?.label, "Шалгах төлбөр");
});

test("workspace menus respect every role and deny unknown roles", () => {
  assert.equal(workspaceLinksFor("shop", "OWNER").length, 21);
  assert.equal(workspaceLinksFor("shop", "ADMIN").length, 21);
  assert.equal(workspaceLinksFor("leasing", "OWNER").length, 9);
  assert.equal(workspaceLinksFor("leasing", "LEASING").length, 9);
  for (const role of [null, undefined, "CUSTOMER", "UNKNOWN"]) {
    assert.deepEqual(workspaceLinksFor("shop", role), []);
    assert.deepEqual(workspaceLinksFor("leasing", role), []);
  }
  assert.deepEqual(workspaceLinksFor("shop", "LEASING"), []);
  assert.deepEqual(workspaceLinksFor("leasing", "ADMIN"), []);
  assert.deepEqual(workspaceLinksFor("leasing", "STAFF"), []);
  const staff = workspaceLinksFor("shop", "STAFF");
  assert.ok(staff.length > 0);
  assert.ok(staff.every((link) => helperAdminCanAccess(link.href)));
  for (const suffix of ["settings", "products", "reports", "leasing-settlements", "payment-alerts", "orders/new"]) {
    assert.ok(!staff.some((link) => link.href === `/workspace/shop/${suffix}`));
  }
});

test("active navigation selects the closest section without prefix collisions", () => {
  const links = workspaceLinksFor("shop", "OWNER");
  assert.equal(activeWorkspaceLink("/workspace/shop", links)?.label, "Захиалга");
  // Толгойн товчоор нээгддэг: цэсэнд өөрийн мөргүй тул «Захиалга» тодорно.
  assert.equal(activeWorkspaceLink("/workspace/shop/orders/new", links)?.label, "Захиалга");
  assert.equal(activeWorkspaceLink("/workspace/shop/products/example", links)?.label, "Бараа");
  assert.equal(activeWorkspaceLink("/workspace/shop/products-other", links), undefined);
  assert.equal(activeWorkspaceLink("/workspace/shop/unknown", links), undefined);
});

test("search matches Mongolian and transliterated words only within allowed sections", () => {
  const staff = workspaceLinksFor("shop", "STAFF");
  assert.equal(searchWorkspaceLinks(staff, " hereglegch ")[0]?.label, "Хэрэглэгчид");
  assert.equal(searchWorkspaceLinks(staff, "АЖИЛ zahialga")[0]?.label, "Захиалга");
  assert.deepEqual(searchWorkspaceLinks(staff, "tohirgoo"), []);
  assert.deepEqual(searchWorkspaceLinks(staff, ""), staff);
});

test("detail links preserve other filters, encode identifiers and remove cleared filters", () => {
  const href = workspaceHref("/workspace/shop?status=ARRIVED&q=abc#table", { order: "id / +", q: null });
  const url = new URL(href, "https://example.test");
  assert.equal(url.pathname, "/workspace/shop");
  assert.equal(url.searchParams.get("status"), "ARRIVED");
  assert.equal(url.searchParams.get("order"), "id / +");
  assert.equal(url.searchParams.has("q"), false);
  assert.equal(url.hash, "#table");
  assert.equal(workspaceHref("/workspace/shop?q=x", { q: "" }), "/workspace/shop");
});

test("today's old batch links open the cargo page", () => {
  for (const old of ["/workspace/shop/batches", "/workspace/shop/batches/batch-1", "/workspace/shop/batches?batch=b1&tab=receive", "/workspace/shop/batches/%ZZ"]) assert.equal(normalizeWorkHref(old), "/workspace/shop/cargo", old);
  assert.equal(normalizeWorkHref("/workspace/shop/cargo?stage=transit&good=r1"), "/workspace/shop/cargo?stage=transit&good=r1");
  assert.equal(normalizeWorkHref("/workspace/leasing?goods=arrived_unpaid"), "/workspace/leasing?goods=arrived_unpaid");
});
