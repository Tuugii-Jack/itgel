/** Олголт, хүргэлт, буцаалт, бараагаар: ADMIN, STAFF хоёр эрхээр. Сервер хуурамч. Эхлээд `npm run build`. */
import assert from "node:assert/strict";
import { after, afterEach, before, test } from "node:test";
import { launchChrome, sleep } from "../helpers/chrome.mjs";
import { copyBuild, startNext } from "../helpers/nextServer.mjs";
import { ADMIN, LONG, row } from "./admin.mjs";
import { stockServer, ubDay } from "./stock.mjs";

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

const PHONE = { width: 390, height: 844 };
const SHOP = "/workspace/shop";
const open = async (server, path, size = { width: 1280, height: 900 }) => {
  screen = size.width;
  page = await chrome.newPage({ origin: web.origin, api: server.api, ...ADMIN, ...size });
  await page.goto(SHOP + path);
};
const body = () => page.eval(() => document.body.innerText);
const sent = (method, path) => page.requests.filter((r) => r.method === method && r.path === path);
const writes = () => page.requests.filter((r) => r.method !== "GET");
const asked = () => page.requests.map((r) => r.path).filter((path) => path !== "/admin/auth/me").sort();
const gone = (text) => page.waitFor(`«${text}» алга болох`, (t) => !document.body.innerText.includes(t), text);
const nearby = (text) => page.waitFor(`«${text}» алдаа`, (t) => [...document.querySelectorAll('[role="alert"]')].some((e) => e.innerText.includes(t)), text);
const click = (selector) => page.waitFor(selector, (s) => { const e = document.querySelector(s); if (!e || e.disabled) return false; e.click(); return true; }, selector);
/** Товчны төлөв: "off" дарж болохгүй, "on" болно, null байхгүй. */
const button = (name) => page.eval((n) => { const e = [...document.querySelectorAll("button")].find((b) => b.getClientRects().length && (b.innerText.trim().startsWith(n) || b.getAttribute("aria-label")?.startsWith(n))); return e ? (e.disabled ? "off" : "on") : null; }, name);
/** Таб: «Бараа 3» гэж тоотой нь эсвэл эхний үгээр нь. */
const tab = (nav, name) => page.waitFor(`таб «${name}»`, ([label, start]) => { const found = [...document.querySelectorAll(`nav[aria-label="${label}"] button`)].find((e) => e.innerText.replace(/\s+/g, " ").trim().startsWith(start)); found?.click(); return Boolean(found); }, [nav, name]);
/** Утсан дээр хүснэгтгүй, хуудас яг дэлгэцийн өргөнтэй. `innerWidth`-тэй харьцуулахгүй: агуулга дагаж томордог. */
let screen = 0;
const flat = async () => {
  const [width, tables] = await page.eval(() => [document.documentElement.scrollWidth, document.querySelectorAll("main table").length]);
  if (width !== screen || tables > 0) console.log(`# өргөн ${width} / ${screen}, хүснэгт ${tables}`);
  return width === screen && tables === 0;
};
const refused = { status: 409, body: { error: { code: "CONFLICT", message: "Төлөв өөрчлөгдсөн байна." } } };
const HIDDEN = ["Шалгах төлбөр", "Тайлан", "Данс руу", "5012344417", "Хаан банк", "Захиалга оруулах", "Ачааны багц", "Тохиргоо"];
const hidesOffice = async (where) => { const text = await body(); for (const word of HIDDEN) assert.ok(!text.includes(word), `${where}: ${word}`); };

/* ---------- Хүлээлгэн өгөх ---------- */

test("олголт: өөр хүн сонгомогц өмнөх хүний барааг олгож болохгүй, хоцорсон хариу дарж бичихгүй", async () => {
  const server = stockServer({ arrivedCount: 8 });
  await open(server, "/handover?code=PH-000ABC");
  await page.text("Хүлээлгэн өгөх, 4 ш");
  server.slow.c2 = 900;
  await click('a[href$="person=c2"]');
  await page.waitFor("шинэ хүний мэдээлэл иртэл товч идэвхгүй", () => ![...document.querySelectorAll("button")].some((e) => e.innerText.trim().startsWith("Хүлээлгэн өгөх, ") && !e.disabled));
  await click('a[href$="person=c4"]');
  await page.waitFor("4 дэх хүн", () => document.querySelector('[aria-label="Олгох бараа"]')?.innerText.includes("Ч. Мишээл"));
  await sleep(1_100);
  assert.ok(await page.eval(() => !document.querySelector('[aria-label="Олгох бараа"]').innerText.includes("Д. Номин")));
  await page.press("Хүлээлгэн өгөх, 4 ш", 5);
  await page.text("4 ширхэг өгсөн");
  assert.deepEqual(writes().map((r) => r.body.items), [[{ itemId: "o4-a", qty: 1, expectedHandedQty: 0 }, { itemId: "o4-b", qty: 3, expectedHandedQty: 0 }]]);
});

