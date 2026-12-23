/**
 * Нүүр, /order, /p/[id] сервер дээрээс өгөгдөлтэй ирэх эсэх. Эхлээд `npm run build`.
 * API-ийн оронд хуурамч сервер ажиллана: хэвийн, унасан, гацсан, буруу хариутай.
 */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, before, beforeEach, test } from "node:test";
import { copyBuild, freePort, startNext } from "../helpers/nextServer.mjs";

const id = (n) => `c${String(n).padStart(24, "0")}`;
const COAT = id(1);
const CUP = "7d9f3c52-6c1e-4a57-9a43-0d6c2f1b8e10"; // Хуучин гаргалтууд uuid дугаартай.
const SOLD = id(3);
const base = {
  roundNo: 1, description: null, categoryId: "cat", category: { id: "cat", name: "Гутал" }, optionPrices: [], skuStocks: [],
  leadMinDays: 0, leadMaxDays: 0, arriveFrom: "", arriveTo: "", images: [], options: [], sizes: [], colors: [], sizeChart: [],
  ownerKind: "SHOP", createdAt: "2026-12-01T00:00:00.000Z",
};
const products = [
  {
    ...base, id: COAT, productId: "a", name: 'Ноосон куртка </script><b>"XL"</b>', description: "Дулаан.\nЗөөлөн.", type: "order",
    status: "ACTIVE", price: 199000, priceMax: 219000, stock: 0, closeAt: "2099-01-01T00:00:00.000Z",
    images: ["https://img.r2.dev/coat.webp"],
  },
  { ...base, id: CUP, productId: "b", name: "Аяга", type: "ready", status: "ACTIVE", price: 25000, priceMax: 25000, stock: 4, closeAt: null },
  { ...base, id: SOLD, productId: "c", name: "Дууссан цүнх", type: "ready", status: "SOLD_OUT", price: 50000, priceMax: 50000, stock: 0, closeAt: null },
];
const list = (rows) => ({ data: rows, meta: { total: rows.length, page: 1, pageSize: 20, pages: 1 } });
const store = { storeName: "itgel", phone: "70000000", address: "Хаяг", workHours: "10-19", facebookUrl: "", bank: null };
const categories = [{ id: "cat", name: "Гутал", sortOrder: 0, productCount: 1 }];

let api;
let mode = "up";
const seen = [];

function answer(req, res) {
  const send = (status, body, type = "application/json") => {
    res.writeHead(status, { "content-type": type });
    res.end(typeof body === "string" ? body : JSON.stringify(body));
  };
  if (mode === "drop") return req.socket.destroy();
  if (mode === "hang") return undefined;
  if (mode === "error") return send(500, { error: { code: "INTERNAL", message: "Алдаа" } });
  if (mode === "limited") return send(429, { error: { code: "TOO_MANY_REQUESTS", message: "Түр хүлээнэ үү" } });
  if (mode === "no-deployment") return send(404, "The deployment could not be found.", "text/plain");
  const { pathname, searchParams } = new URL(req.url, "http://api");
  if (pathname === "/api/home") {
    return send(200, { data: { store, categories, ads: [], order: list([products[0]]), ready: list([products[1]]) } });
  }
  if (pathname === "/api/store") return send(200, { data: store });
  if (pathname === "/api/categories") return send(200, { data: categories });
  if (pathname === "/api/products") {
    return send(200, list(products.filter((p) => !searchParams.get("type") || p.type === searchParams.get("type"))));
  }
  const product = products.find((p) => pathname === `/api/products/${p.id}`);
  return product ? send(200, { data: product }) : send(404, { error: { code: "NOT_FOUND", message: "Бараа олдсонгүй." } });
}

let build;
let web;
const get = (path, options) => web.get(path, options);
const paths = () => seen.map((r) => r.url.split("?")[0]);

before(async () => {
  const port = await freePort();
  api = createServer((req, res) => {
    seen.push({ url: req.url, headers: req.headers });
    answer(req, res);
  });
  await new Promise((resolve) => api.listen(port, "127.0.0.1", resolve));
  build = copyBuild({ forget: ["index", "order"] });
  web = await startNext({ cwd: build.dir, env: { CATALOG_API_URL: `http://127.0.0.1:${port}/api` } });
});
beforeEach(() => {
  mode = "up";
  seen.length = 0;
});
after(() => {
  web?.stop();
  build?.remove();
  api?.closeAllConnections();
  api?.close();
});

