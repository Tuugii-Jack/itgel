/** Үндсэн админы өдөр тутмын дэлгэцүүд, ADMIN, STAFF хоёр эрхээр. Сервер хуурамч. Эхлээд `npm run build`. */
import assert from "node:assert/strict";
import { after, afterEach, before, test } from "node:test";
import { launchChrome, sleep } from "../helpers/chrome.mjs";
import { copyBuild, startNext } from "../helpers/nextServer.mjs";
import { ADMIN, adminServer, LONG, longRow, many } from "./admin.mjs";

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

const open = async (server, path, size = { width: 1280, height: 900 }) => {
  page = await chrome.newPage({ origin: web.origin, api: server.api, ...ADMIN, ...size });
  await page.goto(path);
};
const PHONE = { width: 390, height: 844 };
const body = () => page.eval(() => document.body.innerText);
const sent = (method, path) => page.requests.filter((r) => r.method === method && r.path === path);
const writes = () => page.requests.filter((r) => r.method !== "GET");
const boxes = () => page.eval(() => [...document.querySelectorAll('tbody input[type="checkbox"], li input[type="checkbox"]')].map((e) => ({ on: e.checked, off: e.disabled })));
const pick = (...codes) => page.eval((all) => all.forEach((code) => document.querySelector(`input[aria-label*="${code},"][aria-label$="сонгох"]`).click()), codes);
const tab = (label) => page.eval((name) => [...document.querySelectorAll('nav[aria-label="Төлөв"] button')].find((e) => e.innerText.startsWith(name)).click(), label);
const fill = (label, value) => page.eval(([name, text]) => {
  const field = [...document.querySelectorAll("label")].find((e) => e.innerText.startsWith(name)).querySelector("input, textarea");
  Object.getOwnPropertyDescriptor(field.constructor.prototype, "value").set.call(field, text);
  field.dispatchEvent(new Event("input", { bubbles: true }));
}, [label, value]);
const valueOf = (label) => page.eval((name) => [...document.querySelectorAll("label")].find((e) => e.innerText.startsWith(name))?.querySelector("input, textarea")?.value, label);
const nearby = (text) => page.waitFor(`«${text}» алдаа`, (t) => [...document.querySelectorAll('[role="alert"]')].some((e) => e.innerText.includes(t)), text);
const refused = { status: 409, body: { error: { code: "CONFLICT", message: "Төлөв өөрчлөгдсөн байна." } } };

test("шүүлт солигдож байхад хуучин мөр дээр бөөнөөр юу ч хийх боломжгүй", async () => {
  const server = adminServer();
  await open(server, "/workspace/shop?list=1");
  await page.text("Тавиур 002ABC");
  await pick("Тавиур 002ABC", "Тавиур 003ABC");
  await page.text("2 захиалга сонгосон");
  server.delay = 1_200;
  await tab("Төлөөгүй");
  // Хуучин мөрүүд бүдгэрч харагдсаар байна, гэхдээ сонголт алга болсон.
  await sleep(150);
  assert.ok((await body()).includes("Тавиур 002ABC"), "жагсаалт анивчиж хоосрохгүй");
  assert.ok(!(await body()).includes("захиалга сонгосон"));
  assert.ok((await boxes()).every((box) => !box.on && box.off), "шинэ мөр иртэл сонгож болохгүй");
  await pick("Тавиур 002ABC");
  assert.ok(!(await body()).includes("захиалга сонгосон"));
  await page.waitFor("шинэ шүүлт", () => !document.body.innerText.includes("Тавиур 002ABC"));
  assert.ok((await boxes()).every((box) => !box.off));

  // Хайлтад бичиж эхэлмэгц: сервер рүү хараахан хүсэлт яваагүй байсан ч.
  await pick("Тавиур 000ABC");
  await page.text("1 захиалга сонгосон");
  await page.eval(() => document.querySelector('input[placeholder^="Нэр, утас"]').focus());
  await page.type("Анужин");
  await page.waitFor("сонголт хоосон", () => !document.body.innerText.includes("захиалга сонгосон"));
  assert.ok((await boxes()).every((box) => box.off));
  assert.deepEqual(writes(), []);
});