test("олголт: сонгосон бараа, тоо алдааны дараа хэвээр, алдаа товчны дэргэд, 5 даралт нэг хүсэлт", async () => {
  const server = stockServer();
  await open(server, "/handover?code=PH-000ABC", PHONE);
  await page.text("Хүлээлгэн өгөх, 4 ш");
  assert.ok((await body()).includes("Модон ор, 1 ш"), "ирээгүй бараа тусдаа");
  await click('[role="group"][aria-label*="Цагаан"] [aria-label="Хасах"]');
  await click('input[type="checkbox"][aria-label*="Цэнхэр"]');
  server.fail = refused;
  server.delay = 250;
  await page.press("Хүлээлгэн өгөх, 2 ш", 5);
  await nearby("Төлөв өөрчлөгдсөн байна.");
  assert.ok(await page.eval(() => Boolean(document.querySelector('section [data-bottom-bar] [role="alert"]'))), "товчтойгоо нэг самбарт");
  assert.equal(writes().length, 1);
  server.fail = null;
  await sleep(700);
  await page.press("Хүлээлгэн өгөх, 2 ш", 5);
  await page.text("2 ширхэг өгсөн");
  assert.deepEqual(writes()[1].body.items, [{ itemId: "o0-b", qty: 2, expectedHandedQty: 0 }]);
  assert.equal(writes().length, 2);
  assert.ok(writes().every((r) => r.key), "давхардлын түлхүүр");
});

test("олголт: үлдэгдэлтэй бол өгөхгүй. «Төлсөн эсэхийг шалгах» зөвхөн уншина, сонголт хэвээр", async () => {
  const server = stockServer();
  await open(server, "/handover?code=PH-001ABC");
  await page.text("Эхлээд төлөх ёстой");
  assert.ok((await body()).includes("18,000₮"));
  assert.equal(await button("Төлбөр орохыг хүлээж байна"), "off");
  await click('input[type="checkbox"][aria-label*="Цэнхэр"]');
  server.delay = 250;
  await page.press("Төлсөн эсэхийг шалгах", 5);
  await page.text("Төлбөр хараахан ороогүй");
  Object.assign(server.orders[1], { dueAmount: 0, shopDueAmount: 0 });
  await sleep(700);
  await page.press("Төлсөн эсэхийг шалгах");
  await page.text("Төлбөр бүрэн орсон");
  assert.equal(await button("Хүлээлгэн өгөх, 3 ш"), "on");
  assert.equal(sent("GET", "/admin/handover/lookup").length, 3);
  assert.deepEqual(writes(), []);
  assert.ok(!page.requests.some((r) => r.path.includes("qpay")), "QPay рүү хүсэлт явахгүй");
});

for (const size of [PHONE, { width: 1280, height: 900 }]) {
  test(`олголт, ${size.width}: QR уншихад тэр хүний авахад бэлэн бүх бараа нээгдэж, нэг дор өгнө; танихгүй QR-т шалтгаан`, async () => {
    const server = stockServer();
    // Нэг хүний хоёр захиалга.
    server.orders[2].customer = server.orders[0].customer;
    await open(server, "/handover?scan=itgel:pickup:PH-000ABC", size);
    await page.text("Хүлээлгэн өгөх, 8 ш");
    assert.deepEqual(sent("GET", "/admin/handover/customer").map((r) => r.query), ["?code=PH-000ABC"]);
    assert.deepEqual(sent("GET", "/admin/handover/lookup"), []);
    await page.press("Хүлээлгэн өгөх, 8 ш", 5);
    await page.text("8 ширхэг өгсөн");
    assert.deepEqual(writes().map((r) => r.body.items.map((row) => row.itemId)), [["o0-a", "o0-b", "o2-a", "o2-b"]]);
    assert.equal(await page.eval(() => location.search), "");
    await page.goto("/workspace/shop/handover?scan=PH-ZZZZZZ");
    await page.text("Хэрэглэгч олдсонгүй.");
    assert.equal(writes().length, 1);
  });
}

