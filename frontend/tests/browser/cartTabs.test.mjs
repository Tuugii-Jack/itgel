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

for (const [what, broken] of [
  ["огт хаалттай", ["getItem", "setItem", "removeItem"]],
  ["бичих зай дууссан", ["setItem"]],
]) {
  test(`localStorage ${what}: сагс энэ хуудсанд ажилласаар`, async () => {
    a = await chrome.newPage({ origin: web.origin, api: shopApi() });
    await a.beforeLoad(`for (const name of ${JSON.stringify(broken)}) {
      const real = Storage.prototype[name];
      Storage.prototype[name] = function (key, ...rest) { if (this === window.localStorage && String(key).startsWith("itgel.cart")) throw new DOMException("хаалттай", "QuotaExceededError"); return real.call(this, key, ...rest); };
    }`);
    await a.goto(`/p/${CUP}`);
    await a.press("Сагсанд хийх");
    await a.press("Сагс");
    await a.waitFor("сагс", () => location.pathname === "/cart");
    await shows(a, "аяга 1");
    await tap(a, cup.name, "Нэмэх");
    await shows(a, "аяга 2");
    await tap(a, cup.name, "Хасах");
    await shows(a, "аяга 1");
    await tap(a, cup.name, "устгах");
    await a.text("Сагс хоосон байна");
    assert.deepEqual(a.errors, []);
  });
}
