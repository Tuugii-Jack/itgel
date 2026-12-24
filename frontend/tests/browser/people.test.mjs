/** Хэрэглэгчид, тайлан, архив, лизингийн тооцоо: ADMIN, STAFF хоёр эрхээр. Сервер хуурамч. Эхлээд `npm run build`. */
import assert from "node:assert/strict";
import { after, afterEach, before, test } from "node:test";
import { launchChrome, sleep } from "../helpers/chrome.mjs";
import { copyBuild, startNext } from "../helpers/nextServer.mjs";
import { ADMIN, LONG } from "./admin.mjs";
import { monthKeys, peopleServer, personOf, ubDay } from "./people.mjs";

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
  page = await chrome.newPage({ origin: web.origin, api: server.api, ...ADMIN, ...size });
  await page.goto(path.startsWith("/workspace") ? path : SHOP + path);
};
const body = () => page.eval(() => document.body.innerText);
const sent = (method, path) => page.requests.filter((r) => r.method === method && r.path === path);
const writes = () => page.requests.filter((r) => r.method !== "GET");
const asked = () => page.requests.map((r) => r.path).filter((path) => path !== "/admin/auth/me").sort();
const gone = (text) => page.waitFor(`«${text}» алга болох`, (t) => !document.body.innerText.includes(t), text);
const nearby = (text) => page.waitFor(`«${text}» алдаа`, (t) => [...document.querySelectorAll('main [role="alert"]')].some((e) => e.innerText.includes(t)), text);
/** Дэлгэц уншигчидын нэрээр: олон «Нээх» дундаас яг тэрийг. */
const press = (label) => page.waitFor(label, (name) => { const found = document.querySelector(`main [aria-label="${name}"]`); if (!found || found.disabled) return false; found.click(); return true; }, label);
/** Гарчгаар нь олсон талбар. */
const field = (label, value) => page.waitFor(`талбар «${label}»`, ([name, text]) => {
  const input = [...document.querySelectorAll("label")].find((e) => e.getClientRects().length && e.innerText.trim().startsWith(name))?.querySelector("input, textarea, select");
  if (!input || input.disabled) return false;
  Object.getOwnPropertyDescriptor(input.constructor.prototype, "value").set.call(input, text);
  input.dispatchEvent(new Event(input.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
  return true;
}, [label, value]);
const valueOf = (label) => page.eval((name) => [...document.querySelectorAll("label")].find((e) => e.innerText.trim().startsWith(name))?.querySelector("input, textarea, select")?.value, label);
const type = (placeholder, value) => page.waitFor(placeholder, ([start, text]) => {
  const input = document.querySelector(`main input[placeholder*="${start}" i]`);
  if (!input) return false;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, text);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  return true;
}, [placeholder, value]);
const tab = (nav, name) => page.waitFor(`таб «${name}»`, ([label, start]) => { const found = [...document.querySelectorAll(`nav[aria-label="${label}"] button`)].find((e) => e.innerText.replace(/\s+/g, " ").trim().startsWith(start)); found?.click(); return Boolean(found); }, [nav, name]);
const refused = { status: 409, body: { error: { code: "CONFLICT", message: "Энэ утас өөр бүртгэлтэй." } } };
/** Дэлгэц бүрийн өргөнд: хуудас яг өргөнтэй, утсанд хүснэгтгүй, 14px-ээс жижиг бичвэргүй. */
const fits = async (server, path, text, widths = [320, 360, 390, 768, 1280, 1440]) => {
  for (const width of widths) {
    await open(server, path, { width, height: 860 });
    await page.text(text);
    const found = await page.eval(() => ({
      width: document.documentElement.scrollWidth, tables: document.querySelectorAll("main table").length,
      small: [...document.querySelectorAll("main *")].filter((e) => e.children.length === 0 && e.textContent.trim() && e.getClientRects().length && !e.closest(".slant-end") && parseFloat(getComputedStyle(e).fontSize) < 14).map((e) => e.textContent.trim().slice(0, 20)),
      // Гүйдэг мөрнөөс (таб) бусад зүйл дэлгэцээс гарахгүй.
      out: [...document.querySelectorAll("main li, main section, main article, main td, main form")].filter((e) => e.getClientRects().length && e.getBoundingClientRect().right > innerWidth + 0.5).map((e) => e.innerText.slice(0, 30)),
    }));
    assert.deepEqual({ at: width, ...found }, { at: width, width, tables: width < 1024 ? 0 : found.tables, small: [], out: [] }, path);
    assert.deepEqual(page.errors, []);
    await page.close();
  }
  page = undefined;
};

/* --- Хэрэглэгчид --- */
test("хэрэглэгчид: хожуу ирсэн хариу шинэ хайлтыг дарж бичихгүй, хайлт ба шүүлт URL-д", async () => {
  const server = peopleServer();
  server.slow = (path, query) => (path === "/admin/customers" && query.get("q") === "Болор" ? 1_500 : 0);
  await open(server, "/customers");
  await page.text("Н. Билгүүн");
  await type("и-мэйл", "Болор");
  await page.waitFor("удаан хайлт явсан", () => location.search.includes("q="));
  for (const end = Date.now() + 4_000; Date.now() < end && !page.requests.some((r) => decodeURIComponent(r.query).includes("q=Болор")); await sleep(30));
  await type("и-мэйл", "Анужин");
  await gone("Н. Билгүүн");
  await page.text("Э. Анужин");
  await sleep(1_700);
  assert.ok(!(await body()).includes("Б. Болор"), "хуучин хайлтын хариу");
  assert.equal(new URLSearchParams(await page.eval(() => location.search)).get("q"), "Анужин");
  await tab("Хэрэглэгчийн шүүлт", "Утас баталгаажаагүй");
  await page.waitFor("шүүлт URL-д", () => location.search.includes("phone=unverified"));
  assert.deepEqual(writes(), []);
});

test("хэрэглэгчийг шууд нээхэд зөвхөн түүний хүсэлт явна, жагсаалт нь буцахад л татагдана", async () => {
  await open(peopleServer(), "/customers?id=c1");
  await page.text("Захиалга нэмэх");
  await sleep(300);
  assert.deepEqual(asked(), ["/admin/customers/c1"]);
  await page.press("Хэрэглэгчид");
  await page.text("Н. Билгүүн");
  assert.equal(sent("GET", "/admin/customers").length, 1);
  // Жагсаалтаас нээгээд буцахад дахин татахгүй, байрлал хэвээр.
  await press("О. Сувд нээх");
  await page.text("Захиалга нэмэх");
  assert.match(await page.eval(() => location.search), /id=c6/);
  await page.eval(() => history.back());
  await page.text("Н. Билгүүн");
  assert.equal(sent("GET", "/admin/customers").length, 1);
});

test("100-аас олон хэрэглэгчийг цааш үзнэ, тоо нь аль хэсгийнх болохыг хэлнэ", async () => {
  await open(peopleServer({ people: Array.from({ length: 240 }, (_, i) => personOf(i)) }), "/customers");
  await page.text("9910-0099");
  assert.ok(!(await body()).includes("9910-0100"));
  await page.press("Цааш үзэх, 140 үлдсэн");
  await page.text("9910-0199");
  await page.press("Цааш үзэх, 40 үлдсэн");
  await page.text("9910-0239");
  assert.deepEqual(sent("GET", "/admin/customers").map((r) => new URLSearchParams(r.query).get("page") ?? "1"), ["1", "2", "3"]);
});

test("и-мэйлгүй хэрэглэгчийг засаж болно: зөвхөн өөрчилсөн зүйл явна", async () => {
  const server = peopleServer();
  await open(server, "/customers?id=c0");
  await page.text("Захиалга нэмэх");
  if (!(await page.eval(() => [...document.querySelectorAll("label")].some((e) => e.getClientRects().length && e.innerText.startsWith("Нэр"))))) await tab("Ажлын хэсэг", "Мэдээлэл засах");
  server.delay = 250;
  await field("Нэр", "Б. Болормаа");
  await page.press("Хадгалах", 5);
  await page.waitFor("шинэ нэр", () => document.querySelector("h1").innerText === "Б. Болормаа");
  assert.deepEqual(writes().map((r) => r.body), [{ name: "Б. Болормаа" }]);
});

test("данс, хаяг хэсгээрээ бүтнээрээ явна: хоёр ажилтны бичсэн нь холилдохгүй", async () => {
  const server = peopleServer();
  await open(server, "/customers?id=c1");
  await page.text("Захиалга нэмэх");
  await field("Дансны дугаар", "5099887766");
  await field("Хороо", "7-р хороо");
  // Өөр ажилтан энэ хооронд нэрийг нь зассан.
  server.people[1].name = "Э. Анужин-Эрдэнэ";
  await page.press("Хадгалах");
  await page.waitFor("шинэ нэр харагдана", () => document.querySelector("h1").innerText === "Э. Анужин-Эрдэнэ");
  assert.deepEqual(writes().map((r) => r.body), [{ district: "Хан-Уул", khoroo: "7-р хороо", addressText: "12-р байр, 40 тоот", bankName: "Хаан банк", bankAccountNumber: "5099887766", bankAccountName: "Э. Анужин" }]);
  assert.equal(server.people[1].name, "Э. Анужин-Эрдэнэ", "нөгөө ажилтны зассан нэр хэвээр");
});

test("нэвтрэх утас солих: асууна, алдаа товчны дэргэд, бичсэн нь хэвээр", async () => {
  const server = peopleServer();
  await open(server, "/customers?id=c1", PHONE);
  await page.text("Захиалга нэмэх");
  await field("Утас", "88001122");
  await field("Нэр", "Шинэ нэр");
  await page.press("Хадгалах");
  await page.text("Нэвтрэх утсыг солих уу?");
  assert.deepEqual(writes(), []);
  server.fail = refused;
  server.delay = 250;
  await page.press("Тийм, солих", 5);
  await nearby("Энэ утас өөр бүртгэлтэй.");
  assert.equal(writes().length, 1);
  assert.equal(await valueOf("Утас"), "88001122");
  assert.equal(await valueOf("Нэр"), "Шинэ нэр");
  server.fail = { drop: true };
  await page.press("Тийм, солих");
  await nearby("холбогдож чадсангүй");
  assert.equal(await valueOf("Нэр"), "Шинэ нэр");
  server.fail = null;
  await page.press("Тийм, солих");
  await page.text("8800-1122");
  await gone("Нэвтрэх утсыг солих уу?");
  assert.deepEqual(writes().at(-1).body, { name: "Шинэ нэр", phone: "88001122" });
});

test("баталгаажаагүй утсыг хадгалбал нэвтэрдэг болно: тайлбар нь бичээстэй, утас нь хамт явна", async () => {
  await open(peopleServer(), "/customers?id=c4");
  await page.text("Захиалга нэмэх");
  await page.text("Баталгаажаагүй. Хадгалбал энэ дугаараар нэвтэрдэг болно");
  await page.press("Хадгалах");
  await gone("Баталгаажаагүй. Хадгалбал");
  assert.deepEqual(writes().map((r) => r.body), [{ phone: "99100004" }]);
});

test("хэрэглэгчийн захиалгыг нээгээд буцахад бичиж байсан зүйл хэвээр, захиалга нь URL-д", async () => {
  const server = peopleServer();
  await open(server, "/customers?id=c1");
  await page.text("Захиалга нэмэх");
  await field("Нэр", "Бичиж байсан");
  server.orders.push({ ...server.people[1].orders[0], customer: { id: "c1", name: "Э. Анужин", phone: "99100001", email: null } });
  await press("PH-010ABC нээх");
  await page.text("Дансаар орсон бол");
  assert.match(await page.eval(() => location.search), /id=c1.*order=o10/);
  await page.eval(() => history.back());
  await page.text("Захиалга нэмэх");
  assert.equal(await valueOf("Нэр"), "Бичиж байсан");
  assert.equal(sent("GET", "/admin/customers/c1").length, 1, "юу ч өөрчлөөгүй бол дахин татахгүй");
});

test("дутуу төлбөртэй захиалгын шүүлт URL-д, цуцлагдсан нь дутуу биш", async () => {
  await open(peopleServer(), "/customers?id=c2");
  await page.text("PH-021ABC");
  await page.text("PH-022ABC");
  await tab("Захиалгын шүүлт", "Дутуу төлбөртэй");
  await gone("PH-021ABC");
  assert.ok((await body()).includes("PH-020ABC"));
  assert.ok(!(await body()).includes("PH-022ABC"), "цуцлагдсан захиалга");
  assert.match(await page.eval(() => location.search), /orders=due/);
});

test("хэрэглэгч нэмэх: 5 даралт нэг хүсэлт, алдаа гарвал бичсэн нь хэвээр", async () => {
  const server = peopleServer();
  server.delay = 250;
  await open(server, "/customers");
  await page.text("Н. Билгүүн");
  await page.press("Хэрэглэгч нэмэх");
  await field("И-мэйл", "user1@example.test");
  await field("Нэр", "Шинэ хүн");
  await page.press("Үүсгэх", 5);
  await nearby("Энэ и-мэйлээр бүртгэл байна.");
  assert.equal(writes().length, 1);
  assert.equal(await valueOf("Нэр"), "Шинэ хүн");
  await field("И-мэйл", "new@example.test");
  await page.press("Үүсгэх", 5);
  await page.waitFor("шинэ хэрэглэгч нээгдсэн", () => location.search.includes("id=c900") && document.querySelector("h1").innerText === "Шинэ хүн");
  assert.deepEqual(writes().map((r) => r.body), ["user1", "new"].map((at) => ({ email: `${at}@example.test`, name: "Шинэ хүн", phone: null, emailVerified: true })));
});

test("STAFF хэрэглэгчийг харна: данс, нийт орлого, засах, нэмэх үйлдэлгүй", async () => {
  const hidden = ["Хэрэглэгч нэмэх", "Захиалга нэмэх", "Хадгалах", "Данс", "данс", "Банк", "Дундаж", "Тайлан", "Архив", "Лизингийн тооцоо"];
  const check = async (where) => { const text = await body(); for (const word of hidden) assert.ok(!text.includes(word), `${where}: ${word}`); };
  await open(peopleServer({ role: "STAFF" }), "/customers");
  await page.text("Н. Билгүүн");
  await check("жагсаалт");
  await page.goto(`${SHOP}/customers?id=c1`);
  await page.text("PH-010ABC");
  await page.text("12-р байр, 40 тоот");
  await check("нэг хэрэглэгч");
  assert.equal(await page.eval(() => document.querySelectorAll("main input").length), 0);
  for (const path of ["reports", "archive", "leasing-settlements"]) {
    await page.goto(`${SHOP}/${path}`);
    await page.waitFor(`${path} буцаагдсан`, (p) => location.pathname !== `/workspace/shop/${p}` && location.pathname.startsWith("/workspace/shop"), path);
  }
  assert.deepEqual(page.requests.filter((r) => r.method !== "GET" || /reports|archive|leasing-settlements/.test(r.path)), []);
});

test("хэрэглэгчид бүх өргөнд: урт нэртэй ч хуудас өргөсөхгүй", async () => {
  const server = peopleServer({ long: true });
  await fits(server, "/customers", LONG.name);
});

test("нэг хэрэглэгч бүх өргөнд: урт нэртэй ч хуудас өргөсөхгүй", async () => {
  const server = peopleServer({ long: true });
  await fits(server, "/customers?id=c1", "PH-010ABC");
});

/* --- Тайлан --- */
const REPORT = ["/admin/products", "/admin/reports/products", "/admin/reports/revenue"];
const enabled = (name) => page.eval((n) => { const e = [...document.querySelectorAll("main button")].find((b) => b.innerText.trim() === n); return e ? !e.disabled : null; }, name);
const choose = (label, value) => page.waitFor(label, ([name, next]) => { const e = document.querySelector(`main select[aria-label="${name}"]`); if (!e) return false; Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(e, next); e.dispatchEvent(new Event("change", { bubbles: true })); return true; }, [label, value]);

test("тайлан: хугацаа солигдож байхад хуучин тоог шинэ нэрээр татаж болохгүй, хожуу хариу дарж бичихгүй", async () => {
  const server = peopleServer();
  server.slow = (path, query) => ({ "1y": 1_500, "3m": 400 })[query.get("period")] ?? 0;
  await open(server, "/reports");
  await page.text("Модон ор");
  assert.deepEqual(asked(), REPORT, "нээхэд гурван хүсэлт");
  await page.waitFor("CSV бэлэн", () => [...document.querySelectorAll("main button")].some((e) => e.innerText.trim() === "CSV татах" && !e.disabled));
  await choose("Хугацаа", "1y");
  await sleep(100);
  assert.equal(await enabled("CSV татах"), false);
  await choose("Хугацаа", "3m");
  await page.waitFor("3 сарын график", () => document.querySelectorAll('[aria-label="Сарын борлуулалт"] button').length === 3);
  await sleep(1_600);
  assert.equal(await page.eval(() => document.querySelectorAll('[aria-label="Сарын борлуулалт"] button').length), 3);
  assert.equal(await enabled("CSV татах"), true);
  assert.equal(sent("GET", "/admin/products").length, 1, "барааны жагсаалт хугацаанаас хамаарахгүй");
  assert.match(await page.eval(() => location.search), /period=3m/);
});

test("тайлан: барааны шүүлт URL-д, дараалан чагтлахад нийлбэрийг нэг л удаа асууна, дахин нээхэд хэвээр", async () => {
  const server = peopleServer();
  await open(server, "/reports");
  await page.text("Модон ор");
  await page.press("Бараагаар шүүх");
  await page.eval(() => { for (const name of ["Модон ор", "Ус буцалгагч", "Итали хос ширээ"]) [...document.querySelectorAll('[aria-label="Бараагаар шүүх"] label')].find((e) => e.innerText.includes(name)).querySelector("input").click(); });
  await page.text("3 бараа сонгосон");
  await sleep(700);
  assert.deepEqual(sent("GET", "/admin/reports/revenue").map((r) => new URLSearchParams(r.query).get("productIds")), [null, "p1,p3,p4"]);
  const listed = () => page.eval(() => [...document.querySelectorAll("tbody tr td:first-child span.font-semibold")].map((e) => e.innerText));
  assert.deepEqual((await listed()).sort(), ["Итали хос ширээ", "Модон ор", "Ус буцалгагч"]);
  const totals = await page.eval(() => document.querySelector('[aria-label="Нийлбэр"]').innerText);
  await page.eval(() => location.reload());
  await page.waitFor("сэргэсэн", (t) => document.querySelector('[aria-label="Нийлбэр"]')?.innerText === t, totals);
  await page.waitFor("мөр", () => document.querySelectorAll("tbody tr").length === 3);
  await page.press("Шүүлт цэвэрлэх");
  await page.waitFor("бүх бараа", () => document.querySelectorAll("tbody tr").length === 6 && location.search === "");
});

test("тайлан: нэг хэсэг нь алдсан ч нөгөөх нь харагдана, дахин оролдоно", async () => {
  const server = peopleServer();
  const api = server.api;
  let down = true;
  server.api = (request) => (down && request.path === "/admin/reports/revenue" ? { status: 500, body: { error: { code: "INTERNAL", message: "Түр алдаа гарлаа." } } } : api(request));
  await open(server, "/reports");
  await nearby("Түр алдаа гарлаа.");
  await page.text("Модон ор");
  down = false;
  await page.press("Дахин оролдох");
  await page.text("Цэвэр борлуулалт");
  await gone("Түр алдаа гарлаа.");
});

test("тайлан: сар дээр дарахад дүн нь бичгээр гарна", async () => {
  await open(peopleServer(), "/reports?period=1y", PHONE);
  await page.text("Сарын борлуулалт, сая ₮");
  const line = () => page.eval(() => document.querySelector('[aria-label="Сарын борлуулалт"] [aria-live]').innerText);
  assert.match(await line(), /зарсан 43,700,000₮, буцаалт 1,590,000₮/, "эхлээд хамгийн их сар");
  await page.eval(() => document.querySelectorAll('[aria-label="Сарын борлуулалт"] button')[0].click());
  await page.waitFor("эхний сар", () => document.querySelector('[aria-label="Сарын борлуулалт"] [aria-live]').innerText.includes("зарсан 18,400,000₮"));
});

test("тайлан бүх өргөнд: урт нэр, олон бараатай ч хуудас өргөсөхгүй", async () => {
  await fits(peopleServer({ long: true }), "/reports?period=1y", "Цэвэр борлуулалт");
});

/* --- Архив --- */
const month = ubDay().slice(0, 7);
const pickDay = (date) => page.waitFor(`өдөр ${date}`, (d) => { const e = document.querySelector(`[data-day="${d}"]`); if (!e || e.disabled) return false; e.click(); return true; }, date);

test("архив: өдөр хурдан сольсон үед хожуу ирсэн өмнөх өдөр шинийг дарж бичихгүй", async () => {
  const server = peopleServer();
  server.slow = (path, query) => (path === "/admin/archive/day" && query.get("date").endsWith("-09") ? 1_200 : 0);
  await open(server, "/archive");
  await page.text("4 захиалга");
  assert.deepEqual(asked(), ["/admin/archive/calendar"], "нээхэд нэг хүсэлт");
  await pickDay(`${month}-09`);
  await page.waitFor("удаан өдөр явсан", () => location.search.includes("-09"));
  await sleep(150);
  await pickDay(`${month}-10`);
  await page.text("PH-000ABC10");
  await sleep(1_400);
  assert.ok((await body()).includes("PH-000ABC10") && !(await body()).includes("PH-000ABC09"));
  // Цуцалсан, устгасан нь нуугдахгүй. Энд юу ч өөрчлөх товчгүй.
  assert.ok((await body()).includes("Цуцлагдсан") && (await body()).includes("Устгасан"));
  assert.ok((await body()).includes("Өнгө: Цэнхэр"));
  assert.deepEqual(writes(), []);
});

test("архив: сар, өдөр URL-д; сар солигдож байхад өмнөх сарын өдрийг сонгож болохгүй", async () => {
  const server = peopleServer(), before = monthKeys(2)[0];
  await open(server, `/archive?day=${month}-10`);
  await page.text("PH-000ABC10");
  assert.deepEqual(asked(), ["/admin/archive/calendar", "/admin/archive/day"]);
  server.slow = (path) => (path.endsWith("calendar") ? 700 : 0);
  await choose("Сар", before);
  await page.waitFor("сар солигдсон", () => location.search.includes("month=") && !location.search.includes("day="));
  await sleep(100);
  assert.ok(await page.eval(() => [...document.querySelectorAll("[data-day]")].every((e) => e.disabled)));
  assert.ok(!(await body()).includes("PH-000ABC10"));
  await page.waitFor("шинэ сар", (m) => Boolean(document.querySelector(`[data-day="${m}-10"]:not(:disabled)`)), before);
  await page.eval(() => history.back());
  await page.text("PH-000ABC10");
});

test("архив: хайлт, нээсэн бараа, хэрэглэгч URL-д; алдаа гарвал хэлж, дахин оролдоно", async () => {
  const server = peopleServer();
  const api = server.api;
  let down = false;
  server.api = (request) => (down && request.path.startsWith("/admin/archive/") ? { status: 500, body: { error: { code: "INTERNAL", message: "Түр алдаа гарлаа." } } } : api(request));
  await open(server, "/archive?tab=product");
  await page.text("Барааны нэрээ бичнэ үү.");
  assert.deepEqual(asked(), [], "бичээгүй бол хүсэлтгүй");
  down = true;
  await type("нэрээр хайх", "ор");
  await nearby("Түр алдаа гарлаа.");
  down = false;
  await page.press("Дахин оролдох");
  await page.text("2 гаргалт");
  down = true;
  await page.eval(() => [...document.querySelectorAll("main li a")][0].click());
  await nearby("Түр алдаа гарлаа.");
  down = false;
  await page.press("Дахин оролдох");
  await page.text("Хэдэн хүн авсан");
  await page.text("Өнгө: Цэнхэр");
  assert.match(await page.eval(() => location.search), /tab=product&q=.*item=p\d/);
  await page.press("Архив");
  await page.waitFor("жагсаалт хайлттайгаа", () => document.querySelector('main input[placeholder*="нэрээр"]')?.value === "ор");
  await tab("Архив харах арга", "Хэрэглэгчээр");
  await type("утсаар хайх", "Болор");
  await page.waitFor("нэг хүн", () => document.querySelectorAll("main li a").length === 1);
  await page.eval(() => document.querySelector("main li a").click());
  await page.text("Хамгийн их авдаг бараа");
  await page.text("PH-000ABC");
});

test("архив бүх өргөнд: урт нэртэй ч хуудас өргөсөхгүй", async () => {
  const server = peopleServer({ long: true });
  for (const [path, text] of [[`/archive?day=${month}-10`, "PH-000ABC10"], ["/archive?tab=product&q=ор", LONG.product], ["/archive?tab=product&item=p0", "Хэдэн хүн авсан"], ["/archive?tab=customer&item=c1", "Хамгийн их авдаг бараа"]]) await fits(server, path, text, [320, 390, 768, 1024, 1280, 1440]);
});
