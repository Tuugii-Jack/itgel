// Ажилтан «Захиалга үүсгэх»-ийг дахин дарах: хариу тасарсан, 5 удаа дарсан, хоёр tab-тай.
import assert from "node:assert/strict";
import { after, afterEach, before, test } from "node:test";
import { launchChrome, sleep } from "../helpers/chrome.mjs";
import { copyBuild, startNext } from "../helpers/nextServer.mjs";
import { products, settings } from "./shop.mjs";

let web, chrome, build;
const pages = [];
before(async () => {
  build = copyBuild();
  [web, chrome] = await Promise.all([startNext({ cwd: build.dir, env: { CATALOG_API_URL: "http://127.0.0.1:9/api" } }), launchChrome()]);
});
after(async () => { web?.stop(); await chrome?.close(); build?.remove(); });
afterEach(async () => { for (const page of pages.splice(0)) await page.close(); });

const customer = { id: "c1", name: "Болор", phone: "99000000", email: null, orderCount: 4, createdAt: "2026-12-01T00:00:00.000Z" };
const round = { ...products[0], sellPrice: 285000, costPrice: 1, deletedAt: null, optionPrices: [], skuStocks: [] };
const product = { id: "a", name: "Хувцасны өлгүүр", images: [], options: [], rounds: [round], categoryId: "cat", category: { id: "cat", name: "Гэр" } };
const list = (rows) => ({ body: { data: rows, meta: { total: rows.length, page: 1, pageSize: 20, pages: 1 } } });

/** Сервертэй ижил дүрэм: нэг түлхүүрт нэг захиалга. `drop` — захиалга үүссэн ч хариу нь замдаа тасарна. */
function shop() {
  const made = new Map();
  const server = { made, drop: 0, delay: 0 };
  server.api = ({ method, path, key }) => {
    if (path === "/admin/auth/me") return { body: { data: { id: "a1", email: "a@itgel.test", name: "Админ", role: "ADMIN", hasLoginPhone: true, loginPhones: [], destinations: ["shop"] } } };
    if (path === "/admin/customers/c1") return { body: { data: customer } };
    if (path === "/admin/products") return list([product]);
    if (path === "/admin/settings") return { body: { data: settings } };
    if (path === "/admin/orders" && method === "POST") {
      const id = key ?? `түлхүүргүй-${made.size}`;
      if (!made.has(id)) made.set(id, `o${made.size + 1}`);
      if (server.drop) { server.drop -= 1; return { drop: true }; }
      return { status: 201, delay: server.delay, body: { data: { id: made.get(id), code: `PH-${made.get(id)}` } } };
    }
    return { status: 404, body: { error: { code: "NOT_FOUND", message: "Олдсонгүй." } } };
  };
  return server;
}
const open = async (server) => {
  const page = await chrome.newPage({
    origin: web.origin, width: 1280, height: 900, api: server.api,
    storage: { "itgel.admin.session": `${Date.now() + 9_000_000}.a1` }, cookies: { itgel_admin_session: "1" },
  });
  pages.push(page);
  await page.goto("/workspace/shop/orders/new?customer=c1");
  await page.text("Болор");
  await page.waitFor("нэмэх товч", () => Boolean(document.querySelector('[aria-label="Хувцасны өлгүүр нэмэх"]')));
  await page.eval(() => { document.querySelector('[aria-label="Хувцасны өлгүүр нэмэх"]').click(); });
  await page.text("1 ширхэг");
  return page;
};
const opened = (page, id) => page.waitFor(`${id} нээгдсэн`, (order) => location.search === `?order=${order}`, id);
const keys = (page) => page.requests.filter((r) => r.method === "POST" && r.path === "/admin/orders").map((r) => r.key);

test("хариу нь тасраад дахин дарахад анхны захиалга нь нээгдэнэ", async () => {
  const server = shop();
  server.drop = 1;
  const page = await open(server);
  await page.press("Захиалга үүсгэх");
  await page.text("захиалга үүссэн байж магадгүй");
  await page.press("Захиалга үүсгэх");
  await opened(page, "o1");
  assert.equal(server.made.size, 1);
  const [first, second] = keys(page);
  assert.ok(first);
  assert.equal(first, second);
});

test("тасарсны дараа маягтаа өөрчилбөл шинэ түлхүүр", async () => {
  const server = shop();
  server.drop = 1;
  const page = await open(server);
  await page.press("Захиалга үүсгэх");
  await page.text("захиалга үүссэн байж магадгүй");
  await page.eval(() => document.querySelector('input[maxlength="500"], textarea').focus());
  await page.type("утсаар");
  await page.press("Захиалга үүсгэх");
  await opened(page, "o2");
  assert.equal(new Set(keys(page)).size, 2);
});

test("5 даралт нэг хүсэлт; хоёр tab тус тусын захиалгатай", async () => {
  const server = shop();
  server.delay = 250;
  const [one, two] = [await open(server), await open(server)];
  await one.press("Захиалга үүсгэх", 5);
  await opened(one, "o1");
  await two.press("Захиалга үүсгэх", 5);
  await opened(two, "o2");
  assert.deepEqual([keys(one).length, keys(two).length], [1, 1]);
  assert.notEqual(keys(one)[0], keys(two)[0]);
});

test("«Нэмэх»-ийг 5 удаа хурдан дарахад нэг ширхэг; дараа нь дарахад тоо нь нэмэгдэнэ, давхар мөр үүсэхгүй", async () => {
  const page = await open(shop());
  const press = () => page.eval(() => { document.querySelector('[aria-label="Хувцасны өлгүүр нэмэх"]').click(); });
  const rows = () => page.eval(() => document.querySelectorAll('section[aria-label="Шалгаад үүсгэх"] li').length);
  await sleep(800);
  for (let i = 0; i < 5; i++) await press();
  await page.text("2 ширхэг");
  assert.equal(await rows(), 1);
  await sleep(800);
  await press();
  await page.text("3 ширхэг");
  assert.equal(await rows(), 1);
});
