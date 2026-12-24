import "./helpers/tsImports.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";

const { contentSecurityPolicy, securityHeaders } = await import("../lib/securityHeaders.ts");

const parse = (csp) =>
  Object.fromEntries(csp.split("; ").map((part) => [part.split(" ")[0], part.split(" ").slice(1)]));
const production = parse(contentSecurityPolicy({ apiUrl: "https://api.itgelshop.mn/api" }));

test("production policy only opens what the site uses", () => {
  assert.deepEqual(production["default-src"], ["'self'"]);
  assert.deepEqual(production["script-src"], ["'self'", "'unsafe-inline'"]);
  assert.deepEqual(production["connect-src"], ["'self'", "https://api.itgelshop.mn", "https://api.verify.mn"]);
  assert.deepEqual(production["frame-src"], ["https://www.google.com", "blob:"]);
  for (const name of ["object-src", "frame-ancestors"]) assert.deepEqual(production[name], ["'none'"]);
  for (const name of ["base-uri", "form-action"]) assert.deepEqual(production[name], ["'self'"]);
  const everything = Object.values(production).flat();
  for (const open of ["*", "https:", "http:", "'unsafe-eval'", "ws:"]) assert.ok(!everything.includes(open), open);
});

test("images may come from storage, QPay logos, QR data and local previews", () => {
  for (const source of ["'self'", "data:", "blob:", "https://*.r2.dev", "https://qpay.mn"]) {
    assert.ok(production["img-src"].includes(source), source);
  }
});

test("eval and the reload socket are allowed only in development", () => {
  const dev = parse(contentSecurityPolicy({ apiUrl: "http://localhost:4000/api", dev: true }));
  assert.ok(dev["script-src"].includes("'unsafe-eval'"));
  assert.ok(dev["connect-src"].includes("ws:"));
  assert.ok(dev["connect-src"].includes("http://localhost:4000"));
});

test("the scanner keeps the camera; microphone and location stay closed", () => {
  const headers = Object.fromEntries(securityHeaders({ apiUrl: "https://api.itgelshop.mn/api" }).map((h) => [h.key, h.value]));
  assert.equal(headers["Permissions-Policy"], "camera=(self), microphone=(), geolocation=()");
  assert.equal(headers["Strict-Transport-Security"], undefined);
});