test("олголт: лизингийн үлдэгдлийг дэлгүүрт авахгүй гэж хэлнэ, бараа түгжээтэй", async () => {
  await open(stockServer(), "/handover?code=PH-003ABC", PHONE);
  await page.text("60,000₮");
  assert.match(await body(), /Лизингийн дансанд төлнө[^]*бүү ав/);
  assert.notEqual(await button("Хүлээлгэн өгөх, "), "on");
});

test("олголт утсан дээр: жагсаалт, нэг хүний бараа тус тусдаа, буцахад дахин татахгүй", async () => {
  await open(stockServer(), "/handover", PHONE);
  await page.text("Хүлээж байгаа 4 хүн");
  assert.deepEqual(asked(), ["/admin/orders/people"], "жагсаалтын хуудас ганц хүсэлттэй");
  const text = await body();
  for (const word of ["Төлөгдсөн", "18,000₮ төлөх", "Лизинг, 60,000₮"]) assert.ok(text.includes(word), word);
  assert.ok(await flat());
  await click('a[href$="person=c2"]');
  await page.text("Одоо өгөх бараа");
  assert.match(await page.eval(() => location.search), /person=c2/);
  assert.ok(!(await body()).includes("Хүлээж байгаа"));
  await page.eval(() => history.back());
  await page.text("Хүлээж байгаа 4 хүн");
  assert.equal(sent("GET", "/admin/orders/people").length, 1);
});

test("олголт: нэрээр хайхад олон хүнээс сонгоно, хайлт ба хүн URL-д, хэд хэдэн захиалгын барааг нэг дор өгнө", async () => {
  const same = { id: "c50", name: "Ж. Оюун", phone: "88116060", email: null };
  const server = stockServer({ orders: [row(50, "ARRIVED", "paid", { customer: same, title: "Модон ор, 12-р сарын 1" }), row(51, "ARRIVED", "paid", { customer: same, title: "Модон ор, 12-р сарын 5" }), row(52, "ARRIVED", "paid", { customer: { ...same, id: "c52", phone: "88119999" }, title: "Модон ор, 12-р сарын 9" })] });
  await open(server, "/handover");
  await page.text("Хүлээж байгаа 2 хүн");
  await page.eval(() => document.querySelector('input[placeholder="Утас, нэр"]').focus());
  await page.type("оюун");
  await page.press("Хайх");
  await page.text("2 хэрэглэгч олдлоо");
  await click('[data-customer="c50"]');
  await page.text("Хүлээлгэн өгөх, 8 ш");
  assert.match(await page.eval(() => decodeURIComponent(location.search)), /q=оюун.*customer=c50/);
  await page.goto(SHOP + (await page.eval(() => location.pathname.slice("/workspace/shop".length) + location.search)));
  await page.text("Хүлээлгэн өгөх, 8 ш");
  const text = await page.eval(() => document.querySelector('[aria-label="Олгох бараа"]').innerText);
  assert.ok(text.includes("12-р сарын 1-ний захиалга") && text.includes("12-р сарын 5-ны захиалга") && !text.includes("12-р сарын 9"));
});

test("хэсэгчлэн олгоход баримт дээр одоо өгөх тоо гарна, захиалсан бүх тоо биш", async () => {
  await open(stockServer(), "/handover?code=PH-000ABC");
  await page.text("Одоо өгөх бараа");
  await page.eval(() => { window.printed = []; URL.createObjectURL = (blob) => { blob.text().then((text) => window.printed.push(text)); return "about:blank"; }; window.open = () => ({ focus() {}, print() {}, close() {}, addEventListener() {}, document: { readyState: "complete" } }); });
  await click('[role="group"][aria-label*="Цагаан"] [aria-label="Хасах"]');
  await page.press("Баримт хэвлэх");
  const html = await page.waitFor("хэвлэсэн", () => window.printed[0]);
  const rows = [...html.matchAll(/<span class="qty">(\d+) ш<\/span>/g)].map((match) => match[1]);
  assert.deepEqual(rows, ["1", "2"], "3 захиалснаас 2-ыг өгнө; ирээгүй мөр гарахгүй");
  assert.match(html, /Нийт: 3 ш/);
});