/** Хоосон хуудас нэг секунд л хадгалагдах тул API сэргэмэгц өгөгдөлтэй болно. */
async function untilIncludes(path, text) {
  for (let i = 0; i < 40; i += 1) {
    const page = await get(path);
    if (page.body.includes(text)) return page;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return assert.fail(`${path}: «${text}» 4 секундэд гарсангүй`);
}

/** Хүнд харагдах хэсэг: хуудас бүрийн script дотор 404 дэлгэцийн бэлдэц бас явдаг. */
const visible = (html) => html.replace(/<script[\s\S]*?<\/script>/g, "");
const tag = (html, pattern) => pattern.exec(html)?.[1];

test("home and /order open while the API is down, then fill in once it is back", async () => {
  for (const [path, names] of [["/", ["Ноосон куртка", "199,000₮-с", "Аяга", "25,000₮"]], ["/order", ["Ноосон куртка", "199,000₮-с"]]]) {
    mode = "drop";
    const down = await get(path);
    assert.equal(down.status, 200, path);
    assert.doesNotMatch(visible(down.body), /холбогдож чадсангүй|199,000/, path);

    mode = "up";
    const page = await untilIncludes(path, "Ноосон куртка");
    for (const text of names) assert.ok(visible(page.body).includes(text), `${path}: ${text}`);
    assert.match(page.headers["cache-control"], /^s-maxage=60, stale-while-revalidate=240$/, path);
    assert.equal(tag(page.body, /<link rel="canonical" href="([^"]+)"/), `https://itgelshop.mn${path === "/" ? "" : path}`);
  }
});

test("a product page carries its name, price and share tags in the HTML", async () => {
  const { status, body } = await get(`/p/${COAT}`);
  assert.equal(status, 200);
  assert.match(body, /<h1[^>]*>Ноосон куртка /);
  assert.ok(visible(body).includes("199,000₮"));
  assert.match(body, /<title>Ноосон куртка .* — itgel<\/title>/);
  assert.match(tag(body, /<meta name="description" content="([^"]+)"/), /^199,000₮.*Дулаан\. Зөөлөн\.$/);
  assert.equal(tag(body, /<link rel="canonical" href="([^"]+)"/), `https://itgelshop.mn/p/${COAT}`);
  assert.equal(tag(body, /<meta property="og:url" content="([^"]+)"/), `https://itgelshop.mn/p/${COAT}`);
  assert.equal(tag(body, /<meta property="og:image" content="([^"]+)"/), "https://img.r2.dev/coat.webp");
  assert.match(tag(body, /<meta property="og:title" content="([^"]+)"/), /^Ноосон куртка/);
  assert.equal(tag(body, /<meta property="product:price:amount" content="([^"]+)"/), "199000");
  assert.equal(tag(body, /<meta property="product:price:currency" content="([^"]+)"/), "MNT");
});

test("product JSON-LD is valid and cannot break out of its script tag", async () => {
  const read = async (product) => {
    const { body } = await get(`/p/${product}`);
    return JSON.parse(tag(body, /<script type="application\/ld\+json">([\s\S]*?)<\/script>/));
  };
  const coat = await read(COAT);
  assert.equal(coat["@type"], "Product");
  assert.equal(coat.name, products[0].name);
  assert.deepEqual([coat.offers.lowPrice, coat.offers.highPrice, coat.offers.priceCurrency], [199000, 219000, "MNT"]);
  assert.equal(coat.offers.availability, "https://schema.org/PreOrder");
  const cup = await read(CUP);
  assert.deepEqual([cup.offers.price, cup.offers.availability, cup.offers.inventoryLevel.value], [25000, "https://schema.org/InStock", 4]);
  assert.equal((await read(SOLD)).offers.availability, "https://schema.org/OutOfStock");
});

test("an unknown product is a real 404", async () => {
  const res = await get(`/p/${id(404)}`);
  assert.equal(res.status, 404);
    assert.match(res.body, /<meta name="robots" content="noindex"/);
  assert.deepEqual(paths(), [`/api/products/${id(404)}`]);
});

test("malformed product ids get a 404 without reaching the API", async () => {
  for (const bad of ["some-id", "1", "wp-login.php", "..%2F..%2Fadmin", id(7).toUpperCase(), `${COAT}0`, "%00", "c'%20OR%201=1"]) {
    const { status } = await get(`/p/${bad}`);
    assert.ok(status === 404 || status === 400, `${bad} -> ${status}`);
  }
  assert.deepEqual(paths(), []);
});

test("an API failure is never shown as a missing product", async () => {
  for (const [n, broken] of ["drop", "error", "limited", "no-deployment"].entries()) {
    mode = broken;
    const res = await get(`/p/${id(500 + n)}`);
    assert.equal(res.status, 200, broken);
    assert.doesNotMatch(visible(res.body), /Бараа олдсонгүй|Алдаа|Түр хүлээнэ үү/, broken);
  }
});

test("a hanging API delays the page by about three seconds at most", async () => {
  products.push({ ...products[1], id: id(9), name: "Хожуу бараа" });
  mode = "hang";
  const started = Date.now();
  const res = await get(`/p/${id(9)}`);
  const took = Date.now() - started;
  assert.equal(res.status, 200);
  assert.ok(took > 2500 && took < 4500, `${took}ms`);
  assert.equal(tag(res.body, /<link rel="canonical" href="([^"]+)"/), `https://itgelshop.mn/p/${id(9)}`);
  mode = "up";
  await untilIncludes(`/p/${id(9)}`, "Хожуу бараа");
});

test("cached pages hold nothing about the visitor and ask the API for nothing personal", async () => {
  products.push({ ...products[1], id: id(10), name: "Нийтийн бараа" });
  const cookie = "itgel_customer=secret-token; itgel_admin_session=1";
  const signedIn = await get(`/p/${id(10)}`, { cookie });
  const guest = await get(`/p/${id(10)}`);
  assert.equal(signedIn.body, guest.body);
  assert.equal(guest.headers["set-cookie"], undefined);
  assert.deepEqual(paths(), [`/api/products/${id(10)}`], "нэг хуудсанд нэг дуудлага, /me дуудахгүй");
  for (const { headers } of seen) {
    assert.equal(headers.cookie, undefined);
    assert.equal(headers.authorization, undefined);
  }
});

test("the sitemap lists only products on sale and is fetched once an hour", async () => {
  mode = "drop";
  assert.ok((await get("/sitemap.xml")).status >= 500, "API унасан үед хоосон жагсаалт өгөхгүй");
  mode = "up";
  seen.length = 0;
  const { status, body } = await get("/sitemap.xml");
  assert.equal(status, 200);
  const urls = [...body.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.deepEqual(urls.slice(0, 4), ["https://itgelshop.mn", "https://itgelshop.mn/order", `https://itgelshop.mn/p/${COAT}`, `https://itgelshop.mn/p/${CUP}`]);
  assert.ok(!body.includes(SOLD));
  const calls = seen.length;
  assert.equal((await get("/sitemap.xml")).body, body);
  assert.equal(seen.length, calls);
});