test("цуцлах асуулт нээлттэй байхад буцах товч дарвал асуулт хаагдана", async () => {
  const server = adminServer();
  await open(server, "/workspace/shop?list=1");
  await page.text("Тавиур 002ABC");
  await page.press("Захиалсан");
  await page.waitFor("ганц мөр", () => !document.body.innerText.includes("Тавиур 003ABC") && document.body.innerText.includes("Тавиур 002ABC"));
  await pick("Тавиур 002ABC");
  await page.press("Цуцлах");
  await page.text("1 захиалгыг цуцлах уу?");
  await page.eval(() => history.back());
  await page.text("Тавиур 003ABC");
  assert.ok(!(await body()).includes("цуцлах уу?"));
  await pick("Тавиур 003ABC");
  await page.text("1 захиалга сонгосон");
  assert.ok(!(await body()).includes("цуцлах уу?"), "өөр сонголтод хуучин асуулт гарахгүй");
  assert.deepEqual(writes(), []);
});

test("бөөнөөр «Захиалсан» болгох товч байхгүй: төлбөр орвол өөрөө болно, ADMIN нэг нэгээр нь мөрөөс нь оруулна", async () => {
  await open(adminServer(), "/workspace/shop?list=1&status=NEW");
  await page.text("Тавиур 001ABC");
  await pick("Тавиур 000ABC", "Тавиур 001ABC");
  await page.text("2 захиалга сонгосон");
  assert.doesNotMatch(await body(), /[Бб]аталгааж/);
  assert.ok(!(await page.eval(() => document.querySelector('[aria-label="Сонгосон захиалга"]').innerText)).includes("Захиалсан болгох"));
});

test("бөөнөөр цуцлахад кодтой нь асууж, нэг хүсэлт явуулна", async () => {
  const server = adminServer();
  server.delay = 250;
  await open(server, "/workspace/shop?list=1");
  await page.text("Тавиур 002ABC");
  await pick("Тавиур 002ABC", "Тавиур 003ABC");
  await page.press("Цуцлах");
  await page.text("2 захиалгыг цуцлах уу?");
  assert.match(await body(), /Тавиур 002ABC, [^;]+; [^;]+Тавиур 003ABC, [^;]+\. Төлсөн мөнгөний буцаалтыг/);
  await page.press("Үгүй");
  assert.deepEqual(writes(), []);
  await page.press("Цуцлах");
  await page.press("Тийм, цуцлах", 5);
  await page.waitFor("цуцлагдсан", () => !document.body.innerText.includes("цуцлах уу?"));
  assert.deepEqual(sent("POST", "/admin/orders/bulk-status").map((r) => r.body), [{ ids: ["o2", "o3"], status: "CANCELLED" }]);
});

test("шүүлт, хайлт, нээлттэй захиалга URL-д; буцахад жагсаалт хэвээр, дахин татахгүй", async () => {
  await open(adminServer({ orders: many(60) }), "/workspace/shop?list=1&status=ARRIVED&q=ABC");
  await page.waitFor("шүүсэн", () => [...document.querySelectorAll("tbody tr")].length === 8);
  assert.equal(await page.eval(() => document.querySelector('nav[aria-label="Төлөв"] [aria-pressed="true"]').innerText.trim().startsWith("Ирсэн")), true);
  await page.press("Бүгд");
  await page.waitFor("бүх мөр", () => location.search === "?list=1&q=ABC" && document.querySelectorAll("tbody tr").length === 30);
  await page.eval(() => window.scrollTo(0, 900));
  const lists = sent("GET", "/admin/orders").length;
  await page.eval(() => [...document.querySelectorAll("tbody a")].find((e) => e.innerText === "Тавиур 020ABC").click());
  await page.text("Хувцасны өлгүүр тавиур");
  assert.match(await page.eval(() => location.search), /order=o20/);
  await page.eval(() => history.back());
  await page.text("Тавиур 020ABC");
  await page.waitFor("байрлал", () => window.scrollY === 900);
  assert.equal(sent("GET", "/admin/orders").length, lists);
});