test("өгсөн түүх URL-д, түүний хүсэлт нээхэд л явна, баримт дахин хэвлэнэ", async () => {
  await open(stockServer(), "/handover");
  await page.text("Хүлээж байгаа 4 хүн");
  assert.equal(sent("GET", "/admin/handover/history").length, 0);
  await tab("Олголтын хэсэг", "Өгсөн түүх");
  await page.text("О. Сувд");
  assert.match(await page.eval(() => location.search), /tab=done/);
  assert.equal(sent("GET", "/admin/handover/history").length, 1);
  assert.equal(await button("Баримт хэвлэх"), "on");
});

test("олголт: 100-аас олон захиалга ирсэн бол үлдсэнийг нь ч үзнэ", async () => {
  await open(stockServer({ arrivedCount: 240 }), "/handover");
  await page.text("Хүлээж байгаа 240 хүн");
  await page.press("Цааш үзэх, 140 үлдсэн");
  await page.waitFor("200 мөр", () => document.querySelectorAll('a[href*="handover?person="]').length === 200);
});

/* ---------- Хүргэлтийн түүх: шатнууд нь deliveries.test.mjs-д ---------- */

const dayCard = (ahead) => `button[aria-label^="${Number(ubDay(ahead).slice(5, 7))}-р сарын ${Number(ubDay(ahead).slice(8))}"]`;

test("хүргэлтийн түүх: өдөр солигдож байхад хуучин жагсаалтыг хэвлэхгүй, анивчиж хоосрохгүй", async () => {
  const server = stockServer();
  await open(server, "/deliveries?tab=history");
  await page.text("Тавиур 000DEL");
  server.delay = 1_000;
  await click(dayCard(1));
  await page.waitFor("хуучин өдөр түгжигдсэн", () => [...document.querySelectorAll("main button")].filter((e) => e.innerText.trim() === "Өдрийг хэвлэх").every((e) => e.disabled));
  assert.ok((await body()).includes("Тавиур 000DEL"));
  await gone("Тавиур 000DEL");
  assert.equal(await button("Өдрийг хэвлэх"), "on");
  assert.deepEqual(writes(), []);
});

test("хүргэлтийн түүх: өдрөөр нь хэвлэх хэвээр, «Дахин хэвлэсэн» гэж бичихгүй; өдөр URL-д", async () => {
  await open(stockServer(), `/deliveries?tab=history&days=${ubDay(0)}`);
  await page.text("Тавиур 004DEL");
  await page.eval(() => { window.printed = []; URL.createObjectURL = (blob) => { blob.text().then((text) => window.printed.push(text)); return "about:blank"; }; window.open = () => ({ focus() {}, print() {}, close() {}, addEventListener() {}, document: { readyState: "complete" } }); });
  await page.press("Өдрийг хэвлэх");
  const html = await page.waitFor("хэвлэсэн", () => window.printed[0]);
  assert.ok(html.includes("Тавиур 000DEL") && html.includes("Тавиур 004DEL") && !html.includes("Дахин хэвлэсэн"));
  assert.deepEqual(writes(), []);
});

test("хүргэлтийн түүх: өдрөө сонгож үзнэ, хаяг нь URL-д", async () => {
  await open(stockServer(), "/deliveries?tab=history");
  await page.text("Б. Жолооч");
  await page.text("Тавиур 000DEL");
  assert.equal(await button("Өдрийг хэвлэх"), "on");
  assert.deepEqual(asked(), ["/admin/deliveries", "/admin/deliveries/history"]);
  // Түүхэнд ч дүүргээр нь ялгаж хэвлэнэ.
  await tab("Дүүрэг", "Сүхбаатар");
  await gone("Тавиур 000DEL");
  await page.text("Тавиур 002DEL");
});

/* ---------- Буцаалт ---------- */

const month = ubDay().slice(0, 7);
const payday = (day) => `button[data-day="${month}-${day}"]`;

