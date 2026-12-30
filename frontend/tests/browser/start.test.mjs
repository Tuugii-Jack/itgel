/** Урьдчилсан захиалга эхлэх цаг: дэлгүүр, сагс, админ. Сервер хуурамч, цаг нь өөрийнх. Эхлээд `npm run build`. */
import assert from "node:assert/strict";
import { after, afterEach, before, test } from "node:test";
import { launchChrome, sleep } from "../helpers/chrome.mjs";
import { copyBuild, startApi, startNext } from "../helpers/nextServer.mjs";
import { ADMIN } from "./admin.mjs";
import { catalogServer, days, round, ubDate } from "./catalog.mjs";
import { cartOf, COAT, products, SHOPPER, shopApi } from "./shop.mjs";

const HOUR = 3_600_000;
const LATE = "c000000000000000000000021", GONE = "c000000000000000000000022";
const PRODUCT = { ...products[0], options: [{ name: "Өнгө", values: ["Хар"] }], description: "Дулаан" };
/** Улаанбаатарын маргаашийн 10:00. */
const TOMORROW = new Date(`${ubDate(1)}T10:00:00+08:00`).toISOString();

let build, web, chrome, page, html;
before(async () => {
  build = copyBuild();
  // Серверийн HTML: COAT маргааш эхэлнэ, LATE эхэлчихсэн ч хуучин хуудас нь «эхлээгүй» гэж кэшлэгдсэн, GONE нуугдмал байсан.
  html = await startApi((req, res) => {
    const id = req.url.split("/").at(-1).split("?")[0], known = { [COAT]: { ...PRODUCT, startAt: TOMORROW }, [LATE]: { ...PRODUCT, id: LATE, startAt: new Date(Date.now() - 60_000).toISOString() } }[id];
    res.writeHead(known ? 200 : id === GONE ? 404 : 503, { "content-type": "application/json" });
    res.end(JSON.stringify(known ? { data: known } : { error: { code: id === GONE ? "NOT_FOUND" : "DOWN", message: "" } }));
  });
  [web, chrome] = await Promise.all([startNext({ cwd: build.dir, env: { CATALOG_API_URL: html.url } }), launchChrome()]);
});
after(async () => {
  web?.stop();
  html?.stop();
  await chrome?.close();
  build?.remove();
});
afterEach(async () => { await page?.close(); page = undefined; });

const list = (rows, more = {}) => ({ data: rows, meta: { total: rows.length, page: 1, pageSize: 20, pages: 1, ...more } });
/**
 * Дэлгүүрийн сервер: `startAt` нь серверийн цагаар болсон бол бараа ердийн, болоогүй бол `show`-оор харагдана эсвэл огт байхгүй.
 * Эхлэхээс өмнөх хариуг CDN хадгалсан мэт: `since`-гүй хаяг хуучнаараа хариулна.
 */
function shop({ startAt, show = true, id = COAT, routes = {} }) {
  const server = { startAt, show, cached: true, ahead: 0, down: false };
  const waits = () => Date.now() + server.ahead < Date.parse(server.startAt);
  const seen = (query, was) => (waits() || (server.cached && was && !new URLSearchParams(query).get("since")) ? (server.show ? { ...PRODUCT, id, startAt: server.startAt } : null) : { ...PRODUCT, id });
  const opened = waits();
  server.waits = waits;
  server.api = shopApi({
    dynamic: ({ method, path, query }) => {
      if (method !== "GET") return null;
      if (path === "/time") return server.down ? { status: 503, body: { error: { code: "DOWN", message: "" } } } : { body: { data: { now: new Date(Date.now() + server.ahead).toISOString() } } };
      const row = seen(query, opened);
      if (path === `/products/${id}`) return row ? { body: { data: row } } : { status: 404, body: { error: { code: "NOT_FOUND", message: "Бараа олдсонгүй." } } };
      if (path === "/products") return { body: list(row ? [row, products[1]] : [products[1]], row ? {} : { nextStartAt: server.startAt }) };
      return null;
    },
    ...routes,
  });
  return server;
}
/** Утасны цаг `ms`-ээр зөрүүтэй: сайтын кодоос өмнө. */
const shiftClock = (ms) => page.beforeLoad(`(() => { const Real = Date; window.Date = class extends Real { constructor(...a) { if (a.length) super(...a); else super(Real.now() + ${ms}); } static now() { return Real.now() + ${ms}; } }; })()`);
const open = async (server, path, options = {}) => {
  const { shift, ...rest } = options;
  page = await chrome.newPage({ origin: web.origin, api: server.api, ...rest });
  if (shift) await shiftClock(shift);
  await page.goto(path);
};
const soon = (ms) => new Date(Date.now() + ms).toISOString();
const has = (text) => page.eval((t) => document.body.innerText.includes(t), text);
const button = (name) => page.eval((n) => [...document.querySelectorAll("button")].some((e) => e.getClientRects().length && e.innerText.trim() === n && !e.disabled), name);
const asks = (path) => page.requests.filter((r) => r.path === path).map((r) => new URLSearchParams(r.query).get("since"));