test("захиалгыг шууд нээхэд зөвхөн түүний хүсэлт явна, жагсаалт нь буцахад л татагдана", async () => {
  await open(adminServer(), "/workspace/shop?order=o1");
  await page.text("Төлбөр бүртгэх");
  await page.settled();
  assert.deepEqual(page.requests.map((r) => r.path).sort(), ["/admin/auth/me", "/admin/orders/o1", "/admin/orders/o1/payments", "/admin/orders/o1/qpay", "/admin/orders/o1/qpay/payments"]);
  await page.press("Захиалга");
  await page.text("Тавиур 002ABC");
  assert.deepEqual([sent("GET", "/admin/orders").length, sent("GET", "/admin/orders/people").length], [0, 1]);
});

test("карт бүрд төлөөгүй, шилжүүлсэн гэсэн, бүрэн төлсөн өнгөөрөө ялгарна", async () => {
  await open(adminServer(), "/workspace/shop?list=1", PHONE);
  await page.text("Тавиур 002ABC");
  const colors = await page.eval(() => Object.fromEntries(["Төлөөгүй", "Шилжүүлсэн гэсэн", "Бүрэн төлсөн"].map((label) => [label, getComputedStyle([...document.querySelectorAll("li span")].find((e) => e.innerText === label)).color])));
  assert.equal(new Set(Object.values(colors)).size, 3, JSON.stringify(colors));
  assert.equal(await page.eval(() => document.querySelectorAll("table").length), 0, "утсанд хүснэгт байхгүй");
  assert.ok(await page.eval(() => document.documentElement.scrollWidth <= innerWidth));
  // Утсанд ч бөөнөөр ажиллана.
  await page.press("Бусад үйлдэл");
  await page.press("Сонгох");
  await pick("Тавиур 002ABC");
  await page.text("1 захиалга сонгосон");
});

test("захиалга цуцлах: асууна, нэг хүсэлт, алдаа нь дэргэд, бичиж байсан зүйл хэвээр", async () => {
  const server = adminServer();
  await open(server, "/workspace/shop?order=o1");
  await page.text("Төлбөр бүртгэх");
  await page.press("Дансаар");
  await fill("Банкны гүйлгээний дугаар", "ХААН 77");
  server.fail = refused;
  server.delay = 250;
  await page.press("Бусад үйлдэл");
  await page.press("Захиалга цуцлах");
  await page.text("захиалгыг цуцлах уу?");
  assert.deepEqual(writes(), []);
  await page.press("Тийм, цуцлах", 5);
  await nearby("Төлөв өөрчлөгдсөн байна.");
  assert.equal(writes().length, 1);
  assert.equal(await valueOf("Банкны гүйлгээний дугаар"), "ХААН 77");
  server.fail = null;
  // Амжилттай төлөв солигдоход ч маягт арилахгүй.
  await page.press("Захиалсан болгох");
  await page.text("285,000₮ дутуу байна");
  await page.press("Дутуу ч захиалах", 5);
  await page.text("Төлөв «Захиалсан» боллоо.");
  // Багц, ирэлт нь замд, ирсэн болгоно: гараар ахиулах товч байхгүй. Дутуу нь тод харагдана.
  await page.text("Барааны төлбөр дутуу, үлдэгдэл 285,000₮");
  assert.doesNotMatch(await body(), /Замд гаргах|Багцад оруулах|Ирсэн болгох/);
  assert.deepEqual(sent("PATCH", "/admin/orders/o1/status").map((r) => r.body.force ?? false), [false, false, true]);
  assert.equal(await valueOf("Банкны гүйлгээний дугаар"), "ХААН 77");
});