test("буцаалт: өдөр солигдмогц чагталсан хүн, асуулт алга болно, хуучин мөрийг чагталж болохгүй", async () => {
  const server = stockServer();
  await open(server, `/returns?month=${month}&days=${month}-20`);
  await page.text("148,500₮");
  await click('tbody input[type="checkbox"]');
  await page.press("Шилжүүлсэн гэж тэмдэглэх");
  await page.text("шилжүүлсэн үү?");
  server.delay = 1_000;
  await click(payday("30"));
  await page.waitFor("хуучин мөр түгжигдсэн", () => [...document.querySelectorAll('main input[type="checkbox"]')].every((e) => e.disabled && !e.checked));
  assert.ok(!(await body()).includes("шилжүүлсэн үү?"));
  assert.notEqual(await button("Шилжүүлсэн гэж тэмдэглэх"), "on");
  await page.waitFor("шинэ өдөр", () => [...document.querySelectorAll('tbody input[type="checkbox"]')].length === 2 && [...document.querySelectorAll('tbody input[type="checkbox"]')].every((e) => !e.disabled));
  assert.deepEqual(writes(), []);
});

test("буцаалт: шилжүүлсний дараа нэмэгдсэн нь үлдсэн дүнгээрээ гарна; хуучирсан дүнгээр тэмдэглэхэд шинэ дүнг харуулна", async () => {
  const server = stockServer();
  Object.assign(server.payouts.find((row) => row.customerId === "r0"), { amount: 7000, paidAmount: 5000 });
  await open(server, `/returns?month=${month}&days=${month}-20`, PHONE);
  await page.text("Өмнө 5,000₮ шилжүүлсэн");
  await click('li:nth-child(1) input[type="checkbox"]');
  await page.press("Шилжүүлсэн гэж тэмдэглэх");
  await page.text("1 хүнд 7,000₮ шилжүүлсэн үү?");
  server.payouts.find((row) => row.customerId === "r0").amount = 9000;
  server.fail = { status: 409, body: { error: { code: "CONFLICT", message: "Буцаалтын дүн энэ хооронд өөрчлөгдсөн байна.", details: { code: "REFUND_CHANGED" } } } };
  await page.press("Тийм, шилжүүлсэн");
  await nearby("Буцаалтын дүн энэ хооронд өөрчлөгдсөн байна.");
  await page.text("1 хүнд 9,000₮ шилжүүлсэн үү?");
  assert.deepEqual(writes().map((r) => r.body.seen), [{ r0: 12000 }]);
});

test("буцаалт тэмдэглэх: дүн, хүний тоотой асууна, 5 даралт нэг хүсэлт, алдвал чагт хэвээр", async () => {
  const server = stockServer();
  server.delay = 200;
  await open(server, `/returns?month=${month}&days=${month}-20`, PHONE);
  await page.text("148,500₮");
  await click('li:nth-child(1) input[type="checkbox"]');
  await click('li:nth-child(2) input[type="checkbox"]');
  await page.press("Шилжүүлсэн гэж тэмдэглэх");
  await page.text("2 хүнд 447,500₮ шилжүүлсэн үү?");
  assert.deepEqual(writes(), []);
  server.fail = refused;
  await page.press("Тийм, шилжүүлсэн", 5);
  await nearby("Төлөв өөрчлөгдсөн байна.");
  assert.equal(await page.eval(() => document.querySelectorAll("li input:checked").length), 2);
  server.fail = null;
  await page.press("Тийм, шилжүүлсэн", 5);
  await page.text("Орсон");
  assert.deepEqual(writes().map((r) => r.body), Array(2).fill({ days: [`${month}-20`], customerIds: ["r0", "r1"], seen: { r0: 148500, r1: 299000 } }));
  assert.ok((await body()).includes("2 хүн үлдсэн"));
});

test("буцаалт: данс товч хэлбэртэй, хуулахад бүтэн дугаар, дарж бүтнээр харна", async () => {
  await open(stockServer(), `/returns?month=${month}&days=${month}-20`);
  await page.text("148,500₮");
  assert.ok(!(await body()).includes("5012344417"));
  assert.ok((await body()).includes("Данс өгөөгүй"));
  await page.eval(() => { Object.defineProperty(navigator, "clipboard", { value: { writeText: async (text) => { window.copied = text; } } }); });
  await click('[aria-label$="дансны дугаарыг хуулах"]');
  assert.equal(await page.waitFor("хуулсан", () => window.copied), "5012344417");
  await click('[aria-label$="дансыг бүтнээр харах"]');
  await page.text("5012344417");
});

