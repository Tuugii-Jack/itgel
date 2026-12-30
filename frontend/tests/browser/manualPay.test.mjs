/** Төлбөр гараар бүртгэх, «Одоо төлсөн», «Буруу бүртгэсэн». Сервер хуурамч. Эхлээд `npm run build`. */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { after, afterEach, before, test } from "node:test";
import { launchChrome } from "../helpers/chrome.mjs";
import { copyBuild, startNext } from "../helpers/nextServer.mjs";
import { ADMIN, adminServer } from "./admin.mjs";
import { stockServer } from "./stock.mjs";

let build, web, chrome, page;
before(async () => {
  build = copyBuild();
  [web, chrome] = await Promise.all([startNext({ cwd: build.dir, env: { CATALOG_API_URL: "http://127.0.0.1:9/api" } }), launchChrome()]);
});
after(async () => { web?.stop(); await chrome?.close(); build?.remove(); });
afterEach(async () => { await page?.close(); page = undefined; });

const PHONE = { width: 390, height: 844 }, WIDE = { width: 1280, height: 900 }, SCREENS = [PHONE, WIDE];
const shot = async (name) => { if (process.env.SHOTS) writeFileSync(`${process.env.SHOTS}/${name}.png`, await page.screenshot()); };
const flat = async () => assert.equal(await page.eval(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0, "хажуу тийш гүйхгүй");
const body = () => page.eval(() => document.body.innerText.replace(/\u00a0/g, " "));
const has = async (...words) => { const text = await body(); for (const word of words) assert.ok(text.includes(word), `«${word}» алга:\n${text}`); };
const hasNot = async (...words) => { const text = await body(); for (const word of words) assert.ok(!text.includes(word), `«${word}» байх ёсгүй`); };
const open = async (server, path = "/workspace/shop?order=o1", size = WIDE) => {
  page = await chrome.newPage({ origin: web.origin, api: server.api, ...ADMIN, ...size });
  await page.goto(path);
};
const fill = (label, value) => page.eval(([name, text]) => {
  const field = [...document.querySelectorAll("label")].find((e) => e.innerText.startsWith(name)).querySelector("input, textarea");
  Object.getOwnPropertyDescriptor(field.constructor.prototype, "value").set.call(field, text);
  field.dispatchEvent(new Event("input", { bubbles: true }));
}, [label, value]);
const valueOf = (label) => page.eval((name) => [...document.querySelectorAll("label")].find((e) => e.innerText.startsWith(name))?.querySelector("input")?.value, label);
const locked = (name) => page.eval((n) => [...document.querySelectorAll("main button")].find((e) => e.innerText.trim() === n)?.disabled, name);
const show = (text) => page.eval((t) => [...document.querySelectorAll("main h2, main h3, main h4, main p, main button")].find((e) => e.innerText.includes(t))?.scrollIntoView({ block: "center" }), text);
const alerted = (text) => page.waitFor(`«${text}» алдаа`, (t) => [...document.querySelectorAll('[role="alert"]')].some((e) => e.innerText.includes(t)), text);
const posts = (path) => page.requests.filter((r) => r.method === "POST" && r.path === path);
const PAY = "/admin/orders/o1/payments";
const card = (title) => page.waitFor(`карт «${title}»`, (t) => { const e = [...document.querySelectorAll("main button[aria-pressed]")].find((b) => b.innerText.trim().startsWith(t)); e?.click(); return Boolean(e); }, title);

for (const size of SCREENS) {
  const name = (what) => `pay-${what}-${size.width}`;

  test(`${size.width}: бэлнээр авсан: арга сонгоно, бүтэн үлдэгдэл, нэр, дүн, аргыг нь асууна, 5 даралт нэг төлбөр, түүхэнд хэн нь`, async () => {
    const server = adminServer();
    await open(server, undefined, size);
    await page.text("Төлбөр бүртгэх");
    assert.equal(await valueOf("Орсон дүн"), "285,000");
    assert.equal(await locked("Үргэлжлүүлэх"), true, "арга сонгоогүй");
    await page.press("Бэлэн");
    await hasNot("Банкны гүйлгээний дугаар", "Баримтын дугаар");
    await show("Төлбөр бүртгэх"); await flat(); await shot(name("form"));
    // Хурдан давхар даралт «Тийм»-д буухгүй.
    await page.press("Үргэлжлүүлэх", 2);
    await page.text("285,000₮ бэлнээр авсан уу?");
    await has("Хэрэглэгч", "Э. Анужин", "Захиалга", "Хувцасны өлгүүр тавиур ба 1 бараа, 12-р сарын", "Арга", "Бэлэн");
    assert.deepEqual(posts(PAY), []);
    await show("бэлнээр авсан уу"); await flat(); await shot(name("confirm"));
    server.delay = 250;
    await page.press("Тийм, бүртгэх", 5);
    await page.waitFor("бүрэн төлсөн", () => !document.body.innerText.includes("Төлбөр бүртгэх"));
    assert.deepEqual(posts(PAY).map((r) => r.body), [{ method: "CASH", amount: 285000, due: 285000, payeeKind: "SHOP" }]);
    await has("Орлого +285,000₮", "Бүртгэсэн: Т. Админ");
  });

  test(`${size.width}: «Буруу бүртгэсэн»: анхааруулна, шалтгаан заавал, нэг удаа, түүхэнд хоёулаа үлдэж буцаалт гэж харагдахгүй`, async () => {
    const server = adminServer();
    server.effect = { handedQty: 1, courierQty: 1, settled: true };
    await open(server, undefined, size);
    await page.press("Бэлэн"); await page.press("Үргэлжлүүлэх"); await page.press("Тийм, бүртгэх");
    await page.press("Буруу бүртгэсэн");
    await page.text("Буруу бүртгэснийг залруулах");
    await has("285,000₮ → 0₮", "0₮ → 285,000₮", "285,000₮ үлдэгдэл үүснэ", "олгогдсон (1 ширхэг)", "жолоочид өгөгдсөн (1 ширхэг)", "Лизингийн тооцоонд орсон");
    assert.equal(await locked("Үргэлжлүүлэх"), true, "шалтгаангүй");
    await fill("Шалтгаан", "Өөр захиалгынх байсан");
    await show("Буруу бүртгэснийг"); await flat(); await shot(name("correct"));
    await page.press("Үргэлжлүүлэх", 2);
    await page.text("285,000₮ бэлнээр авсан гэдгийг залруулах уу?");
    const path = `${PAY}/m0/correction`;
    assert.deepEqual(posts(path), []);
    server.delay = 250;
    await page.press("Тийм, залруулах", 5);
    await page.text("Залруулга -285,000₮");
    assert.deepEqual(posts(path).map((r) => r.body), [{ reason: "Өөр захиалгынх байсан", seen: { dueAfter: 285000, handedQty: 1, courierQty: 1, settled: true } }]);
    await page.text("Төлбөр бүртгэх");
    await has("Буруу бүртгэсэн, залруулсан", "Залруулсан: Т. Админ", "Өөр захиалгынх байсан");
    await hasNot("Буцаалт -285,000₮");
    assert.equal(await page.eval(() => [...document.querySelectorAll("button")].filter((e) => e.innerText.trim() === "Буруу бүртгэсэн").length), 0, "хоёр удаа залруулахгүй");
    await show("Түүх"); await flat(); await shot(name("history"));
  });

  test(`${size.width}: захиалга оруулахад «Одоо төлсөн»: арга, дүн, асуулт; 5 даралт нэг хүсэлт`, async () => {
    const server = adminServer();
    await open(server, "/workspace/shop/orders/new?customer=c1", size);
    await page.text("Үүдний өлгүүртэй");
    await page.eval(() => document.querySelector('[aria-label="Итали хос ширээ нэмэх"]').click());
    await card("Одоо төлсөн");
    await page.text("Яаж төлснийг сонгоно уу.");
    assert.equal(await locked("Захиалга үүсгэх"), true);
    await page.press("Карт");
    assert.equal(await valueOf("Орсон дүн"), "265,000");
    await fill("Орсон дүн", "300000");
    await page.text("Орсон дүнгээ шалгана уу.");
    assert.equal(await locked("Захиалга үүсгэх"), true, "үнээс их болохгүй");
    await fill("Орсон дүн", "200,000");
    await show("Одоо төлсөн"); await flat(); await shot(name("create"));
    await page.press("Захиалга үүсгэх", 2);
    await page.text("200,000₮ картаар авсан уу?");
    assert.deepEqual(posts("/admin/orders"), []);
    await has("Б. Болор", "65,000₮");
    await show("картаар авсан уу"); await flat(); await shot(name("create-confirm"));
    server.delay = 250;
    await page.press("Тийм, захиалга үүсгэх", 5);
    await page.waitFor("захиалга нээгдсэн", () => location.search === "?order=o900");
    const made = posts("/admin/orders");
    assert.equal(made.length, 1);
    assert.deepEqual([made[0].body.status, made[0].body.payment], ["NEW", { method: "CARD", amount: 200000, due: 265000 }]);
  });
}

test("дансаар: дугааргүй бол үргэлжлэхгүй; картын баримт заавал биш; арга солиход дугаар арилна", async () => {
  await open(adminServer());
  await page.press("Дансаар");
  assert.equal(await locked("Үргэлжлүүлэх"), true);
  await fill("Банкны гүйлгээний дугаар", "ХААН 5");
  await page.waitFor("бэлэн", () => ![...document.querySelectorAll("main button")].find((e) => e.innerText.trim() === "Үргэлжлүүлэх").disabled);
  await page.press("Карт");
  await page.text("Баримтын дугаар (заавал биш)");
  assert.equal(await valueOf("Баримтын дугаар"), "");
  assert.equal(await locked("Үргэлжлүүлэх"), false);
  await fill("Орсон дүн", "285,001");
  await page.text("285,000₮-өөс ихгүй");
  assert.equal(await locked("Үргэлжлүүлэх"), true);
});

test("үлдэгдэл өөрчлөгдсөн, QPay-ээр төлөгдсөн: юу ч бүртгэхгүй, шинэ дүнг дэргэд нь харуулна", async () => {
  const server = adminServer(), order = server.orders.find((row) => row.id === "o1");
  await open(server);
  await page.press("Бэлэн"); await page.press("Үргэлжлүүлэх");
  await page.text("бэлнээр авсан уу?");
  order.dueAmount = 185000;
  await page.press("Тийм, бүртгэх");
  await alerted("Төлөх үлдэгдэл өөрчлөгдсөн байна.");
  await page.waitFor("шинэ дүн", () => [...document.querySelectorAll("label")].find((e) => e.innerText.startsWith("Орсон дүн"))?.querySelector("input").value === "185,000");
  assert.equal(server.ledgers.o1.length, 0);
  // Энэ хооронд хэрэглэгч QPay-ээр бүрэн төлсөн.
  await page.press("Бэлэн"); await page.press("Үргэлжлүүлэх");
  order.dueAmount = 0;
  server.fail = { status: 409, body: { error: { code: "CONFLICT", message: "Захиалга QPay-ээр яг сая төлөгдсөн байна. Дахин мөнгө бүү ав.", details: { code: "QPAY_PAID" } } } };
  await page.press("Тийм, бүртгэх");
  await alerted("Дахин мөнгө бүү ав.");
  await page.waitFor("маягт хаагдсан", () => !document.body.innerText.includes("Төлбөр бүртгэх"));
  await has("Дахин мөнгө бүү ав.");
});

test("бичигдсэн ч хариу нь тасарвал: шинэ үлдэгдлийг нь харуулна, дахин дарахад хоёр дахь төлбөр бичихгүй", async () => {
  const server = adminServer();
  await open(server);
  await page.press("Бэлэн"); await fill("Орсон дүн", "100000"); await page.press("Үргэлжлүүлэх");
  await page.text("100,000₮ бэлнээр авсан уу?");
  server.lose = 1;
  await page.press("Тийм, бүртгэх", 3);
  await alerted("Захиалгыг дахин уншлаа");
  await page.waitFor("шинэ үлдэгдэл", () => document.body.innerText.includes("Үлдэгдэл 185,000₮"));
  await has("Орлого +100,000₮");
  assert.equal(server.ledgers.o1.length, 1);
  assert.equal(await locked("Үргэлжлүүлэх"), true, "маягт шинээр эхэлнэ");
});

test("хариу тасарч, дахин уншиж ч чадаагүй бол дахин дарахад ижил түлхүүр: нэг төлбөр", async () => {
  const server = adminServer(), api = server.api;
  let dead = false;
  server.api = (request) => (dead && request.method === "GET" ? { drop: true } : api(request));
  await open(server);
  await page.press("Бэлэн"); await fill("Орсон дүн", "100000"); await page.press("Үргэлжлүүлэх");
  server.lose = 1; dead = true;
  await page.press("Тийм, бүртгэх");
  await alerted("");
  await page.waitFor("дахин дарж болно", () => [...document.querySelectorAll("main button")].some((e) => e.innerText.trim() === "Тийм, бүртгэх" && !e.disabled));
  dead = false;
  await page.press("Тийм, бүртгэх");
  await page.text("Орлого +100,000₮");
  const keys = posts(PAY).map((r) => r.key ?? r.headers?.["idempotency-key"]);
  assert.equal(keys.length, 2);
  assert.ok(keys[0] && keys[0] === keys[1]);
  assert.equal(server.ledgers.o1.length, 1);
});

test("залруулах гэтэл захиалга өөрчлөгдсөн бол хадгалахгүй, шинэ байдлыг нь харуулна", async () => {
  const server = adminServer();
  await open(server);
  await page.press("Карт"); await page.press("Үргэлжлүүлэх"); await page.press("Тийм, бүртгэх");
  await page.press("Буруу бүртгэсэн");
  await page.text("Буруу бүртгэснийг залруулах");
  await fill("Шалтгаан", "Давхар");
  await hasNot("олгогдсон (1 ширхэг)");
  server.effect = { handedQty: 1 };
  await page.press("Үргэлжлүүлэх"); await page.press("Тийм, залруулах");
  await alerted("Залруулаагүй. Дахин шалгана уу.");
  await page.text("олгогдсон (1 ширхэг)");
  assert.equal(server.ledgers.o1.length, 1);
  assert.equal(await valueOf("Шалтгаан"), "Давхар");
  await page.press("Үргэлжлүүлэх"); await page.press("Тийм, залруулах");
  await page.text("Залруулга -285,000₮");
});

test("лизингийн хэсэг зөвхөн дансаар; дэлгүүрийн хэсэгт гурван арга", async () => {
  const server = adminServer();
  server.recipients = () => [{ payeeKind: "LEASING", label: "Лизинг", dueAmount: 200000 }, { payeeKind: "SHOP", label: "Итгэл — карго, агуулах", dueAmount: 85000 }];
  await open(server);
  await page.text("Лизингийн төлбөрийг зөвхөн дансаар бүртгэнэ.");
  await has("Банкны гүйлгээний дугаар");
  const ways = () => page.eval(() => document.querySelectorAll('nav[aria-label="Төлбөрийн арга"] button').length);
  assert.equal(await ways(), 0);
  await page.eval(() => { const select = [...document.querySelectorAll("main select")].find((e) => [...e.options].some((o) => o.value === "SHOP")); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(select, "SHOP"); select.dispatchEvent(new Event("change", { bubbles: true })); });
  await page.waitFor("гурван арга", () => document.querySelectorAll('nav[aria-label="Төлбөрийн арга"] button').length === 3);
  assert.equal(await valueOf("Орсон дүн"), "85,000");
  await page.press("Бэлэн"); await page.press("Үргэлжлүүлэх"); await page.press("Тийм, бүртгэх");
  await page.text("Орлого +85,000₮");
  assert.deepEqual(posts(PAY)[0].body, { method: "CASH", amount: 85000, due: 85000, payeeKind: "SHOP" });
});

for (const role of ["OWNER", "STAFF"]) test(`${role}: бүртгэх, залруулах, «Одоо төлсөн» харагдахгүй; түүх харагдана`, async () => {
  const server = adminServer({ role });
  server.ledgers.o1 = [{ id: "m0", kind: "PAYMENT", amount: 5000, signedAmount: 5000, method: "CASH", payeeKind: "SHOP", reference: null, note: null, actor: "admin:x", by: "Д. Наран", createdAt: new Date().toISOString() }];
  await open(server);
  await page.text("Бүртгэсэн: Д. Наран");
  await hasNot("Төлбөр бүртгэх", "Буруу бүртгэсэн");
  await page.close();
  await open(server, "/workspace/shop/orders/new?customer=c1");
  if (role === "OWNER") await page.text("Төлбөр хүлээнэ");
  await page.settled();
  await hasNot("Одоо төлсөн");
});

for (const size of SCREENS) test(`${size.width}: касс: арга, хүнээр нь; буруу бүртгэсэн нь жагсаалтад тэмдэгтэй, дүнд болон буцаалтад ороогүй`, async () => {
  const server = stockServer(), api = server.api, at = new Date().toISOString();
  const none = (method) => ({ method, count: 0, amount: 0, refundCount: 0, refundAmount: 0 });
  const methods = [none("CARD"), { ...none("CASH"), count: 1, amount: 45000 }, none("BANK_TRANSFER"), none("QPAY")];
  const line = (id, amount, corrected) => ({ id, at, kind: "PAYMENT", method: "CASH", amount, corrected, by: "Т. Админ", orderId: "o1", title: `Тавиур ${id}`, name: "Б. Болор" });
  server.api = (request) => (request.path === "/admin/handover/cashbox" ? { body: { data: { date: at.slice(0, 10), own: false, methods, people: [{ name: "Т. Админ", methods }], rows: [line("OK1", 45000, false), line("BAD1", 30000, true)] } } } : api(request));
  await open(server, "/workspace/shop/handover?tab=cash", size);
  await page.text("Хэн бүртгэсэн");
  await has("Тавиур OK1", "Тавиур BAD1", ", буруу бүртгэсэн", "45,000₮");
  await hasNot("буцаалт", "75,000₮");
  const crossed = await page.eval(() => [...document.querySelectorAll("main .line-through")].map((e) => e.innerText));
  assert.deepEqual(crossed, ["30,000₮"]);
  await flat(); await shot(`pay-cashbox-${size.width}`);
});