test("цуцалсан захиалгаас мөнгө нэхэхгүй: үлдэгдэл, төлбөрийн холбоос, бараа цуцлах товч гарахгүй", async () => {
  const server = adminServer();
  const cancels = () => page.eval(() => [...document.querySelectorAll("button")].filter((e) => e.innerText.trim() === "Цуцлах" && e.getClientRects().length).length);
  await open(server, "/workspace/shop?order=o1");
  await page.text("Төлбөрийн холбоос хуулах");
  assert.ok((await body()).includes("Төлөх үлдэгдэл") && (await cancels()) > 0);
  await page.close();
  server.orders.find((order) => order.id === "o1").status = "CANCELLED";
  await open(server, "/workspace/shop?order=o1");
  await page.text("Захиалга цуцлагдсан");
  const text = await body();
  assert.match(text, /Цуцалсан, (төлбөр авахгүй|буцаагаагүй үлдсэн)/);
  assert.ok(!text.includes("Төлөх үлдэгдэл") && !text.includes("Төлбөрийн холбоос хуулах"));
  assert.equal(await cancels(), 0);
});

test("дансны орлого хоёр алхамтай: шалгуулж байж нэг удаа бүртгэнэ, сүлжээ тасарвал бичсэн нь хэвээр", async () => {
  const server = adminServer();
  await open(server, "/workspace/shop?order=o1", PHONE);
  await page.text("Төлбөр бүртгэх");
  await page.press("Дансаар");
  assert.equal(await valueOf("Орсон дүн"), "285,000");
  await fill("Банкны гүйлгээний дугаар", "ХААН 240112");
  await page.press("Үргэлжлүүлэх", 5);
  await page.text("285,000₮ дансаар авсан уу?");
  assert.deepEqual(writes(), []);
  server.fail = { drop: true };
  await page.press("Тийм, бүртгэх", 3);
  await nearby("холбогдож чадсангүй");
  assert.ok((await body()).includes("ХААН 240112"));
  server.fail = null;
  server.delay = 250;
  await page.press("Тийм, бүртгэх", 5);
  await page.waitFor("бүрэн төлсөн", () => !document.body.innerText.includes("Төлбөр бүртгэх"));
  const saved = sent("POST", "/admin/orders/o1/payments");
  assert.equal(saved.length, 2, "нэг тасарсан, нэг амжилттай");
  assert.deepEqual(saved[1].body, { amount: 285000, due: 285000, method: "BANK_TRANSFER", reference: "ХААН 240112", payeeKind: "SHOP" });
});

test("буцаалт бичигдсэн ч хариу нь тасарвал: шинэ дүнг нь харуулна, дахин дарахад хоёр дахь буцаалт бичихгүй", async () => {
  const server = adminServer();
  await open(server, "/workspace/shop?order=o2");
  const refund = async () => {
    await page.press("Буцаалт бүртгэх");
    await fill("Буцаасан дүн", "50000");
    await page.press("Үргэлжлүүлэх");
    await page.text("50,000₮ буцаасныг бүртгэх үү?");
  };
  await page.text("Буцаалт бүртгэх");
  await refund();
  server.lose = 1;
  await page.press("Тийм, бүртгэх", 5);
  await page.text("Захиалгыг дахин уншлаа");
  await page.text("−50,000₮");
  assert.equal(server.orders.find((order) => order.id === "o2").refundedAmount, 50000);
  assert.ok(!(await page.eval(() => document.body.innerText)).includes("буцаасныг бүртгэх үү?"), "бүртгэгдсэн маягт хаагдана");
  // Дахин уншилт нь ч тасарсан: ижил түлхүүртэй тул сервер анхныхыг буцаана.
  await refund();
  server.lose = 1;
  server.offline = true;
  await page.press("Тийм, бүртгэх");
  await page.waitFor("хариу тасарсан", () => document.body.innerText.includes("Сервертэй холбогдож чадсангүй"));
  server.offline = false;
  await page.press("Тийм, бүртгэх");
  await page.waitFor("нийт 100,000", () => document.body.innerText.includes("−100,000₮"));
  assert.equal(server.orders.find((order) => order.id === "o2").refundedAmount, 100000);
  const keys = sent("POST", "/admin/orders/o2/payments/refunds").map((r) => r.key);
  assert.equal(keys.length, 3);
  assert.equal(keys[1], keys[2]);
  assert.notEqual(keys[0], keys[1], "дараагийн буцаалт шинэ түлхүүртэй");
});