/* ---------- Дэлгүүр ---------- */

for (const width of [390, 768, 1280]) {
  test(`${width}: эхлэхээс өмнө жагсаалт, барааны хуудсанд үнэ, зурагтай, сагсны товчгүй`, async () => {
    const server = shop({ startAt: TOMORROW });
    await open(server, "/order", { width });
    await page.text("Маргааш 10:00-д эхэлнэ");
    assert.ok(await has("285,000"));
    await page.close();
    await open(server, `/p/${COAT}`, { width });
    await page.text("Маргааш 10:00-д эхэлнэ");
    await page.settled();
    assert.ok(await has("285,000"));
    assert.equal(await button("Сагсанд хийх"), false);
    assert.equal(await page.eval(() => document.documentElement.scrollWidth <= innerWidth), true, "хажуу тийш гүйлгэхгүй");
    assert.equal(asks("/time").length, 1, "цагийг нэг л удаа асууна");
    assert.deepEqual(page.errors, []);
  });
}

test("эхлэх цаггүй хуудас серверийн цаг асуухгүй", async () => {
  await open({ api: shopApi() }, "/order");
  await page.text("Хувцасны өлгүүр");
  await page.settled();
  assert.deepEqual(asks("/time"), []);
});

for (const [name, shift] of [["3 цаг түрүүлсэн", 3 * HOUR], ["3 цаг хоцорсон", -3 * HOUR]]) {
  test(`${name} утас: серверийн цагаар л идэвхжинэ, хуудсаа шинэчлэхгүй`, async () => {
    const server = shop({ startAt: soon(5_000) });
    await open(server, `/p/${COAT}`, { shift });
    await page.text("Захиалга эхлэхэд");
    while (server.waits()) {
      const [early, waiting] = [await button("Сагсанд хийх"), server.waits()];
      assert.ok(!early || !waiting, "эхлэхээс өмнө товч гарсан");
      await sleep(60);
    }
    await page.waitFor("товч", () => [...document.querySelectorAll("button")].some((e) => e.innerText.trim() === "Сагсанд хийх" && !e.disabled));
    // Үнэ, үлдэгдлийг кэшгүй хаягаар дахин асуусан.
    await page.waitFor("эхэлсэн бараа", () => !document.body.innerText.includes("эхэлнэ"));
    for (let i = 0; i < 100 && !asks(`/products/${COAT}`).includes(server.startAt); i += 1) await sleep(50);
    assert.ok(asks(`/products/${COAT}`).includes(server.startAt));
    await page.press("Сагсанд хийх");
    await page.waitFor("сагс", () => JSON.parse(localStorage.getItem("itgel.cart.v2") ?? "[]").length === 1);
    assert.equal(await page.eval(() => performance.getEntriesByType("navigation").length), 1);
    assert.deepEqual(page.errors, []);
  });
}

test("серверийн цагийг асууж чадаагүй бол төхөөрөмжийн цагаар идэвхжинэ", async () => {
  const server = shop({ startAt: soon(3_000) });
  server.down = true;
  await open(server, `/p/${COAT}`);
  await page.waitFor("товч", () => [...document.querySelectorAll("button")].some((e) => e.innerText.trim() === "Сагсанд хийх" && !e.disabled));
  assert.equal(server.waits(), false);
});

test("нээлттэй хуудсан дээр цагийг нь хойшлуулсан бол товч үлдэхгүй", async () => {
  const server = shop({ startAt: soon(2_500) });
  await open(server, `/p/${COAT}`);
  await page.text("Захиалга эхлэхэд");
  server.cached = false;
  server.startAt = TOMORROW;
  await page.text("Маргааш 10:00-д эхэлнэ");
  await sleep(4_000);
  assert.equal(await button("Сагсанд хийх"), false);
});

