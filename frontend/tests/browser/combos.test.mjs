/** Хослол бүрийн үнэ, зураг, «Байхгүй»: барааны маягт, шинэ гаргалт, дэлгүүрийн сонголт, сагс, гар захиалга. Эхлээд `npm run build`. */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { after, afterEach, before, test } from "node:test";
import { launchChrome, sleep } from "../helpers/chrome.mjs";
import { copyBuild, startNext } from "../helpers/nextServer.mjs";
import { catalogServer, combos as every, COLOR, days, round, SIZE } from "./catalog.mjs";
import { ADMIN, cartOf, products, shopApi, SHOPPER } from "./shop.mjs";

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

const PHONE = { width: 390, height: 844 }, WIDE = { width: 1280, height: 900 }, SCREENS = [{ width: 320, height: 640 }, PHONE, WIDE];
const paint = (color, name) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="${color}"/></svg>`)}#${name}`;
const [FRONT, BLACK, BLACK_S] = [paint("#b08d6a", "front"), paint("#2b2b2f", "black"), paint("#5a3030", "black-s")];
const of = (length, color) => ({ Урт: length, Өнгө: color });
const wide = () => page.eval(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const body = () => page.eval(() => document.body.innerText);
const shot = async (name) => { if (process.env.SHOTS) writeFileSync(`${process.env.SHOTS}/${name}.png`, await page.screenshot()); };
const label = (name) => page.waitFor(`«${name}»`, (n) => { const e = [...document.querySelectorAll("button")].find((b) => b.getClientRects().length && !b.disabled && b.getAttribute("aria-label")?.startsWith(n)); e?.click(); return Boolean(e); }, name);
const set = (name, value) => page.waitFor(`талбар «${name}»`, ([n, text]) => {
  const e = [...document.querySelectorAll("input, select")].find((x) => x.getClientRects().length && !x.disabled && (x.getAttribute("aria-label") === n || (!x.getAttribute("aria-label") && x.closest("label")?.textContent.trim().startsWith(n))));
  if (!e) return false;
  if (e.type === "checkbox") { e.click(); return true; }
  Object.getOwnPropertyDescriptor(e.constructor.prototype, "value").set.call(e, text);
  e.dispatchEvent(new Event(e.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
  return true;
}, [name, value]);
const field = (name) => page.eval((n) => { const e = [...document.querySelectorAll("input")].find((x) => x.getClientRects().length && (x.getAttribute("aria-label") === n || (!x.getAttribute("aria-label") && x.closest("label")?.textContent.trim().startsWith(n)))); return e ? (e.type === "checkbox" ? e.checked : e.value) : null; }, name);
const saved = () => page.requests.filter((r) => ["POST", "PATCH"].includes(r.method) && r.path.startsWith("/admin/")).map((r) => r.body);

/* ---------- Барааны маягт ---------- */

const admin = async (server, path, size = WIDE) => {
  page = await chrome.newPage({ origin: web.origin, api: server.api, ...ADMIN, ...size });
  await page.goto(`/workspace/shop${path}`);
};
/** p1: 3 урт × 2 өнгө. */
const goods = (extra = {}) => {
  const server = catalogServer(), row = server.products.find((entry) => entry.id === "p1");
  Object.assign(row, { images: [FRONT, BLACK, BLACK_S], options: [SIZE, { ...COLOR, images: { Хар: BLACK } }], ...extra });
  return { server, row };
};

for (const size of SCREENS) {
  test(`маягт ${size.width}: үнэ, зураг, «Байхгүй» тавина, бөглөөгүй нь явахгүй, дэлгэцэд багтана`, async () => {
    const { server } = goods();
    await admin(server, "/products?edit=p1", size);
    await page.text("Хослол бүрийн үнэ, зураг");
    assert.ok((await body()).includes("6 хослол"));
    await set("120 см, Хар: үнэ", "245000");
    await set("160 см, Цагаан: байхгүй");
    await label("120 см, Хар: зураг");
    await page.text("Хослол: 120 см, Хар");
    await label("3-р зураг");
    await page.press("Болсон");
    await page.text("2 хослол, 1 үнэтэй, 1 зурагтай");
    await page.text("2 хослол, 1 байхгүй");
    assert.equal(await wide(), 0);
    await page.eval(() => [...document.querySelectorAll("h2")].find((e) => e.innerText.startsWith("Хослол бүрийн")).scrollIntoView());
    await sleep(80);
    await shot(`admin-${size.width}`);
    // Дарахад хангалттай том.
    assert.ok(await page.eval(() => [...document.querySelectorAll('input[aria-label$=": үнэ"], button[aria-label*=": зураг"]')].filter((e) => e.getClientRects().length).every((e) => e.getBoundingClientRect().height >= 44)));
    await page.press("Хадгалах");
    await page.text("Бараа хадгалагдлаа.");
    assert.deepEqual(saved()[0].combos, [{ selections: of("120 см", "Хар"), price: 245000, image: BLACK_S }, { selections: of("160 см", "Цагаан"), unavailable: true }]);
    assert.deepEqual(page.errors, []);
  });
}

test("утгын нэрийг солиход хослолын үнэ, зураг, тэмдэг дагана; арилгасан бол хоосноор нь илгээнэ", async () => {
  const { server } = goods({ combos: [{ selections: of("120 см", "Хар"), price: 245000, image: BLACK_S }, { selections: of("160 см", "Хар"), unavailable: true }] });
  await admin(server, "/products?edit=p1");
  await label("Хар: нэр засах");
  await set("Хар: шинэ нэр", "Хар мат");
  // Нэрээ бичээд шууд хадгалсан ч.
  await page.press("Хадгалах");
  await page.text("Бараа хадгалагдлаа.");
  assert.deepEqual(saved()[0].combos, [{ selections: of("120 см", "Хар мат"), price: 245000, image: BLACK_S }, { selections: of("160 см", "Хар мат"), unavailable: true }]);
  await page.goto("/workspace/shop/products?edit=p1");
  await page.text("Хослол бүрийн үнэ, зураг");
  assert.equal(await field("120 см, Хар мат: үнэ"), "245,000");
  await set("120 см, Хар мат: үнэ", "");
  await set("160 см, Хар мат: байхгүй");
  await label("120 см, Хар мат: зураг солих");
  await page.press("Зураггүй болгох");
  await page.press("Болсон");
  await page.press("Хадгалах");
  await page.text("Бараа хадгалагдлаа.");
  assert.deepEqual(saved()[1].combos, []);
});

test("олон хослол: хумигдсан бүлгүүд, нэг дор үнэ тавих, утсанд багтана", async () => {
  const options = [{ name: "Өнгө", values: ["Хар", "Цагаан", "Ягаан", "Саарал", "Ногоон", "Хөх", "Шар"] }, { name: "Хэмжээ", values: ["36", "37", "38", "39", "40", "41"] }];
  const { server } = goods({ options });
  await admin(server, "/products?edit=p1", PHONE);
  await page.text("42 хослол");
  const inputs = () => page.eval(() => [...document.querySelectorAll('input[aria-label$=": үнэ"]')].filter((e) => e.getClientRects().length).length);
  assert.equal(await inputs(), 0, "эхэндээ бүгд хумигдсан");
  await set("Нэг дор үнэ тавих", "1:38");
  await set("Нэг дор тавих үнэ", "89000");
  await page.press("Бөглөх");
  await page.waitFor("7 бүлэг бүр 1 үнэтэй", () => (document.body.innerText.match(/6 хослол, 1 үнэтэй/g) ?? []).length === 7);
  await label("Ягаан: хослолууд");
  await page.waitFor("нэг бүлэг нээлттэй", () => [...document.querySelectorAll('input[aria-label$=": үнэ"]')].filter((e) => e.getClientRects().length).length === 6);
  assert.equal(await field("Ягаан, 38: үнэ"), "89,000");
  await page.eval(() => document.querySelector('button[aria-label="Ягаан: хослолууд"]').scrollIntoView());
  await sleep(80);
  await shot("admin-many-390");
  assert.equal(await wide(), 0);
  await page.press("Хадгалах");
  await page.text("Бараа хадгалагдлаа.");
  assert.deepEqual(saved()[0].combos, options[0].values.map((color) => ({ selections: { Өнгө: color, Хэмжээ: "38" }, price: 89000 })));
});

test("буруу үнэ, бүх хослол «Байхгүй» бол хадгалахгүй, шалтгааныг хэлнэ", async () => {
  const { server } = goods({ options: [COLOR] });
  await admin(server, "/products?edit=p1", PHONE);
  await set("Хар: үнэ", "12.5");
  await page.press("Хадгалах");
  await page.text("«Хар» хослолын үнийг бүхэл тоогоор зөв оруулна уу.");
  await set("Хар: үнэ", "");
  await set("Хар: байхгүй");
  await set("Цагаан: байхгүй");
  await page.press("Хадгалах");
  await page.text("Дор хаяж нэгийг үлдээнэ үү.");
  assert.deepEqual(saved(), []);
  assert.equal(await field("Цагаан: байхгүй"), true, "бичсэн зүйл хэвээр");
});

/* ---------- Гаргалт ---------- */

test("шинэ гаргалт: барааны маягтын үнэ бөглөгдөж, тэнд өөрчилж болно; байхгүй хослолыг асуухгүй", async () => {
  const { server } = goods({ combos: [{ selections: of("120 см", "Хар"), price: 245000 }, { selections: of("120 см", "Цагаан"), price: 250000 }, { selections: of("200 см", "Цагаан"), unavailable: true }], rounds: [round("old", 1, { closeAt: days(-20), status: "ARCHIVED", sellPrice: 300000 })] });
  await admin(server, "/products", PHONE);
  await label("Хувцасны өлгүүр тавиур гаргах");
  await page.text("Худалдаанд гаргах");
  await page.text("Хослол бүр");
  assert.equal(await field("120 см, Хар"), "245,000");
  assert.equal(await field("120 см, Цагаан"), "250,000");
  assert.equal(await field("160 см, Хар"), "300,000", "үнэ тавиагүй нь өмнөх гаргалтынхаараа");
  assert.equal(await field("200 см, Цагаан"), null);
  assert.ok((await body()).includes("Байхгүй"));
  assert.equal(await wide(), 0);
  await shot("release-390");
  await set("120 см, Хар", "199000");
  await page.press("7 хоног");
  await page.press("Худалдаанд гаргах");
  await page.text("Урьдчилсан захиалга үүслээ.");
  const sent = Object.fromEntries(saved()[0].optionPrices.map((row) => [`${row.selections.Урт} ${row.selections.Өнгө}`, row.sellPrice]));
  assert.deepEqual([sent["120 см Хар"], sent["120 см Цагаан"], sent["160 см Хар"], saved()[0].sellPrice], [199000, 250000, 300000, 300000]);
});

test("анхны гаргалт: зарим хослол үнэгүй бол далд хамгийн хямдаар зарахгүй, аль нь болохыг хэлнэ", async () => {
  const { server } = goods({ options: [COLOR], rounds: [], combos: [{ selections: { Өнгө: "Хар" }, price: 90000 }] });
  await admin(server, "/products");
  await label("Хувцасны өлгүүр тавиур гаргах");
  await page.text("«Цагаан» үнэгүй байна.");
  await set("Зарах үнэ", "120000");
  await page.text("Захиалга хаах өдрөө сонгоно уу.");
  await page.press("3 хоног");
  await page.press("Худалдаанд гаргах");
  await page.text("Урьдчилсан захиалга үүслээ.");
  assert.deepEqual([saved()[0].sellPrice, saved()[0].optionPrices.map((row) => row.sellPrice)], [120000, [90000]]);
});

test("нээлттэй гаргалтыг засахад барааны маягтын шинэ үнэ орохгүй", async () => {
  const open = round("r1", 4, { closeAt: days(7), sellPrice: 285000, optionPrices: every([SIZE, COLOR]).map((selections) => ({ kind: "", value: "", selections, price: 285000, sellPrice: 285000, costPrice: 0 })) });
  const { server } = goods({ rounds: [open], combos: [{ selections: of("120 см", "Хар"), price: 999000 }, { selections: of("200 см", "Хар"), unavailable: true }] });
  await admin(server, "/preorders?edit=r1");
  // Гарчиг нь ачаалж байхад ч харагддаг: маягтыг өөрийг нь хүлээнэ.
  await page.text("Дэлгүүрт ингэж харагдана");
  assert.equal(await field("Зарах үнэ"), "285,000");
  assert.ok(!(await body()).includes("999,000"));
});

/* ---------- Дэлгүүр ---------- */

const ID = "c000000000000000000000019";
const pick = (color, size) => ({ Өнгө: color, Хэмжээ: size });
const off = (color, size) => ({ selections: pick(color, size), unavailable: true });
const shoe = (extra = {}) => ({ ...products[0], id: ID, name: "Гутал", images: [FRONT, BLACK, BLACK_S], options: [{ name: "Өнгө", values: ["Хар", "Цагаан"] }, { name: "Хэмжээ", values: ["S", "M", "L"] }], ...extra });
const shop = async (product, size = PHONE, routes = {}, storage = {}) => {
  page = await chrome.newPage({ origin: web.origin, api: shopApi({ [`GET /products/${ID}`]: () => ({ body: { data: product } }), "POST /cart/quote": () => ({ body: { data: [] } }), ...routes }), ...size, storage });
  await page.goto(`/p/${ID}`);
  await page.text(product.name);
};
/** «Хар», «Хар Байхгүй*» (* — дарагдахгүй), сонгосон нь [ ] дотор. */
const choices = () => page.eval(() => [...document.querySelectorAll("button[aria-pressed]")].filter((e) => /^(Хар|Цагаан|S|M|L)(\s|$)/.test(e.innerText.trim())).map((e) => { const text = e.innerText.replace(/\s+/g, " ").trim(); return e.getAttribute("aria-pressed") === "true" ? `[${text}]` : e.disabled ? `${text}*` : text; }).join(" | "));
const becomes = (want) => page.waitFor(want, (text) => [...document.querySelectorAll("button[aria-pressed]")].filter((e) => /^(Хар|Цагаан|S|M|L)(\s|$)/.test(e.innerText.trim())).map((e) => { const t = e.innerText.replace(/\s+/g, " ").trim(); return e.getAttribute("aria-pressed") === "true" ? `[${t}]` : e.disabled ? `${t}*` : t; }).join(" | ") === text, want).catch(async (e) => { throw new Error(`${e.message}\nбайгаа нь: ${await choices()}`); });

for (const size of SCREENS) {
  test(`дэлгүүр ${size.width}: байхгүй хослол саарал, аль ч төрлөөс эхэлж болно, гацахгүй`, async () => {
    // Хар зөвхөн S, Цагаан зөвхөн M, L: нэгийг нь сонгосны дараа нөгөө рүү шууд шилжих замгүй.
    await shop(shoe({ combos: [off("Хар", "M"), off("Хар", "L"), off("Цагаан", "S")] }), size);
    await becomes("Хар | Цагаан | S | M | L");
    await page.press("Хар");
    await becomes("[Хар] | Цагаан | S | M Байхгүй* | L Байхгүй*");
    await page.press("S");
    await becomes("[Хар] | Цагаан Байхгүй* | [S] | M Байхгүй* | L Байхгүй*");
    await page.text("Саарал нь «Хар, S» сонголттой хамт байхгүй.");
    assert.equal(await wide(), 0);
    await page.eval(() => [...document.querySelectorAll("button")].find((e) => e.innerText.trim() === "Дахин сонгох").scrollIntoView({ block: "center" }));
    await sleep(80);
    await shot(`shop-${size.width}`);
    await page.press("Дахин сонгох");
    await becomes("Хар | Цагаан | S | M | L");
    // Нөгөө төрлөөс нь эхэлнэ.
    await page.press("L");
    await becomes("Хар Байхгүй* | Цагаан | S | M | [L]");
    await page.press("Цагаан");
    await becomes("Хар Байхгүй* | [Цагаан] | S Байхгүй* | M | [L]");
    await page.press("Сагсанд хийх");
    await page.text("Сагсанд нэмлээ");
    assert.deepEqual((await page.eval(() => JSON.parse(localStorage.getItem("itgel.cart.v2"))))[0].selections, pick("Цагаан", "L"));
    assert.deepEqual(page.errors, []);
  });
}

test("бэлэн бараа: дууссан нь «Дууссан», байхгүй нь «Байхгүй»; байхгүй нь тэмдэггүй бол өмнөх шигээ", async () => {
  const sku = (color, size, stock) => ({ selections: pick(color, size), stock });
  const skuStocks = [sku("Хар", "S", 2), sku("Хар", "M", 0), sku("Хар", "L", 0), sku("Цагаан", "S", 0), sku("Цагаан", "M", 1), sku("Цагаан", "L", 4)];
  await shop(shoe({ type: "ready", closeAt: null, stock: 7, skuStocks, combos: [off("Хар", "L")] }), PHONE);
  await page.press("Хар");
  await becomes("[Хар] | Цагаан | S | M Дууссан* | L Байхгүй*");
  await page.press("S");
  await becomes("[Хар] | Цагаан Дууссан* | [S] | M Дууссан* | L Байхгүй*");
  await page.press("Дахин сонгох");
  await becomes("Хар | Цагаан | S | M | L");
});

test("зураг: хослолынх, байхгүй бол утгынх, байхгүй бол эхний зураг; сагсанд ижил", async () => {
  const big = (name) => page.waitFor(`том зураг ${name}`, (want) => { const strip = document.querySelector('[role="group"][aria-label$=" зураг"]'); return strip.querySelectorAll("img")[Math.round(strip.scrollLeft / strip.clientWidth)]?.getAttribute("src").endsWith(`#${want}`); }, name);
  await shop(shoe({ options: [{ name: "Өнгө", values: ["Хар", "Цагаан"], images: { Хар: BLACK } }, { name: "Хэмжээ", values: ["S", "M"] }], combos: [{ selections: pick("Хар", "S"), image: BLACK_S }] }), WIDE);
  await page.press("Хар");
  await big("black");
  await page.press("S");
  await big("black-s");
  await page.press("M");
  await big("black");
  await page.press("Цагаан");
  await big("front");
  await page.press("Хар");
  await page.press("S");
  await big("black-s");
  await page.press("Сагсанд хийх");
  await page.text("Сагсанд нэмлээ");
  assert.ok((await page.eval(() => JSON.parse(localStorage.getItem("itgel.cart.v2"))))[0].image.endsWith("#black-s"));
});

for (const size of [PHONE, WIDE]) {
  test(`сагсанд байсан хослол байхгүй болсон бол тодорхой хэлнэ, захиалга илгээхгүй: ${size.width}`, async () => {
    const line = { ...cartOf(products[0]) };
    const [key] = Object.keys(line), stored = JSON.parse(line[key]);
    stored[0].selections = pick("Хар", "S");
    page = await chrome.newPage({ origin: web.origin, ...size, storage: { ...SHOPPER, [key]: JSON.stringify(stored) }, api: shopApi({ "POST /cart/quote": () => ({ body: { data: [{ productId: products[0].id, selections: pick("Хар", "S"), available: false, price: null, stock: null, reason: "COMBO_UNAVAILABLE" }] } }) }) });
    await page.goto("/cart");
    await page.text("Энэ хослол байхгүй болсон. Сагснаас хасаад өөр сонголт авна уу.");
    assert.equal(await wide(), 0);
    // Төлөх зүйлгүй: шалтгаан нь мөрөн дээрээ, дүнд орохгүй, төлөх товч дарагдахгүй.
    assert.ok(await page.eval(() => document.body.innerText.includes("0₮")));
    assert.equal(await page.eval(() => [...document.querySelectorAll("button")].find((x) => x.innerText.trim() === "QPay-ээр төлөх").disabled), true);
    assert.equal(page.requests.filter((r) => r.method === "POST" && r.path === "/orders").length, 0);
  });
}

test("гар захиалга: байхгүй хослолоор эхлэхгүй, сонговол хэлж, үүсгэхгүй", async () => {
  const { server } = goods({ options: [COLOR], rounds: [round("r1", 4, { closeAt: days(7) })], combos: [{ selections: { Өнгө: "Хар" }, unavailable: true }] });
  await admin(server, "/orders/new", PHONE);
  await label("Хувцасны өлгүүр тавиур нэмэх");
  const select = () => page.eval(() => { const e = [...document.querySelectorAll("select")].find((x) => x.closest("label")?.innerText.startsWith("Өнгө")); return e && { value: e.value, options: [...e.options].map((o) => o.text) }; });
  await page.waitFor("мөр", () => [...document.querySelectorAll("select")].some((x) => x.closest("label")?.innerText.startsWith("Өнгө")));
  assert.deepEqual(await select(), { value: "Цагаан", options: ["Хар (байхгүй)", "Цагаан"] });
  await set("Өнгө", "Хар");
  await page.text("Ийм хослол байхгүй. Өөр сонголт авна уу.");
});
