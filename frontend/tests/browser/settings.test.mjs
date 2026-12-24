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
  await page.press("Бүх төхөөрөмжөөс гарах");
  await page.waitFor("асуулт", () => !!document.querySelector('[role="alertdialog"]'));
  await page.press("Үгүй");
  assert.deepEqual(writes(), []);
  server.delay = 250;
  await page.press("Бүх төхөөрөмжөөс гарах");
  await page.press("Тийм, гарах", 5);
  await page.waitFor("гарсан", () => !location.pathname.startsWith("/workspace/shop"));
  assert.deepEqual(wrote(), ["POST /auth/logout"]);
});

test("нэвтрэх утас: дэлгэцийн өргөн бүрт", () => everyWidth(() => settingsServer(), "/account", "9900-0001"));