test("буцаалт, барааны цуцлалт хоёр асуултын дараа л явна", async () => {
  const server = adminServer();
  await open(server, "/workspace/shop?order=o2");
  await page.text("Буцаалт бүртгэх");
  await page.press("Буцаалт бүртгэх");
  await fill("Буцаасан дүн", "50000");
  await page.press("Үргэлжлүүлэх");
  await page.text("50,000₮ буцаасныг бүртгэх үү?");
  assert.deepEqual(writes(), []);
  server.delay = 200;
  await page.press("Тийм, бүртгэх", 5);
  await page.waitFor("бүртгэгдсэн", () => !document.body.innerText.includes("буцаасныг бүртгэх үү?"));
  assert.deepEqual(sent("POST", "/admin/orders/o2/payments/refunds").map((r) => r.body.amount), [50000]);
  await page.press("Итали хос ширээ цуцлах").catch(() => page.eval(() => document.querySelector('[aria-label="Итали хос ширээ цуцлах"]').click()));
  await page.text("«Итали хос ширээ» барааг цуцлах уу?");
  assert.equal(writes().length, 1);
});

test("шалгах төлбөр: асуулттай, нэг хүсэлт, амжилтгүй бол тайлбар хэвээр", async () => {
  const server = adminServer();
  await open(server, "/workspace/shop/payment-alerts");
  await page.text("265,000₮");
  await page.press("Мөнгө буцаасан");
  await page.text("Мөнгийг нь буцаасан уу?");
  assert.deepEqual(writes(), []);
  await fill("Хаанаас, яаж буцаасан", "Хаан банкаар");
  server.fail = refused;
  server.delay = 200;
  await page.press("Тийм, бүртгэх", 5);
  await nearby("Төлөв өөрчлөгдсөн байна.");
  assert.equal(await valueOf("Хаанаас, яаж буцаасан"), "Хаан банкаар");
  assert.equal(writes().length, 1);
  server.fail = null;
  await page.press("Тийм, бүртгэх", 5);
  await page.waitFor("шийдэгдсэн", () => !document.body.innerText.includes("265,000₮"));
  assert.deepEqual(writes().at(-1).body, { action: "REFUND", note: "Хаан банкаар" });
  assert.equal(writes().length, 2);
  // Хаахад тайлбар заавал.
  await page.press("Хаах");
  await page.text("Анхааруулгыг хаах уу?");
  assert.equal(await page.eval(() => document.querySelector("form [data-yes]").disabled), true);
});

test("захиалга оруулах: бусдад нөөцөлсөн барааг үлдсэн гэж тоолохгүй", async () => {
  const server = adminServer();
  const api = server.api;
  server.api = (request) => {
    const reply = api(request);
    if (request.path === "/admin/products") reply.body.data.forEach((product) => product.rounds.forEach((round) => { if (round.type === "ready") Object.assign(round, { stock: 6, reserved: 4, available: 2 }); }));
    return reply;
  };
  await open(server, "/workspace/shop/orders/new?customer=c1");
  await page.text("2 ширхэг үлдсэн");
  assert.ok(!(await body()).includes("6 ширхэг үлдсэн"));
});

