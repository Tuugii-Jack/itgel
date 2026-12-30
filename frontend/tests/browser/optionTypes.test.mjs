/** «Код» төрөл, «Шинэ төрөл» жагсаалтад хадгалах, хасах; дэлгүүр, сагс, «Миний захиалга», Бараагаар, хэвлэх, Excel-д код. Эхлээд `npm run build`. */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { after, afterEach, before, test } from "node:test";
import { launchChrome, sleep } from "../helpers/chrome.mjs";
import { copyBuild, startNext } from "../helpers/nextServer.mjs";
import { ADMIN } from "./admin.mjs";
import { catalogServer, COLOR, SIZE } from "./catalog.mjs";
import { products, shopApi, SHOPPER } from "./shop.mjs";
import { stockServer } from "./stock.mjs";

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

const PHONE = { width: 390, height: 844 }, WIDE = { width: 1280, height: 900 };
const open = async (server, path, size = WIDE) => {
  await page?.close();
  page = await chrome.newPage({ origin: web.origin, api: server.api, ...ADMIN, ...size });
  await page.goto(`/workspace/shop${path}`);
};
const shot = async (name) => { if (process.env.SHOTS) { await sleep(300); writeFileSync(`${process.env.SHOTS}/${name}.png`, await page.screenshot()); } };
const flat = async () => assert.equal(await page.eval(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
const body = () => page.eval(() => document.body.innerText);
const set = (label, value) => page.waitFor(`талбар «${label}»`, ([name, text]) => {
  const e = [...document.querySelectorAll("input")].find((x) => x.getClientRects().length && (x.getAttribute("aria-label") === name || x.closest("label")?.textContent.trim().startsWith(name)));
  if (!e) return false;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, text);
  e.dispatchEvent(new Event("input", { bubbles: true }));
  return true;
}, [label, value]);
const label = (name) => page.waitFor(`«${name}»`, (n) => { const e = [...document.querySelectorAll("button")].find((b) => b.getClientRects().length && !b.disabled && b.getAttribute("aria-label") === n); e?.click(); return Boolean(e); }, name);
/** Санал болгож байгаа төрлүүд. */
const offered = () => page.eval(() => [...[...document.querySelectorAll("button")].find((e) => ["Шинэ төрөл", "Өөр төрөл"].includes(e.innerText.trim())).parentElement.querySelectorAll("button")].map((e) => e.innerText.trim()));
const offers = (want) => page.waitFor(`төрлүүд ${want}`, (list) => { const last = [...document.querySelectorAll("button")].find((e) => ["Шинэ төрөл", "Өөр төрөл"].includes(e.innerText.trim())); return last && JSON.stringify([...last.parentElement.querySelectorAll("button")].map((e) => e.innerText.trim())) === JSON.stringify(list); }, want);
const posts = () => page.requests.filter((r) => r.method === "POST" && r.path === "/admin/option-types");
const saved = () => page.requests.filter((r) => r.method === "PATCH" && r.path === "/admin/products/p1").at(-1).body.options;
const REST = ["Багтаамж", "Материал", "Загвар", "Амт"];

for (const size of [PHONE, WIDE]) {
  test(`${size.width}: «Код» бэлэн жагсаалтаас; «Шинэ төрөл» хадгалаад нэмэхэд бараанд орж, дараагийн бараанд бэлэн гарна; хасахад бараа хэвээр`, async () => {
    const server = catalogServer();
    await open(server, "/products?edit=p1", size);
    await page.press("Төрөл нэмэх");
    await offers(["Хэмжээ", "Код", ...REST, "Шинэ төрөл"]);
    await page.press("Код");
    await set("Код: шинэ утга", "A-12, B-07");
    await page.press("Төрөл нэмэх");
    await offers(["Хэмжээ", ...REST, "Шинэ төрөл"]);
    await page.press("Шинэ төрөл");
    await page.text("Цаашид бүх бараанд бэлэн сонголтоор гарна.");
    await set("Шинэ төрлийн нэр", "  Хажуу   хээ ");
    await flat();
    await shot(`types-new-${size.width}`);
    server.delay = 200;
    await page.press("Хадгалаад нэмэх", 5);
    await page.text("«Хажуу хээ» жагсаалтад нэмэгдлээ.");
    server.delay = 0;
    assert.equal(posts().length, 1);
    await set("Хажуу хээ: шинэ утга", "Цэцэг");
    await flat();
    await shot(`types-added-${size.width}`);
    await page.press("Хадгалах");
    await page.text("Бараа хадгалагдлаа.");
    assert.deepEqual(saved(), [SIZE, COLOR, { name: "Код", values: ["A-12", "B-07"] }, { name: "Хажуу хээ", values: ["Цэцэг"] }]);

    // Өөр бараа, өөр админ: бэлэн гарна.
    await open(server, "/products?edit=p2", size);
    await page.press("Төрөл нэмэх");
    await page.text("Хажуу хээ");
    assert.deepEqual((await offered()).slice(-2), ["Хажуу хээ", "Шинэ төрөл"]);
    await page.press("Жагсаалтаас хасах");
    await label("«Хажуу хээ»-ийг жагсаалтаас хасах");
    await page.text("Энэ төрөлтэй байгаа бараа өөрчлөгдөхгүй.");
    await flat();
    await shot(`types-remove-${size.width}`);
    await page.press("Жагсаалтаас хасах");
    await page.text("«Хажуу хээ» жагсаалтаас хасагдлаа.");
    assert.ok(!(await offered()).includes("Хажуу хээ"));
    assert.deepEqual(server.types, []);
    assert.deepEqual(server.products.find((row) => row.id === "p1").options.at(-1).name, "Хажуу хээ");
    assert.deepEqual(page.errors, []);
  });
}

test("ижил нэрийг том жижиг үсэг, зайгаар өөр бичихэд нэг л төрөл: байгаа нэрээр нь нэмнэ; бараанд байгааг давхар нэмэхгүй", async () => {
  const server = catalogServer();
  server.types.push({ id: "t1", name: "Хээ" });
  await open(server, "/products?edit=p1");
  await page.press("Төрөл нэмэх");
  await page.press("Шинэ төрөл");
  await set("Шинэ төрлийн нэр", " өнгө ");
  await page.text("Энэ бараанд ийм төрөл байна");
  await page.press("Хадгалаад нэмэх");
  await page.waitFor("талбар хаагдсан", () => !document.body.innerText.includes("Шинэ төрлийн нэр"));
  await page.press("Шинэ төрөл");
  await set("Шинэ төрлийн нэр", "ХЭЭ");
  await page.press("Хадгалаад нэмэх");
  await set("Хээ: шинэ утга", "Судал");
  await page.press("Хадгалах");
  await page.text("Бараа хадгалагдлаа.");
  assert.deepEqual(saved(), [SIZE, COLOR, { name: "Хээ", values: ["Судал"] }]);
  assert.equal(server.types.length, 1);
});

test("сүлжээ: хариу тасарвал бичсэн нэр үлдэж, дахин дарахад нэг л төрөл; жагсаалт ачаалаагүй ч үндсэн төрөл сонгоно", async () => {
  const server = catalogServer();
  await open(server, "/products?edit=p1");
  await page.press("Төрөл нэмэх");
  await page.press("Шинэ төрөл");
  await set("Шинэ төрлийн нэр", "Урт хээ");
  server.net = "lost";
  await page.press("Хадгалаад нэмэх");
  await page.text("давхар нэмэгдэхгүй");
  server.net = "ok";
  await page.press("Хадгалаад нэмэх");
  await page.text("«Урт хээ» жагсаалтад нэмэгдлээ.");
  assert.equal(server.types.length, 1);
  server.typesFail = { status: 500, body: { error: { code: "INTERNAL", message: "x" } } };
  await open(server, "/products?edit=p1");
  await page.press("Төрөл нэмэх");
  await page.text("Нэмсэн төрлүүд ачаалсангүй. Үндсэн төрлөөс сонгож болно.");
  await page.press("Код");
  await set("Код: шинэ утга", "A-1");
});

test("OWNER: нэмсэн төрлийг сонгоно, жагсаалтыг өөрчлөх товчгүй; «Өөр төрөл» зөвхөн тэр бараанд", async () => {
  const server = catalogServer({ role: "OWNER" });
  server.types.push({ id: "t1", name: "Хээ" });
  await open(server, "/products?edit=p1");
  await page.press("Төрөл нэмэх");
  await offers(["Хэмжээ", "Код", ...REST, "Хээ", "Өөр төрөл"]);
  assert.ok(!(await body()).includes("Жагсаалтаас хасах"));
  await page.press("Өөр төрөл");
  await set("Төрлийн нэр", "Ганц");
  assert.equal(posts().length, 0);
});

const ID = "c000000000000000000000077";
const CODE = { Код: "B-07", Өнгө: "Хар" };
for (const size of [PHONE, WIDE]) {
  test(`${size.width}: хэрэглэгч кодоо сонгоно, сонгоогүй бол нэмэхгүй; сагс, захиалга, «Миний захиалга»-д код`, async () => {
    const goods = { ...products[0], id: ID, name: "Хөшиг", options: [{ name: "Код", values: ["A-12", "B-07"] }, { name: "Өнгө", values: ["Хар"] }] };
    const bought = { id: "o1", code: "PH-KOD111", createdAt: "2026-12-27T04:00:00.000Z", subtotal: 285000, paidAmount: 285000, dueAmount: 0, status: "CONFIRMED", items: [{ id: "i1", productId: goods.id, roundId: goods.id, name: "Хөшиг", qty: 1, unitPrice: 285000, total: 285000, selections: CODE, cancelled: false, itemStatus: "waiting", arrivedQty: 0, handedOverQty: 0 }] };
    const api = shopApi({ [`GET /products/${goods.id}`]: () => ({ body: { data: goods } }), "POST /cart/quote": () => ({ body: { data: [] } }), "GET /me/orders": () => ({ body: { data: [bought], meta: { total: 1, page: 1, pageSize: 20, pages: 1 } } }) });
    page = await chrome.newPage({ origin: web.origin, api, ...size, storage: SHOPPER });
    await page.goto(`/p/${goods.id}`);
    await page.text("Хөшиг");
    await page.press("Хар");
    await page.press("Сагсанд хийх");
    await sleep(150);
    assert.equal((await page.eval(() => JSON.parse(localStorage.getItem("itgel.cart.v2") ?? "[]"))).length, 0, "код сонгоогүй");
    await page.press("B-07");
    await flat();
    await page.eval(() => [...document.querySelectorAll("button")].find((e) => e.innerText.trim() === "B-07").scrollIntoView({ block: "center" }));
    await shot(`code-shop-${size.width}`);
    await page.press("Сагсанд хийх");
    await page.text("Сагсанд нэмлээ");
    assert.deepEqual((await page.eval(() => JSON.parse(localStorage.getItem("itgel.cart.v2"))))[0].selections, CODE);
    await page.goto("/cart");
    await page.text("Хар, B-07");
    await flat();
    await shot(`code-cart-${size.width}`);
    await page.goto("/t");
    await page.text("Хөшиг");
    await page.text("B-07");
    await shot(`code-mine-${size.width}`);
  });
}

test("Бараагаар, хэвлэх, Excel: код тусдаа баганад, ширхэгтэйгээ", async () => {
  const server = stockServer({ rounds: 2 });
  server.rounds[0].byVariant = [{ selections: { Код: "A-12", Өнгө: "Хар" }, size: null, color: "Хар", qty: 30 }, { selections: CODE, size: null, color: "Хар", qty: 16 }];
  await open(server, "/orders/by-product?state=closed&good=k0");
  await page.text("B-07, Хар");
  await shot("code-by-product-1280");
  await page.eval(() => { window.files = []; URL.createObjectURL = (blob) => { blob.text().then((text) => window.files.push(text)); return "about:blank"; }; window.open = () => ({ focus() {}, print() {}, close() {}, addEventListener() {}, document: { readyState: "complete" } }); const click = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (!this.download) click.call(this); }; });
  await page.eval(() => document.querySelector('main input[aria-label="Бүгдийг сонгох"]').click());
  await page.press("Хэвлэх");
  await page.press("Сонгосныг хэвлэх");
  const paper = await page.waitFor("хэвлэсэн", () => window.files[0]);
  assert.match(paper, /<th>Код<\/th>/);
  assert.match(paper, /<td class="opt">B-07<\/td>\s*<td class="num">16<\/td>/);
  await page.press("Excel");
  await page.press("Excel татах");
  const sheet = await page.waitFor("Excel", () => window.files[1]);
  for (const words of ["Код", "A-12", "B-07"]) assert.ok(sheet.includes(words), words);
});
