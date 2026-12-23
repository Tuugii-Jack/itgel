/**
 * Сагс, төлбөр, профайл, захиалга хайх хуудас API-аас хамаарахгүй шууд нээгдэх эсэх. Эхлээд `npm run build`.
 * Хандалт бага үед хуудас 5 минут хэн ч орохгүй байх нь энгийн зүйл: build-ийн файлуудыг «хуучруулж» дуурайна.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { copyBuild, freePort, startNext } from "../helpers/nextServer.mjs";

const PAGES = ["/cart", "/checkout", "/profile", "/t"];
const TEN_MINUTES = 10 * 60_000;
const store = { storeName: "itgel", phone: "70000000", address: "Хаяг", workHours: "10-19", facebookUrl: "" };

let api, build, port;
let price = 199_000;
let mode = "up";
let seen = [];

function age(ms) {
  const at = new Date(Date.now() - ms);
  const server = join(build.dir, ".next/server");
  // Build-ийн хуудас `app`, ажиллаж байхдаа бэлдсэн нь `route-cache` дотор.
  for (const name of readdirSync(server, { recursive: true }).filter((path) => /^(app|route-cache)\//.test(path))) {
    const file = join(server, name);
    // Сүүлийнхийн огноог Next .meta дотор нь бичдэг.
    if (file.endsWith(".meta")) {
      const meta = JSON.parse(readFileSync(file, "utf8"));
      if (meta.routeCacheLastModified) writeFileSync(file, JSON.stringify({ ...meta, routeCacheLastModified: at.getTime() }));
    }
    utimesSync(file, at, at);
  }
}
const product = () => ({
  id: "c000000000000000000000001", productId: "a", roundNo: 1, name: "Куртка", description: null, categoryId: "cat", optionPrices: [], skuStocks: [],
  leadMinDays: 0, leadMaxDays: 0, arriveFrom: "", arriveTo: "", images: [], options: [], sizes: [], colors: [], sizeChart: [], ownerKind: "SHOP",
  createdAt: "2026-12-01T00:00:00.000Z", type: "order", status: "ACTIVE", price, priceMax: price, stock: 0, closeAt: "2099-01-01T00:00:00.000Z",
});
const list = (rows) => ({ data: rows, meta: { total: rows.length, page: 1, pageSize: 20, pages: 1 } });

before(async () => {
  port = await freePort();
  api = createServer((req, res) => {
    seen.push(req.url);
    if (mode === "hang") return;
    if (mode === "down") return void req.socket.destroy();
    const body = {
      "/api/store": { data: store }, "/api/categories": { data: [] }, "/api/products/c000000000000000000000001": { data: product() },
      "/api/home": { data: { store, categories: [], ads: [], order: list([product()]), ready: list([]) } },
    }[req.url] ?? list([product()]);
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  }).listen(port, "127.0.0.1");
  build = copyBuild({ forget: ["index", "order"] });
});
after(() => {
  api?.closeAllConnections();
  api?.close();
  build?.remove();
});
const start = () => startNext({ cwd: build.dir, env: { CATALOG_API_URL: `http://127.0.0.1:${port}/api` } });

for (const down of ["hang", "down"]) {
  test(`after ten idle minutes with the API ${down === "hang" ? "hanging" : "down"}, account pages open at once`, async () => {
    age(TEN_MINUTES);
    mode = down;
    seen = [];
    const web = await start();
    try {
      for (const path of PAGES) {
        const from = Date.now();
        const page = await web.get(path);
        const took = Date.now() - from;
        assert.equal(page.status, 200, path);
        assert.ok(took < 700, `${path} ${took}ms хүлээлгэсэн`);
        assert.match(page.headers["cache-control"], /s-maxage=31536000/, `${path}: хугацаа нь дуусдаггүй статик хуудас`);
      }
      assert.deepEqual(seen, [], "эдгээр хуудас сервер дээр API дуудахгүй");
    } finally {
      web.stop();
    }
  });
}

test("prices keep their rule: after ten idle minutes the next visitor gets the new price, not the old page", async () => {
  mode = "up";
  const first = await start();
  for (const path of ["/", "/order", "/p/c000000000000000000000001"]) {
    let page = await first.get(path);
    for (let i = 0; i < 20 && !page.body.includes("199,000"); i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 200));
      page = await first.get(path);
    }
    assert.ok(page.body.includes("199,000"), path);
  }
  first.stop();
  age(TEN_MINUTES);
  price = 188_000;
  const second = await start();
  try {
    for (const path of ["/", "/order", "/p/c000000000000000000000001"]) {
      const page = await second.get(path);
      assert.ok(page.body.includes("188,000"), `${path}: шинэ үнэ`);
      assert.ok(!page.body.includes("199,000"), `${path}: хуучин үнэ үлдсэн`);
      assert.match(page.headers["cache-control"], /^s-maxage=60, stale-while-revalidate=240$/, path);
    }
  } finally {
    second.stop();
  }
});