test("нуугдмал бараа эхлэх мөчид нээлттэй жагсаалтад өөрөө гарна", async () => {
  const server = shop({ startAt: soon(3_000), show: false });
  await open(server, "/order", { shift: -HOUR });
  await page.text("Аяга");
  assert.equal(await has("Хувцасны өлгүүр"), false);
  await page.text("Хувцасны өлгүүр");
  assert.equal(server.waits(), false);
  assert.deepEqual(asks("/products").filter(Boolean), [server.startAt], "нэг л удаа дахин татна");
  assert.ok(await has("Аяга"));
});

test("кэшлэгдсэн хуучин хуудас: эхэлчихсэн бол нээмэгц товчтой, нуугдмал байсан хаяг «олдсонгүй» гэж гацахгүй", async () => {
  const late = shop({ startAt: soon(-60_000), id: LATE });
  await open(late, `/p/${LATE}`);
  await page.waitFor("товч", () => [...document.querySelectorAll("button")].some((e) => e.innerText.trim() === "Сагсанд хийх" && !e.disabled));
  await page.close();
  await open(shop({ startAt: soon(-60_000), id: GONE }), `/p/${GONE}`);
  await page.waitFor("товч", () => [...document.querySelectorAll("button")].some((e) => e.innerText.trim() === "Сагсанд хийх" && !e.disabled));
  await page.close();
  await open(shop({ startAt: TOMORROW, show: false, id: GONE }), `/p/${GONE}`);
  await page.text("олдсонгүй");
  await page.settled();
  assert.equal(await has("Хувцасны өлгүүр"), false);
});

test("сагс: эхлээгүй бараа тайлбартай үлдэж, дүнд орохгүй; цаг нь болоход өөрөө нээгдэнэ", async () => {
  const startAt = soon(4_000);
  const waits = () => Date.now() < Date.parse(startAt);
  const server = shop({ startAt, routes: { "POST /cart/quote": (body) => ({ body: { data: body.items.map((line) => ({ ...line, available: !waits(), price: 285000, ...(waits() && { reason: "NOT_STARTED", startAt }) })) } }) } });
  await open(server, "/cart", { storage: { ...SHOPPER, ...cartOf(products[0]) }, width: 1280 });
  await page.text("Тэр болтол сагсанд тань үлдэнэ");
  assert.equal(page.requests.some((r) => r.method === "POST" && r.path === "/orders"), false);
  await page.waitFor("нээгдсэн", () => !document.body.innerText.includes("Тэр болтол сагсанд тань үлдэнэ"));
  assert.equal(waits(), false);
  assert.ok(await has("285,000"));
  assert.deepEqual(page.errors, []);
});

/* ---------- Админ ---------- */

const PREORDER = "/workspace/shop/preorders";
const admin = async (server, width = 1280) => {
  page = await chrome.newPage({ origin: web.origin, api: server.api, ...ADMIN, width, height: 900 });
  await page.goto(PREORDER);
};
const check = (name) => page.waitFor(`чагт «${name}»`, (n) => { const e = [...document.querySelectorAll('input[type="checkbox"]')].find((box) => box.getClientRects().length && !box.disabled && (box.getAttribute("aria-label")?.startsWith(n) || box.closest("label")?.innerText.trim() === n)); e?.click(); return Boolean(e); }, name);
const fill = (label, value) => page.waitFor(`талбар «${label}»`, ([name, text]) => {
  const field = [...document.querySelectorAll("label")].find((e) => e.getClientRects().length && e.textContent.trim().startsWith(name))?.querySelector("input");
  if (!field) return false;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, text);
  field.dispatchEvent(new Event("input", { bubbles: true }));
  return true;
}, [label, value]);
const starts = () => page.requests.filter((r) => r.path === "/admin/rounds/start").map((r) => r.body);
/** p1, p2 захиалгатай; «Шинэ» хоёр нь захиалгагүй, нэг нь ноорог. */
const goods = () => {
  const base = catalogServer().products, fresh = (id, name, extra) => ({ ...base.find((row) => row.id === "p6"), id, name, rounds: [round(`${id}r`, 1, { closeAt: days(5), ...extra })] });
  return [...base, fresh("n1", "Шинэ сандал"), fresh("n2", "Шинэ ширээ", { status: "DRAFT" }), fresh("n3", "Дэнлүү", { closeAt: days(2) })];
};

