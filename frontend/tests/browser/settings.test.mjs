/** Нэвтрэх утас, зар, дэлгүүрийн нүүр, тохиргоо: ADMIN, STAFF эрхээр. Сервер хуурамч. Эхлээд `npm run build`. */
import assert from "node:assert/strict";
import { after, afterEach, before, test } from "node:test";
import { launchChrome, sleep } from "../helpers/chrome.mjs";
import { copyBuild, startNext } from "../helpers/nextServer.mjs";
import { ADMIN, picture } from "./admin.mjs";
import { ad, goods, PLACEHOLDER, settingsServer } from "./settings.mjs";

let build, web, chrome, page;
before(async () => {
  build = copyBuild();
  [web, chrome] = await Promise.all([startNext({ cwd: build.dir, env: { CATALOG_API_URL: "http://127.0.0.1:9/api" } }), launchChrome()]);
});
after(async () => {
  web?.stop();
  await chrome?.close();
  build?.remove();
});
afterEach(async () => { await page?.close(); page = undefined; });

const PHONE = { width: 390, height: 844 }, SHOP = "/workspace/shop";
let screen = 0;
const open = async (server, path, size = { width: 1280, height: 900 }) => {
  screen = size.width;
  page = await chrome.newPage({ origin: web.origin, api: server.api, ...ADMIN, ...size });
  await page.goto(path.startsWith("/workspace") ? path : SHOP + path);
};
const main = () => page.eval(() => document.querySelector("main").innerText);
const writes = () => page.requests.filter((r) => r.method !== "GET");
const wrote = () => writes().map((r) => `${r.method} ${r.path}`);
const asked = (path) => page.requests.filter((r) => r.method === "GET" && r.path === path).length;
const query = (key) => page.eval((k) => new URLSearchParams(location.search).get(k), key);
const gone = (text) => page.waitFor(`«${text}» алга болох`, (t) => !document.querySelector("main").innerText.includes(t), text);
/** Алдаа нь товчныхоо дэргэд: нэг картан дотор, эсвэл доод самбартаа. Дэлгэц дээр өөр юмны ард биш. */
const nearby = (text) => page.waitFor(`«${text}» алдаа`, (t) => [...document.querySelectorAll('main [role="alert"]')].some((e) => {
  if (!e.innerText.includes(t)) return false;
  e.scrollIntoView({ block: "center" });
  const r = e.getBoundingClientRect();
  return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
}), text);
const click = (selector) => page.waitFor(selector, (s) => { const e = document.querySelector(s); if (!e || e.disabled) return false; e.scrollIntoView({ block: "center" }); e.click(); return true; }, selector);
/** Харагдаж буй талбарыг шошгоор нь: нэг нь таарвал болно (хуучин, шинэ нэр). */
const labelled = (labels, scope = "main") => page.waitFor(`талбар «${labels[0]}»`, ([names, within]) => {
  const label = [...document.querySelectorAll(`${within} label`)].find((e) => e.getClientRects().length && names.includes(e.querySelector("span")?.innerText.trim()));
  document.querySelector("[data-field]")?.removeAttribute("data-field");
  label?.querySelector("input, textarea, select")?.setAttribute("data-field", "");
  return Boolean(document.querySelector("[data-field]"));
}, [labels, scope]);
const set = (selector, value) => page.waitFor(selector, ([s, text]) => {
  const field = [...document.querySelectorAll(s)].filter((e) => e.getClientRects().length).at(-1);
  if (!field || field.disabled) return false;
  // Жагсаалтын хариу ирээгүй бол хүн сонгож чадахгүй: сонголт нь гарч ирэхийг хүлээнэ.
  if (field.tagName === "SELECT" && ![...field.options].some((o) => o.value === text)) return false;
  Object.getOwnPropertyDescriptor(field.constructor.prototype, "value").set.call(field, text);
  field.dispatchEvent(new Event(field.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
  return true;
}, [selector, value]);
const fill = async (labels, value, scope) => { await labelled([labels].flat(), scope); await set("[data-field]", value); };
const value = async (labels) => { await labelled([labels].flat()); return page.eval(() => document.querySelector("[data-field]").value); };
const section = (name) => page.waitFor(`хэсэг «${name}»`, (n) => { const found = [...document.querySelectorAll("main nav button")].find((e) => e.innerText.trim().startsWith(n)); found?.click(); return Boolean(found); }, name);
const flat = async (where) => {
  const width = await page.eval(() => document.documentElement.scrollWidth);
  assert.equal(width, screen, `${where}: хуудас ${screen} биш ${width}px өргөн`);
};
/** Уншихад хэтэрхий жижиг бичвэр (шошгоноос бусад 14px-ээс бага). */
const tiny = () => page.eval(() => [...document.querySelectorAll("main *")].filter((e) => e.children.length === 0 && e.textContent.trim() && e.getClientRects().length && parseFloat(getComputedStyle(e).fontSize) < 14 && !e.closest(".slant-end, .sr-only")).map((e) => e.textContent.trim().slice(0, 30)));
/** Хуруугаар дарахад жижиг товч. */
const small = () => page.eval(() => [...document.querySelectorAll("main button, main a, main select, main input:not([type=file])")].filter((e) => e.getClientRects().length && !e.closest(".sr-only")).filter((e) => { const r = e.getBoundingClientRect(), hit = getComputedStyle(e, "::before"); const h = Math.max(r.height, hit.position === "absolute" ? parseFloat(hit.height) || 0 : 0, e.closest("label")?.getBoundingClientRect().height ?? 0); return h < 43.5; }).map((e) => `${e.innerText || e.getAttribute("aria-label") || e.type} ${Math.round(e.getBoundingClientRect().height)}`));
const WIDTHS = [320, 360, 390, 768, 1280, 1440];
const everyWidth = async (make, path, ready, more) => {
  for (const width of WIDTHS) {
    await open(make(), path, { width, height: 900 });
    await page.text(ready);
    await more?.(width);
    await sleep(120);
    await flat(`${path} ${width}`);
    if (width === 390 || width === 1280) { assert.deepEqual(await tiny(), [], `${path} ${width}: жижиг бичвэр`); assert.deepEqual(await small(), [], `${path} ${width}: жижиг товч`); }
    assert.deepEqual(page.errors, []);
    await page.close();
    page = undefined;
  }
};
const REFUSED = { status: 409, body: { error: { code: "CONFLICT", message: "Төлөв өөрчлөгдсөн байна." } } };
const OFFLINE = "Сервертэй холбогдож чадсангүй";
const deny = async (path) => {
  await open(settingsServer({ role: "STAFF" }), path);
  await page.waitFor("өөр хуудас руу", (p) => !location.pathname.endsWith(p) && !!document.querySelector("main"), path);
  await sleep(200);
  assert.deepEqual(page.requests.filter((r) => /^\/admin\/(ads|staff|settings|products|categories|leasing)/.test(r.path)), []);
};

/* ---------- Нэвтрэх утас ---------- */

for (const [role, path] of [["ADMIN", "/account"], ["STAFF", "/account"], ["LEASING", "/workspace/leasing/account"]]) test(`нэвтрэх утас (${role}): дугаарууд, нэмэхээс өмнө асууна, 5 даралт нэг хүсэлт`, async () => {
  const server = settingsServer({ role });
  await open(server, path, PHONE);
  await page.text("9900-0001");
  assert.ok((await main()).includes("8800-0002"));
  await fill("Шинэ дугаар", "95112233");
  await page.press("Код авах");
  await page.waitFor("асуулт", () => document.querySelector('[role="alertdialog"]')?.innerText.includes("9511-2233"));
  assert.deepEqual(writes(), [], "асуултын өмнө SMS явахгүй");
  server.delay = 250;
  await page.press("Тийм, код илгээх", 5);
  await page.text("SMS-ээр ирсэн 6 оронтой код");
  assert.deepEqual(writes().map((r) => r.body), [{ phone: "95112233" }]);
  await fill("SMS-ээр ирсэн 6 оронтой код", "123456");
  await page.press("Баталгаажуулах", 5);
  await page.text("9511-2233");
  await page.text("Нэвтрэх дугаар нэмэгдлээ.");
  assert.deepEqual(writes().slice(1).map((r) => [r.path, r.body]), [["/admin/auth/login-phone/verify", { phone: "95112233", code: "123456" }]]);
  assert.equal(await value("Шинэ дугаар"), "");
});

test("нэвтрэх утас: код буруу, сүлжээ тасарсан ч бичсэн дугаар, код хэвээр. Хариу нь тасарсан нэмэлтийг таньна", async () => {
  const server = settingsServer();
  await open(server, "/account", PHONE);
  await fill("Шинэ дугаар", "95112233");
  server.net = "offline";
  await page.press("Код авах");
  await page.press("Тийм, код илгээх");
  await nearby(OFFLINE);
  assert.equal(await value("Шинэ дугаар"), "95112233");
  server.net = "ok";
  await sleep(500);
  await page.press("Код авах");
  await page.press("Тийм, код илгээх");
  await fill("SMS-ээр ирсэн 6 оронтой код", "111111");
  await page.press("Баталгаажуулах");
  await nearby("Код буруу байна.");
  assert.equal(await value("SMS-ээр ирсэн 6 оронтой код"), "111111");
  await fill("SMS-ээр ирсэн 6 оронтой код", "123456");
  server.net = "lost";
  await sleep(500);
  await page.press("Баталгаажуулах");
  await page.text("Нэвтрэх дугаар нэмэгдлээ.");
  assert.ok((await main()).includes("9511-2233"));
  assert.equal(writes().filter((r) => r.path.endsWith("/verify")).length, 2);
});

test("нэвтрэх утас: дугаар засах, код дахин авах хугацаатай", async () => {
  const server = settingsServer();
  await open(server, "/account");
  await fill("Шинэ дугаар", "95112233");
  await page.press("Код авах");
  await page.press("Тийм, код илгээх");
  await page.text("SMS-ээр ирсэн 6 оронтой код");
  assert.match(await main(), /Код дахин авах, \d+ сек/);
  await page.press("Дугаар засах");
  await gone("SMS-ээр ирсэн 6 оронтой код");
  assert.equal(await value("Шинэ дугаар"), "95112233");
});

test("бүх төхөөрөмжөөс гарахаас өмнө асууна", async () => {
  const server = settingsServer({ role: "STAFF" });
  await open(server, "/account", PHONE);
  // Энэ хөтчид дэлгүүрт нэвтэрсэн хэрэглэгч, түүний сагсны ноорог.
  await page.eval(() => { localStorage.setItem("itgel.customer.session", `${Date.now() + 9e6}.shopper`); sessionStorage.setItem("itgel.checkout.draft", "{}"); });
  await page.press("Бүх төхөөрөмжөөс гарах");
  await page.waitFor("асуулт", () => !!document.querySelector('[role="alertdialog"]'));
  await page.press("Үгүй");
  assert.deepEqual(writes(), []);
  server.delay = 250;
  await page.press("Бүх төхөөрөмжөөс гарах");
  await page.press("Тийм, гарах", 5);
  await page.waitFor("гарсан", () => !location.pathname.startsWith("/workspace/shop"));
  assert.deepEqual(wrote(), ["POST /admin/auth/logout"]);
  assert.deepEqual(await page.eval(() => [localStorage.getItem("itgel.admin.session"), Boolean(localStorage.getItem("itgel.customer.session")), sessionStorage.getItem("itgel.checkout.draft")]), [null, true, "{}"], "дэлгүүрийн нэвтрэлт, сагс хэвээр");
});

test("нэвтрэх утас: дэлгэцийн өргөн бүрт", () => everyWidth(() => settingsServer(), "/account", "9900-0001"));

/* ---------- Зар ---------- */

/** Зураг сонгоно: хуудсан дотор 60 × 20 зураг үүсгээд файлын талбарт өгнө. */
const pickImage = (nth = -1) => page.eval(async (n) => {
  const canvas = Object.assign(document.createElement("canvas"), { width: 60, height: 20 });
  canvas.getContext("2d").fillRect(0, 0, 30, 20);
  const blob = await new Promise((done) => canvas.toBlob(done, "image/png"));
  const bag = new DataTransfer();
  bag.items.add(new File([blob], "banner.png", { type: "image/png" }));
  const input = [...document.querySelectorAll('main input[type="file"]')].at(n);
  input.files = bag.files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
}, nth);
const card = (title) => `[data-ad="${title}"]`;
/** Нэг зарын картан доторх товч. */
const pressIn = (scope, name, times = 1) => page.waitFor(`${scope} «${name}»`, ([s, n, count]) => {
  const found = [...document.querySelectorAll(`${s} button, ${s} [role=checkbox]`)].find((e) => (e.innerText.trim() || e.getAttribute("aria-label")) === n && !e.disabled);
  if (!found) return false;
  for (let i = 0; i < count; i += 1) found.click();
  return true;
}, [scope, name, times]);

test("зар нэмэх: зураг сонгоход юу ч хадгалагдахгүй, 5 даралт нэг зар", async () => {
  const server = settingsServer();
  await open(server, "/ads", PHONE);
  await page.text("Өвлийн хямдрал");
  await fill(["Нэр", "Гарчиг"], "Шинэ жилийн зар");
  await fill("Дарахад хаашаа орох", "ready");
  await pickImage();
  await page.waitFor("сонгосон зураг", () => !!document.querySelector('main img[src^="blob:"]'));
  await sleep(200);
  assert.deepEqual(writes(), [], "товч дарахаас өмнө сервер рүү юу ч явахгүй");
  server.delay = 150;
  await page.press("Нэмэх", 5);
  await page.text("Зар нэмэгдлээ.");
  const [made, sent, saved, ...rest] = writes();
  assert.deepEqual(rest, []);
  assert.deepEqual([made.path, made.body], ["/admin/ads", { title: "Шинэ жилийн зар", imageUrl: PLACEHOLDER, linkUrl: "https://itgelshop.mn/#ready", sortOrder: 3, isActive: false }]);
  assert.match(sent.path, /^\/admin\/ads\/ad\d+\/image\/upload$/);
  assert.deepEqual(saved.body, { title: "Шинэ жилийн зар", linkUrl: "https://itgelshop.mn/#ready", imageUrl: `${picture}#1`, isActive: true });
  await page.waitFor("жагсаалтад", (s) => !!document.querySelector(s), card("Шинэ жилийн зар"));
  assert.equal(await value(["Нэр", "Гарчиг"]), "", "маягт хоосорно");
});

test("зар нэмэх: сүлжээ алхам бүрд тасарсан ч бичвэр, зураг хэвээр, давхар зар үүсэхгүй", async () => {
  const server = settingsServer();
  await open(server, "/ads");
  await fill(["Нэр", "Гарчиг"], "Шинэ жилийн зар");
  await fill("Дарахад хаашаа орох", "other");
  await fill(["Холбоосын хаяг", "Холбоос"], "https://example.test/sale");
  await pickImage();
  await page.waitFor("сонгосон зураг", () => !!document.querySelector('main img[src^="blob:"]'));
  // 1. Зар үүссэн ч хариу нь тасарсан.
  server.net = "lost";
  await page.press("Нэмэх");
  await nearby(OFFLINE);
  assert.equal(server.ads.length, 4);
  // 2. Зураг илгээхэд тасарсан.
  const api = server.api;
  let cut = true;
  server.net = "ok";
  server.api = (request) => (cut && request.path.endsWith("/upload") ? { drop: true } : api(request));
  await page.close();
  server.ads = server.ads.slice(0, 3);
  await open({ api: (request) => server.api(request) }, "/ads");
  await fill(["Нэр", "Гарчиг"], "Шинэ жилийн зар");
  await fill("Дарахад хаашаа орох", "other");
  await fill(["Холбоосын хаяг", "Холбоос"], "https://example.test/sale");
  await pickImage();
  await page.waitFor("сонгосон зураг", () => !!document.querySelector('main img[src^="blob:"]'));
  server.net = "lost";
  await page.press("Нэмэх");
  await nearby(OFFLINE);
  server.net = "ok";
  await sleep(500);
  await page.press("Нэмэх");
  await page.waitFor("илгээх алдаа", () => !!document.querySelector('main [role="alert"]'));
  await sleep(500);
  assert.equal(await value(["Нэр", "Гарчиг"]), "Шинэ жилийн зар");
  assert.equal(await value(["Холбоосын хаяг", "Холбоос"]), "https://example.test/sale");
  assert.ok(await page.eval(() => Boolean(document.querySelector('main img[src^="blob:"]'))), "сонгосон зураг хэвээр");
  cut = false;
  await page.press("Нэмэх");
  await page.text("Зар нэмэгдлээ.");
  assert.equal(server.ads.length, 4, "давхар зар үүсээгүй");
  assert.equal(writes().filter((r) => r.method === "POST" && r.path === "/admin/ads").length, 1);
  assert.deepEqual([server.ads[3].title, server.ads[3].isActive, server.ads[3].imageUrl], ["Шинэ жилийн зар", true, `${picture}#1`]);
});

test("зар засах: «Хадгалах» хүртэл амьд зар өөрчлөгдөхгүй, нуусан зар нуусан хэвээр", async () => {
  const server = settingsServer();
  await open(server, "/ads");
  await page.text("Өвлийн хямдрал");
  await pressIn(card("Өвлийн хямдрал"), "Засах");
  await page.text("Зар засах");
  await pickImage();
  await sleep(300);
  assert.deepEqual(writes(), []);
  await page.press("Болих");
  await gone("Зар засах");
  await pressIn(card("Хүүхдийн хувцас"), "Засах");
  await page.text("Зар засах");
  await fill("Нэр", "Хүүхдийн куртик", card("Хүүхдийн хувцас"));
  await page.press("Хадгалах", 5);
  await page.text("Зар хадгалагдлаа.");
  assert.deepEqual(writes().map((r) => [r.method, r.path, r.body]), [["PATCH", "/admin/ads/ad2", { title: "Хүүхдийн куртик", linkUrl: null, imageUrl: picture, isActive: false }]]);
});

test("зар засах: хуучин богино холбоостой зар хадгалагдана, буруу холбоосыг илгээхгүй", async () => {
  const server = settingsServer();
  server.ads = [ad(0, { linkUrl: "/order" })];
  await open(server, "/ads");
  await page.text("Дарахад: Захиалгын бараа руу");
  await pressIn(card("Өвлийн хямдрал"), "Засах");
  await page.press("Хадгалах");
  await page.text("Зар хадгалагдлаа.");
  assert.equal(writes()[0].body.linkUrl, "https://itgelshop.mn/order");
  await sleep(1_100);
  await pressIn(card("Өвлийн хямдрал"), "Засах");
  await fill("Дарахад хаашаа орох", "other", card("Өвлийн хямдрал"));
  await fill("Холбоосын хаяг", "буруу хаяг");
  await page.press("Хадгалах");
  await nearby("https://");
  assert.equal(writes().length, 1);
  await fill("Холбоосын хаяг", "/p/abc");
  await page.press("Хадгалах");
  await page.waitFor("хадгалагдсан", () => !document.querySelector("main").innerText.includes("Зар засах"));
  assert.equal(writes()[1].body.linkUrl, "https://itgelshop.mn/p/abc");
});

test("зар: «Харуулах» нэг хүсэлт, алдаа тэр картандаа, устгахаас өмнө асууна", async () => {
  const server = settingsServer();
  await open(server, "/ads", PHONE);
  await page.text("Өвлийн хямдрал");
  const on = (title) => page.eval((s) => document.querySelector(`${s} [role=checkbox]`).getAttribute("aria-checked"), card(title));
  server.fail = REFUSED;
  await pressIn(card("Өвлийн хямдрал"), "Харуулах");
  await page.waitFor("картын алдаа", (s) => !!document.querySelector(`${s} [role="alert"]`), card("Өвлийн хямдрал"));
  assert.equal(await on("Өвлийн хямдрал"), "true");
  server.fail = null;
  server.delay = 250;
  await sleep(500);
  await pressIn(card("Өвлийн хямдрал"), "Харуулах", 5);
  await page.waitFor("нуугдсан", (s) => document.querySelector(`${s} [role=checkbox]`).getAttribute("aria-checked") === "false", card("Өвлийн хямдрал"));
  assert.deepEqual(writes().slice(1).map((r) => r.body), [{ isActive: false }]);
  await pressIn(card("Шинэ тавиур"), "Устгах", 5);
  await page.waitFor("асуулт", (s) => !!document.querySelector(`${s} [role="alertdialog"]`), card("Шинэ тавиур"));
  assert.equal(writes().length, 2);
  await page.press("Тийм, устгах", 5);
  await page.waitFor("устсан", (s) => !document.querySelector(s), card("Шинэ тавиур"));
  assert.deepEqual(wrote().slice(2), ["DELETE /admin/ads/ad1"]);
});

test("зар: зураггүй үлдсэн ноорогийг дэлгүүрт гаргахгүй", async () => {
  const server = settingsServer();
  server.ads.push(ad(5, { title: "Дутуу", imageUrl: PLACEHOLDER, isActive: false }));
  await open(server, "/ads");
  await page.waitFor("ноорог", (s) => document.querySelector(s)?.innerText.includes("Зураг ороогүй"), card("Дутуу"));
  assert.ok(await page.eval((s) => { const box = document.querySelector(`${s} [role=checkbox]`); return !box || box.disabled; }, card("Дутуу")));
  assert.ok(!(await page.eval(() => [...document.images].some((e) => e.src.includes("placehold")))));
});

test("зар: дэлгэцийн өргөн бүрт", () => everyWidth(() => settingsServer({ long: true }), "/ads", "Шинэ зар"));
test("зар: STAFF-д нээгдэхгүй", () => deny("/ads"));

/* ---------- Дэлгүүрийн нүүр ---------- */

const shelf = (id) => `[data-round="${id}"]`;

test("дэлгүүрийн нүүр: чагт нэг хүсэлт, сервер баталсны дараа солигдоно, алдаа картандаа", async () => {
  const server = settingsServer();
  await open(server, "/storefront", PHONE);
  await page.text("1 бараа нуусан байна");
  assert.deepEqual(page.requests.map((r) => r.path).filter((path) => /products|categories|ads/.test(path)).sort(), ["/admin/ads", "/admin/categories", "/admin/products"]);
  server.fail = REFUSED;
  await pressIn(shelf("r0"), "Харагдаж байна");
  await page.waitFor("картын алдаа", (s) => document.querySelector(`${s} [role="alert"]`)?.innerText.includes("Төлөв өөрчлөгдсөн"), shelf("r0"));
  server.fail = null;
  server.delay = 300;
  await sleep(500);
  await pressIn(shelf("r0"), "Харагдаж байна", 5);
  await sleep(80);
  assert.ok(await page.eval((s) => document.querySelector(s).innerText.includes("Харагдаж байна"), shelf("r0")), "хариу иртэл солигдохгүй");
  await page.waitFor("нуугдсан", (s) => document.querySelector(s).innerText.includes("Нуусан"), shelf("r0"));
  assert.deepEqual(writes().slice(1).map((r) => [r.path, r.body]), [["/admin/rounds/r0", { status: "HIDDEN" }]]);
  await page.text("2 бараа нуусан байна");
  assert.equal(asked("/admin/products"), 1, "чагт жагсаалтыг дахин татахгүй");
});

test("дэлгүүрийн нүүр: хугацаа нь дууссан бараанд чагт биш, дахин гаргах холбоос", async () => {
  await open(settingsServer(), "/storefront");
  await page.waitFor("карт", (s) => !!document.querySelector(s), shelf("r5"));
  const [text, box, link] = await page.eval((s) => { const e = document.querySelector(s); return [e.innerText, Boolean(e.querySelector("[role=checkbox]")), e.querySelector('a[href="/workspace/shop/batches"]')?.innerText.trim()]; }, shelf("r5"));
  assert.ok(text.includes("Хаагдсан"));
  assert.deepEqual([box, link], [false, "Багцад дахин гаргах"]);
});

test("дэлгүүрийн нүүр: хайлт URL-д, хоцорсон хариу дарахгүй, хуучин мөрийг дарж болохгүй", async () => {
  const server = settingsServer();
  await open(server, "/storefront");
  await page.waitFor("карт", (s) => !!document.querySelector(s), shelf("r0"));
  server.slow = { тавиур: 900, "модон ор": 100 };
  await set('main input[placeholder="Барааны нэрээр хайх"]', "тавиур");
  await page.waitFor("эхний хайлт", () => new URLSearchParams(location.search).get("q") === "тавиур");
  await sleep(450);
  assert.ok(await page.eval(() => [...document.querySelectorAll("[data-round] [role=checkbox]")].every((e) => e.disabled || e.closest("[inert]"))), "шүүж байхад хуучин мөр түгжээтэй");
  await set('main input[placeholder="Барааны нэрээр хайх"]', "модон ор");
  await page.waitFor("ганц бараа", () => document.querySelectorAll("[data-round]").length === 1 && document.querySelector("[data-round]").innerText.includes("Модон ор"));
  await sleep(900);
  assert.equal(await page.eval(() => document.querySelector("[data-round]").innerText.includes("Модон ор")), true);
  assert.equal(await query("q"), "модон ор");
  assert.equal(asked("/admin/categories") + asked("/admin/ads"), 2, "хайлт зөвхөн барааг татна");
});

test("дэлгүүрийн нүүр: ангилал, «Хэрэглэгчийн нүдээр» URL-д, сэргээхэд хэвээр", async () => {
  const server = settingsServer();
  await open(server, "/storefront");
  await page.waitFor("карт", (s) => !!document.querySelector(s), shelf("r0"));
  await section("Ор");
  await page.waitFor("ангилал", () => document.querySelectorAll("[data-round]").length === 3);
  await click('[role="switch"][aria-label="Хэрэглэгчийн нүдээр"]');
  // r3 нуусан, r5 хаагдсан: хэрэглэгчид r1 л харагдана.
  await page.waitFor("хэрэглэгчийн нүдээр", () => document.querySelectorAll("[data-round]").length === 1);
  const search = await page.eval(() => location.search);
  await page.goto(`${SHOP}/storefront${search}`);
  await page.waitFor("сэргээсэн", () => document.querySelectorAll("[data-round]").length === 1);
});

test("дэлгүүрийн нүүр: үнэ огноо, нэр зураг, хэн авсан, зарын чагт бүгд ажиллана", async () => {
  const server = settingsServer({ products: 30 });
  await open(server, "/storefront");
  await page.waitFor("карт", (s) => !!document.querySelector(s), shelf("r20"));
  for (const [name, seen] of [["Хэн авсан", "Нийлүүлэгч рүү захиалах тоо"], ["Үнэ, огноо", "Хадгалах"], ["Нэр, зураг", "Хадгалах"]]) {
    await page.eval((s) => document.querySelector(s).scrollIntoView({ block: "center" }), shelf("r20"));
    const before = await page.eval(() => scrollY);
    assert.ok(before > 200);
    await pressIn(shelf("r20"), "Засах, харах");
    await pressIn(shelf("r20"), name);
    await page.text(seen);
    await page.eval(() => [...document.querySelectorAll("main button")].find((e) => ["Буцах", "Болих"].includes(e.innerText.trim()) || /буцах/i.test(e.innerText)).click());
    await page.waitFor("буцсан", (s) => !!document.querySelector(s), shelf("r20"));
    await sleep(100);
    assert.ok(Math.abs((await page.eval(() => scrollY)) - before) < 260, `${name}: байрлал хэвээр`);
  }
  assert.deepEqual(writes(), []);
  await page.waitFor("зарын чагт", () => { const box = document.querySelector('[data-ad="Өвлийн хямдрал"] [role=checkbox]'); box?.click(); return Boolean(box); });
  await page.waitFor("нуугдсан", () => document.querySelector('[data-ad="Өвлийн хямдрал"] [role=checkbox]').getAttribute("aria-checked") === "false");
  assert.deepEqual(writes().map((r) => [r.path, r.body]), [["/admin/ads/ad0", { isActive: false }]]);
  for (const href of ["/workspace/shop/preorders", "/workspace/shop/products", "/workspace/shop/batches", "/workspace/shop/ads"]) assert.ok(await page.eval((h) => Boolean(document.querySelector(`main a[href="${h}"]`)), href), href);
});

test("дэлгүүрийн нүүр: 300 карттай ч хурдан, 100-аас олон бараатай бол хэлнэ", async () => {
  const server = settingsServer();
  server.products = Array.from({ length: 120 }, (_, i) => { const product = goods(i * 6); product.rounds = [0, 1, 2].map((n) => ({ ...product.rounds[0], id: `r${i}x${n}`, roundNo: n + 1 })); return product; });
  await open(server, "/storefront", PHONE);
  await page.waitFor("300 карт", () => document.querySelectorAll("[data-round]").length === 300);
  assert.match(await main(), /120 барааны эхний 100/);
  const spent = await page.eval(async () => { const start = performance.now(); document.querySelector("[data-round] [role=checkbox]").click(); await new Promise((done) => requestAnimationFrame(() => setTimeout(done))); return performance.now() - start; });
  assert.ok(spent < 250, `${Math.round(spent)} мс`);
});

test("дэлгүүрийн нүүр: дэлгэцийн өргөн бүрт", () => everyWidth(() => settingsServer({ long: true }), "/storefront", "Харагдаж байна", async () => { await pressIn(shelf("r0"), "Засах, харах"); }));
test("дэлгүүрийн нүүр: STAFF-д нээгдэхгүй", () => deny("/storefront"));

/* ---------- Тохиргоо ---------- */

const HOURS = ["Төлөөгүй захиалгыг цуцлах хугацаа, цаг", "Төлбөр хүлээх хугацаа (цаг)"], FREE = ["Үнэгүй хадгалах хоног", "Агуулах — үнэгүй хоног"], FEE = ["Хадгалалтын хураамж, өдөрт ₮", "Агуулах — өдрийн хураамж (₮)"], OWNER = ["Лизингийн тооцоо хариуцагч", "Итгэлд төлөх хариуцагч"];
const saveBar = () => page.press("Хадгалах");
const patches = () => writes().filter((r) => r.path === "/admin/settings").map((r) => r.body);
const ready = () => page.waitFor("тохиргоо", () => [...document.querySelectorAll("main input")].some((e) => e.value === "70000000"));
/** Хуучин хуудас бүх талбарыг өөрчлөхөд яг энэ биеийг илгээдэг байв. */
const EVERY_FIELD = {
  storeName: "Итгэл 2", phone: "7000-1111", address: "1-р мөр\n2-р мөр", workHours: "9–18", facebookUrl: "facebook.com/new", autoCloseOnDeadline: false,
  deliveryFees: { Баянгол: 0, Сүхбаатар: 0, Чингэлтэй: 0, "Хан-Уул": 0, Баянзүрх: 0, Сонгинохайрхан: 0, Налайх: 0 },
  bankName: "Голомт банк", bankAccountNumber: "MN12 3400", bankAccountName: "Шинэ нэр", paymentNote: "Заавар\nхоёр мөр", unpaidCancelHours: 24, storageFreeDays: 10, storageFeePerDay: 1500, leasingSettlementAdminId: "l2",
};

test("тохиргоо: бүх талбарыг өөрчилбөл хуучин хуудастай яг ижил биеийг нэг удаа илгээнэ", async () => {
  const server = settingsServer();
  await open(server, "/settings");
  await ready();
  await fill("Нэр", EVERY_FIELD.storeName);
  await fill("Утас", EVERY_FIELD.phone);
  await fill("Хаяг", EVERY_FIELD.address);
  await fill("Ажлын цаг", EVERY_FIELD.workHours);
  await fill("Facebook", EVERY_FIELD.facebookUrl);
  await section("Төлбөр");
  await fill(HOURS, "24");
  await fill(FREE, "10");
  await fill(FEE, "1500");
  await fill(OWNER, "l2");
  await fill("Банк", EVERY_FIELD.bankName);
  await fill("Дансны дугаар", EVERY_FIELD.bankAccountNumber);
  await fill("Хүлээн авагч", EVERY_FIELD.bankAccountName);
  await fill("Нэмэлт заавар", EVERY_FIELD.paymentNote);
  await section("Хүргэлт");
  await page.press("Дүүрэг нэмэх");
  await set('main input[placeholder="Жишээ: Баянзүрх"]', " Налайх ");
  await section("Автомат үйлдэл");
  await click('main [role="switch"], main [role="checkbox"]');
  assert.deepEqual(writes(), [], "товч дарахаас өмнө юу ч хадгалагдахгүй");
  server.delay = 250;
  await page.press("Хадгалах", 5);
  await page.waitFor("хадгалагдсан", () => /Өөрчлөлт (алга|хадгалагдсан)/.test(document.querySelector("main").innerText));
  assert.deepEqual(patches(), [EVERY_FIELD]);
  assert.equal(writes().length, 1);
});

test("тохиргоо: нэг хэсгийг хадгалахад өөр ажилтны өөрчлөлтийг дарж бичихгүй", async () => {
  const server = settingsServer();
  await open(server, "/settings?section=payment");
  await labelled(HOURS);
  // Энэ хооронд өөр ажилтан дэлгүүрийн утас, банк, дүүргийг өөрчилсөн.
  Object.assign(server.settings, { phone: "7711-0000", bankAccountNumber: "5111111111", deliveryFees: { "Хан-Уул": 0 }, leasingSettlementAdminId: "l2" });
  await fill(HOURS, "6");
  await saveBar();
  await page.waitFor("хадгалагдсан", () => /Өөрчлөлт (алга|хадгалагдсан)/.test(document.querySelector("main").innerText));
  assert.deepEqual(patches(), [{ unpaidCancelHours: 6 }]);
  assert.deepEqual([server.settings.unpaidCancelHours, server.settings.phone, server.settings.bankAccountNumber, server.settings.leasingSettlementAdminId, Object.keys(server.settings.deliveryFees)], [6, "7711-0000", "5111111111", "l2", ["Хан-Уул"]]);
  // Хадгалсны дараа бусдын шинэ утга харагдана.
  assert.equal(await value("Дансны дугаар"), "5111111111");
});

test("тохиргоо: алдаа, тасалдал, хадгалж байх хугацаанд бичсэн зүйл арилахгүй", async () => {
  const server = settingsServer();
  await open(server, "/settings", PHONE);
  await ready();
  await fill("Утас", "7000-2222");
  server.net = "offline";
  await saveBar();
  await nearby(OFFLINE);
  assert.equal(await value("Утас"), "7000-2222");
  server.net = "ok";
  server.delay = 500;
  await sleep(500);
  await saveBar();
  await sleep(100);
  await fill("Утас", "7000-3333");
  await fill("Ажлын цаг", "Өдөр бүр");
  await sleep(900);
  assert.equal(await value("Утас"), "7000-3333", "хадгалж байхад бичсэн нь хэвээр");
  assert.equal(await value("Ажлын цаг"), "Өдөр бүр");
  server.delay = 0;
  await saveBar();
  await page.waitFor("хадгалагдсан", () => /Өөрчлөлт (алга|хадгалагдсан)/.test(document.querySelector("main").innerText));
  assert.deepEqual(patches().at(-1), { phone: "7000-3333", workHours: "Өдөр бүр" });
});

test("тохиргоо: тоо биш, хоосон, хэт их утгыг илгээхгүй. Хоосон хугацаа цуцлалтыг унтраахгүй", async () => {
  const server = settingsServer();
  await open(server, "/settings?section=payment", PHONE);
  for (const [labels, text] of [[HOURS, ""], [HOURS, "721"], [FREE, "1.5"], [FEE, "-5"]]) {
    const was = await value(labels);
    await fill(labels, text);
    await saveBar();
    await page.waitFor(`алдаа «${text}»`, () => [...document.querySelectorAll('main [role="alert"]')].some((e) => e.innerText.includes("тоо")));
    assert.deepEqual(writes(), []);
    await fill(labels, was);
  }
  await fill(FEE, "2,500");
  await saveBar();
  await page.waitFor("хадгалагдсан", () => document.querySelector("main").innerText.includes("Өөрчлөлт алга"));
  assert.deepEqual(patches(), [{ storageFeePerDay: 2500 }]);
});

test("тохиргоо: «Буцаах» бичсэнийг болиулна, хадгалаагүй хэсэг тэмдэгтэй", async () => {
  const server = settingsServer();
  await open(server, "/settings");
  await ready();
  await fill("Утас", "1");
  await section("Төлбөр");
  await page.waitFor("хадгалаагүй хэсэг", () => /Хадгалаагүй: Дэлгүүр/.test(document.querySelector("main").innerText));
  await page.press("Буцаах");
  await page.text("Өөрчлөлт алга");
  await section("Дэлгүүр");
  assert.equal(await value("Утас"), "70000000");
  assert.deepEqual(writes(), []);
});

test("тохиргоо: дүүргийг чагтаар нэмж хасна", async () => {
  const server = settingsServer();
  await open(server, "/settings?section=delivery", PHONE);
  await page.text("Налайх");
  const box = (name) => page.waitFor(`чагт ${name}`, (n) => { const e = [...document.querySelectorAll('main input[type="checkbox"]')].find((x) => x.closest("label").innerText.trim() === n); e?.click(); return Boolean(e); }, name);
  await box("Налайх");
  await box("Сүхбаатар");
  await page.press("Дүүрэг нэмэх");
  await set('main input[placeholder="Жишээ: Баянзүрх"]', "Зуслан");
  await saveBar();
  await page.waitFor("хадгалагдсан", () => document.querySelector("main").innerText.includes("Өөрчлөлт алга"));
  assert.deepEqual(Object.keys(patches()[0].deliveryFees).sort(), ["Баянгол", "Баянзүрх", "Зуслан", "Налайх", "Сонгинохайрхан", "Хан-Уул", "Чингэлтэй"].sort());
  assert.deepEqual(Object.keys(patches()[0]), ["deliveryFees"]);
});

test("ажилтан нэмэх: асууна, 5 даралт нэг бүртгэл, алдаа гарсан ч бичсэн нь хэвээр", async () => {
  const server = settingsServer();
  await open(server, "/settings?section=account");
  await page.text("С. Туслах");
  await page.press("Ажилтан нэмэх");
  await fill("Нэр", "Д. Шинэ");
  await fill("И-мэйл", "s1@example.test");
  await fill("Эрх", "LEASING");
  await page.press("Бүртгэх");
  await page.waitFor("асуулт", () => /Д\. Шинэ/.test(document.querySelector('[role="alertdialog"]')?.innerText ?? ""));
  assert.deepEqual(writes(), []);
  await page.press("Тийм, нэмэх");
  await nearby("Энэ и-мэйлээр админ бүртгэл байна.");
  assert.equal(await value("Нэр"), "Д. Шинэ");
  await fill("И-мэйл", "new@example.test");
  server.delay = 250;
  await sleep(500);
  await page.press("Бүртгэх");
  await page.press("Тийм, нэмэх", 5);
  await page.waitFor("жагсаалтад", () => [...document.querySelectorAll("[data-staff]")].some((e) => e.innerText.includes("Д. Шинэ")));
  assert.equal(writes().length, 2);
  const { password, ...rest } = writes()[1].body;
  assert.deepEqual(rest, { email: "new@example.test", name: "Д. Шинэ", role: "LEASING" });
  assert.match(password, /^[0-9a-f-]{36}Aa1$/);
});

test("ажилтныг зогсоох, сэргээх: асууна, нэг хүсэлт. Админ, өөрийн мөрөнд зогсоох товчгүй", async () => {
  const server = settingsServer();
  await open(server, "/settings?section=account", PHONE);
  await page.text("С. Туслах");
  const row = (id) => `[data-staff="${id}"]`;
  await pressIn(row("s1"), "Зогсоох", 5);
  await page.waitFor("асуулт", (s) => !!document.querySelector(`${s} [role="alertdialog"]`), row("s1"));
  assert.deepEqual(writes(), []);
  server.delay = 250;
  await page.press("Тийм, зогсоох", 5);
  await page.waitFor("зогссон", (s) => document.querySelector(s).innerText.includes("Зогсоосон"), row("s1"));
  assert.deepEqual(writes().map((r) => [r.path, r.body]), [["/admin/staff/s1", { isActive: false }]]);
  await pressIn(row("s2"), "Сэргээх");
  await page.press("Тийм, сэргээх", 5);
  await page.waitFor("сэргэсэн", (s) => !document.querySelector(s).innerText.includes("Зогсоосон"), row("s2"));
  assert.deepEqual(writes()[1].body, { isActive: true });
  assert.ok(await page.eval((s) => ![...document.querySelectorAll(`${s} button`)].some((e) => /Зогсоох|Сэргээх/.test(e.innerText)), row("ADMIN")));
});

test("бүх төхөөрөмжөөс гаргах: зөвхөн OWNER, өөрийн болон зогссон мөрөнд үгүй; асууна, нэг хүсэлт, алдаа дэргэд нь", async () => {
  const kick = "Бүх төхөөрөмжөөс гаргах", has = (id) => page.eval(([s, name]) => [...document.querySelectorAll(`${s} button`)].some((e) => e.innerText === name), [`[data-staff="${id}"]`, kick]);
  await open(settingsServer(), "/settings?section=account", PHONE);
  await page.text("С. Туслах");
  assert.ok(!(await main()).includes(kick), "ADMIN-д байхгүй");
  await page.close();
  const server = settingsServer({ role: "OWNER" });
  await open(server, "/settings?section=account", PHONE);
  await page.text("С. Туслах");
  assert.deepEqual(await Promise.all(["OWNER", "s1", "l1", "s2"].map(has)), [false, true, true, false]);
  await pressIn('[data-staff="s1"]', kick);
  await page.text("С. Туслах: бүх төхөөрөмжөөс гаргах уу?");
  assert.deepEqual(writes(), []);
  await page.press("Үгүй");
  await gone("гаргах уу?");
  await pressIn('[data-staff="s1"]', kick);
  server.delay = 250;
  await page.press("Тийм, гаргах", 5);
  await page.waitFor("мэдэгдэл", () => document.body.innerText.includes("С. Туслах: бүх төхөөрөмжөөс гаргалаа."));
  assert.deepEqual([wrote(), server.revoked], [["POST /admin/staff/s1/revoke-sessions"], ["s1"]]);
  await gone("гаргах уу?");
  assert.ok(!(await page.eval(() => document.querySelector('[data-staff="s1"]').innerText)).includes("Зогсоосон"), "эрх нь хэвээр");
  server.fail = REFUSED;
  await pressIn('[data-staff="l1"]', kick);
  await page.press("Тийм, гаргах");
  await nearby("Төлөв өөрчлөгдсөн байна.");
  assert.deepEqual(server.revoked, ["s1"]);
});

test("ажилтны нэвтрэх утас: тухайн хүнд нэмнэ, асууна", async () => {
  const server = settingsServer();
  await open(server, "/settings?section=account", PHONE);
  await page.text("Б. Хуучин");
  await pressIn('[data-staff="s2"]', "Нэвтрэх утас");
  await fill("Шинэ дугаар", "95112233");
  await page.press("Код авах");
  await page.waitFor("асуулт", () => /Б\. Хуучин/.test(document.querySelector('[role="alertdialog"]')?.innerText ?? ""));
  assert.deepEqual(writes(), []);
  await page.press("Тийм, код илгээх");
  await fill("SMS-ээр ирсэн 6 оронтой код", "123456");
  await page.press("Баталгаажуулах");
  await page.text("Нэвтрэх дугаар нэмэгдлээ.");
  assert.deepEqual(writes().map((r) => r.body), [{ phone: "95112233", adminId: "s2" }, { phone: "95112233", code: "123456", adminId: "s2" }]);
  await pressIn('[data-staff="ADMIN"]', "Нэвтрэх утас");
  await page.text("9900-0001");
});

test("өөрчлөлтийн түүх: нээсэн үед л татна, хэн юу хийснийг хэлнэ", async () => {
  const server = settingsServer();
  await open(server, "/settings");
  await ready();
  await sleep(200);
  assert.equal(asked("/admin/settings/audit"), 0);
  await section("Өөрчлөлтийн түүх");
  await page.text("Захиалга: хүлээлгэн өгсөн");
  const text = await main();
  assert.match(text, /С\. Туслах[^]*Захиалга: хүлээлгэн өгсөн[^]*Т\. Админ[^]*Тохиргоо[^]*Систем[^]*Хэрэглэгч[^]*Захиалга: үүсгэсэн/);
  assert.ok(!text.includes("HANDOVER") && !text.includes("AUTO_CLOSE"));
  await section("Дэлгүүр");
  await section("Өөрчлөлтийн түүх");
  await sleep(150);
  assert.equal(asked("/admin/settings/audit"), 1);
});

test("SMS зардал: энэ, өнгөрсөн сар, зориулалтаар; яваагүй, тодорхойгүй тусдаа; үлдэгдлийн тоо үгүй, дууссан бол анхааруулна", async () => {
  const server = settingsServer();
  await open(server, "/settings?section=sms");
  const month = (name) => page.waitFor(name, (n) => document.querySelector(`section[aria-label="${n}"]`)?.innerText.replace(/\s+/g, " "), name);
  assert.equal(await month("Энэ сар"), "Энэ сар, 12-р сар 142 SMS, ойролцоогоор 9,940₮ Нэвтрэх код 100 SMS, 7,000₮ Бараа ирсэн 42 SMS, 2,940₮ Яваагүй 3. Зардалд ороогүй. Тодорхойгүй 2: явсан бол 140₮ хүртэл нэмэгдэнэ. Дээрх дүнд ороогүй.");
  assert.equal(await month("Өнгөрсөн сар"), "Өнгөрсөн сар, 11-р сар 0 SMS, ойролцоогоор 0₮ Нэвтрэх код 0 SMS, 0₮ Бараа ирсэн 0 SMS, 0₮");
  await page.text("Нэг нь 70₮, НӨАТ ороогүй.");
  assert.deepEqual(await page.eval(() => { const a = [...document.querySelectorAll("main a")].find((e) => e.innerText.includes("Үлдэгдлээ verify.mn дээрээс харна")); return [a.href, a.target, a.rel]; }), ["https://verify.mn/", "_blank", "noopener noreferrer"]);
  assert.equal(await page.eval(() => document.querySelectorAll('main [role="alert"]').length), 0);
  await page.close();
  const poor = settingsServer();
  poor.usage.lowBalance = true;
  await open(poor, "/settings?section=sms", PHONE);
  await nearby("verify.mn-ийн үлдэгдэл дууссан байна");
  await page.close();
  const broken = settingsServer(), { api } = broken;
  await open({ api: (r) => (r.path.endsWith("/sms-usage") ? { status: 500, body: { error: { code: "X", message: "Түр алдаа." } } } : api(r)) }, "/settings?section=sms");
  await nearby("Түр алдаа.");
  await page.text("Хүргэлтийг дахин шалгах");
});

test("SMS хүргэлт шалгах: нэг хүсэлт, дахин илгээхгүй гэж хэлнэ, алдаа дэргэд нь", async () => {
  const server = settingsServer();
  await open(server, "/settings?section=sms");
  await page.text("SMS дахин явуулахгүй");
  server.delay = 250;
  await page.press("Хүргэлтийг дахин шалгах", 5);
  await page.text("12 SMS шалгасан, 9 нь хүрсэн");
  assert.deepEqual(wrote(), ["POST /admin/settings/sms-delivery-check"]);
  server.fail = REFUSED;
  await sleep(500);
  await page.press("Хүргэлтийг дахин шалгах");
  await nearby("Төлөв өөрчлөгдсөн байна.");
});

test("тохиргоо: хуучин холбоос, хариуцагчийн жагсаалт ирээгүй ч хариуцагч хэвээр", async () => {
  const server = settingsServer();
  const api = server.api;
  await open({ api: (r) => (r.path.endsWith("/operators") ? { status: 500, body: { error: { code: "X", message: "x" } } } : api(r)) }, "/settings?section=payment");
  assert.equal(await value(OWNER), "l1");
  await fill(FREE, "8");
  await saveBar();
  await page.waitFor("хадгалагдсан", () => document.querySelector("main").innerText.includes("Өөрчлөлт алга"));
  assert.equal(server.settings.leasingSettlementAdminId, "l1");
  await page.close();
  await open(settingsServer(), "/settings?section=nonsense");
  await ready();
});

for (const [id, seen] of [["store", "Facebook"], ["payment", "Хүлээн авагч"], ["delivery", "Дүүрэг нэмэх"], ["automation", "Хугацаа дуусахад"], ["account", "Ажилтан нэмэх"], ["sms", "Хүргэлтийг дахин шалгах"], ["history", "Систем"]]) {
  test(`тохиргоо, ${id}: дэлгэцийн өргөн бүрт`, () => everyWidth(() => settingsServer({ long: true }), `/settings${id === "store" ? "" : `?section=${id}`}`, seen, async () => {
    if (id === "account") { await page.press("Ажилтан нэмэх"); await pressIn('[data-staff="s1"]', "Нэвтрэх утас"); }
  }));
}
test("тохиргоо: STAFF-д нээгдэхгүй", () => deny("/settings"));

test("лизингийн тохиргоо хэвээр ажиллана", async () => {
  await open(settingsServer({ role: "LEASING" }), "/workspace/leasing/settings");
  await page.text("Шимтгэлийн шатлал");
  assert.deepEqual(page.errors, []);
});
