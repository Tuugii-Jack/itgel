/** Захиалга засах: сонголт, тоо, өөр бараа, нэмэх, баталгаажуулах, түүх. Эхлээд `npm run build`. */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { after, afterEach, before, test } from "node:test";
import { launchChrome } from "../helpers/chrome.mjs";
import { copyBuild, startNext } from "../helpers/nextServer.mjs";
import { ADMIN, item } from "./admin.mjs";
import { editServer } from "./orderEdit.mjs";

let build, web, chrome, page;
before(async () => {
  build = copyBuild();
  [web, chrome] = await Promise.all([startNext({ cwd: build.dir, env: { CATALOG_API_URL: "http://127.0.0.1:9/api" } }), launchChrome()]);
});
after(async () => { web?.stop(); await chrome?.close(); build?.remove(); });
afterEach(async () => { await page?.close(); page = undefined; });

const PHONE = { width: 390, height: 844 }, WIDE = { width: 1280, height: 900 }, SCREENS = [{ width: 320, height: 640 }, PHONE, WIDE];
const shot = async (name) => { if (process.env.SHOTS) writeFileSync(`${process.env.SHOTS}/${name}.png`, await page.screenshot()); };
const wide = () => page.eval(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const body = () => page.eval(() => document.body.innerText.replace(/\u00a0/g, " "));
const has = async (...words) => { const text = await body(); for (const word of words) assert.ok(text.includes(word), `«${word}» алга:\n${text}`); };
const label = (name) => page.waitFor(`«${name}»`, (n) => { const e = [...document.querySelectorAll("button")].find((b) => b.getClientRects().length && !b.disabled && b.getAttribute("aria-label") === n); e?.click(); return Boolean(e); }, name);
/** Тухайн барааны мөрийн сонголт. */
const choose = (goods, option, value) => page.waitFor(`${goods}: ${option}`, ([name, kind, next]) => {
  const li = [...document.querySelectorAll("li[aria-label]")].find((e) => e.getAttribute("aria-label") === name);
  const select = [...(li?.querySelectorAll("label") ?? [])].find((e) => e.textContent.startsWith(kind))?.querySelector("select");
  if (!select) return false;
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(select, next);
  select.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
}, [goods, option, value]);
const step = (goods, name) => page.waitFor(`${goods} ${name}`, ([group, button]) => {
  const e = document.querySelector(`[role="group"][aria-label="${group} тоо"] [aria-label="${button}"]`);
  if (!e || e.disabled) return false;
  e.click();
  return true;
}, [goods, name]);
/** Алхам дээрээсээ нээгдэнэ: гарчиг нь дэлгэцэд харагдана. */
const atTop = (title) => page.waitFor(`«${title}» харагдах`, (t) => { const box = [...document.querySelectorAll("h1")].find((e) => e.textContent.includes(t))?.getBoundingClientRect(); return Boolean(box && box.top >= 0 && box.bottom <= innerHeight); }, title);
const enabled = (name) => page.eval((n) => { const e = [...document.querySelectorAll("button")].find((b) => b.getClientRects().length && b.textContent.trim() === n); return e ? !e.disabled : null; }, name);
const posts = (path) => page.requests.filter((r) => r.method === "POST" && r.path === `/admin/orders/o1${path}`);
const open = async (server, size = WIDE, edit = true) => {
  page = await chrome.newPage({ origin: web.origin, api: server.api, ...ADMIN, ...size });
  await page.goto("/workspace/shop?order=o1");
  await page.text("Түүх");
  if (!edit) return;
  await page.press("Захиалга засах");
  await page.text("Бараа нэмэх");
};

for (const size of SCREENS) {
  test(`${size.width}: сонголт солих, тоо нэмэх, бараа нэмэх, шалгаад хадгалах; түүхэнд үлдэнэ`, async () => {
    const server = editServer({ paid: 85_000 });
    await open(server, size);
    await atTop("Захиалга засах");
    assert.equal(await enabled("Шинэ дүнг харах"), false);
    await has("Одоогоор өөрчилсөн зүйл алга.");
    await choose("Хөвөн цамц", "Өнгө", "Цагаан");
    await page.text("Байсан: Хар, M, 2 ширхэг");
    await page.press("Бараа нэмэх");
    await label("Өвлийн гутал нэмэх");
    await page.text("Шинэ");
    await step("Өвлийн гутал", "Нэмэх");
    assert.equal(await wide(), 0);
    await shot(`edit-${size.width}`);
    await page.press("Шинэ дүнг харах");
    await page.text("Юу өөрчлөгдөх вэ");
    await atTop("Шалгаад хадгалах");
    // Хуучин 85,000. Шинэ: 2 × 26,000 + 45,000 + 2 × 80,000.
    await has("Байгаагүй", "Хар, M, 2 ширхэг", "Цагаан, M, 2 ширхэг", "52,000", "85,000", "257,000", "+172,000", "Төлөх үлдэгдэл 172,000", "SMS автоматаар явахгүй");
    assert.equal(await wide(), 0);
    await shot(`review-${size.width}`);
    assert.equal(posts("/edit").length, 0);
    await page.eval(() => document.querySelector("textarea").focus());
    await page.type("Утсаар хүссэн");
    await page.press("Хадгалах", 3);
    await page.text("Захиалга зассан");
    await atTop("12-р сарын");
    const [sent, ...again] = posts("/edit");
    assert.equal(again.length, 0);
    assert.ok(sent.key);
    assert.deepEqual(sent.body, { version: "v1", reason: "Утсаар хүссэн", expected: { total: 257_000, dueAmount: 172_000 }, lines: [
      { itemId: "i1", productId: "r-shirt", selections: { Өнгө: "Цагаан", Хэмжээ: "M" }, qty: 2 }, { productId: "r-shoe", selections: { Өнгө: "Хар" }, qty: 2 },
    ] });
    await has("Хөвөн цамц, Хар, M, 2 ширхэг → Хөвөн цамц, Цагаан, M, 2 ширхэг", "Нэмсэн: Өвлийн гутал, Хар, 2 ширхэг", "Шалтгаан: Утсаар хүссэн", "Зассан: Т. Админ");
    assert.match(await body(), /Нийт 85,000\s?₮ → 257,000\s?₮/);
    assert.equal(await page.eval(() => location.search), "?order=o1");
    assert.equal(await wide(), 0);
    await page.eval(() => [...document.querySelectorAll("h2")].find((e) => e.textContent === "Түүх").scrollIntoView({ block: "center" }));
    await shot(`history-${size.width}`);
  });
}

test("өөр бараагаар солино, өөрчлөлтийг буцаана, хөтчийн «Буцах» засварыг хаана", async () => {
  await open(editServer(), PHONE);
  await label("Арьсан цүнх: өөр бараагаар солих");
  await page.text("«Арьсан цүнх»-г юугаар солих вэ?");
  await label("Өвлийн гутал солих");
  await page.text("Байсан: Арьсан цүнх, 1 ширхэг");
  await has("80,000");
  await label("Өвлийн гутал: өөрчлөлтийг буцаах");
  await page.text("Одоогоор өөрчилсөн зүйл алга.");
  await label("Арьсан цүнх: өөр бараагаар солих");
  await label("Өвлийн гутал солих");
  await page.press("Шинэ дүнг харах");
  await page.text("Юу өөрчлөгдөх вэ");
  assert.deepEqual(posts("/edit/preview")[0].body.lines, [{ itemId: "i2", productId: "r-shoe", selections: { Өнгө: "Хар" }, qty: 1 }]);
  await page.press("Засвар руу");
  await page.text("Байсан: Арьсан цүнх, 1 ширхэг");
  await page.eval(() => history.back());
  await page.text("Түүх");
  assert.equal(posts("/edit").length, 0);
});

test("багасгавал илүү төлсөн мөнгө, буцаах заавар харагдана; тооноос өөр юм явахгүй", async () => {
  const server = editServer({ paid: 85_000 });
  await open(server);
  await step("Хөвөн цамц", "Хасах");
  await page.press("Шинэ дүнг харах");
  await page.text("Илүү төлсөн 20,000");
  await has("−20,000", "Систем мөнгө шилжүүлэхгүй");
  await page.press("Хадгалах");
  await page.text("Захиалга зассан");
  assert.deepEqual(posts("/edit")[0].body.lines, [{ itemId: "i1", qty: 1 }]);
  await has("Хөвөн цамц, Хар, M: 2 → 1 ширхэг", "Илүү төлсөн", "Буцаалт бүртгэх");
});

test("нэмсэн ширхэг нь одоогийн үнээр: хуучин, шинэ үнэ тусдаа харагдана", async () => {
  await open(editServer());
  await step("Хөвөн цамц", "Нэмэх");
  await page.text("66,000");
  await page.press("Шинэ дүнг харах");
  await page.text("Юу өөрчлөгдөх вэ");
  await has("40,000", "26,000", "+26,000");
  await page.press("Хадгалах");
  await page.text("Захиалга зассан");
  assert.match(await body(), /Хөвөн цамц, Хар, M: 2 → 3 ширхэг \(нэмсэн 1 нь 26,000\s?₮-өөр\)/);
});

test("байхгүй хослол: шалтгаан гарч, цааш явахгүй", async () => {
  await open(editServer());
  await choose("Хөвөн цамц", "Хэмжээ", "L");
  await choose("Хөвөн цамц", "Өнгө", "Улаан");
  await page.text("Ийм хослол байхгүй.");
  assert.equal(await enabled("Шинэ дүнг харах"), false);
  await choose("Хөвөн цамц", "Хэмжээ", "M");
  await page.waitFor("товч идэвхжсэн", () => [...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "Шинэ дүнг харах" && !b.disabled));
});

test("серверийн татгалзал засварын дэргэд гарч, оруулсан нь хэвээр", async () => {
  const server = editServer();
  await open(server, PHONE);
  server.state.refuse = { preview: "Хөвөн цамц: үлдэгдэл хүрэлцэхгүй." };
  await step("Хөвөн цамц", "Нэмэх");
  await page.press("Шинэ дүнг харах");
  await page.text("үлдэгдэл хүрэлцэхгүй");
  await has("Байсан: Хар, M, 2 ширхэг");
  server.state.refuse = null;
  await page.press("Шинэ дүнг харах");
  await page.text("Юу өөрчлөгдөх вэ");
});

test("өөр админ түрүүлж зассан: «өөрчлөгдсөн» гэж хэлээд шинэ байдлыг нь үзүүлнэ", async () => {
  const server = editServer();
  await open(server);
  await step("Арьсан цүнх", "Нэмэх");
  await page.press("Шинэ дүнг харах");
  await page.text("Юу өөрчлөгдөх вэ");
  Object.assign(server.state, { version: 7, items: [item("i1", "Хөвөн цамц", 60_000, { productId: "shirt", roundId: "r-shirt", qty: 3, unitPrice: 20_000, selections: { Өнгө: "Цагаан", Хэмжээ: "L" } })] });
  await page.press("Хадгалах");
  await page.text("Захиалга энэ хооронд өөрчлөгдсөн байна.");
  await page.text("Одоогоор өөрчилсөн зүйл алга.");
  const text = await body();
  assert.ok(!text.includes("Арьсан цүнх") && text.includes("60,000"), text);
  await step("Хөвөн цамц", "Хасах");
  await page.press("Шинэ дүнг харах");
  await page.press("Хадгалах");
  await page.text("Захиалга зассан");
  assert.deepEqual(posts("/edit").map((r) => r.body.version), ["v1", "v7"]);
});

test("засаж байх хооронд захиалга цуцлагдсан бол захиалга руу буцааж, яагаад гэдгийг хэлнэ", async () => {
  const server = editServer();
  await open(server);
  await step("Арьсан цүнх", "Нэмэх");
  await page.press("Шинэ дүнг харах");
  await page.text("Юу өөрчлөгдөх вэ");
  server.state.refuse = { save: { message: "Цуцлагдсан захиалгыг засахгүй.", code: "ORDER_EDIT_BLOCKED" } };
  server.state.rules = { blocked: "Цуцлагдсан захиалгыг засахгүй." };
  await page.press("Хадгалах");
  await page.text("Цуцлагдсан захиалгыг засахгүй.");
  await page.text("Түүх");
  assert.equal(await enabled("Захиалга засах"), null);
});

test("хариу нь тасарвал дахин дарахад нэг л удаа хадгална", async () => {
  const server = editServer();
  server.state.drop = 1;
  await open(server);
  await step("Арьсан цүнх", "Нэмэх");
  await page.press("Шинэ дүнг харах");
  await page.press("Хадгалах");
  await page.text("хадгалагдсан байж магадгүй");
  await page.press("Хадгалах");
  await page.text("Захиалга зассан");
  const keys = posts("/edit").map((r) => r.key);
  assert.equal(keys.length, 2);
  assert.equal(keys[0], keys[1]);
  assert.equal(server.state.edits.length, 1);
});

test("ирсэн, олгосон барааг засахгүй, шалтгаан нь харагдана; шинэ бараа нэмэхгүй", async () => {
  const add = "Бараа нь ирсэн захиалгад шинэ бараа нэмэхгүй. Шинэ захиалга үүсгэнэ үү.";
  const server = editServer({ rules: { addBlocked: add, lines: { i1: "Бараа ирсэн тул засахгүй." } } });
  page = await chrome.newPage({ origin: web.origin, api: server.api, ...ADMIN, ...PHONE });
  await page.goto("/workspace/shop?order=o1&edit=o1");
  await page.text(add);
  await page.text("Бараа ирсэн тул засахгүй.");
  assert.equal(await page.eval(() => document.querySelectorAll("select").length), 0);
  assert.equal(await page.eval(() => document.querySelectorAll('[role="group"][aria-label$="тоо"]').length), 1);
  // Засахгүй барааг дэмий уншихгүй. Хүсэлт бичиг гарсны дараа явдаг: бүгд дуустал хүлээнэ.
  await page.sends("GET", "/admin/products/bag");
  await page.settled();
  assert.deepEqual(page.requests.filter((r) => r.path.startsWith("/admin/products/")).map((r) => r.path), ["/admin/products/bag"]);
});

test("устсан бараа: тоог нь багасгаж болно", async () => {
  const server = editServer();
  server.products.splice(0, 1);
  await open(server);
  await step("Хөвөн цамц", "Нэмэх");
  await page.text("Энэ барааны мэдээлэл олдсонгүй.");
  await step("Хөвөн цамц", "Хасах");
  await page.waitFor("тоо 2 болсон", () => document.querySelector('[aria-label="Хөвөн цамц ширхэг"]').value === "2");
  await step("Хөвөн цамц", "Хасах");
  await page.press("Шинэ дүнг харах");
  await page.text("Юу өөрчлөгдөх вэ");
});

test("STAFF, засах боломжгүй захиалгад товч гарахгүй; түүх нь харагдана", async () => {
  const change = [{ from: { name: "Гутал", selections: {}, qty: 1, unitPrice: 1 }, to: [{ name: "Гутал", selections: {}, qty: 2, unitPrice: 1 }] }];
  for (const [options, search] of [[{ role: "STAFF" }, ""], [{ rules: { blocked: "Лизингийн захиалгыг засахгүй." } }, "&edit=o1"], [{ rules: { addBlocked: "x", lines: { i1: "x", i2: "x" } } }, "&edit=o1"]]) {
    const server = editServer(options);
    server.state.edits = [{ id: "e1", at: new Date().toISOString(), by: null, reason: null, changes: change, totalFrom: 5_000, totalTo: 5_000, dueTo: 0 }];
    page = await chrome.newPage({ origin: web.origin, api: server.api, ...ADMIN, ...WIDE });
    await page.goto(`/workspace/shop?order=o1${search}`);
    await page.text("Захиалга зассан");
    await has("Гутал: 1 → 2 ширхэг", "Нийт дүн хэвээр");
    assert.equal(await enabled("Захиалга засах"), null);
    await page.close();
  }
  page = undefined;
});