for (const width of [390, 768, 1280]) {
  test(`${width}: админ хэд хэдэн барааг сонгоод цаг тавина, цагийг нь солино, одоо эхлүүлнэ`, async () => {
    const server = catalogServer({ products: goods() });
    await admin(server, width);
    await page.text("Шинэ сандал");
    await check("Шинэ сандал");
    await check("Шинэ ширээ");
    await page.text("2 бараа сонгосон");
    await page.press("Цаг тавих");
    await page.text("Маргааш 10:00-д өөрөө эхэлнэ");
    await page.waitFor("унтраалга", () => { const e = document.querySelector('[role="switch"][aria-label="Эхлэхээс өмнө дэлгүүрт харуулах"]'); e?.click(); return Boolean(e); });
    await page.press("Цаг тавих", 3);
    await page.text("Дэлгүүрт харагдаж байна");
    assert.deepEqual(starts(), [{ ids: ["n1r", "n2r"], startAt: TOMORROW, showBeforeStart: true }], "гурван даралт нэг хүсэлт");
    assert.equal(await has("бараа сонгосон"), false);
    // Цагаа солих: зөвхөн тэр бараа, өмнөх утгаараа нээгдэнэ.
    await page.waitFor("цагаа солих", () => { const e = [...document.querySelectorAll("button")].find((b) => b.getClientRects().length && !b.disabled && b.getAttribute("aria-label")?.startsWith("Шинэ сандал") && b.innerText.trim() === "Цагаа солих"); e?.click(); return Boolean(e); });
    await page.text("«Шинэ сандал» хэзээ эхлэх вэ?");
    await fill("Эхлэх цаг", "18:30");
    await page.text("Маргааш 18:30-д өөрөө эхэлнэ");
    await page.press("Цаг тавих");
    await page.waitFor("хадгалсан", () => !document.body.innerText.includes("хэзээ эхлэх вэ?"));
    assert.deepEqual(starts()[1], { ids: ["n1r"], startAt: new Date(`${ubDate(1)}T18:30:00+08:00`).toISOString(), showBeforeStart: true });
    // Одоо эхлэх: асууж байж.
    await check("Шинэ сандал");
    await page.press("Одоо эхлэх");
    await page.text("1 барааны захиалгыг одоо эхлүүлэх үү?");
    assert.equal(starts().length, 2);
    await page.press("Одоо эхлэх");
    await page.text("1 бараа эхэллээ.");
    assert.deepEqual(starts()[2], { ids: ["n1r"], startAt: null });
    assert.equal(await page.eval(() => document.documentElement.scrollWidth <= innerWidth), true, "хажуу тийш гүйлгэхгүй");
    assert.deepEqual(page.errors, []);
  });
}

test("админ: бүгдийг сонгоход захиалгатай нь орохгүй, хайлтаар нуугдсан нь үйлдэлд орохгүй", async () => {
  const server = catalogServer({ products: goods() });
  await admin(server);
  await page.text("Шинэ сандал");
  assert.equal(await page.eval(() => Boolean(document.querySelector('input[aria-label^="Ус буцалгагч"]'))), false, "захиалга орж байгаа гаргалт сонгогдохгүй");
  await check("Бүгдийг сонгох");
  await page.text("3 бараа сонгосон");
  await page.waitFor("хайлт", () => { const e = document.querySelector('input[placeholder="Барааны нэр"]'); if (!e) return false; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, "Дэнлүү"); e.dispatchEvent(new Event("input", { bubbles: true })); return true; });
  await page.text("1 бараа сонгосон");
  await page.press("Цаг тавих");
  await page.text("«Дэнлүү» хэзээ эхлэх вэ?");
  // Хаагдах цагаас хойш, өнгөрсөн цаг: илгээхгүй, шалтгаантай.
  await fill("Эхлэх өдөр", ubDate(3));
  await page.text("Эхлэх цаг хаагдах цагаас өмнө байх ёстой.");
  await fill("Эхлэх өдөр", ubDate(-1));
  await page.text("Эхлэх цаг өнгөрсөн байна.");
  assert.deepEqual(starts(), []);
});

