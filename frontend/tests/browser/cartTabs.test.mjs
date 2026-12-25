/** Нэг хөтчийн бүх цонхонд нэг сагс. Эхлээд `npm run build`. */
import assert from "node:assert/strict";
import { after, afterEach, before, test } from "node:test";
import { launchChrome, sleep } from "../helpers/chrome.mjs";
import { copyBuild, startNext } from "../helpers/nextServer.mjs";
import { cartOf, COAT, CUP, orderServer, products, shopApi, SHOPPER } from "./shop.mjs";

const [coat, cup] = products, KEY = "itgel.cart.v2";
let build, web, chrome, a, b;
before(async () => {
  build = copyBuild();
  [web, chrome] = await Promise.all([startNext({ cwd: build.dir, env: { CATALOG_API_URL: "http://127.0.0.1:9/api" } }), launchChrome()]);
});
after(async () => {
  web?.stop();
  await chrome?.close();
  build?.remove();
});
afterEach(async () => { await a?.close(); a = b = undefined; });

const rows = (...qty) => JSON.stringify(JSON.parse(cartOf(coat, cup)[KEY]).map((line, i) => ({ ...line, qty: qty[i] ?? 0 })).filter((line) => line.qty > 0));
const tab = async (path, { server, routes, cart, context, ...options } = {}) => {
  const page = await chrome.newPage({
    origin: web.origin, context, storage: { ...SHOPPER, ...(cart && { [KEY]: cart }) },
    api: shopApi({ ...server?.routes, dynamic: server?.dynamic, ...routes }), ...options,
  });
  await page.goto(path);
  return page;
};
const names = { [COAT]: "өлгүүр", [CUP]: "аяга" };
/** Хадгалагдсан сагс: «өлгүүр 1, аяга 2». */
const saved = (page) => page.eval((key) => JSON.parse(localStorage.getItem(key) ?? "[]").map((line) => [line.productId, line.qty]), KEY)
  .then((lines) => lines.map(([id, qty]) => `${names[id]} ${qty}`).join(", "));
/** Дэлгэц дээрх сагс. */
const shown = (page) => page.eval(() => [...document.querySelectorAll('[role="group"][aria-label$="тоо ширхэг"]')].filter((e) => e.getClientRects().length)
  .map((e) => `${e.getAttribute("aria-label").startsWith("Аяга") ? "аяга" : "өлгүүр"} ${e.querySelector("span").innerText}`).join(", "));
const shows = (page, text) => page.waitFor(`сагс «${text}»`, (t) => [...document.querySelectorAll('[role="group"][aria-label$="тоо ширхэг"]')].filter((e) => e.getClientRects().length)
  .map((e) => `${e.getAttribute("aria-label").startsWith("Аяга") ? "аяга" : "өлгүүр"} ${e.querySelector("span").innerText}`).join(", ") === t, text);
/** Мөрийн «Нэмэх», «Хасах» эсвэл хогийн сав. */
const tap = (page, name, action) => page.waitFor(`${name}: ${action}`, ([start, what]) => {
  const found = what === "устгах" ? document.querySelector(`button[aria-label="${start} хасах"]`)
    : [...document.querySelectorAll(`[role="group"][aria-label="${start}, тоо ширхэг"]`)].find((e) => e.getClientRects().length)?.querySelector(`button[aria-label="${what}"]`);
  if (!found || found.disabled) return false;
  found.click();
  return true;
}, [name, action]);

test("нөгөө цонхонд нэмсэн, өөрчилсөн, хассан нь шууд харагдаж, энэ цонхны үйлдэлд алга болохгүй", async () => {
  a = await tab("/cart", { cart: rows(1) });
  await shows(a, "өлгүүр 1");
  b = await tab(`/p/${CUP}`, { context: a.context });
  await b.press("Сагсанд хийх");
  await shows(a, "өлгүүр 1, аяга 1");
  await tap(a, coat.name, "Нэмэх");
  await shows(a, "өлгүүр 2, аяга 1");
  assert.equal(await saved(a), "өлгүүр 2, аяга 1", "нөгөө цонхны нэмсэн аяга хэвээр");
  await b.goto("/cart");
  await shows(b, "өлгүүр 2, аяга 1");
  await tap(a, cup.name, "Нэмэх");
  await shows(b, "өлгүүр 2, аяга 2");
  await tap(b, coat.name, "устгах");
  await shows(a, "аяга 2");
  assert.equal(await saved(a), "аяга 2");
});

