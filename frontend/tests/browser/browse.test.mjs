/** Бараа үзэх урсгал жинхэнэ хөтөч дээр. Эхлээд `npm run build`. */
import assert from "node:assert/strict";
import { after, afterEach, before, test } from "node:test";
import { launchChrome, sleep } from "../helpers/chrome.mjs";
import { copyBuild, startApi, startNext } from "../helpers/nextServer.mjs";
import { cartOf, COAT, CUP, products, shopApi, store } from "./shop.mjs";

/** Сервер зөвхөн энэ барааг мэднэ: HTML-д нь бэлэн ирнэ. Бусад өгөгдлийг хөтөч өөрөө татна. */
const READY_HTML = { ...products[1], id: "c000000000000000000000009", name: "Сервер дээр зурсан аяга" };

let build, web, chrome, page, catalogServer;
before(async () => {
  build = copyBuild();
  catalogServer = await startApi((req, res) => {
    const known = req.url === `/api/products/${READY_HTML.id}`;
    res.writeHead(known ? 200 : 503, { "content-type": "application/json" });
    res.end(JSON.stringify(known ? { data: READY_HTML } : { error: { code: "DOWN", message: "" } }));
  });
  [web, chrome] = await Promise.all([startNext({ cwd: build.dir, env: { CATALOG_API_URL: catalogServer.url } }), launchChrome()]);
});
after(async () => {
  web?.stop();
  catalogServer?.stop();
  await chrome?.close();
  build?.remove();
});
afterEach(async () => { await page?.close(); page = undefined; });

const many = Array.from({ length: 50 }, (_, i) => ({ ...products[0], id: `c${String(100 + i).padStart(24, "0")}`, name: `Бараа ${i + 1}`, categoryId: i % 2 ? "b" : "a" }));
const categories = [{ id: "a", name: "Тавилга", sortOrder: 0, productCount: 25 }, { id: "b", name: "Хувцас", sortOrder: 1, productCount: 25 }];
/** Сервер шиг хуудаслаж, ангиллаар шүүнэ. */
const catalog = (delay = 0) => ({ method, path, query }) => {
  if (path === "/categories") return { body: { data: categories } };
  const found = path.startsWith("/products/") && many.find((p) => path.endsWith(p.id));
  if (found) return { body: { data: found } };
  if (path !== "/products") return shopApi()({ method, path });
  const q = new URLSearchParams(query);
  const rows = many.filter((p) => !q.get("category") || p.categoryId === q.get("category"));
  const at = Number(q.get("page")), size = Number(q.get("pageSize"));
  return { delay, body: { data: rows.slice((at - 1) * size, at * size), meta: { total: rows.length, page: at, pageSize: size, pages: Math.ceil(rows.length / size) } } };
};
const open = async (path, options = {}) => {
  page = await chrome.newPage({ origin: web.origin, api: shopApi(), ...options });
  await page.goto(path);
};
const lists = () => page.requests.filter((r) => r.path === "/products").map((r) => new URLSearchParams(r.query).get("page"));

test("барааны хуудаснаас буцахад нээсэн жагсаалт, байрлал хэвээр", async () => {
  await open("/order", { api: catalog(200) });
  await page.text("Бараа 20");
  await page.press("Цааш үзэх", 5);
  await page.text("Бараа 40");
  assert.deepEqual(lists(), ["1", "2"], "таван даралт нэг хүсэлт");
  await page.eval(() => { [...document.querySelectorAll('a[href^="/p/"]')].at(-2).scrollIntoView({ block: "center" }); });
  const before = await page.eval(() => scrollY);
  await page.eval(() => [...document.querySelectorAll('a[href^="/p/"]')].at(-2).click());
  await page.text("Танд ирэх хугацаа");
  await page.press("Буцах");
  await page.waitFor("жагсаалт", () => location.pathname === "/order" && document.querySelectorAll('a[href^="/p/"]').length === 40);
  await page.waitFor("байрлал", (y) => Math.abs(scrollY - y) < 50, before);
  assert.deepEqual(lists(), ["1", "2"], "буцахад дахин татахгүй");
});

test("ангилал URL-д үлдэж, солих үед хуучин жагсаалт алга болохгүй", async () => {
  await open("/order", { api: catalog(600) });
  await page.text("Бараа 20");
  await page.eval(() => { window.fewest = 99; setInterval(() => { window.fewest = Math.min(window.fewest, document.querySelectorAll('a[href^="/p/"]').length); }, 16); });
  await page.press("Хувцас");
  await page.waitFor("URL", () => location.search === "?category=b");
  await page.waitFor("шинэ жагсаалт", () => [...document.querySelectorAll('a[href^="/p/"]')].every((e) => Number(/Бараа (\d+)/.exec(e.innerText)?.[1]) % 2 === 0));
  assert.ok((await page.eval(() => window.fewest)) > 0);
  const url = await page.eval(() => location.pathname + location.search);
  await page.goto(url);
  await page.text("Бараа 40");
  assert.equal(await page.eval(() => document.querySelector('button[aria-pressed="true"]').innerText), "Хувцас");
});