test("админ: энэ хооронд захиалга орсон бол юу ч өөрчлөгдөхгүй, алдаатай барааг сонголтоос хасаж болно", async () => {
  const server = catalogServer({ products: goods() });
  server.sold = ["n1r"];
  await admin(server);
  await page.text("Шинэ сандал");
  await check("Бүгдийг сонгох");
  await page.press("Цаг тавих");
  await page.press("Цаг тавих");
  await page.text("захиалга орсон тул эхлэлийг нь хойшлуулахгүй");
  assert.equal(await has("өөрөө эхэлнэ."), false);
  await page.press("Сонголтоос хасах");
  await page.text("2 бараа сонгосон");
  await page.press("Цаг тавих");
  await page.press("Цаг тавих");
  await page.text("2 бараа маргааш 10:00-д өөрөө эхэлнэ.");
  assert.deepEqual(starts().at(-1).ids.sort(), ["n2r", "n3r"]);
});

const press = (name) => page.waitFor(`товч «${name}»`, (n) => { const e = [...document.querySelectorAll("button")].find((b) => b.getClientRects().length && !b.disabled && b.innerText.trim() === n); e?.click(); return Boolean(e); }, name);
const bodies = (method) => page.requests.filter((r) => r.method === method && r.path.startsWith("/admin/")).map((r) => r.body);

test("шинэ гаргалтын маягт: цаг тавихад харагдац, илгээх бие нь дагана; шууд бол цаг огт явахгүй", async () => {
  const visit = async () => {
    page = await chrome.newPage({ origin: web.origin, api: catalogServer().api, ...ADMIN, width: 1280, height: 900 });
    await page.goto("/workspace/shop/products?release=p5");
    await page.waitFor("бараа ирсэн", () => [...document.querySelectorAll("button")].some((e) => e.innerText.trim() === "Солих"));
    await fill("Зарах үнэ", "39900");
    await press("7 хоног");
  };
  await visit();
  await press("Цаг тавих");
  await page.text("Маргааш 10:00-д өөрөө эхэлнэ");
  await page.waitFor("харагдац", () => document.body.innerText.includes("Маргааш 10:00-д эхэлнэ"));
  await fill("Эхлэх өдөр", ubDate(9));
  await page.text("Эхлэх цаг хаагдах цагаас өмнө байх ёстой.");
  await fill("Эхлэх өдөр", ubDate(1));
  await page.press("Худалдаанд гаргах");
  await page.text("Цагтаа өөрөө эхэлнэ.");
  const [made] = bodies("POST");
  assert.deepEqual([made.startAt, made.showBeforeStart, made.status], [TOMORROW, false, "ACTIVE"]);
  await page.close();
  await visit();
  await page.press("Худалдаанд гаргах");
  await page.text("Урьдчилсан захиалга үүслээ.");
  assert.equal("startAt" in bodies("POST")[0] || "showBeforeStart" in bodies("POST")[0], false);
});

test("гаргалт засах: зөвхөн эхлэх цагийн өөрчлөлт явна, захиалга орсон гаргалтад сонголт гарахгүй", async () => {
  const visit = async (id, products = goods()) => {
    page = await chrome.newPage({ origin: web.origin, api: catalogServer({ products }).api, ...ADMIN, width: 1280, height: 900 });
    await page.goto(`${PREORDER}?edit=${id}`);
    await page.text("Дэлгүүрт ингэж харагдана");
  };
  await visit("n1r");
  await press("Цаг тавих");
  await page.press("Хадгалах");
  await page.text("Гаргалт хадгалагдлаа.");
  assert.deepEqual(bodies("PATCH"), [{ startAt: TOMORROW }]);
  await page.close();
  await visit("r2");
  await page.text("Захиалга орсон тул эхлэх цагийг нь хойшлуулахгүй.");
  assert.equal(await button("Цаг тавих"), false);
  await page.close();
  // Маягт нээлттэй байхад эхэлсэн: бусад засвар нь хадгалагдана.
  const late = goods();
  Object.assign(late.find((row) => row.id === "n1").rounds[0], { startAt: soon(2_500), showBeforeStart: true });
  await visit("n1r", late);
  await sleep(3_000);
  await page.waitFor("тэмдэглэл", () => { const e = [...document.querySelectorAll("label")].find((row) => row.textContent.trim().startsWith("Дотоод тэмдэглэл"))?.querySelector("input, textarea"); if (!e) return false; Object.getOwnPropertyDescriptor(e.constructor.prototype, "value").set.call(e, "шинэ"); e.dispatchEvent(new Event("input", { bubbles: true })); return true; });
  await page.press("Хадгалах");
  await page.text("Гаргалт хадгалагдлаа.");
  assert.deepEqual(bodies("PATCH"), [{ note: "шинэ" }]);
});
