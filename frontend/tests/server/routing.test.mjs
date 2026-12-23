/**
 * Бодит build дээрх хаягийн хариу. Эхлээд `npm run build`, дараа нь `npm run test:routes`.
 * API, өгөгдлийн сан хэрэггүй.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import net from "node:net";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const require = createRequire(import.meta.url);
const SHOP = "itgelshop.mn";
const ADMIN = "admin.itgelshop.mn";
let server;
let port;

function get(path, { host = SHOP, cookie } = {}) {
  return new Promise((resolve, reject) => {
    const headers = { host, ...(cookie ? { cookie } : {}) };
    http
      .get({ host: "127.0.0.1", port, path, headers }, (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => (body += chunk));
        res.on("end", () =>
          resolve({ status: res.statusCode, location: res.headers.location, headers: res.headers, body }));
      })
      .on("error", reject);
  });
}

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer().on("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port: free } = probe.address();
      probe.close(() => resolve(free));
    });
  });
}

before(async () => {
  assert.ok(existsSync(`${root}.next/BUILD_ID`), "Эхлээд `npm run build` ажиллуулна уу.");
  port = await freePort();
  server = spawn(process.execPath, [require.resolve("next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", String(port)], {
    cwd: root,
    stdio: ["ignore", "ignore", "inherit"],
  });
  for (let i = 0; i < 100; i += 1) {
    if (server.exitCode !== null) throw new Error(`next start зогслоо (${server.exitCode}).`);
    try {
      await get("/robots.txt");
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  throw new Error("next start 10 секундэд бэлэн болсонгүй.");
});

after(() => server?.kill());

test("old WooCommerce URLs answer 404 in a single request", async () => {
  for (const path of ["/shop/?a=1", "/shop", "/product-category/shoes/", "/product/x/", "/my-account/", "/wp-login.php"]) {
    const res = await get(path);
    assert.equal(res.status, 404, path);
    assert.equal(res.location, undefined, path);
  }
});

test("shop pages open with and without a trailing slash", async () => {
  for (const path of ["/", "/cart", "/cart/", "/profile/", "/p/some-id", "/t/ABC123/"]) {
    const res = await get(path);
    assert.equal(res.status, 200, path);
    assert.equal(res.location, undefined, path);
  }
});

test("retired staff paths stay 404 on both hosts", async () => {
  for (const host of [SHOP, ADMIN]) {
    for (const path of ["/admin", "/admin/", "/admin/login", "/leasing", "/leasing/login"]) {
      assert.equal((await get(path, { host })).status, 404, `${host}${path}`);
    }
  }
});

test("workspace needs a session on the shop host", async () => {
  const res = await get("/workspace/shop");
  assert.equal(res.status, 307);
  assert.match(res.location, /\/profile\?next=%2Fworkspace%2Fshop$/);
  for (const [path, next] of [
    ["/workspace", "%2Fworkspace"],
    ["/workspace/", "%2Fworkspace"],
    ["/workspace/shop/", "%2Fworkspace%2Fshop"],
    ["/workspace/shop/orders?tab=new", "%2Fworkspace%2Fshop%2Forders%3Ftab%3Dnew"],
  ]) {
    const other = await get(path);
    assert.equal(other.status, 307, path);
    assert.ok(other.location.endsWith(`/profile?next=${next}`), `${path} -> ${other.location}`);
  }
  assert.equal((await get("/workspace/shop", { cookie: "itgel_admin_session=1" })).status, 200);
});

test("admin host only serves the workspace", async () => {
  const home = await get("/", { host: ADMIN });
  assert.equal(home.status, 307);
  assert.ok(home.location.endsWith("/workspace"), home.location);

  const cart = await get("/cart", { host: ADMIN });
  assert.equal(cart.status, 308);
  assert.equal(cart.location, "https://itgelshop.mn/cart");

  const product = await get("/p/some-id/?from=sms", { host: ADMIN });
  assert.equal(product.status, 308);
  assert.equal(product.location, "https://itgelshop.mn/p/some-id?from=sms");

  const guest = await get("/workspace/shop", { host: ADMIN });
  assert.equal(guest.status, 307);
  assert.equal(guest.location, "https://itgelshop.mn/profile?next=%2Fworkspace%2Fshop");
});

test("robots.txt blocks old, private and AI training access but keeps products open", async () => {
  const res = await get("/robots.txt");
  assert.equal(res.status, 200);
  const [everyone, training] = res.body.trim().split("\n\n");
  assert.deepEqual(
    everyone.split("\n"),
    [
      "User-Agent: *",
      ...["/shop", "/product-category", "/product/", "/my-account", "/wp-", "/workspace", "/checkout", "/cart", "/profile", "/success", "/t"].map(
        (path) => `Disallow: ${path}`,
      ),
    ],
  );
  assert.match(training, /^User-Agent: GPTBot$/m);
  assert.match(training, /^User-Agent: ClaudeBot$/m);
  assert.match(training, /^Disallow: \/$/m);
});

test("every response carries the security headers", async () => {
  const pages = [
    ["/", {}],
    ["/cart", {}],
    ["/shop/", {}],
    ["/robots.txt", {}],
    ["/logo.png", {}],
    ["/workspace/shop", {}],
    ["/workspace/shop", { cookie: "itgel_admin_session=1" }],
    ["/workspace/shop", { host: ADMIN, cookie: "itgel_admin_session=1" }],
  ];
  for (const [path, options] of pages) {
    const { headers } = await get(path, options);
    const csp = headers["content-security-policy"];
    assert.ok(csp, path);
    assert.match(csp, /(^|; )default-src 'self'(;|$)/, path);
    assert.match(csp, /(^|; )script-src 'self' 'unsafe-inline'(;|$)/, path);
    assert.match(csp, /(^|; )frame-ancestors 'none'(;|$)/, path);
    assert.doesNotMatch(csp, /unsafe-eval|ws:|(^| )https?:( |;|$)|\*( |;|$)/, path);
    assert.equal(headers["x-content-type-options"], "nosniff", path);
    assert.equal(headers["referrer-policy"], "strict-origin-when-cross-origin", path);
    assert.equal(headers["permissions-policy"], "camera=(self), microphone=(), geolocation=()", path);
    assert.equal(headers["x-frame-options"], "DENY", path);
    assert.equal(headers["x-powered-by"], undefined, path);
    assert.doesNotMatch(headers["strict-transport-security"] ?? "", /preload/, path);
  }
});

test("shop pages stay prerendered, so the policy adds no server work", () => {
  const { routes } = JSON.parse(readFileSync(`${root}.next/prerender-manifest.json`, "utf8"));
  for (const path of ["/", "/cart", "/checkout", "/profile", "/order"]) assert.ok(routes[path], path);
});

test("proxy does not run for ordinary shop pages", () => {
  const { unstable_doesMiddlewareMatch: matches } = require("next/experimental/testing/server");
  const manifest = JSON.parse(readFileSync(`${root}.next/server/functions-config-manifest.json`, "utf8"));
  const config = {
    matcher: manifest.functions["/_middleware"].matchers.map(({ originalSource, has }) => ({ source: originalSource, has })),
  };
  const runs = (host, path) => matches({ config, url: `https://${host}${path}`, headers: { host } });

  for (const path of ["/", "/cart", "/p/some-id", "/t/ABC123", "/shop/?a=1", "/robots.txt", "/admin", "/workspaces"]) {
    assert.equal(runs(SHOP, path), false, path);
  }
  assert.equal(runs(SHOP, "/workspace"), true);
  assert.equal(runs(SHOP, "/workspace/shop/orders"), true);
  assert.equal(runs(ADMIN, "/"), true);
  assert.equal(runs(ADMIN, "/cart"), true);
  assert.equal(runs(ADMIN, "/_next/static/chunk.js"), false);
});