test("тоолуур картуудыг секунд тутам дахин зурахгүй", async () => {
  await open("/order", { api: catalog() });
  await page.text("өдөр үлдлээ");
  await page.settled();
  assert.ok(await page.eval(() => document.body.innerText.includes("Хувцас")), "ангиллын товч ч ирсэн байх ёстой");
  await page.eval(() => { window.changes = 0; new MutationObserver((list) => { window.changes += list.length; }).observe(document.querySelector("main"), { subtree: true, childList: true, characterData: true, attributes: true }); });
  await sleep(2_300);
  assert.equal(await page.eval(() => window.changes), 0);
});

test("дутуу сонголтыг хаана байгааг нь харуулж, сагсанд хийхгүй", async () => {
  const chair = { ...products[0], options: [{ name: "Өнгө", values: ["Хар", "Цагаан"] }, { name: "Урт", values: ["120", "160"] }] };
  // `shopApi` энгийн барааг өөрөө өгдөг тул сонголттойг түрүүлж хариулна.
  const api = shopApi();
  await open(`/p/${COAT}`, { api: (r) => (r.path === `/products/${COAT}` ? { body: { data: chair } } : api(r)) });
  await page.press("Хар");
  await page.press("Сагсанд хийх");
  await page.text("Урт сонгоно уу.");
  await sleep(400);
  const seen = await page.eval(() => { const r = [...document.querySelectorAll("[role=alert]")].find((e) => e.innerText.includes("Урт")).getBoundingClientRect(); return r.top > 0 && r.bottom < innerHeight - 80; });
  assert.equal(seen, true, "мэдэгдэл самбарын ард үлдсэн");
  assert.equal(await page.eval(() => document.querySelectorAll(".toasts > div").length), 0);
  assert.equal(await page.eval(() => localStorage.getItem("itgel.cart.v2") ?? "[]"), "[]");
  await page.press("160");
  await page.press("Сагсанд хийх");
  await page.text("Сагсанд нэмлээ");
});

test("доод цэс нүүрэнд байж, барааны хуудсанд товчинд зайгаа тавьж өгнө", async () => {
  await open("/", { storage: cartOf(products[1]) });
  await page.text("Бэлэн бараа");
  const nav = (display) => page.waitFor(`цэс: ${display}`, (d) => {
    const e = document.querySelector('nav[aria-label="Үндсэн цэс"]');
    return e && getComputedStyle(e).display === d && e.textContent.includes("Сагс1");
  }, display);
  await nav("flex");
  await page.goto(`/p/${COAT}`);
  await page.text("Сагсанд хийх");
  await nav("none");
});

test("API унасан бол шалтгаан, дахин оролдох товч гарч, сэргэхэд ажиллана", async () => {
  let down = true;
  const api = shopApi();
  await open("/", { api: (r) => (down && r.path === "/home" ? { status: 500, body: { error: { code: "INTERNAL", message: "Дотоод алдаа." } } } : api(r)) });
  await page.text("Ачаалж чадсангүй");
  down = false;
  await page.press("Дахин оролдох");
  await page.text(products[1].name);
});

test("JS ачаалагдахаас өмнө дарсан товч алдагдахгүй", async () => {
  page = await chrome.newPage({ origin: web.origin, api: shopApi() });
  page.slowScripts = 1_500;
  await page.goto(`/p/${READY_HTML.id}`);
  await page.text(READY_HTML.name);
  await page.press("Сагсанд хийх", 3);
  assert.equal(await page.eval(() => Boolean(document.querySelector(".toasts > div"))), false, "JS хараахан ажиллаагүй байх ёстой");
  await page.text("Сагсанд нэмлээ");
  const cart = await page.eval(() => JSON.parse(localStorage.getItem("itgel.cart.v2")));
  assert.deepEqual(cart.map((line) => [line.name, line.qty]), [[READY_HTML.name, 1]], "гурав дарсан ч нэг удаа");
});

