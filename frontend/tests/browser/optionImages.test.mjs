/** Өнгө, код бүрийн зураг: админд холбох, дэлгүүрт сонгоход гарах, сагс, хүргэлт. Эхлээд `npm run build`. */
import assert from "node:assert/strict";
import { after, afterEach, before, test } from "node:test";
import { launchChrome, sleep } from "../helpers/chrome.mjs";
import { copyBuild, startNext } from "../helpers/nextServer.mjs";
import { catalogServer } from "./catalog.mjs";
import { ADMIN, products, shopApi } from "./shop.mjs";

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

const cabinet = (color, name) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#efeae4"/><rect x="24" y="14" width="52" height="70" rx="3" fill="${color}"/><path d="M50 14v70M24 49h52" stroke="#0003" stroke-width="2"/><path d="M28 84v6M72 84v6" stroke="#555" stroke-width="4"/></svg>`)}#${name}`;
const [FRONT, BLACK, WHITE, PINK] = [cabinet("#b08d6a", "front"), cabinet("#2b2b2f", "black"), cabinet("#fafafa", "white"), cabinet("#e59ab0", "pink")];
const tail = (url) => url.slice(url.lastIndexOf("#") + 1);
const SCREENS = [{ width: 320, height: 640 }, { width: 390, height: 844 }, { width: 1280, height: 900 }];
const CODES = Array.from({ length: 20 }, (_, i) => `A-${101 + i}`);
const HUES = CODES.map((code, i) => cabinet(`hsl(${i * 18} 45% ${40 + (i % 4) * 10}%)`, code));
const wide = () => page.eval(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const pressLabel = (label) => page.waitFor(`«${label}»`, (name) => { const found = [...document.querySelectorAll("button")].find((e) => e.getClientRects().length && !e.disabled && e.getAttribute("aria-label")?.startsWith(name)); found?.click(); return Boolean(found); }, label);

/* ---------- Админ ---------- */

const admin = async (server, size) => {
  page = await chrome.newPage({ origin: web.origin, api: server.api, ...ADMIN, ...size });
  await page.goto("/workspace/shop/products?edit=p7");
  await page.text("Өнгө, хэмжээ");
};
const goods = (extra = {}) => {
  const server = catalogServer(), row = server.products.find((entry) => entry.id === "p7");
  Object.assign(row, { images: [FRONT, BLACK, WHITE], options: [{ name: "Өнгө", values: ["Хар", "Цагаан", "Ягаан"] }, { name: "Хэмжээ", values: ["S"] }], ...extra });
  return { server, row };
};
/** Утгын зургийн нүдэнд байгаа зураг. */
const slotIs = (value, name) => page.waitFor(`${value} → ${name}`, ([label, want]) => { const src = document.querySelector(`button[aria-label^="${label}: зураг"] img`)?.getAttribute("src") ?? null; return (src && decodeURIComponent(src.slice(src.lastIndexOf("#") + 1))) === want || (!src && want === null); }, [value, name]);
const sheet = () => page.eval(() => { const box = document.querySelector("dialog[open]").getBoundingClientRect(); return { bottom: Math.round(innerHeight - box.bottom), left: Math.round(box.left), right: Math.round(innerWidth - box.right) }; });
const saved = () => page.requests.filter((r) => r.method === "PATCH" && r.path === "/admin/products/p7").at(-1)?.body;
const upload = () => page.waitFor("файл", async () => {
  const input = document.querySelector('dialog input[type="file"]');
  if (!input || input.disabled) return false;
  const canvas = Object.assign(document.createElement("canvas"), { width: 40, height: 40 });
  canvas.getContext("2d").fillRect(0, 0, 20, 20);
  const all = new DataTransfer();
  all.items.add(new File([await new Promise((done) => canvas.toBlob(done, "image/png"))], "шинэ.png", { type: "image/png" }));
  input.files = all.files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
});

for (const size of SCREENS.slice(0, 2)) {
  test(`админ, утас ${size.width}: доороос гарах цонхонд сонгох, дараагийнх руу шилжих, шинээр оруулах, нэр засах`, async () => {
    const { server } = goods();
    await admin(server, size);
    await pressLabel("Хар: зураг холбох");
    await page.text("Өнгө: Хар");
    await sleep(300);
    assert.deepEqual(await sheet(), { bottom: 0, left: 0, right: 0 }, "эрхий хурууны дор: дэлгэцийн доод ирмэгээс");
    await pressLabel("2-р зураг");
    await slotIs("Хар", "black");
    await page.press("Дараагийнх: Цагаан");
    await page.text("Өнгө: Цагаан");
    // Нэг зургийг олон утгад: өөр хэн хэрэглэж байгаа нь бичээстэй.
    await pressLabel("2-р зураг, Хар");
    await slotIs("Цагаан", "black");
    await pressLabel("3-р зураг");
    await slotIs("Цагаан", "white");
    await page.press("Дараагийнх: Ягаан");
    await upload();
    await page.waitFor("шинэ зураг холбогдсон", () => Boolean(document.querySelector('button[aria-label^="Ягаан: зураг солих"]')));
    await page.press("Болсон");
    await page.waitFor("цонх хаагдсан", () => !document.querySelector("dialog[open]"));
    // Нэрийг нь засаад «Болсон» дарахгүй шууд хадгална.
    await pressLabel("Хар: нэр засах");
    await page.waitFor("нэрний талбар", () => { const field = document.querySelector('input[aria-label="Хар: шинэ нэр"]'); field?.select(); return Boolean(field); });
    await page.type("Тас хар");
    assert.equal(await wide(), 0);
    await page.press("Хадгалах");
    await page.text("Бараа хадгалагдлаа.");
    const [color, length] = saved().options;
    assert.deepEqual([color.name, color.values, Object.fromEntries(Object.entries(color.images).map(([value, url]) => [value, tail(url)]))], ["Өнгө", ["Тас хар", "Цагаан", "Ягаан"], { "Тас хар": "black", Цагаан: "white", Ягаан: "up1" }]);
    assert.deepEqual(length, { name: "Хэмжээ", values: ["S"] }, "зураг холбоогүй төрөл өмнөх шигээ явна");
  });
}

test("админ: зураггүй болгох, зургийг нь хасах; дэлгүүрт гаргалттай бол нэр солиход анхааруулна", async () => {
  const { server, row } = goods({ options: [{ name: "Өнгө", values: ["Хар", "Цагаан"], images: { Хар: BLACK, Цагаан: WHITE } }] });
  await admin(server, SCREENS[2]);
  await slotIs("Хар", "black");
  await pressLabel("Цагаан: зураг солих");
  await page.press("Зураггүй болгох");
  await page.press("Болсон");
  await slotIs("Цагаан", null);
  await pressLabel("2-р зургийг хасах");
  await page.text("«Хар» зураггүй болно.");
  await page.press("Тийм, хасах");
  await slotIs("Хар", null);
  // Дэлгэц серверийн хариунаас түрүүлж шинэчлэгддэг.
  for (let i = 0; i < 100 && row.images.length === 3; i += 1) await sleep(40);
  assert.deepEqual(row.options, [{ name: "Өнгө", values: ["Хар", "Цагаан"], images: { Цагаан: WHITE } }], "сервер холбоосыг шууд цэвэрлэсэн");
  await pressLabel("Хар: нэр засах");
  await page.waitFor("талбар", () => { const field = document.querySelector('input[aria-label="Хар: шинэ нэр"]'); field?.select(); return Boolean(field); });
  await page.type("Цагаан");
  await page.key("Enter");
  await page.text("«Цагаан» аль хэдийн байна.");
  await pressLabel("Хар: нэр засах");
  await page.waitFor("талбар", () => { const field = document.querySelector('input[aria-label="Хар: шинэ нэр"]'); field?.select(); return Boolean(field); });
  await page.type("Саарал");
  await page.key("Enter");
  await page.text("Гаргалт дээрх үнэ, үлдэгдэл хуучин нэрээрээ байгаа");
  await page.press("Хадгалах");
  await page.text("Бараа хадгалагдлаа.");
  assert.deepEqual(saved().options, [{ name: "Өнгө", values: ["Саарал", "Цагаан"], images: {} }]);
  assert.deepEqual(row.options, [{ name: "Өнгө", values: ["Саарал", "Цагаан"] }]);
});

test("админ: 30 зураг, 20 кодтой бараа бүх өргөнд багтана", async () => {
  for (const size of SCREENS) {
    const images = [...HUES, ...Array.from({ length: 10 }, (_, i) => cabinet("#999", `x${i}`))];
    const { server } = goods({ images, options: [{ name: "Код", values: CODES, images: Object.fromEntries(CODES.map((code, i) => [code, HUES[i]])) }] });
    await admin(server, size);
    await page.text("30 / 30");
    assert.equal(await wide(), 0, String(size.width));
    await pressLabel("A-120: зураг солих");
    await page.waitFor("30 зураг", () => document.querySelectorAll("dialog li button").length === 30);
    assert.equal(await page.eval(() => document.querySelector("dialog").scrollWidth - document.querySelector("dialog").clientWidth), 0);
    assert.equal(await page.eval(() => { const done = [...document.querySelectorAll("dialog button")].find((e) => e.innerText.trim() === "Болсон").getBoundingClientRect(); return done.bottom <= innerHeight && done.height >= 44; }), true, "«Болсон» үргэлж харагдана");
    await page.close();
    page = undefined;
  }
});

test("лизингийн бэлэн бараа: мөн адил холбоно, зөвхөн сонголт нь явна", async () => {
  const { leasingServer } = await import("./leasingMoney.mjs");
  const server = leasingServer(), row = server.goods.find((entry) => entry.options.length > 0);
  const [option] = row.options, [first] = option.values;
  row.images = [FRONT, BLACK];
  page = await chrome.newPage({ origin: web.origin, api: server.api, ...ADMIN, ...SCREENS[1] });
  await page.goto(`/workspace/leasing/ready?edit=${row.id}&round=${row.rounds[0].id}`);
  await pressLabel(`${first}: зураг холбох`);
  await pressLabel("2-р зураг");
  await page.press("Болсон");
  await slotIs(first, "black");
  assert.equal(await wide(), 0);
  await page.press("Хадгалах");
  await page.text("Бараа хадгалагдлаа.");
  const writes = page.requests.filter((r) => r.method === "PATCH");
  assert.equal(writes.length, 1, "үнэ, үлдэгдэлд хүрээгүй");
  assert.deepEqual(Object.keys(writes[0].body), ["options"]);
  assert.deepEqual(writes[0].body.options[0], { name: option.name, values: option.values, images: { [first]: BLACK } });
});

/* ---------- Дэлгүүр ---------- */

const ID = "c000000000000000000000009";
const shoe = (extra = {}) => ({
  ...products[1], id: ID, name: "Хоёр хаалгатай шүүгээ", images: [FRONT, BLACK, WHITE, PINK], stock: 6,
  options: [{ name: "Өнгө", values: ["Хар", "Цагаан", "Ягаан"], images: { Хар: BLACK, Цагаан: WHITE, Ягаан: PINK } }, { name: "Хэмжээ", values: ["S", "M"] }], ...extra,
});
const shop = async (product, size = SCREENS[1], options = {}) => {
  page = await chrome.newPage({ origin: web.origin, api: shopApi({ [`GET /products/${ID}`]: () => ({ body: { data: product } }), "POST /cart/quote": () => ({ body: { data: [] } }), ...options.routes }), ...size, ...options });
  await page.goto(`/p/${ID}`);
  await page.text(product.name);
};
/** Том зургийн мөрөнд одоо харагдаж байгаа зураг. */
const big = () => page.eval(() => { const strip = document.querySelector('[role="group"][aria-label$=" зураг"]'); const src = strip.querySelectorAll("img")[Math.round(strip.scrollLeft / strip.clientWidth)].getAttribute("src"); return src.slice(src.lastIndexOf("#") + 1); });
const bigIs = (name) => page.waitFor(`том зураг ${name}`, (want) => { const strip = document.querySelector('[role="group"][aria-label$=" зураг"]'); return strip.querySelectorAll("img")[Math.round(strip.scrollLeft / strip.clientWidth)]?.getAttribute("src").endsWith(`#${want}`); }, name);

for (const size of SCREENS) {
  test(`дэлгүүр ${size.width}: өнгө дарахад том зураг солигдож, хуудас гүйхгүй; хэмжээ дарахад зураг хэвээр`, async () => {
    await shop(shoe(), size);
    assert.equal(await big(), "front");
    await page.eval(() => [...document.querySelectorAll("button")].find((e) => e.innerText.trim() === "Ягаан").scrollIntoView({ block: "center" }));
    await sleep(100);
    // `page.press` өөрөө гүйлгэдэг тул байгаа газарт нь дарна.
    const spot = (name) => page.eval((text) => { const r = [...document.querySelectorAll("button")].find((e) => e.innerText.trim() === text).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, name);
    const at = await page.eval(() => window.scrollY);
    if (size.width < 768) assert.ok(at > 100, "том зураг дэлгэцээс гарсан үед ч");
    await page.tap(await spot("Ягаан"));
    await bigIs("pink");
    await page.tap(await spot("Хар"));
    await bigIs("black");
    await sleep(150);
    assert.equal(await page.eval(() => window.scrollY), at, "хуудас өөрөө гүйхгүй");
    await page.press("M");
    await sleep(150);
    assert.equal(await big(), "black", "зураггүй утга зургийг солихгүй");
    assert.equal(await wide(), 0);
    // Зураг нь дээр, нэр нь доор, дарахад хангалттай том.
    const tile = await page.eval(() => { const button = [...document.querySelectorAll("button")].find((e) => e.innerText.trim() === "Хар"), image = button.querySelector("img").getBoundingClientRect(), name = button.querySelector("span span").getBoundingClientRect(); return { below: name.top >= image.bottom, width: Math.round(button.getBoundingClientRect().width), lazy: button.querySelector("img").loading }; });
    assert.equal(tile.below, true);
    assert.equal(tile.lazy, "lazy");
    assert.ok(tile.width >= 82, `${tile.width}px`);
    await page.press("Сагсанд хийх");
    await page.text("Сагсанд нэмлээ");
    const [line] = await page.eval(() => JSON.parse(localStorage.getItem("itgel.cart.v2")));
    assert.deepEqual([tail(line.image), line.selections], ["black", { Өнгө: "Хар", Хэмжээ: "M" }]);
    await page.goto("/cart");
    await page.waitFor("сагсны зураг", () => document.querySelector('main a[href^="/p/"] img')?.getAttribute("src").endsWith("#black"));
  });
}

test("хоёр төрөл хоёулаа зурагтай бол сүүлд дарсан нь гарна; гүйлгэж явсны дараа дахин дарахад буцаж гарна", async () => {
  await shop(shoe({ options: [{ name: "Өнгө", values: ["Хар", "Ягаан"], images: { Хар: BLACK, Ягаан: PINK } }, { name: "Код", values: ["K1", "K2"], images: { K1: WHITE } }] }));
  await page.press("K1");
  await bigIs("white");
  await page.press("Хар");
  await bigIs("black");
  await page.press("K2");
  await sleep(150);
  assert.equal(await big(), "black", "K2 зураггүй");
  await page.eval(() => document.querySelector('[role="group"][aria-label$=" зураг"]').scrollTo({ left: 0 }));
  await bigIs("front");
  await page.press("Хар");
  await bigIs("black");
});

test("дууссан утга харагдсаар, дарагдахгүй; зураг нь ирээгүй байхад ч товч дарагдана", async () => {
  const lost = (name) => `https://img.example.test/${name}.jpg`;
  const sku = (color, size, stock) => ({ selections: { Өнгө: color, Хэмжээ: size }, stock });
  await shop(shoe({
    images: ["front", "black", "white", "pink"].map(lost), options: [{ name: "Өнгө", values: ["Хар", "Цагаан", "Ягаан"], images: { Хар: lost("black"), Цагаан: lost("white"), Ягаан: lost("pink") } }, { name: "Хэмжээ", values: ["S", "M"] }],
    skuStocks: [sku("Хар", "S", 2), sku("Хар", "M", 1), sku("Цагаан", "S", 0), sku("Цагаан", "M", 0), sku("Ягаан", "S", 3), sku("Ягаан", "M", 0)],
  }));
  const gone = await page.eval(() => { const found = [...document.querySelectorAll("button")].find((e) => e.innerText.includes("Цагаан")); return { off: found.disabled, text: found.innerText.replace(/\s+/g, " ").trim(), height: Math.round(found.getBoundingClientRect().height) }; });
  assert.deepEqual([gone.off, gone.text], [true, "Цагаан Дууссан"]);
  assert.ok(gone.height > 100, "зургийн байр нь хэвээр");
  await page.press("Ягаан");
  await page.waitFor("сонгогдсон", () => [...document.querySelectorAll('button[aria-pressed="true"]')].some((e) => e.innerText.trim() === "Ягаан"));
});

test("зураггүй хуучин бараа өмнөх товчтойгоо, эхний зурагтайгаа", async () => {
  await shop(shoe({ options: [{ name: "Өнгө", values: ["Хар", "Ягаан"] }] }));
  assert.equal(await page.eval(() => [...document.querySelectorAll("button")].find((e) => e.innerText.trim() === "Хар").querySelector("img")), null);
  await page.press("Хар");
  await page.press("Сагсанд хийх");
  await page.text("Сагсанд нэмлээ");
  assert.equal(await big(), "front");
  assert.equal(tail((await page.eval(() => JSON.parse(localStorage.getItem("itgel.cart.v2"))))[0].image), "front");
});

test("20 кодтой бараа: 320, 390, 1280 өргөнд багтаж, сүүлийн код нь ч дарагдана", async () => {
  for (const [size, columns] of [[SCREENS[0], 3], [SCREENS[1], 4], [SCREENS[2], 5]]) {
    await shop(shoe({ images: [FRONT, ...HUES], options: [{ name: "Код", values: CODES, images: Object.fromEntries(CODES.map((code, i) => [code, HUES[i]])) }] }), size);
    assert.equal(await wide(), 0, String(size.width));
    assert.equal(await page.eval(() => { const all = [...document.querySelectorAll("button")].filter((e) => e.innerText.trim().startsWith("A-1")).map((e) => Math.round(e.getBoundingClientRect().top)); return all.filter((top) => top === all[0]).length; }), columns, `${size.width}: нэг мөрөнд`);
    await page.press("A-120");
    await bigIs("A-120");
    await page.close();
    page = undefined;
  }
});

test("хүргэлтийн мөрөнд сонгосон өнгөний зураг гарна", async () => {
  const { stockServer } = await import("./stock.mjs");
  const server = stockServer();
  server.deliveries.forEach((entry) => entry.order.items.forEach((item) => { item.image = PINK; }));
  for (const size of SCREENS) {
    page = await chrome.newPage({ origin: web.origin, api: server.api, ...ADMIN, ...size });
    await page.goto("/workspace/shop/deliveries");
    await page.waitFor("зураг", () => [...document.querySelectorAll("main li img, main td img")].some((e) => e.getClientRects().length && e.getAttribute("src").endsWith("#pink")));
    assert.equal(await wide(), 0, String(size.width));
    await page.close();
    page = undefined;
  }
});
