/** Лизингийн портал: захиалга, төлбөр сануулах SMS, нэг захиалга. LEASING, OWNER эрхээр. Сервер хуурамч. Эхлээд `npm run build`. */
import assert from "node:assert/strict";
import { after, afterEach, before, test } from "node:test";
import { launchChrome, sleep } from "../helpers/chrome.mjs";
import { copyBuild, startNext } from "../helpers/nextServer.mjs";
import { ADMIN, LONG } from "./admin.mjs";
import { cash, dueMany, lease, leasingServer, resale, saleMany, ubDay } from "./leasing.mjs";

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
const DESK = { width: 1440, height: 900 };
const HOME = "/workspace/leasing";
const open = async (server, path = "", size = DESK, extra = {}) => {
  page = await chrome.newPage({ origin: web.origin, api: server.api, ...ADMIN, ...size, ...extra });
  await page.goto(path.startsWith("/workspace") ? path : HOME + path);
};
const body = () => page.eval(() => document.body.innerText);
const sent = (method, path) => page.requests.filter((r) => r.method === method && r.path === path);
const writes = () => page.requests.filter((r) => r.method !== "GET");
const asked = () => page.requests.map((r) => r.path).filter((path) => path !== "/admin/auth/me").sort();
const alerts = (text) => page.waitFor(`«${text}» алдаа`, (t) => [...document.querySelectorAll('main [role="alert"], dialog [role="alert"]')].some((e) => e.innerText.includes(t)), text);
const query = (key) => page.eval((name) => new URLSearchParams(location.search).get(name), key);
const tab = (nav, name) => page.waitFor(`таб «${name}»`, ([label, start]) => { const found = [...document.querySelectorAll(`nav[aria-label="${label}"] button`)].find((e) => e.innerText.replace(/\s+/g, " ").trim().startsWith(start)); found?.click(); return Boolean(found); }, [nav, name]);
const set = (selector, value) => page.waitFor(selector, ([where, text]) => {
  const input = [...document.querySelectorAll(where)].find((e) => e.getClientRects().length && !e.disabled);
  if (!input) return false;
  // Жагсаалтын хариу ирээгүй бол хүн сонгож чадахгүй: сонголт нь гарч ирэхийг хүлээнэ.
  if (input.tagName === "SELECT" && ![...input.options].some((o) => o.value === text)) return false;
  Object.getOwnPropertyDescriptor(input.constructor.prototype, "value").set.call(input, text);
  input.dispatchEvent(new Event(input.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
  return true;
}, [selector, value]);
/** Гарчгаар нь олсон талбар. */
const field = (label, value) => page.waitFor(`талбар «${label}»`, ([name, text]) => {
  const input = [...document.querySelectorAll("label")].find((e) => e.getClientRects().length && e.innerText.trim().startsWith(name))?.querySelector("input, textarea, select");
  if (!input || input.matches(":disabled")) return false;
  if (input.tagName === "SELECT" && ![...input.options].some((o) => o.value === text)) return false;
  Object.getOwnPropertyDescriptor(input.constructor.prototype, "value").set.call(input, text);
  input.dispatchEvent(new Event(input.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
  return true;
}, [label, value]);
const valueOf = (label) => page.eval((name) => [...document.querySelectorAll("label")].find((e) => e.innerText.trim().startsWith(name))?.querySelector("input, textarea, select")?.value, label);
const boxes = () => page.eval(() => [...document.querySelectorAll('main input[type="checkbox"][aria-label*="Тавиур "]')].map((e) => ({ code: /Тавиур \w+/.exec(e.getAttribute("aria-label"))[0], on: e.checked, off: e.disabled })));
const pick = (code) => page.waitFor(`${code} сонгох`, (name) => { const box = document.querySelector(`input[aria-label*="${name},"][aria-label$="сонгох"]`); if (!box || box.disabled) return false; box.click(); return true; }, code);
const press = (label) => page.waitFor(label, (name) => { const code = /Тавиур \w+/.exec(name)?.[0], found = document.querySelector(code ? `main [aria-label*="${code},"][aria-label$="${name.slice(code.length + 1)}"]` : `main [aria-label="${name}"]`); if (!found || found.disabled) return false; found.click(); return true; }, label);
const openRow = (code) => page.waitFor(code, (name) => { const found = [...document.querySelectorAll("main a")].find((e) => e.innerText.includes(name)); found?.click(); return Boolean(found); }, code);
const openCard = (label) => page.waitFor(`карт «${label}»`, (name) => { const found = [...document.querySelectorAll("main button[aria-pressed]")].find((e) => e.innerText.includes(name)); found?.click(); return Boolean(found); }, label);
const refused = (message = "Захиалга өөрчлөгдсөн байна.") => ({ status: 409, body: { error: { code: "CONFLICT", message } } });
/** Дэлгэц бүрийн өргөнд: хуудас яг өргөнтэй, утсанд хүснэгтгүй, 14px-ээс жижиг бичвэргүй. Нэг ачаалаад өргөнийг нь солино. */
const fits = async (server, path, text, act, widths = [320, 360, 390, 768, 1024, 1200, 1280, 1440]) => {
  await open(server, path, { width: widths[0], height: 860 });
  await page.text(text);
  await act?.();
  for (const width of widths) {
    await page.resize(width);
    await page.waitFor(`${width}px`, (w) => document.documentElement.clientWidth === w && (w >= 1024 || !document.querySelector("main table")), width);
    const found = await page.eval(() => ({
      width: document.documentElement.scrollWidth,
      small: [...document.querySelectorAll("main *, dialog[open] *")].filter((e) => e.children.length === 0 && e.textContent.trim() && e.getClientRects().length && !e.closest(".slant-end") && parseFloat(getComputedStyle(e).fontSize) < 14).map((e) => e.textContent.trim().slice(0, 20)),
      out: [...document.querySelectorAll("main li, main section, main article, main td, main form, dialog[open] li")].filter((e) => e.getClientRects().length && e.getBoundingClientRect().right > document.documentElement.clientWidth + 0.5).map((e) => e.innerText.slice(0, 30)),
      // Хүснэгтийн нүдэнд дүн багтана: хажуугийн баганыг халхлахгүй.
      over: [...document.querySelectorAll("main td")].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.innerText.slice(0, 30)),
    }));
    assert.deepEqual({ at: width, ...found }, { at: width, width, small: [], out: [], over: [] }, path);
  }
  assert.deepEqual(page.errors, []);
  await page.close();
  page = undefined;
};
const UUID = /^[0-9a-f-]{36}$/;
const TEMPLATE = "itgel: {ner}, {dun}₮ төлөх өдөр өнөөдөр ({ognoo}).";

/* --- Захиалгын жагсаалт --- */
test("захиалга: өнөөдөр төлөх хүмүүс эхэнд, дүн нь хуваарийн дутуу, нийлбэр нь мөрүүдийнхтэй тэнцүү", async () => {
  await open(leasingServer());
  await page.text("Тавиур L01GXD");
  assert.deepEqual((await boxes()).map((box) => box.code), ["Тавиур L01GXD", "Тавиур L02GXD", "Тавиур L03GXD", "Тавиур L04GXD", "Тавиур L05GXD"]);
  const now = [60000, 75332, 88666, 47500, 49666];
  const text = await body();
  for (const amount of now) assert.ok(text.includes(cash(amount)), cash(amount));
  await page.text("Өнөөдөр төлөх, 5 хүн");
  assert.ok(text.includes(cash(now.reduce((a, b) => a + b))), "нийлбэр");
  assert.ok(text.includes("46,666₮ / 320,000₮"), "үндсэнээс төлсөн");
  // Эхний ачаалалд өмнөхөөс олон хүсэлт явахгүй.
  await page.text("5 хүнд илгээх");
  assert.deepEqual(asked(), ["/leasing/orders", "/leasing/orders/summary", "/leasing/settings"]);
  assert.deepEqual(sent("GET", "/leasing/orders").map((r) => r.query), ["?goods=pay_due_today&page=1&pageSize=30"]);
});

test("шүүлт, хайлт, захиалга URL-д; буцахад жагсаалт, байрлал, хассан сонголт хэвээр, дахин татахгүй", async () => {
  await open(leasingServer({ orders: dueMany(12) }), "?q=PH-L");
  await page.text("Тавиур L12GXD");
  await pick("Тавиур L03GXD");
  await page.eval(() => window.scrollTo(0, 300));
  const lists = sent("GET", "/leasing/orders").length;
  await openRow("Тавиур L07GXD");
  await page.text("Төлөлтийн хуваарь");
  assert.equal(await query("order"), "l7");
  assert.equal(await query("q"), "PH-L");
  await page.eval(() => history.back());
  await page.text("Тавиур L12GXD");
  await page.waitFor("байрлал", () => window.scrollY === 300);
  assert.equal(sent("GET", "/leasing/orders").length, lists);
  assert.deepEqual((await boxes()).filter((box) => !box.on).map((box) => box.code), ["Тавиур L03GXD"], "хасаж байсан хүн буцаж сонгогдохгүй");
  await tab("Төлөлт", "Ирээгүй");
  await page.waitFor("URL", () => new URLSearchParams(location.search).get("goods") === "not_arrived");
});

test("захиалгыг шууд нээхэд зөвхөн түүний хүсэлт явна", async () => {
  await open(leasingServer(), "?order=l1");
  await page.text("Төлөлтийн хуваарь");
  await page.settled();
  assert.deepEqual(asked(), ["/leasing/orders/l1", "/leasing/orders/l1/payments", "/leasing/orders/l1/qpay", "/leasing/orders/l1/qpay/payments"]);
});

test("шүүлт солигдож байхад хуучин мөрөнд юу ч хийх боломжгүй, хожуу хариу шинийг дарахгүй", async () => {
  const server = leasingServer();
  server.slow = (path, q) => (path === "/leasing/orders" && q.get("goods") === "pay_overdue" ? 900 : 0);
  await open(server);
  await page.text("5 хүнд илгээх");
  await tab("Төлөлт", "Хоцорсон");
  await page.waitFor("түгжигдсэн", () => [...document.querySelectorAll('main input[aria-label*="Тавиур "]')].every((e) => e.disabled && !e.checked));
  assert.ok((await body()).includes("Тавиур L01GXD"), "жагсаалт анивчиж хоосрохгүй");
  assert.ok(await page.eval(() => [...document.querySelectorAll("main button")].some((e) => e.disabled && e.innerText.includes("Хүн сонгоно уу"))), "илгээх товч");
  await tab("Төлөлт", "Ирээгүй");
  await page.text("Тавиур L06GXD");
  await sleep(1_000);
  assert.ok(!(await body()).includes("Тавиур L07GXD"), "хуучин шүүлтийн хариу");
  assert.deepEqual(writes(), []);
});

test("шүүлтээ солиод хариу ирэхээс өмнө буцаахад жагсаалт түгжээтэй үлдэхгүй", async () => {
  const server = leasingServer();
  server.slow = (path, q) => (path === "/leasing/orders" && q.get("goods") === "pay_overdue" ? 2_000 : 0);
  await open(server);
  await page.text("5 хүнд илгээх");
  await tab("Төлөлт", "Хоцорсон");
  await page.text("Хүн сонгоно уу");
  await page.eval(() => history.back());
  await page.text("5 хүнд илгээх");
  assert.ok((await boxes()).every((box) => box.on && !box.off));
});

test("30-аас олон: цааш үзэхэд хассан хүн буцаж сонгогдохгүй, нийлбэрийг бүтэн ачаалсны дараа л хэлнэ", async () => {
  await open(leasingServer({ orders: dueMany(65) }));
  await page.text("30 хүнд илгээх");
  assert.ok(!(await body()).includes("Өнөөдөр төлөх, "), "дутуу жагсаалтын нийлбэр");
  await pick("Тавиур L02GXD");
  await page.text("29 хүнд илгээх");
  await page.press("Цааш үзэх, 35 үлдсэн");
  await page.text("59 хүнд илгээх");
  await page.ready("Цааш үзэх, 5 үлдсэн");
  await page.press("Цааш үзэх, 5 үлдсэн");
  await page.text("64 хүнд илгээх");
  await page.text("Өнөөдөр төлөх, 65 хүн");
  assert.deepEqual((await boxes()).filter((box) => !box.on).map((box) => box.code), ["Тавиур L02GXD"]);
});

test("250 мөртэй жагсаалтад сонголт саатахгүй", async () => {
  const server = leasingServer({ orders: dueMany(250) });
  const { api } = server;
  server.api = (entry) => api(entry.path === "/leasing/orders" ? { ...entry, query: "?goods=pay_due_today&page=1&pageSize=250" } : entry);
  await open(server);
  await page.text("250 хүнд илгээх");
  const took = await page.eval(() => new Promise((done) => {
    const start = performance.now();
    document.querySelector('input[aria-label*="Тавиур L20GXD,"]').click();
    requestAnimationFrame(() => requestAnimationFrame(() => done(performance.now() - start)));
  }));
  await page.text("249 хүнд илгээх");
  assert.ok(took < 200, `${Math.round(took)} мс`);
});

/* --- Төлбөр сануулах SMS --- */
test("сануулга: эцсийн бичвэрийг харж батална, 5 даралт нэг илгээлт, хүсэлтийн бие өмнөхтэй ижил", async () => {
  const server = leasingServer();
  await open(server);
  await page.text("5 хүнд илгээх");
  await pick("Тавиур L04GXD");
  server.delay = 250;
  await page.press("4 хүнд илгээх", 5);
  await page.text("4 дугаарт SMS илгээх үү?");
  const shown = await page.eval(() => document.querySelector("dialog[open]").innerText);
  assert.match(shown, /4 хүн, 4 дугаар, 4 SMS\. Үнэ нь манай системд бүртгэлгүй/);
  for (const phone of ["9920-0001", "9920-0002", "9920-0003", "9920-0005"]) assert.ok(shown.includes(phone), phone);
  assert.ok(shown.includes("itgel: Э. Анужин, 60,000₮ төлөх өдөр өнөөдөр"), shown);
  assert.deepEqual(server.sentSms, [], "батлахаас өмнө явахгүй");
  await page.press("Болих");
  await page.waitFor("цонх хаагдсан", () => !document.querySelector("dialog[open]"));
  assert.equal(sent("POST", "/leasing/orders/sms-reminders").length, 0);

  await page.press("4 хүнд илгээх");
  await page.press("Тийм, 4 дугаарт илгээх", 5);
  await page.text("4 хүнд илгээсэн");
  const ids = ["l1", "l2", "l3", "l5"];
  assert.deepEqual(sent("POST", "/leasing/orders/sms-reminders/preview").map((r) => r.body), [{ kind: "due_today", orderIds: ids, template: TEMPLATE }, { kind: "due_today", orderIds: ids, template: TEMPLATE }]);
  const [send, ...again] = sent("POST", "/leasing/orders/sms-reminders").map((r) => r.body);
  assert.deepEqual(again, []);
  assert.deepEqual({ ...send, previewToken: null, sendKey: null }, { kind: "due_today", orderIds: ids, template: TEMPLATE, previewToken: null, sendKey: null });
  assert.match(send.sendKey, UUID);
  assert.deepEqual(server.sentSms.map((row) => row.id), ids);
  // Явсан хүмүүс сонголтоос гарна.
  await page.text("Хүн сонгоно уу");
});

test("илгээлтийн хариу тасарвал алдаа цонхон дотроо, дахин илгээхэд нэг хүнд нэг л мессеж", async () => {
  const server = leasingServer({ orders: dueMany(20) });
  await open(server, "", PHONE);
  await page.press("20 хүнд илгээх");
  await page.text("20 дугаарт SMS илгээх үү?");
  // Хоёр дахь багцын мессеж явсан ч хариу нь ирсэнгүй.
  const { api } = server;
  let chunk = 0;
  server.api = null;
  server.fail = null;
  const drop = (entry) => { const reply = api(entry); return entry.path === "/leasing/orders/sms-reminders" && (chunk += 1) === 2 ? { drop: true } : reply; };
  await page.close();
  await open({ api: drop }, "", PHONE);
  await page.press("20 хүнд илгээх");
  await page.press("Тийм, 20 дугаарт илгээх");
  await alerts("8 / 20 дугаарын хүсэлт дууссан");
  assert.equal(server.sentSms.length, 16);
  // Цонхоо хаагаад дахин эхэлсэн ч түлхүүр нь хэвээр.
  await page.press("Болих");
  await page.press("20 хүнд илгээх");
  await page.press("Тийм, 20 дугаарт илгээх");
  await page.text("20 хүнд илгээсэн");
  assert.equal(server.sentSms.length, 20);
  assert.equal(new Set(server.sentSms.map((row) => row.id)).size, 20, "хоёр удаа явсан хүн алга");
});

test("илгээж байхад цонх хаагдахгүй; буцах товчоор таб солигдвол илгээлт дуусаж, хоосон цонх үлдэхгүй", async () => {
  const server = leasingServer();
  await open(server);
  await page.text("5 хүнд илгээх");
  await tab("Төлөлт", "Хоцорсон");
  await page.press("2 хүнд илгээх");
  await page.text("2 дугаарт SMS илгээх үү?");
  server.delay = 900;
  await page.press("Тийм, 2 дугаарт илгээх");
  await page.text("SMS илгээж байна: 0 / 2");
  await page.key("Escape");
  await sleep(100);
  assert.ok(await page.eval(() => Boolean(document.querySelector("dialog[open]"))), "Escape хаахгүй");
  await page.eval(() => history.back());
  await page.text("2 хүнд илгээсэн");
  assert.equal(server.sentSms.length, 2);
  assert.equal(await page.eval(() => document.querySelectorAll("dialog[open]").length), 0);
  await page.text("5 хүнд илгээх");
});

test("сервер татгалзвал мессеж явахгүй, шалтгаан нь товчны дэргэд, сонголт хэвээр", async () => {
  const server = leasingServer();
  await open(server);
  await page.text("5 хүнд илгээх");
  server.fail = refused("Мессеж өөрчлөгдсөн. Дахин шалгана уу.");
  await page.press("5 хүнд илгээх");
  await alerts("Мессеж өөрчлөгдсөн. Дахин шалгана уу.");
  assert.ok(await page.eval(() => Boolean(document.querySelector('[aria-label="SMS сануулах"] [role="alert"]'))), "SMS картан дотор");
  server.fail = null;
  await page.press("5 хүнд илгээх");
  await page.text("5 дугаарт SMS илгээх үү?");
  server.fail = refused("Хүлээн авагч өөрчлөгдсөн.");
  await page.press("Тийм, 5 дугаарт илгээх");
  await page.waitFor("цонхон доторх алдаа", () => document.querySelector('dialog[open] [role="alert"]')?.innerText.includes("Хүлээн авагч өөрчлөгдсөн."));
  assert.deepEqual(server.sentSms, []);
});

test("нэг хүнд тусад нь засах: зөвхөн өөрчилсөн бичвэр overrides-д, дараагийн удаа засагдахгүй", async () => {
  const server = leasingServer();
  await open(server, "?goods=pay_overdue");
  await page.text("2 хүнд илгээх");
  await press("Тавиур L07GXD мессеж харах");
  await set("dialog[open] textarea", "Тусгай мессеж");
  await page.press("Тохируулах");
  await page.text("Зассан мессеж");
  await page.press("2 хүнд илгээх");
  await page.waitFor("тусгай бичвэр", () => document.querySelector("dialog[open]")?.innerText.includes("Тусгай мессеж"));
  await page.press("Тийм, 2 дугаарт илгээх");
  await page.text("2 хүнд илгээсэн");
  const overrides = [{ orderId: "l7", text: "Тусгай мессеж" }];
  assert.deepEqual([sent("POST", "/leasing/orders/sms-reminders/preview")[0].body.overrides, sent("POST", "/leasing/orders/sms-reminders")[0].body.overrides], [overrides, overrides]);
  await press("Тавиур L07GXD мессеж харах");
  await page.text("Энэ хүнд аль хэдийн зассан");
  assert.equal(await page.eval(() => document.querySelectorAll("dialog[open] textarea").length), 0);
});

test("загвар: хадгалахад зөвхөн тэр талбар явна, алдаа гарвал бичсэн нь хэвээр, хайлтад арилахгүй", async () => {
  const server = leasingServer();
  await open(server, "?goods=arrived_unpaid");
  await page.text("Тавиур L07GXD");
  await page.press("Загвар засах");
  await set("dialog[open] textarea", "Шинэ загвар {ner} {dun}");
  server.fail = { drop: true };
  await page.press("Загвар хадгалах");
  await page.waitFor("алдаа", () => Boolean(document.querySelector('dialog[open] [role="alert"]')));
  assert.equal(await page.eval(() => document.querySelector("dialog[open] textarea").value), "Шинэ загвар {ner} {dun}");
  server.fail = null;
  // Хадгалаагүй загвар зөвхөн энэ удаа: бичвэр шинэчлэгдэнэ, хайлт бичвэрийг арилгахгүй.
  await page.press("Зөвхөн энэ удаа хэрэглэх");
  await page.waitFor("жишээ мессеж", () => document.querySelector('[aria-label="SMS сануулах"]').innerText.includes("Шинэ загвар Г. Содон 328,000"));
  await set('main input[placeholder^="Нэр, утас"]', "Содон");
  await page.waitFor("хайлт", () => document.querySelectorAll("tbody tr").length === 1);
  assert.ok((await body()).includes("Шинэ загвар Г. Содон"));
  await page.press("Загвар засах");
  await page.press("Загвар хадгалах");
  await page.waitFor("хадгалсан", () => [...document.querySelectorAll("dialog[open] button")].some((e) => e.innerText === "Хаах"));
  assert.deepEqual(sent("PATCH", "/leasing/settings").map((r) => r.body), [{ smsArrivedUnpaid: "Шинэ загвар {ner} {dun}" }, { smsArrivedUnpaid: "Шинэ загвар {ner} {dun}" }]);
});

test("загвар ачаалаагүй бол илгээх боломжгүй, дахин оролдоно", async () => {
  const server = leasingServer();
  server.settingsFail = { status: 503, body: { error: { code: "DOWN", message: "Сервер завгүй байна." } } };
  await open(server);
  await alerts("Сервер завгүй байна.");
  await page.eval(() => [...document.querySelectorAll("main button")].find((e) => e.innerText.includes("5 хүнд илгээх")).click());
  assert.deepEqual(writes(), []);
  server.settingsFail = null;
  await page.press("Дахин оролдох");
  await page.waitFor("бэлэн", () => [...document.querySelectorAll("main button")].some((e) => e.innerText.includes("5 хүнд илгээх") && !e.disabled));
});

test("бэлэн борлуулалт, утасгүй хүнд сануулга явахгүй; нэг хүний хоёр захиалга хоёр мессеж гэж хэлнэ", async () => {
  const both = { id: "c5", name: "Р. Уянга", phone: "99200005", email: null };
  await open(leasingServer({ orders: [lease(1, 13, "ARRIVED", 300000, 0, { customer: both }), lease(2, 5, "ARRIVED", 200000, 0, { customer: both }), lease(3, 5, "ARRIVED", 200000, 0, { customer: { ...both, id: "c6", phone: null } }), resale(4, 2, "ARRIVED", 100000, 0)] }), "?goods=arrived_unpaid");
  await page.text("1 хүнд 2 мессеж илгээх");
  await page.text("2 захиалгад SMS илгээхгүй");
  assert.deepEqual((await boxes()).map((box) => box.off), [false, false, true, true]);
});

/* --- Нэг захиалга --- */
test("нэг захиалга: хуваарь, үлдэгдэл, төлсөн; дэлгүүрийн данс, бөөн төлөв харагдахгүй", async () => {
  await open(leasingServer(), "?order=l1");
  await page.text("Төлөлтийн хуваарь");
  const text = await body();
  for (const line of ["Шимтгэл 12%", "Эхний төлөлт", "Дараагийн төлөлт", "Сүүлийн төлөлт", "Өнөөдөр төлөх ёстой", "46,666₮ төлсөн, 60,000₮ дутуу", "бараа ирэхэд", "Үндсэн 320,000₮-өөс 46,666₮ төлсөн", "273,334₮", "Хэрэглэгч авахгүй болсон бол", "Каргог Итгэлийн QPay-ээр тусад нь төлнө"]) assert.ok(text.includes(line), line);
  for (const line of ["Төлбөр бүртгэх", "Баталгаажуулах", "Холбоос дутуу"]) assert.ok(!text.includes(line), line);
  assert.ok(!page.requests.some((r) => r.path.startsWith("/admin/") && r.path !== "/admin/auth/me"), "дэлгүүрийн API дуудахгүй");
});

test("нэг захиалгын SMS: бичвэрийг харуулна, хариу тасарсны дараа дахин илгээхэд ижил түлхүүр", async () => {
  const server = leasingServer();
  await open(server, "?order=l1", PHONE);
  await page.press("SMS сануулах");
  await page.waitFor("бичвэр", () => document.querySelector("dialog[open] textarea")?.value.includes("60,000₮"));
  assert.deepEqual(writes(), []);
  const { api } = server;
  let first = true;
  await page.close();
  await open({ api: (entry) => { const reply = api(entry); if (entry.method === "POST" && entry.path === "/leasing/orders/l1/sms" && first) { first = false; return { drop: true, delay: 250 }; } return reply; } }, "?order=l1", PHONE);
  await page.press("SMS сануулах");
  await set("dialog[open] textarea", "Өөр бичвэр");
  await page.press("Илгээх", 5);
  await page.waitFor("алдаа", () => Boolean(document.querySelector('dialog[open] [role="alert"]')));
  assert.equal(await page.eval(() => document.querySelector("dialog[open] textarea").value), "Өөр бичвэр", "бичсэн нь хэвээр");
  await page.press("Илгээх");
  await page.waitFor("цонх хаагдсан", () => !document.querySelector("dialog[open]"));
  const sends = sent("POST", "/leasing/orders/l1/sms").map((r) => r.body);
  assert.equal(sends.length, 2);
  assert.equal(sends[0].sendKey, sends[1].sendKey);
  assert.deepEqual({ kind: sends[1].kind, text: sends[1].text }, { kind: "pay_reminder", text: "Өөр бичвэр" });
  assert.equal(server.sentSms.length, 1);
  assert.deepEqual(sent("POST", "/leasing/orders/l1/sms/preview")[0].body, { text: "Өөр бичвэр" });
});

test("буцаалт: асууна, 5 даралт нэг бүртгэл, хариу тасарсан бол шинэ дүнг нь харуулж давхар бүртгэхгүй", async () => {
  const server = leasingServer();
  await open(server, "?order=l1");
  const fill = async () => {
    await page.press("Буцаалт бүртгэх");
    await field("Буцаасан дүн", "40000");
    await field("Шалтгаан", "Авахгүй болсон");
    await page.press("Үргэлжлүүлэх");
    await page.text("40,000₮ буцаасныг бүртгэх үү?");
  };
  await fill();
  assert.deepEqual(writes(), []);
  server.delay = 250;
  await page.press("Тийм, бүртгэх", 5);
  await page.text("Буцаалт -40,000₮, дансаар");
  server.delay = 0;
  // Бичигдсэн ч хариу нь, дараагийн уншилт нь тасарсан: ижил түлхүүрээр дахин явна.
  await fill();
  Object.assign(server, { lose: 1, offline: true });
  await page.press("Тийм, бүртгэх");
  await alerts("холбогдож чадсангүй");
  server.offline = false;
  await page.press("Тийм, бүртгэх");
  await page.waitFor("нийт 80,000", () => document.body.innerText.includes("−80,000₮"));
  const saved = sent("POST", "/leasing/orders/l1/payments/refunds");
  assert.deepEqual(saved.map((r) => r.body), Array(3).fill({ amount: 40000, method: "BANK_TRANSFER", note: "Авахгүй болсон" }));
  assert.deepEqual([saved[0].key === saved[1].key, saved[1].key === saved[2].key], [false, true]);
  assert.equal(server.orders[0].refundedAmount, 80000);
});

test("бэлэн бараанд шилжүүлэх: дүнг нь харж батална, хариу тасарсан ч нэг л удаа шилжинэ", async () => {
  const server = leasingServer(), { api } = server;
  server.orders[0].qty = 2;
  let drops = 1;
  await open({ api: (entry) => { const reply = api(entry); return entry.method === "POST" && entry.path.endsWith("/ready-transfer") && drops-- > 0 ? { drop: true, delay: 250 } : reply; } }, "?order=l1", PHONE);
  await page.press("Бэлэн бараанд шилжүүлэх");
  await field("Шилжүүлэх тоо", "1");
  await page.press("Урьдчилан харах");
  await alerts("Шалтгаан, тоо, дахин борлуулах үнийг оруулна уу.");
  assert.deepEqual(writes(), []);
  await field("Шалтгаан", "Авахгүй болсон");
  await page.press("Урьдчилан харах");
  await page.text("Бэлэн бараанд шилжүүлэх үү?");
  const lines = { reason: "Авахгүй болсон", lines: [{ orderItemId: "l1-1", qty: 1, resaleUnitPrice: 160000 }] };
  assert.deepEqual(writes().map((r) => [r.path, r.body]), [["/leasing/orders/l1/ready-transfer/preview", lines]]);
  await page.press("Тийм, шилжүүлэх", 5);
  await alerts("Дахин дарахад давхар шилжихгүй.");
  assert.equal(await valueOf("Шалтгаан"), "Авахгүй болсон");
  await page.press("Тийм, шилжүүлэх");
  await page.waitFor("маягт хаагдсан", () => !document.querySelector('[aria-label="Бэлэн бараанд шилжүүлэх"]'));
  assert.equal(server.transfers.length, 1);
  assert.deepEqual(sent("POST", "/leasing/orders/l1/ready-transfer").map((r) => r.body), [lines]);
  assert.match(sent("POST", "/leasing/orders/l1/ready-transfer")[0].key ?? "", /^[\w-]{36}$/, "сервер давтан хүсэлтийг таних түлхүүр");
});

test("лизингийн QPay: шалгах, нэхэмжлэл цуцлах хүсэлт лизингийн замаар, алдаа товчны дэргэд", async () => {
  const server = leasingServer();
  server.delay = 250;
  await open(server, "?order=l1");
  await page.press("Лизингийн QPay төлбөр шалгах", 5);
  await page.text("QPay шалгалаа.");
  assert.deepEqual(writes().map((r) => [r.method, r.path]), [["POST", "/leasing/orders/l1/qpay/check"]]);
  await page.eval(() => { document.querySelector("main details summary").click(); });
  await page.press("Нэхэмжлэл цуцлах");
  server.fail = refused("Төлбөр орсон байна.");
  await page.press("Тийм, цуцлах");
  await alerts("Төлбөр орсон байна.");
  assert.deepEqual(writes().slice(1).map((r) => [r.method, r.path]), [["DELETE", "/leasing/orders/l1/qpay/invoice"]]);
});

test("бэлэн борлуулалт: төлөв солих, цуцлах эрх хэвээр, хуваарь ба сануулгагүй", async () => {
  const server = leasingServer();
  await open(server, "?order=l10");
  await page.text("578,000₮-өөс 0₮ төлсөн");
  const text = await body();
  for (const line of ["Төлөлтийн хуваарь", "SMS сануулах", "Бэлэн бараанд шилжүүлэх"]) assert.ok(!text.includes(line), line);
  // Төлөгдөөгүй захиалгыг зөвхөн үндсэн ADMIN «Захиалсан»-д оруулна.
  assert.ok(!text.includes("Захиалсан болгох"));
  await page.eval(() => document.querySelector('button[aria-label="Бусад үйлдэл"]').click());
  await page.press("Захиалга цуцлах");
  await page.press("Тийм, цуцлах");
  await page.text("Төлөв «Цуцлагдсан» боллоо.");
  assert.deepEqual(writes().map((r) => [r.method, r.path, r.body]), [["PATCH", "/leasing/orders/l10/status", { status: "CANCELLED" }]]);
  // Өөрчилсний дараа жагсаалт, тоо шинэчлэгдэнэ.
  await page.press("Захиалга");
  await page.text("5 хүнд илгээх");
  assert.equal(sent("GET", "/leasing/orders").length, 1);
});

test("цуцалсан захиалга: төлбөр нэхэхгүй, буцаагаагүй мөнгө улаанаар, буцаалт бүртгэх боломжтой", async () => {
  const server = leasingServer({ orders: [lease(1, 15, "CANCELLED", 300000, 100000)] });
  // Дэвтрийн нийлбэр цуцалсан захиалгад ч үлдэгдэл гаргадаг.
  server.orders[0].dueAmount = 200000;
  await open(server, "?order=l1");
  await page.text("Цуцлагдсан, буцаагаагүй мөнгө");
  const text = await body();
  assert.ok(text.includes("136,000₮"));
  for (const line of ["SMS сануулах", "Төлөлтийн хуваарь", "Төлбөрийн холбоос хуулах", "Үлдсэн"]) assert.ok(!text.includes(line), line);
  assert.ok(text.includes("Буцаалт бүртгэх"));
});

test("захиалга, нэг захиалга, SMS цонх бүх өргөнд багтана", async () => {
  for (const path of ["", "?goods=pay_overdue", "?goods=all"]) await fits(leasingServer({ long: true }), path, "Тавиур L07GXD".slice(0, path === "" ? 3 : 9));
  // Хамгийн урт үгтэй мөр: «Цуцлагдсан», шимтгэл дутуу, олон оронтой дүн.
  await fits(leasingServer({ long: true, orders: [lease(1, 40, "CANCELLED", 12890000, 0), lease(2, 40, "ARRIVED", 12890000, 1000), lease(3, 5, "NEW", 12890000, -400000)] }), "?goods=all", "Цуцлагдсан");
  await fits(leasingServer({ long: true }), "", "5 хүнд илгээх", async () => { await page.press("5 хүнд илгээх"); await page.text("5 дугаарт SMS илгээх үү?"); });
  await fits(leasingServer({ long: true }), "?order=l1", "Төлөлтийн хуваарь", async () => { await page.press("Бэлэн бараанд шилжүүлэх"); await page.text("Дахин борлуулах үнэ"); });
  await fits(leasingServer({ long: true, orders: [resale(9, 1, "CONFIRMED", 12890000, 2890000, { refundedAmount: 90000 })] }), "?order=l9", "Мөнгө буцаасан бол");
});

/* --- Өнөөдрийн ажил --- */
test("өнөөдрийн ажил: төлөлтийн үлдсэн дүн, сануулах товч, захиалга руу холбоос; нэмэлт хүсэлтгүй", async () => {
  const server = leasingServer();
  server.orders.push(lease(11, 5, "CONFIRMED", 300000, 100000));
  await open(server, "/today");
  await page.text("Өнөөдөр төлөгдөх ёстой");
  await page.text("Өнөөдөр орсон төлбөр 142,000₮");
  await sleep(200);
  assert.deepEqual(asked(), ["/leasing/work/today"]);
  await openCard("Өнөөдөр төлөгдөх ёстой");
  await page.text("Тавиур L05GXD");
  const row = (code) => page.eval((name) => [...document.querySelectorAll("main li")].find((e) => e.innerText.includes(name)).innerText, code);
  assert.match(await row("Тавиур L01GXD"), /46,666₮ төлсөн[^]*60,000₮/, "хуваарийн дүн биш, үлдсэн нь");
  assert.match(await row("Тавиур L11GXD"), /өнөөдрийнхөө төлөлтийг төлсөн/);
  assert.equal(await query("card"), "due_today");
  await page.press("SMS сануулах");
  await page.text("5 хүнд илгээх");
  assert.equal(await query("goods"), "pay_due_today");
  await page.eval(() => history.back());
  await page.text("Тавиур L05GXD");
  await page.eval(() => [...document.querySelectorAll("main li a")][0].click());
  await page.text("Төлөлтийн хуваарь");
  assert.equal(await query("order"), "l1");
  assert.deepEqual(writes(), []);
});

test("өнөөдрийн ажил: лизингийн админыг орох эрхгүй хуудас руу заахгүй", async () => {
  const exceptions = [{ id: "e1", title: "Тавиур L02GXD", amount: 5000, label: "Зөрүүтэй төлбөр", at: new Date().toISOString(), href: "/workspace/shop/leasing-settlements?tab=exceptions" }];
  const links = () => page.eval(() => [...document.querySelectorAll('main section[aria-label] a')].map((e) => e.getAttribute("href")));
  for (const [role, settle] of [["LEASING", []], ["OWNER", Array(2).fill("/workspace/shop/leasing-settlements?tab=exceptions")]]) {
    const server = leasingServer({ role });
    server.exceptions = exceptions;
    await open(server, "/today?card=unpaid_itgel");
    await page.text("Тавиур L04GXD");
    assert.deepEqual([...new Set(await links())], ["/workspace/leasing/itgel"], role);
    await openCard("Шалгах төлбөр");
    await page.text("Зөрүүтэй төлбөр");
    assert.deepEqual(await links(), settle, role);
    await openCard("Амжилтгүй SMS");
    await page.text("Дугаар идэвхгүй");
    assert.deepEqual(await links(), ["/workspace/leasing/sms", "/workspace/leasing?order=l1"], role);
    await page.close();
  }
  page = undefined;
});

test("өнөөдрийн ажил: хожуу хариу шинэ сонголтыг дарахгүй, алдаанд дахин оролдоно", async () => {
  const server = leasingServer();
  server.slow = (path, q) => (q.get("card") === "due_today" ? 900 : 0);
  await open(server, "/today?card=due_today");
  await page.text("Өнөөдөр төлөгдөх ёстой");
  await openCard("Амжилтгүй SMS");
  await page.text("Дугаар идэвхгүй");
  await sleep(1_000);
  assert.ok(!(await body()).includes("Тавиур L05GXD"), "хуучин картын мөр");
  await page.close();
  const { api } = server;
  let down = true;
  await open({ api: (entry) => (down && entry.path === "/leasing/work/today" ? { status: 503, body: { error: { code: "DOWN", message: "Сервер завгүй байна." } } } : api(entry)) }, "/today", PHONE);
  await alerts("Сервер завгүй байна.");
  down = false;
  await page.press("Дахин оролдох");
  await page.text("Итгэлд төлөөгүй тооцоо");
  await openCard("Итгэлд төлөөгүй тооцоо");
  await page.press("Өнөөдрийн ажил");
  await page.text("Амжилтгүй SMS");
});

test("өнөөдрийн ажил бүх өргөнд багтана", async () => {
  await fits(leasingServer({ long: true }), "/today", "Өнөөдөр төлөгдөх ёстой");
  await fits(leasingServer({ long: true }), "/today?card=unpaid_itgel", LONG.product);
});

/* --- Хэрэглэгчид --- */
const crowd = (n) => Array.from({ length: n }, (_, i) => lease(i + 1, i % 20, "CONFIRMED", 300000, 0, { customer: { id: `c${i + 1}`, name: `Хүн ${i + 1}`, phone: String(99300001 + i), email: null } }));

test("хэрэглэгчид: үлдэгдэл, залгах; хайлт URL-д, хожуу хариу шинийг дарахгүй, буцаахад түгжигдэхгүй", async () => {
  const server = leasingServer();
  server.slow = (path, q) => (path === "/leasing/customers" && q.get("q") === "Анужин" ? 1_500 : 0);
  await open(server, "/customers");
  await page.text("Б. Энхээ");
  assert.deepEqual(sent("GET", "/leasing/customers").map((r) => r.query), ["?page=1&pageSize=100"]);
  const row = (name) => page.eval((who) => [...document.querySelectorAll("tbody tr")].find((e) => e.innerText.includes(who)).innerText, name);
  assert.match(await row("Г. Содон"), /328,000₮/);
  assert.match(await row("Н. Билгүүн"), /Үлдэгдэлгүй/);
  assert.ok(await page.eval(() => Boolean(document.querySelector('a[href="tel:99200002"]'))), "залгах");
  await set('main input[placeholder^="Нэр"]', "Анужин");
  await page.waitFor("URL", () => new URLSearchParams(location.search).get("q") === "Анужин");
  for (const end = Date.now() + 3_000; Date.now() < end && sent("GET", "/leasing/customers").length < 2; await sleep(30));
  await set('main input[placeholder^="Нэр"]', "");
  await page.waitFor("жагсаалт сэргэсэн", () => !document.querySelector("main [aria-busy]") && document.body.innerText.includes("Г. Содон"));
  await sleep(1_500);
  assert.ok((await body()).includes("Г. Содон"), "хожуу хариу");
  assert.equal(await page.eval(() => document.querySelectorAll("main [aria-busy]").length), 0, "түгжээтэй үлдэхгүй");
  assert.deepEqual(writes(), []);
});

test("хэрэглэгчийг нээхэд зөвхөн түүний хүсэлт, захиалга нь URL-д, буцахад дахин татахгүй", async () => {
  await open(leasingServer(), "/customers?id=c1");
  await page.text("Захиалгууд");
  await sleep(200);
  assert.deepEqual(asked(), ["/leasing/customers/c1"]);
  assert.ok(!(await body()).includes("Хадгалах"), "лизингийн админ хэрэглэгч засдаггүй");
  await press("Тавиур L01GXD нээх");
  await page.text("Төлөлтийн хуваарь");
  assert.deepEqual([await query("id"), await query("order")], ["c1", "l1"]);
  await page.eval(() => history.back());
  await page.text("Захиалгууд");
  await page.press("Хэрэглэгчид");
  await page.text("Б. Энхээ");
  await press("Г. Содон нээх");
  await page.text("Захиалгууд");
  await page.eval(() => history.back());
  await page.text("Б. Энхээ");
  assert.equal(sent("GET", "/leasing/customers").length, 1);
});

test("100-аас олон хэрэглэгчийг цааш үзнэ, хоосон ба алдаа", async () => {
  await open(leasingServer({ orders: crowd(130) }), "/customers", PHONE);
  await page.text("130 хүн.");
  await page.press("Цааш үзэх, 30 үлдсэн");
  await page.waitFor("бүгд", () => document.querySelectorAll("main li").length === 130);
  await set('main input[placeholder^="Нэр"]', "байхгүй");
  await page.text("Хэрэглэгч олдсонгүй.");
  await page.close();
  await open({ api: (entry) => (entry.path.startsWith("/leasing/customers") ? { drop: true } : leasingServer().api(entry)) }, "/customers?id=c1");
  await alerts("холбогдож чадсангүй");
});

test("хэрэглэгчид бүх өргөнд багтана", async () => {
  await fits(leasingServer({ long: true, orders: [lease(1, 40, "ARRIVED", 12890000, 1000, { customer: { id: "c1", name: "Р. Уянга", phone: "99200001", email: "maa-ash-urt-hayag-tsahim-shuudan@example.test" } }), lease(2, 5, "CONFIRMED", 300000, 0)] }), "/customers", "Захиалгын дүн");
  await fits(leasingServer({ long: true }), "/customers?id=c7", "Захиалгууд");
});

/* --- Борлуулалт --- */
test("борлуулалт: нийлбэр, төлбөрийн байдал, өөрийн захиалга руу холбоос; нэмэлт хүсэлтгүй", async () => {
  await open(leasingServer(), "/sales");
  await page.text("Тавиур S09WKN");
  await page.text("зарах боломжтой 5");
  assert.deepEqual(page.requests.filter((r) => r.path.startsWith("/leasing/")).map((r) => r.path + r.query).sort(), ["/leasing/finance/ready/sales?page=1&pageSize=50", "/leasing/finance/ready/stock"]);
  const totals = await page.eval(() => document.querySelector('[aria-label="Нийлбэр"]').innerText.replace(/\s+/g, " "));
  assert.equal(totals, "Орсон 624,000₮ Буцаасан 35,000₮ Цэвэр 589,000₮ Авах үлдэгдэл 528,000₮");
  const row = (code) => page.eval((name) => [...document.querySelectorAll("tbody tr")].find((e) => e.innerText.includes(name)).innerText.replace(/\s+/g, " "), code);
  assert.match(await row("Тавиур S09WKN"), /289,000₮ Төлсөн$/);
  assert.match(await row("Тавиур S10WKN"), /Лизингээс шилжсэн, өмнөх төлбөр 90,000₮ 250,000₮ 250,000₮ дутуу$/);
  assert.match(await row("Тавиур S11WKN"), /578,000₮ 278,000₮ дутуу Орсон 300,000₮$/i);
  assert.match(await row("Тавиур S12WKN"), /35,000₮ Буцаасан$/);
  await page.eval(() => [...document.querySelectorAll("tbody tr")].find((e) => e.innerText.includes("Тавиур S09WKN")).querySelector("a").click());
  await page.text("289,000₮-өөс 289,000₮ төлсөн");
  assert.equal(await query("order"), "l9");
});

test("борлуулалтын шүүлт URL-д: хуудас эхэндээ буцна, хожуу хариу шинийг дарахгүй", async () => {
  const server = leasingServer({ sales: saleMany(120) });
  server.slow = (path, q) => (q.get("status") === "NEW" ? 1_000 : 0);
  await open(server, "/sales?page=3", PHONE);
  await page.waitFor("3-р хуудас", () => document.querySelectorAll("main li").length === 20);
  await page.text("Энэ хуудсыг CSV татах");
  await field("Төлөв", "NEW");
  await page.waitFor("URL", () => location.search === "?status=NEW");
  await field("Төлөв", "CONFIRMED");
  await page.waitFor("шинэ шүүлт", () => document.querySelectorAll("main li").length === 50);
  await sleep(1_100);
  assert.equal(await page.eval(() => document.querySelectorAll("main li").length), 50);
  await field("Эхлэх өдөр", ubDay(-1));
  await page.waitFor("огноогоор", () => document.querySelectorAll("main li").length < 20);
  assert.equal(await query("from"), ubDay(-1));
  await field("Дуусах өдөр", ubDay(-5));
  await page.text("Энэ шүүлтээр борлуулалт алга.");
  await page.text("Дуусах өдөр эхлэх өдрөөс өмнө байна.");
  assert.deepEqual(writes(), []);
});

test("борлуулалт: алдаанд дахин оролдоно, бүх өргөнд багтана", async () => {
  const { api } = leasingServer();
  let down = true;
  await open({ api: (entry) => (down && entry.path === "/leasing/finance/ready/sales" ? { drop: true } : api(entry)) }, "/sales");
  await alerts("холбогдож чадсангүй");
  down = false;
  await page.press("Дахин оролдох");
  await page.text("Тавиур S09WKN");
  await page.close();
  await fits(leasingServer({ long: true, sales: saleMany(120).map((row, i) => (i ? row : { ...row, refundedAmount: 40000, attributedMoney: true, unallocatedPaid: 12500000, sourceTransfer: { id: "t", sourceOrderId: "l1", paidKeptAmount: 12900000 } })) }), "/sales", LONG.name);
});

/* --- Цэс --- */
test("цэс: гол товч нь бэлэн бараа гаргах, доод цэсэнд өнөөдөр төлөх тоо, хүсэлт гаргахгүй", async () => {
  await open(leasingServer(), "", PHONE);
  await page.text("5 хүнд илгээх");
  await page.settled();
  assert.equal(await page.eval(() => document.querySelector('.bottom-nav a[href="/workspace/leasing/today"]').innerText.replace(/\s+/g, " ")), "Өнөөдөр 5");
  await page.eval(() => document.querySelector('.bottom-nav a[href="/workspace/leasing/menu"]').click());
  await page.waitFor("цэс", () => document.querySelector("main h1")?.innerText === "Цэс");
  const seen = page.requests.length;
  const links = await page.eval(() => [...document.querySelectorAll("main a")].map((e) => [e.innerText.trim(), e.getAttribute("href")]));
  assert.deepEqual(links, [["Бэлэн бараа гаргах", "/workspace/leasing/ready?new=1"], ["Хэрэглэгчид", "/workspace/leasing/customers"], ["Бэлэн бараа", "/workspace/leasing/ready"], ["Борлуулалт", "/workspace/leasing/sales"], ["Тохиргоо", "/workspace/leasing/settings"], ["Нэвтрэх утас", "/workspace/leasing/account"], ["Дэлгүүр нээх", "/"]]);
  assert.ok((await body()).includes("Т. Админ, лизингийн админ"));
  await sleep(200);
  assert.equal(page.requests.length, seen);
  assert.ok(await page.eval(() => [...document.querySelectorAll("main button")].some((e) => e.innerText.includes("Гарах"))));
  await page.close();
  await fits(leasingServer(), "/menu", "Гарах");
});

/* --- Эрх --- */
test("эрх: OWNER лизингийн порталыг нээнэ, ADMIN, STAFF, хэрэглэгч орохгүй", async () => {
  await open(leasingServer({ role: "OWNER" }), "?order=l1");
  await page.text("Төлөлтийн хуваарь");
  for (const button of ["SMS сануулах", "Буцаалт бүртгэх", "Бэлэн бараанд шилжүүлэх"]) assert.ok((await body()).includes(button), button);
  for (const role of ["ADMIN", "STAFF"]) {
    await page.close();
    await open(leasingServer({ role }));
    await page.waitFor(`${role} дэлгүүр рүү`, () => location.pathname.startsWith("/workspace/shop"));
    assert.deepEqual(page.requests.filter((r) => r.path.startsWith("/leasing/")), [], role);
  }
});
