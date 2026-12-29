/** Бараа солих: захиалгын «Солих», ачаа хүлээн авахад «Өөр өнгө ирсэн», түүх. Сервер хуурамч. Эхлээд `npm run build`. */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { after, afterEach, before, test } from "node:test";
import { launchChrome } from "../helpers/chrome.mjs";
import { copyBuild, startNext } from "../helpers/nextServer.mjs";
import { ADMIN } from "./admin.mjs";
import { swapServer, WAITERS, wrongServer } from "./swap.mjs";

let build, web, chrome, page;
before(async () => {
  build = copyBuild();
  [web, chrome] = await Promise.all([startNext({ cwd: build.dir, env: { CATALOG_API_URL: "http://127.0.0.1:9/api" } }), launchChrome()]);
});
after(async () => { web?.stop(); await chrome?.close(); build?.remove(); });
afterEach(async () => { await page?.close(); page = undefined; });

const PHONE = { width: 390, height: 844 }, WIDE = { width: 1280, height: 900 }, SCREENS = [PHONE, WIDE];
const shot = async (name) => { if (process.env.SHOTS) writeFileSync(`${process.env.SHOTS}/${name}.png`, await page.screenshot()); };
const flat = async () => assert.equal(await page.eval(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
const body = () => page.eval(() => document.body.innerText.replace(/\u00a0/g, " "));
const has = async (...words) => { const text = await body(); for (const word of words) assert.ok(text.includes(word), `«${word}» алга:\n${text}`); };
const label = (name) => page.waitFor(`«${name}»`, (n) => { const e = [...document.querySelectorAll("button, input")].find((b) => b.getClientRects().length && !b.disabled && b.getAttribute("aria-label") === n); e?.click(); return Boolean(e); }, name);
/** Сонголтын картыг гарчгаар нь. */
const card = (title) => page.waitFor(`карт «${title}»`, (t) => { const e = [...document.querySelectorAll("main button[aria-pressed]")].find((b) => !b.disabled && b.innerText.trim().startsWith(t)); e?.click(); return Boolean(e); }, title);
const locked = (title) => page.eval((t) => [...document.querySelectorAll("main button[aria-pressed]")].find((b) => b.innerText.trim().startsWith(t))?.disabled, title);
const choose = (value) => page.waitFor(`сонголт ${value}`, (next) => {
  const select = [...document.querySelectorAll("main select")].find((e) => [...e.options].some((o) => o.value === next));
  if (!select) return false;
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(select, next);
  select.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
}, value);
const ready = (name) => page.waitFor(`идэвхтэй «${name}»`, (n) => [...document.querySelectorAll("button")].some((b) => b.innerText.trim() === n && !b.disabled), name);
const posts = (end) => page.requests.filter((r) => r.method === "POST" && r.path.endsWith(end));
const open = async (server, size = WIDE) => {
  page = await chrome.newPage({ origin: web.origin, api: server.api, ...ADMIN, ...size });
  await page.goto("/workspace/shop?order=o1");
  await page.text("Түүх");
};
const LOOK = "Юу болохыг харах";

for (const size of SCREENS) {
  test(`${size.width}: хэрэглэгч хүссэн: тоо, хаанаас, хуучныг яах, үнийг заавал сонгоно; хүлээж байгаа хүмүүсийг хараад 5 даралт нэг удаа; түүхэнд үлдэнэ`, async () => {
    const server = swapServer({ dear: true, waiting: WAITERS });
    await open(server, size);
    await flat();
    await shot(`swap-items-${size.width}`);
    await label("Модон сандал солих");
    await page.text("Яагаад солих вэ?");
    await page.text("2 ирсэн");
    await has("Шалтгаанаа сонгоно уу.");
    await card("Хэрэглэгч хүссэн");
    await page.waitFor("тоо", () => { const e = document.querySelector('[role="group"][aria-label="Модон сандал тоо"] [aria-label="Нэмэх"]'); if (!e) return false; e.click(); return true; });
    await page.text("Үлдсэн 1 нь хуучнаараа.");
    await choose("Цагаан");
    await page.text("Шинэ бараа хаана байгааг сонгоно уу.");
    await card("Агуулахад байгаа");
    await page.text("Шинэ барааг хаанаас авахыг сонгоно уу.");
    await card("Бэлэн барааны үлдэгдлээс, 4 ширхэг байна");
    await page.text("Хуучин ирсэн 1 ширхгийг яах вэ?");
    await card("Бэлэн бараа болгож зарах");
    await page.text("Аль үнээр солихоо сонгоно уу.");
    await has("Анхны үнээр, 40,000₮", "Шинэ сонголтын үнээр, 52,000₮");
    assert.equal(await page.eval((n) => [...document.querySelectorAll("button")].find((b) => b.innerText.trim() === n).disabled, LOOK), true, "анхдагч үнэ байхгүй");
    await card("Шинэ сонголтын үнээр");
    await ready(LOOK);
    await flat();
    await shot(`swap-form-${size.width}`);
    await page.press(LOOK);
    await page.text("2 хүн энэ өнгийг хүлээж байна");
    await has("О. Сувд, 12-р сарын 10-нд захиалсан, 1 ширхэг", "Б. Болор, 12-р сарын 12", "Хуучин 1 ширхэг: бэлэн бараа болгож зарна", "Үнэ: шинэ сонголтын үнээр", "+12,000₮", "Төлөх үлдэгдэл 12,000₮", "Хэрэглэгчид мессеж явахгүй.");
    assert.equal(posts("/swap").length, 0);
    await flat();
    await shot(`swap-review-${size.width}`);
    server.delay = 200;
    await page.press("Мэдсэн, энэ хүнд өгч солих", 5);
    await page.text("Барааг солилоо.");
    server.delay = 0;
    assert.deepEqual(posts("/swap").map((r) => r.body), [{ version: "v1", swap: { itemId: "i1", roundId: "r-shelf", selections: { Өнгө: "Цагаан" }, qty: 2, reason: "REQUEST", arrival: "HERE", price: "NEW", old: "READY" }, expected: { total: 117_000, dueAmount: 12_000, waiting: 2 } }]);
    assert.match(posts("/swap")[0].key, /^[\w-]{20,}$/);
    await page.text("Бараа сольсон");
    await has("Модон сандал, Хар, 2 ширхэг → Модон сандал, Цагаан, 2 ширхэг", "Шалтгаан: хэрэглэгч хүссэн", "Сольсон: Т. Админ", "Нийт 105,000₮ → 117,000₮");
    await flat();
    await page.eval(() => [...document.querySelectorAll("h2")].find((e) => e.innerText === "Түүх").scrollIntoView());
    await shot(`swap-history-${size.width}`);
    assert.deepEqual(page.errors, []);
  });

  test(`${size.width}: ачаа хүлээн авахад «Өөр өнгө ирсэн»: хэн, хэдэн ширхэг; болоогүй нь шалтгаантайгаа үлдэж, бусад нь солигдоно`, async () => {
    const server = wrongServer({ waiting: WAITERS.slice(0, 1) });
    page = await chrome.newPage({ origin: web.origin, api: server.api, ...ADMIN, ...size });
    await page.goto("/workspace/shop/batches?batch=b2&tab=receive");
    await label("Хувцасны өлгүүр тавиур 160 см, хар: өөр өнгө ирсэн");
    await page.text("О. Сувд");
    await page.waitFor("дээрээсээ", () => { const box = [...document.querySelectorAll("h1")].find((e) => e.textContent === "Өөр өнгө ирсэн")?.getBoundingClientRect(); return Boolean(box && box.top >= 0 && box.bottom <= innerHeight / 3); });
    await has("О. Сувд", "2 ширхэг дутуу", "Жолоочид өгсөн барааг солихгүй.", "Аль өнгө ирснийг сонгоно уу.");
    await choose("120 см, цагаан");
    for (let i = 0; i < 2; i += 1) await page.waitFor("ирсэн тоо", () => { const e = document.querySelector('[role="group"][aria-label="Ирсэн тоо"] [aria-label="Нэмэх"]'); e?.click(); return Boolean(e); });
    await label("О. Сувд, 12-р сарын 10");
    await page.text("2 ширхэг хэнд ч оноогдоогүй");
    await label("Д. Номин, 12-р сарын 10");
    await page.text("2 / 3 ширхэг");
    await flat();
    await shot(`wrong-pick-${size.width}`);
    await page.press(LOOK);
    await page.text("1 хүн энэ өнгийг хүлээж байна");
    await has("О. Сувд", "Нийт дүн хэвээр, 285,000₮");
    await flat();
    await shot(`wrong-review-${size.width}`);
    server.refuseSwap.itC = "Захиалга энэ хооронд өөрчлөгдсөн байна.";
    server.delay = 200;
    await page.press("Мэдсэн, 2 захиалгыг солих", 5);
    await page.text("1 захиалга солигдсонгүй");
    server.delay = 0;
    await has("Д. Номин: Захиалга энэ хооронд өөрчлөгдсөн байна.", "1 захиалгын барааг солилоо.");
    const [sent, ...again] = posts("/wrong-colour");
    assert.deepEqual([again.length, sent.body.to, sent.body.picks.map((pick) => [pick.itemId, pick.qty, pick.expected])], [0, { Сонголт: "120 см, цагаан" }, [["itA", 1, { total: 285_000, dueAmount: 0, waiting: 1 }], ["itC", 1, { total: 285_000, dueAmount: 0, waiting: 1 }]]]);
    await page.waitFor("жагсаалт", () => !document.querySelector('input[aria-label^="О. Сувд, "]') && Boolean(document.querySelector('input[aria-label^="Д. Номин, "]')));
    await flat();
    await shot(`wrong-failed-${size.width}`);
    assert.deepEqual(page.errors, []);
  });
}

test("өөр өнгө ирсэн: хуучныг асуухгүй, шууд ирсэн; ижил үнэд үнэ асуухгүй; хариу тасарвал дахин дарахад ижил түлхүүр, нэг л удаа", async () => {
  const server = swapServer();
  await open(server);
  await label("Модон сандал солих");
  await card("Өөр өнгө ирсэн");
  await choose("Цагаан");
  await card("Урьдчилсан захиалгын ачаанаас");
  await ready(LOOK);
  const text = await body();
  for (const word of ["Аль үнээр?", "ширхгийг яах вэ?", "Шинэ бараа хаана байна?"]) assert.ok(!text.includes(word), word);
  await page.press(LOOK);
  await page.text("Нэмж төлөх, буцаах мөнгө байхгүй");
  await has("Хуучин бараа: ирээгүй гэж тооцсон");
  server.state.drop = 1;
  await page.press("Солих");
  await page.text("давхар солигдохгүй");
  await page.press("Солих");
  await page.text("Барааг солилоо.");
  assert.deepEqual([posts("/swap").length, posts("/swap")[0].key === posts("/swap")[1].key, server.state.edits.length], [2, true, 1]);
  assert.deepEqual(posts("/swap")[0].body.swap, { itemId: "i1", roundId: "r-pre", selections: { Өнгө: "Цагаан" }, qty: 1, reason: "WRONG", arrival: "HERE" });
});

test("дараа ирнэ: бэлэн үлдэгдэл санал болгохгүй; бэлэн гаргалтгүй бол зарах нь идэвхгүй, шалтгаантай", async () => {
  await open(swapServer({ readyBlocked: "Энэ барааны бэлэн гаргалт байхгүй." }));
  await label("Модон сандал солих");
  await card("Хэрэглэгч хүссэн");
  await choose("Цагаан");
  await card("Дараа ирнэ");
  await page.waitFor("тоо", () => { const e = document.querySelector('[role="group"][aria-label="Модон сандал тоо"] [aria-label="Нэмэх"]'); e?.click(); return Boolean(e); });
  await page.text("ширхгийг яах вэ?");
  assert.ok(!(await body()).includes("Хаанаас авах вэ?"));
  assert.equal(await locked("Бэлэн бараа болгож зарах"), true);
  await has("Энэ барааны бэлэн гаргалт байхгүй.");
  await card("Зөвхөн тэмдэглэх");
  await page.press(LOOK);
  await page.text("Шинэ бараа: дараагийн ачаагаар ирнэ");
  assert.deepEqual(posts("/swap/preview")[0].body.swap, { itemId: "i1", roundId: "r-pre", selections: { Өнгө: "Цагаан" }, qty: 2, reason: "REQUEST", arrival: "LATER", old: "NOTE" });
});

test("өөр бараагаар; захиалга энэ хооронд өөрчлөгдсөн бол шалтгааныг хэлж, шинэ байдлаас нь эхэлнэ", async () => {
  const server = swapServer();
  await open(server);
  await label("Модон сандал солих");
  await card("Өөр өнгө ирсэн");
  await page.press("Өөр бараагаар солих");
  await label("Өвлийн гутал сонгох");
  await page.text("Энэ бараандаа буцах");
  await page.text("Анхны үнээр, 20,000₮");
  await has("Шинэ сонголтын үнээр, 80,000₮");
  await card("Анхны үнээр");
  server.state.version = 5;
  await page.press(LOOK);
  await page.text("өөрчлөгдсөн байна");
  await has("Шалтгаанаа сонгоно уу.");
  assert.equal(posts("/swap").length, 0);
});

test("болохгүй мөрд шалтгаан; OWNER, STAFF товчгүй, түүхийг харна; ачаа хүлээн авахад ч зөвхөн ADMIN", async () => {
  const server = swapServer({ swaps: { i2: "Олгосон барааг солихгүй." } });
  server.state.edits = [{ id: "s1", at: new Date().toISOString(), by: "Т. Админ", reason: null, changes: [{ from: { name: "Модон сандал", selections: { Өнгө: "Улаан" }, qty: 1, unitPrice: 20_000 }, to: [{ name: "Модон сандал", selections: { Өнгө: "Хар" }, qty: 1, unitPrice: 20_000 }] }], totalFrom: 105_000, totalTo: 105_000, dueTo: 0, swap: { reason: "WRONG", arrival: "HERE", price: null, old: null, oldArrived: 0 } }];
  await open(server);
  await has("Солихгүй: Олгосон барааг солихгүй.");
  assert.equal(await page.eval(() => document.querySelectorAll('button[aria-label$=" солих"]').length), 1);
  await page.close();
  for (const role of ["OWNER", "STAFF"]) {
    const other = swapServer({ role });
    other.state.edits = server.state.edits;
    await open(other);
    await page.text("Бараа сольсон");
    await has("Модон сандал, Улаан, 1 ширхэг → Модон сандал, Хар, 1 ширхэг");
    assert.equal(await page.eval(() => document.querySelectorAll('button[aria-label$=" солих"]').length), 0, role);
    assert.ok(!(await body()).includes("Солихгүй"));
    await page.close();
  }
  page = await chrome.newPage({ origin: web.origin, api: wrongServer({ role: "OWNER" }).api, ...ADMIN, ...WIDE });
  await page.goto("/workspace/shop/batches?batch=b2&tab=receive");
  await page.text("Энэ удаа ирсэн тоо");
  await page.settled();
  assert.ok(!(await body()).includes("Өөр өнгө ирсэн"));
});

test("ачаа: үнэ зөрвөл хоёр дүнгээс заавал сонгоно; хариу тасарвал дахин дарахад давхардахгүй; багцын түүх", async () => {
  const server = wrongServer({ dear: true });
  page = await chrome.newPage({ origin: web.origin, api: server.api, ...ADMIN, ...WIDE });
  await page.goto("/workspace/shop/batches?batch=b2&tab=receive");
  await label("Хувцасны өлгүүр тавиур 160 см, хар: өөр өнгө ирсэн");
  await page.text("О. Сувд");
  await choose("120 см, цагаан");
  await label("О. Сувд, 12-р сарын 10");
  await page.text("Аль үнээр солихоо сонгоно уу.");
  await has("1 ширхэг, 285,000₮", "1 ширхэг, 300,000₮");
  await card("Шинэ сонголтын үнээр");
  await page.press(LOOK);
  await page.text("төлөх үлдэгдэл 15,000₮");
  server.lose = 1;
  await page.press("1 захиалгыг солих");
  await page.text("давхар солигдохгүй");
  await page.press("1 захиалгыг солих");
  await page.text("1 захиалгын барааг солилоо.");
  assert.deepEqual([posts("/wrong-colour").length, posts("/wrong-colour")[0].key === posts("/wrong-colour")[1].key, server.queue[0].qty, posts("/wrong-colour")[0].body.picks[0].price], [2, true, 0, "NEW"]);
  const old = server.hook;
  server.hook = (request) => (request.path.endsWith("/audit") ? { body: { data: [{ id: "l9", title: "О. Сувд, Модон ор, 12-р сарын 10", actor: "admin:Т. Админ", action: "ORDER_SWAP", entity: "Batch", entityId: "b2", before: null, after: { orderCode: "PH-A00", note: "Ачаа", changes: [{ from: { name: "Тавиур", selections: { Өнгө: "хар" }, qty: 1, unitPrice: 1 }, to: [{ name: "Тавиур", selections: { Өнгө: "цагаан" }, qty: 1, unitPrice: 1 }] }], swap: { reason: "WRONG", arrival: "HERE", price: "NEW", old: null, oldArrived: 0 } }, createdAt: new Date().toISOString() }] } } : old(request));
  await page.goto("/workspace/shop/batches?batch=b2&tab=history");
  await page.text("Бараа сольсон");
  await has("О. Сувд, Модон ор, 12-р сарын 10", "Тавиур, хар, 1 ширхэг → Тавиур, цагаан, 1 ширхэг", "Шалтгаан: өөр өнгө ирсэн", "Тэмдэглэл: Ачаа");
});