test("«Сагсанд хийх» хурдан 5 дарахад нэг л удаа нэмнэ, жаахан хүлээгээд дахин дарвал нэмэгдэнэ", async () => {
  const lines = () => page.eval(() => JSON.parse(localStorage.getItem("itgel.cart.v2") ?? "[]").map((line) => line.qty));
  await open(`/p/${CUP}`);
  await page.text("Аяга");
  await page.press("Сагсанд хийх", 5);
  await page.text("Сагсанд нэмлээ");
  assert.deepEqual(await lines(), [1]);
  assert.equal(await page.eval(() => document.querySelectorAll(".toasts > div").length), 1);
  await sleep(900);
  await page.press("Сагсанд хийх");
  await page.waitFor("хоёр ширхэг", () => JSON.parse(localStorage.getItem("itgel.cart.v2"))[0].qty === 2);
  await page.close();
  await open("/", { width: 1280, height: 900 });
  await page.press("Сагсанд хийх", 5);
  await page.text("Сагсанд нэмлээ");
  assert.deepEqual(await lines(), [1], "жагсаалтын карт дээр ч");
});

const HOUR = 3_600_000;
const storeCalls = () => page.requests.filter((r) => r.path === "/store").length;

test("дэлгүүрийн утас статик хуудсанд өөрөө гарч, цагт нэгээс олон асуухгүй", async () => {
  let phone = "70000000";
  const api = shopApi();
  await open("/t", { width: 1280, height: 800, api: (r) => (r.path === "/store" ? { body: { data: { ...store, phone } } } : api(r)) });
  await page.text("7000-0000");
  assert.equal(storeCalls(), 1);
  await page.goto("/cart");
  await page.text("Сагс хоосон");
  await page.text("7000-0000");
  assert.equal(storeCalls(), 1, "нэг цагийн дотор дахин асуухгүй");

  phone = "75555555";
  await page.eval((hour) => {
    const key = Object.keys(localStorage).find((k) => k.includes("store"));
    localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)), at: Date.now() - hour }));
  }, HOUR);
  await page.goto("/t");
  await page.text("7555-5555");
  assert.equal(storeCalls(), 2);
});

test("API унасан үед сүүлд мэдсэн утас нь үлдэнэ", async () => {
  let down = false;
  const api = shopApi();
  await open("/t", { width: 1280, height: 800, api: (r) => (down ? { status: 500, body: { error: { code: "INTERNAL", message: "Алдаа" } } } : api(r)) });
  await page.text("7000-0000");
  down = true;
  await page.eval((hour) => {
    const key = Object.keys(localStorage).find((k) => k.includes("store"));
    localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)), at: Date.now() - 2 * hour }));
  }, HOUR);
  await page.goto("/cart");
  await page.text("Сагс хоосон");
  await page.text("7000-0000");
});

const homeWith = (order, ready) => {
  const list = (rows) => ({ data: rows, meta: { total: rows.length, page: 1, pageSize: 20, pages: 1 } });
  const api = shopApi();
  return (r) => {
    if (r.path === "/home") return { body: { data: { store, categories, ads: [], order: list(order), ready: list(ready) } } };
    if (r.path === "/products") return { body: list(new URLSearchParams(r.query).get("type") === "ready" ? ready : order) };
    return api(r);
  };
};
const typeCards = () => page.eval(() => [...document.querySelectorAll('nav[aria-label="Барааны төрөл"] a')].filter((e) => e.getClientRects().length).map((e) => e.getAttribute("href")));
/** Энэ бичвэр одоо дэлгэц дээр харагдаж байгаа эсэх. */
const onScreen = (text) => page.waitFor(`дэлгэц дээр «${text}»`, (t) => [...document.querySelectorAll("main *")].some((e) => {
  if (e.children.length > 0 || !e.textContent.includes(t)) return false;
  const r = e.getBoundingClientRect();
  return r.height > 0 && r.top >= 0 && r.bottom <= innerHeight;
}), text);

test("бэлэн бараа байхгүй бол карт нь нуугдаж, толгойн холбоос үүнийг хэлнэ", async () => {
  await open("/", { api: homeWith([products[0]], []) });
  await page.text(products[0].name);
  assert.deepEqual(await typeCards(), ["#order"]);
  await page.close();

  await open("/order", { api: homeWith([products[0]], []), width: 1280, height: 700 });
  await page.text(products[0].name);
  await page.press("Бэлэн бараа");
  await onScreen("Одоогоор бэлэн бараа алга");
});

test("захиалгын бараа байхгүй бол карт нь нуугдаж, жагсаалт нь үүнийг хэлнэ", async () => {
  await open("/", { api: homeWith([], [products[1]]) });
  await page.text(products[1].name);
  assert.deepEqual(await typeCards(), ["#ready"]);
  await page.goto("/order");
  await onScreen("Одоогоор захиалгын бараа алга");
});