test("захиалга оруулах: 5 даралт нэг захиалга, алдаа гарвал бүх зүйл хэвээр", async () => {
  const server = adminServer();
  await open(server, "/workspace/shop/orders/new?customer=c1");
  await page.text("4 захиалгатай");
  await page.text("Үүдний өлгүүртэй");
  assert.ok(await page.eval(() => [...document.querySelectorAll("button")].find((e) => e.innerText === "Захиалга үүсгэх").disabled));
  await page.eval(() => { document.querySelector('[aria-label="Хувцасны өлгүүр тавиур нэмэх"]').click(); document.querySelector('[aria-label="Итали хос ширээ нэмэх"]').click(); });
  await page.text("550,000₮");
  await fill("Тэмдэглэл", "утсаар");
  server.fail = refused;
  server.delay = 250;
  await page.press("Захиалга үүсгэх", 5);
  await nearby("Төлөв өөрчлөгдсөн байна.");
  assert.equal(await valueOf("Тэмдэглэл"), "утсаар");
  assert.ok((await body()).includes("550,000₮"));
  server.fail = null;
  await page.press("Захиалга үүсгэх", 5);
  await page.waitFor("захиалга нээгдсэн", () => location.search === "?order=o900");
  const made = sent("POST", "/admin/orders");
  assert.equal(made.length, 2);
  assert.deepEqual(made[1].body.items, [{ productId: "r0", qty: 1, selections: { Өнгө: "Хар" } }, { productId: "r1", qty: 1, selections: {} }]);
});

test("STAFF-д данс, тайлан, шалгах төлбөр харагдахгүй, хориотой хаяг руу хүсэлт ч явахгүй", async () => {
  const server = adminServer({ role: "STAFF" });
  const hidden = ["Шалгах төлбөр", "Тайлан", "Дансаар орсон", "Захиалга оруулах", "Захиалсан болгох", "Буцаалт бүртгэх", "Лизингийн тооцоо", "Тохиргоо"];
  const check = async (where) => {
    const text = await body();
    for (const word of hidden) assert.ok(!text.includes(word), `${where}: ${word}`);
  };
  await open(server, "/workspace/shop/today");
  await page.text("Ирсэн, олгоогүй");
  await check("өнөөдөр");
  await page.goto("/workspace/shop");
  await page.text("Тавиур 002ABC");
  await check("жагсаалт");
  assert.equal((await boxes()).length, 0, "бөөнөөр сонгох нүд байхгүй");
  await page.goto("/workspace/shop?order=o1");
  await page.text("Хувцасны өлгүүр тавиур");
  await check("дэлгэрэнгүй");
  await page.goto("/workspace/shop/menu");
  await page.text("Дэлгүүр нээх");
  await check("цэс");
  for (const path of ["payment-alerts", "orders/new"]) {
    await page.goto(`/workspace/shop/${path}`);
    await page.waitFor("буцаагдсан", () => location.pathname === "/workspace/shop/handover" || location.pathname === "/workspace/shop/today" || location.pathname === "/workspace/shop");
  }
  assert.deepEqual(page.requests.filter((r) => /payment-alerts|reports|settings|products/.test(r.path)), []);
});

test("утасны цэс: 5 товч, тоо нь нэмэлт хүсэлтгүй", async () => {
  await open(adminServer(), "/workspace/shop/today", PHONE);
  await page.text("Ирсэн, олгоогүй");
  const nav = () => page.eval(() => [...document.querySelectorAll(".bottom-nav a")].map((e) => e.innerText.replace(/\s+/g, " ").trim()));
  assert.deepEqual(await nav(), ["Өнөөдөр 2", "Захиалга", "Олгох 14", "Хүргэлт", "Цэс"]);
  assert.deepEqual(page.requests.map((r) => r.path), ["/admin/auth/me", "/admin/work/today"]);
  await page.press("Цэс");
  await page.text("Дэлгүүр нээх");
  assert.deepEqual(await nav(), ["Өнөөдөр 2", "Захиалга", "Олгох 14", "Хүргэлт", "Цэс"]);
  assert.equal(page.requests.length, 2, "цэс хүсэлт гаргахгүй");
});