test("мэдээ нь хүрээгүй хуучин дэлгэц дээр дарсан ч яг тэр бараа өөрчлөгдөнө", async () => {
  // Хуудасны ард шууд бичсэн нь `storage` event өгдөггүй: унтаж байгаад сэрсэн цонхтой адил.
  const behind = (value) => a.eval(([key, next]) => localStorage.setItem(key, next), [KEY, value]);
  a = await tab("/cart", { cart: rows(1, 1) });
  await shows(a, "өлгүүр 1, аяга 1");
  await behind(rows(0, 1));
  await tap(a, cup.name, "Нэмэх");
  await shows(a, "аяга 2");
  assert.equal(await saved(a), "аяга 2", "дугаараар бол нөгөө цонхонд хассан өлгүүр буцаж ирнэ");

  await behind(JSON.stringify(JSON.parse(rows(3, 2)).toReversed()));
  await tap(a, cup.name, "устгах");
  await shows(a, "өлгүүр 3");
  assert.equal(await saved(a), "өлгүүр 3", "дараалал өөрчлөгдсөн ч аяга л хасагдана");

  // Нөгөө цонхонд аль хэдийн хасагдсан барааны тоог өөрчлөх нь түүнийг буцааж нэмэхгүй.
  await behind(rows(0, 2));
  await tap(a, coat.name, "Нэмэх");
  await shows(a, "аяга 2");
  assert.equal(await saved(a), "аяга 2");
});

test("хоцорсон үнийн хариу үнийг л шинэчилнэ: хассан бараа буцаж ирэхгүй, тоо өөрчлөгдөхгүй", async () => {
  let answer;
  const late = new Promise((resolve) => { answer = resolve; });
  const quote = (productId, price) => ({ productId, selections: {}, available: true, price, stock: 9 });
  a = await tab("/cart", { cart: rows(1, 1), routes: { "POST /cart/quote": async () => { await late; return { body: { data: [quote(COAT, 290000), quote(CUP, 27000)] } }; } } });
  await shows(a, "өлгүүр 1, аяга 1");
  b = await tab("/cart", { context: a.context, routes: { "POST /cart/quote": () => ({ body: { data: [] } }) } });
  await shows(b, "өлгүүр 1, аяга 1");
  await tap(b, cup.name, "Нэмэх");
  await tap(b, cup.name, "Нэмэх");
  await tap(b, coat.name, "устгах");
  await shows(a, "аяга 3");
  answer();
  await a.text("81,000₮");
  assert.equal(await shown(a), "аяга 3");
  assert.equal(await saved(a), "аяга 3");
  assert.ok((await a.eval(() => document.body.innerText)).includes("25,000₮"), "өмнө харсан үнэ нь хажууд нь үлдэнэ");
  await b.text("81,000₮");
});

/** Хуудас сагсны жагсаалтыг бичсэн удаа бүр. */
const LOG_WRITES = `window.cartWrites = []; { const real = Storage.prototype.setItem; Storage.prototype.setItem = function (key, value) { if (key === "${KEY}") window.cartWrites.push(value); return real.call(this, key, value); }; }`;
/** Нөгөө цонхны бичсэн нь энэ цонхонд хараахан хүрээгүй: localStorage 100 мс хүртэл хоцордог. */
const LAG = `window.lagging = null; { const real = Storage.prototype.getItem; Storage.prototype.getItem = function (key) { return key === "${KEY}" && window.lagging !== null ? window.lagging : real.call(this, key); }; }`;
const priced = (price) => ({ body: { data: [{ productId: CUP, selections: {}, available: true, price, stock: 9 }, { productId: COAT, selections: {}, available: true, price: 285000, stock: null }] } });
const gate = () => { let open; const wait = new Promise((resolve) => { open = resolve; }); return { wait, open }; };