test("буцаалт: сар, өдөр, таб URL-д; нээхэд хоёр хүсэлт, сар солиход өмнөх сарын мөр үлдэхгүй", async () => {
  const server = stockServer();
  await open(server, "/returns");
  await page.waitFor("жагсаалт", () => Boolean(document.querySelector("tbody tr")));
  assert.deepEqual(asked(), ["/admin/returns", "/admin/returns/calendar"]);
  await tab("Буцаалтын хэсэг", "Буцсан бараа 5");
  await page.text("119,700₮");
  assert.match(await page.eval(() => location.search), /tab=goods/);
  await page.goto(`${SHOP}/returns?month=2026-03&days=2026-03-10,2026-03-20&tab=goods`);
  await page.text("2026 оны 3-р сар");
  await page.waitFor("бараа", () => document.body.innerText.includes("Гутлын шүүгээ"));
  assert.match(decodeURIComponent(sent("GET", "/admin/returns").at(-1).query), /days=2026-03-10,2026-03-20/);
});

test("олголтын хариу хожуу ирэхэд энэ хооронд нээсэн дараагийн хүн хаагдахгүй", async () => {
  const server = stockServer();
  await open(server, "/handover?code=PH-000ABC");
  await page.text("Одоо өгөх бараа");
  server.delay = 900;
  const give = await page.eval(() => [...document.querySelectorAll("button")].find((e) => e.innerText.startsWith("Хүлээлгэн өгөх, ")).innerText.trim());
  await page.press(give);
  server.delay = 0;
  await page.eval(() => history.pushState(null, "", "?code=PH-002ABC"));
  await page.text("Д. Номин");
  await sleep(1_100);
  assert.equal(await page.eval(() => new URLSearchParams(location.search).get("code")), "PH-002ABC");
  await page.text("Одоо өгөх бараа");
});

/* ---------- Бараагаар ---------- */

test("бараагаар: «Хэн авсныг харах» дарахад л худалдан авагчид татагдана, бүтнээр нь нээхэд дахин татахгүй", async () => {
  await open(stockServer(), "/orders/by-product", PHONE);
  await page.text("Хувцасны өлгүүр тавиур");
  assert.deepEqual(asked(), ["/admin/orders/by-product"], "огноог нээхэд л татна");
  const text = await body();
  assert.ok(text.includes("46 ш") && text.includes("38 хүн") && text.includes("160 см"), "өнгө, хэмжээ дарж нээхгүйгээр харагдана");
  assert.ok(await flat());
  await page.eval(() => [...document.querySelectorAll("main button")].find((e) => e.innerText.trim() === "Хэн авсныг харах").click());
  await page.text("Бүх 38 хүн");
  assert.equal(page.requests.filter((r) => r.path.endsWith("/orders") && r.path.includes("rounds")).length, 1);
  await page.press("Бүх 38 хүн");
  await page.text("Үлдэгдэлтэй");
  assert.match(await page.eval(() => location.search), /round=k0/);
  assert.equal(page.requests.filter((r) => r.path.includes("rounds")).length, 1);
  assert.ok(await flat());
  await page.eval(() => history.back());
  await page.text("Үүдний өлгүүртэй гутлын шүүгээ");
  assert.equal(sent("GET", "/admin/orders/by-product").length, 1, "буцахад жагсаалт дахин татахгүй");
});

test("бараагаар: шүүлт солигдож байхад хуучин жагсаалтыг хэвлэх, татах боломжгүй", async () => {
  const server = stockServer({ rounds: 230 });
  await open(server, "/orders/by-product");
  await page.text("Хувцасны өлгүүр тавиур");
  assert.equal(await button("Excel"), "on");
  server.delay = 900;
  await tab("Гаргалтын шүүлт", "Захиалга авч байгаа");
  await page.waitFor("Excel түгжигдсэн", () => [...document.querySelectorAll("button")].find((e) => e.innerText.trim() === "Excel").disabled);
  assert.ok((await body()).includes("Хувцасны өлгүүр тавиур"), "хуучин жагсаалт харагдсаар");
  assert.equal(await button("Хэвлэх"), "off");
  await page.text("Охидын ягаан куртик");
  await page.waitFor("шинэ", () => !document.body.innerText.includes("Хувцасны өлгүүр тавиур"));
  assert.match(await page.eval(() => location.search), /state=open/);
  assert.equal(await button("Excel"), "on");
  await page.press("Excel");
  await page.text("Худалдан авагчид");
  assert.equal(await button("Excel татах"), "on");
});