test("360px дээр урт багц, урт нэр карт, хуудсыг өргөсгөхгүй", async () => {
  const server = adminServer({ orders: ["IN_BATCH", "IN_TRANSIT", "ARRIVED", "NEW"].map((status, i) => longRow(i, status, i === 3 ? "claimed" : "paid")) });
  server.productName = LONG.product;
  server.alerts.forEach((alert) => { alert.order.customerName = LONG.name; alert.note = LONG.product; });
  // `innerWidth`-тэй харьцуулахгүй: утасны хөтөч агуулгаа дагаад түүнийг өөрийг нь томруулдаг.
  for (const [path, text] of [["", "Тавиур 001ABC"], ["?list=1", "Тавиур 001ABC"], ["?person=c1", "Тавиур 001ABC"], ["?order=o1", LONG.product], ["/today", "Ирсэн, олгоогүй"], ["/today?card=arrived_unhanded", "Тавиур 001ABC"], ["/payment-alerts", LONG.product], ["/orders/new", "Үүдний өлгүүртэй"], ["/menu", "Дэлгүүр нээх"]]) {
    await open(server, `/workspace/shop${path}`, { width: 360, height: 800 });
    await page.text(text);
    assert.equal(await page.eval(() => document.documentElement.scrollWidth), 360, path || "жагсаалт");
    const wide = await page.eval(() => [...document.querySelectorAll("main li, main section, main article, main form")].filter((e) => e.getClientRects().length && e.getBoundingClientRect().right > 360.5).map((e) => e.innerText.slice(0, 30)));
    assert.deepEqual(wide, [], path || "жагсаалт");
    await page.close();
  }
  page = undefined;
});

test("лизингийн хуваарь 14px-ээс жижиг бичвэргүй, өгүүлбэр дундах өдөр жижиг үсгээр", async () => {
  const server = adminServer();
  Object.assign(server.orders[4], { paymentClaimedAt: server.orders[0].paymentClaimedAt, payPlan: { totalDays: 60, overdue: false, dueToday: true, steps: [["FEE", 0, "paid", 0], ["INSTALLMENT", 1, "due_today", 0], ["INSTALLMENT", 2, "upcoming", 30]].map(([kind, index, status, days]) => ({ kind, index, status, daysFromStart: days, dueDay: "2026-12-24", amount: 80000, paidAmount: status === "paid" ? 80000 : 0, remaining: status === "paid" ? 0 : 80000 })) } });
  await open(server, "/workspace/shop?order=o4", PHONE);
  await page.text("Төлөлтийн хуваарь");
  const small = await page.eval(() => [...document.querySelectorAll('[aria-label="Төлбөр"] *')].filter((e) => e.children.length === 0 && e.textContent.trim() && !e.closest(".slant-end") && parseFloat(getComputedStyle(e).fontSize) < 14).map((e) => e.textContent.trim()));
  assert.deepEqual(small, []);
  assert.match(await body(), /Хэрэглэгч (өнөөдөр|өчигдөр) \d\d:\d\d шилжүүлсэн/);
});

test("QPay-ийн мөр хожуу ирэхэд дарах гэж байсан товч хөдлөхгүй", async () => {
  const server = adminServer();
  server.qpayRows = { delay: 700, rows: [{ paymentId: "PAY-1", status: "PAID", amount: 285000, wallet: "Khan", date: "2026-12-20" }] };
  await open(server, "/workspace/shop?order=o1");
  await page.text("Төлбөрийн холбоос хуулах");
  const top = () => page.eval(() => Math.round(document.querySelector("details summary").getBoundingClientRect().top));
  await page.waitFor("нэхэмжлэл", () => Boolean(document.querySelector("details summary")));
  assert.ok(!(await body()).includes("PAY-1"));
  const before = await top();
  await page.text("PAY-1");
  assert.equal(await top(), before);
});