test("үнийн хариу нөгөө цонхны бичилттэй давхцсан ч түүнийг дарахгүй: жагсаалтыг огт бичихгүй", async () => {
  const late = gate();
  a = await tab("/cart", { cart: rows(1, 1), routes: { "POST /cart/quote": () => ({ body: { data: [] } }) } });
  await shows(a, "өлгүүр 1, аяга 1");
  b = await chrome.newPage({ origin: web.origin, context: a.context, storage: SHOPPER, api: shopApi({ "POST /cart/quote": async () => { await late.wait; return priced(27000); } }) });
  await b.beforeLoad(LOG_WRITES + LAG);
  await b.goto("/cart");
  await shows(b, "өлгүүр 1, аяга 1");
  await b.eval((old) => { window.lagging = old; }, rows(1, 1));
  await tap(a, cup.name, "Нэмэх");
  await tap(a, coat.name, "устгах");
  late.open();
  await b.text("27,000₮");
  await sleep(150);
  assert.equal(await saved(a), "аяга 2", "b хуучин хуулбараа буцааж бичсэн");
  assert.deepEqual(await b.eval(() => window.cartWrites), [], "хуудас нээх, үнийн хариу сагсыг бичихгүй");
  await shows(a, "аяга 2");
  await a.text("54,000₮");
  // Мэдээ хүрмэгц b ч гүйцнэ.
  await b.eval(() => { window.lagging = null; window.dispatchEvent(new PageTransitionEvent("pageshow")); });
  await shows(b, "аяга 2");
  await b.text("54,000₮");
});

test("жинхэнэ давхцал: a дарах мөчид b-гийн үнийн хариу ирнэ", async () => {
  a = await tab("/cart", { cart: rows(1, 1), routes: { "POST /cart/quote": () => ({ body: { data: [] } }) } });
  await shows(a, "өлгүүр 1, аяга 1");
  let late;
  b = await tab("/order", { context: a.context, routes: { "POST /cart/quote": async () => { await late.wait; return priced(25000); } } });
  for (let n = 1; n <= 12; n += 1) {
    late = gate();
    await b.goto("/cart");
    await shows(b, `өлгүүр 1, аяга ${(n + 1) % 2 + 1}`);
    // b-д хариу очих зам a-гийн товшилтоос арай урт: хэдэн мс-ээр зөрүүлж яг давхцуулна.
    const press = async () => { await sleep(n % 6); await tap(a, cup.name, n % 2 ? "Нэмэх" : "Хасах"); };
    late.open();
    await press();
    await sleep(160);
    assert.equal(await saved(a), `өлгүүр 1, аяга ${n % 2 + 1}`, `${n}-р удаа`);
    await shows(b, `өлгүүр 1, аяга ${n % 2 + 1}`);
  }
});

test("шинэ үнэ: төлөх дүн, илгээх үнэ, «өмнөх үнэ» зөв; дахин ачаалахад хуучин үнэ буцаж ирэхгүй", async () => {
  const server = orderServer();
  let quote = () => priced(27000);
  a = await tab("/cart", { server, cart: rows(0, 2), routes: { "POST /cart/quote": () => quote() } });
  await a.text("54,000₮");
  const text = () => a.eval(() => document.querySelector("main").innerText);
  assert.ok((await text()).includes("25,000₮"), "өмнө харсан үнэ");
  // Дахин ачаалахад үнийн хариу ирэхгүй байсан ч мэдсэн үнэ нь хэвээр, «өмнөх үнэ» мартагдана.
  quote = () => ({ drop: true });
  await a.goto("/cart");
  await shows(a, "аяга 2");
  assert.ok((await text()).includes("54,000₮"));
  assert.ok(!(await text()).includes("25,000₮"));
  await a.press("Захиалаад төлөх");
  await a.waitFor("төлбөрийн хуудас", () => location.pathname === "/success/PH-NEW1");
  const sent = a.requests.find((r) => r.method === "POST" && r.path === "/orders").body.items;
  assert.deepEqual(sent.map((item) => [item.qty, item.expectedPrice]), [[2, 27000]]);
});