/* ---------- Эрх ---------- */

test("STAFF: барааг олгоно, хүргэлт, буцаалтыг зөвхөн харна; данс, тайлан, ачаа гарахгүй", async () => {
  const server = stockServer({ role: "STAFF" });
  await open(server, "/handover?code=PH-000ABC");
  await page.text("Хүлээлгэн өгөх, 4 ш");
  await hidesOffice("олголт");
  await page.press("Хүлээлгэн өгөх, 4 ш", 3);
  await page.text("4 ширхэг өгсөн");
  assert.equal(writes().length, 1);
  await page.goto(`${SHOP}/deliveries`);
  await page.text("Хүннү хотхон");
  await hidesOffice("хүргэлт");
  assert.equal(await page.eval(() => [...document.querySelectorAll("main article button, main article input, main article select")].length), 0);
  await page.goto(`${SHOP}/returns?month=${month}&days=${month}-20`);
  await page.text("148,500₮");
  await hidesOffice("буцаалт");
  assert.equal(await page.eval(() => document.querySelectorAll('main input[type="checkbox"]').length), 0);
  await page.goto(`${SHOP}/orders/by-product`);
  await page.text("Хувцасны өлгүүр тавиур");
  await hidesOffice("бараагаар");
  await page.goto(`${SHOP}/cargo`);
  await page.waitFor("буцаагдсан", () => !location.pathname.endsWith("/cargo"));
  assert.deepEqual(page.requests.filter((r) => /^\/admin\/(batches|cargo)/.test(r.path)), []);
  assert.equal(writes().length, 1);
});

test("360px: бүх жагсаалт карт, хажуу тийш гүйхгүй", async () => {
  const server = stockServer({ arrivedCount: 60, deliveries: 60, payouts: 60 });
  const size = { width: 360, height: 780 };
  await open(server, "/handover", size);
  for (const [path, text] of [["/handover", "Хүлээж байгаа"], ["/handover?code=PH-001ABC", "Одоо өгөх бараа"], ["/handover?tab=done", "О. Сувд"], ["/deliveries", "Хүннү хотхон"], ["/deliveries?tab=history", "Тавиур 000DEL"], [`/returns?month=${month}&days=${month}-20`, "148,500₮"], ["/orders/by-product", "46 ш"], ["/orders/by-product?round=k0", "Үлдэгдэлтэй"]]) {
    await page.goto(SHOP + path);
    await page.text(text);
    assert.ok(await flat(), path);
  }
});

test("360px: хуваагдах зайгүй урт нэр, бараа, хаягтай ч хуудас яг дэлгэцийн өргөнтэй", async () => {
  const server = stockServer({ long: true });
  const wide = [];
  const check = async (name) => { await sleep(120); if (!(await flat())) wide.push(name); };
  await open(server, "/handover", { width: 360, height: 780 });
  for (const [path, text, act] of [
    ["/handover", "Хүлээж байгаа"], ["/handover?code=PH-001ABC", "Одоо өгөх бараа"], ["/handover?q=9910", "хэрэглэгч олдлоо"], ["/handover?tab=done", "О. Сувд"],
    ["/deliveries", LONG.product, async () => { await page.press("Хэвлээд жолоочид өгөх (4)"); await page.text("өгсөн үү?"); await sleep(750); await page.press("Тийм, өгсөн"); }], ["/deliveries?stage=out", LONG.product, async () => { await page.eval(() => [...document.querySelectorAll("main article button")].find((e) => e.innerText.trim() === "Буцаж ирсэн").click()); await page.text("ирсэн үү?"); }], ["/deliveries?tab=history", LONG.product],
    [`/returns?month=${month}&days=${month}-20`, "148,500₮", async () => { await click('li input[type="checkbox"]'); await page.press("Шилжүүлсэн гэж тэмдэглэх"); }], [`/returns?month=${month}&days=${month}-20&tab=goods`, "297,000₮"],
    ["/orders/by-product", "46 ш", async () => { await page.press("Хэн авсныг харах"); await page.text("Бүх 38 хүн"); }], ["/orders/by-product?round=k0", "Үлдэгдэлтэй"],
  ]) {
    await page.goto(SHOP + path);
    await page.text(text);
    await check(path);
    if (act) { await act(); await check(`${path}: үйлдлийн дараа`); }
  }
  assert.deepEqual(wide, []);
});