test("хасаад шинэ үнээр дахин нэмсэн бараанд өмнөх үнийн хариу буцаж ирэхгүй", async () => {
  let quote = () => priced(30000);
  a = await tab("/cart", { cart: rows(0, 1), routes: { "POST /cart/quote": () => quote() } });
  await a.text("30,000₮");
  await tap(a, cup.name, "устгах");
  await a.text("Сагс хоосон байна");
  quote = () => ({ drop: true });
  // Барааны хуудас дээр 25,000₮: сүүлд харсан нь энэ.
  await a.goto(`/p/${CUP}`);
  await a.press("Сагсанд хийх");
  await a.goto("/cart");
  await shows(a, "аяга 1");
  const text = await a.eval(() => document.querySelector("main").innerText);
  assert.ok(text.includes("25,000₮") && !text.includes("30,000₮"), text.slice(0, 200));
});

test("төлсний дараа зөвхөн захиалсан бараа хасагдана, хуулбарласан хоёр цонх ч нэг л удаа хасна", async () => {
  const server = orderServer();
  a = await tab("/cart", { server, cart: rows(0, 2) });
  await a.press("Захиалаад төлөх");
  await a.waitFor("төлбөрийн хуудас", () => location.pathname === "/success/PH-NEW1");
  const draft = await a.eval(() => ({ ...sessionStorage }));
  // «Цонхыг хуулбарлах» нь sessionStorage-ийг ч хуулдаг: хоёулаа энэ захиалгыг санана.
  b = await tab("/order", { server, context: a.context });
  await b.eval((copy) => { for (const [key, value] of Object.entries(copy)) sessionStorage.setItem(key, value); }, draft);
  await b.goto("/success/PH-NEW1");
  await b.text("Төлбөр хүлээж байна");
  // Төлөхийн өмнө нэмж авсан нь дараагийн захиалга.
  await b.eval(([key, next]) => localStorage.setItem(key, next), [KEY, rows(1, 5)]);
  server.pay("PH-NEW1");
  for (const page of [a, b]) {
    await page.goto("/success/PH-NEW1");
    await page.text("Төлбөр орлоо, баярлалаа");
    await sleep(200);
  }
  assert.equal(await saved(a), "өлгүүр 1, аяга 3");
});

for (const [what, broken, keys] of [
  ["огт хаалттай", ["getItem", "setItem", "removeItem"], "itgel.cart"],
  ["бичих зай дууссан", ["setItem"], "itgel.cart"],
  ["зай нь зөвхөн жижиг бичилтэд хүрнэ", ["setItem"], KEY],
]) {
  test(`localStorage ${what}: сагс энэ хуудсанд ажилласаар`, async () => {
    a = await chrome.newPage({ origin: web.origin, api: shopApi({ "POST /cart/quote": () => priced(27000) }) });
    await a.beforeLoad(`for (const name of ${JSON.stringify(broken)}) {
      const real = Storage.prototype[name];
      Storage.prototype[name] = function (key, ...rest) { if (this === window.localStorage && String(key).startsWith("${keys}")) throw new DOMException("хаалттай", "QuotaExceededError"); return real.call(this, key, ...rest); };
    }`);
    await a.goto(`/p/${CUP}`);
    await a.press("Сагсанд хийх");
    await a.press("Сагс");
    await a.waitFor("сагс", () => location.pathname === "/cart");
    await shows(a, "аяга 1");
    await a.text("27,000₮");
    await tap(a, cup.name, "Нэмэх");
    await shows(a, "аяга 2");
    await a.text("54,000₮");
    await tap(a, cup.name, "Хасах");
    await shows(a, "аяга 1");
    await tap(a, cup.name, "устгах");
    await a.text("Сагс хоосон байна");
    assert.deepEqual(a.errors, []);
  });
}
