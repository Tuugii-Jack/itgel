/** Хэрэглэгчид, тайлан, архив, лизингийн тооцоо: ADMIN, STAFF хоёр эрхээр. Сервер хуурамч. Эхлээд `npm run build`. */
import assert from "node:assert/strict";
import { after, afterEach, before, test } from "node:test";
import { launchChrome, sleep } from "../helpers/chrome.mjs";
import { copyBuild, startNext } from "../helpers/nextServer.mjs";
import { ADMIN, LONG } from "./admin.mjs";
import { lineOf, monthKeys, peopleServer, personOf, ubDay } from "./people.mjs";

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
const press = (label) => page.waitFor(label, (name) => { const code = /^Тавиур \w+/.exec(name)?.[0], found = document.querySelector(code ? `main [aria-label*="${code}"][aria-label$="${name.slice(code.length + 1)}"]` : `main [aria-label="${name}"]`); if (!found || found.disabled) return false; found.click(); return true; }, label);
/** Гарчгаар нь олсон талбар. */
const field = (label, value) => page.waitFor(`талбар «${label}»`, ([name, text]) => {
  const input = [...document.querySelectorAll("label")].find((e) => e.getClientRects().length && e.innerText.trim().startsWith(name))?.querySelector("input, textarea, select");
  if (!input || input.disabled) return false;
  // Жагсаалтын хариу ирээгүй бол хүн сонгож чадахгүй: сонголт нь гарч ирэхийг хүлээнэ.
  if (input.tagName === "SELECT" && ![...input.options].some((o) => o.value === text)) return false;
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
/** Дэлгэц бүрийн өргөнд: хуудас яг өргөнтэй, утсанд хүснэгтгүй, 14px-ээс жижиг бичвэргүй. Нэг ачаалаад өргөнийг нь солино. */
const fits = async (server, path, text, widths = [320, 360, 390, 768, 1024, 1280, 1440]) => {
  await open(server, path, { width: widths[0], height: 860 });
  await page.text(text);
  for (const width of widths) {
    await page.resize(width);
    await page.waitFor(`${width}px`, (w) => document.documentElement.clientWidth === w && (w >= 1024 || !document.querySelector("main table")), width);
    const found = await page.eval(() => ({
      width: document.documentElement.scrollWidth,
      small: [...document.querySelectorAll("main *")].filter((e) => e.children.length === 0 && e.textContent.trim() && e.getClientRects().length && !e.closest(".slant-end") && parseFloat(getComputedStyle(e).fontSize) < 14).map((e) => e.textContent.trim().slice(0, 20)),
      // Гүйдэг мөрнөөс (таб) бусад зүйл дэлгэцээс гарахгүй.
      out: [...document.querySelectorAll("main li, main section, main article, main td, main form")].filter((e) => e.getClientRects().length && e.getBoundingClientRect().right > document.documentElement.clientWidth + 0.5).map((e) => e.innerText.slice(0, 30)),
    }));
    assert.deepEqual({ at: width, ...found }, { at: width, width, small: [], out: [] }, path);
  }
  assert.deepEqual(page.errors, []);
  await page.close();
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
  await page.ready("Цааш үзэх, 40 үлдсэн");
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

test("дүүргийг аймаг болгоход өмнөх хороо нь сум болж хадгалагдахгүй", async () => {
  const server = peopleServer();
  await open(server, "/customers?id=c1");
  await page.text("Захиалга нэмэх");
  await field("Дүүрэг, аймаг", "Баянгол");
  await page.waitFor("дүүрэг солигдсон", () => [...document.querySelectorAll("select")].some((e) => e.value === "Баянгол"));
  assert.equal(await valueOf("Хороо"), "5-р хороо", "дүүрэг хооронд хэвээр");
  await field("Дүүрэг, аймаг", "Архангай аймаг");
  await page.waitFor("сумын нүд хоосон", () => [...document.querySelectorAll("label")].find((e) => e.innerText.trim().startsWith("Сум"))?.querySelector("input")?.value === "");
  await field("Сум", "Тариат сум");
  await page.press("Хадгалах");
  await page.text("Хэрэглэгч хадгалагдлаа.");
  assert.deepEqual(writes().map((r) => r.body), [{ district: "Архангай аймаг", khoroo: "Тариат сум", addressText: "12-р байр, 40 тоот" }]);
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
  await press("Тавиур 010ABC нээх");
  await page.text("Төлбөр бүртгэх");
  assert.match(await page.eval(() => location.search), /id=c1.*order=o10/);
  await page.eval(() => history.back());
  await page.text("Захиалга нэмэх");
  assert.equal(await valueOf("Нэр"), "Бичиж байсан");
  assert.equal(sent("GET", "/admin/customers/c1").length, 1, "юу ч өөрчлөөгүй бол дахин татахгүй");
});

test("дутуу төлбөртэй захиалгын шүүлт URL-д, цуцлагдсан нь дутуу биш", async () => {
  await open(peopleServer(), "/customers?id=c2");
  await page.text("Тавиур 021ABC");
  await page.text("Тавиур 022ABC");
  await tab("Захиалгын шүүлт", "Дутуу төлбөртэй");
  await gone("Тавиур 021ABC");
  assert.ok((await body()).includes("Тавиур 020ABC"));
  assert.ok(!(await body()).includes("Тавиур 022ABC"), "цуцлагдсан захиалга");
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
  await page.text("Тавиур 010ABC");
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
  await fits(server, "/customers?id=c1", "Тавиур 010ABC");
});

/* --- Тайлан --- */
const REPORT = ["/admin/products", "/admin/reports/products", "/admin/reports/revenue"];
const enabled = (name) => page.eval((n) => { const e = [...document.querySelectorAll("main button")].find((b) => b.innerText.trim() === n); return e ? !e.disabled : null; }, name);
const choose = (label, value) => page.waitFor(label, ([name, next]) => { const e = document.querySelector(`main select[aria-label="${name}"]`); if (!e || ![...e.options].some((o) => o.value === next)) return false; Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(e, next); e.dispatchEvent(new Event("change", { bubbles: true })); return true; }, [label, value]);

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
  await page.sends("GET", "/admin/reports/revenue", 2);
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
  await page.text("Тавиур 000ABC10");
  await sleep(1_400);
  assert.ok((await body()).includes("Тавиур 000ABC10") && !(await body()).includes("Тавиур 000ABC09"));
  // Цуцалсан, устгасан нь нуугдахгүй. Энд юу ч өөрчлөх товчгүй.
  assert.ok((await body()).includes("Цуцлагдсан") && (await body()).includes("Устгасан"));
  assert.ok((await body()).includes("Өнгө: Цэнхэр"));
  assert.deepEqual(writes(), []);
});

test("архив: сар, өдөр URL-д; сар солигдож байхад өмнөх сарын өдрийг сонгож болохгүй", async () => {
  const server = peopleServer(), before = monthKeys(2)[0];
  await open(server, `/archive?day=${month}-10`);
  await page.text("Тавиур 000ABC10");
  assert.deepEqual(asked(), ["/admin/archive/calendar", "/admin/archive/day"]);
  server.slow = (path) => (path.endsWith("calendar") ? 700 : 0);
  await choose("Сар", before);
  await page.waitFor("сар солигдсон", () => location.search.includes("month=") && !location.search.includes("day="));
  await sleep(100);
  assert.ok(await page.eval(() => [...document.querySelectorAll("[data-day]")].every((e) => e.disabled)));
  assert.ok(!(await body()).includes("Тавиур 000ABC10"));
  await page.waitFor("шинэ сар", (m) => Boolean(document.querySelector(`[data-day="${m}-10"]:not(:disabled)`)), before);
  await page.eval(() => history.back());
  await page.text("Тавиур 000ABC10");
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
  await page.text("Тавиур 000ABC");
});

test("архив бүх өргөнд: урт нэртэй ч хуудас өргөсөхгүй", async () => {
  const server = peopleServer({ long: true });
  for (const [path, text] of [[`/archive?day=${month}-10`, LONG.product], ["/archive?tab=product&q=ор", LONG.product], ["/archive?tab=product&item=p0", "Хэдэн хүн авсан"], ["/archive?tab=customer&item=c1", "Хамгийн их авдаг бараа"]]) await fits(server, path, text);
});

/* --- Лизингийн тооцоо --- */
const SETTLE = "/admin/leasing-settlements";
const ITGEL = "/leasing/finance/itgel";
const check = (label) => page.waitFor(`чагт «${label}»`, (name) => { const box = [...document.querySelectorAll('main input[type="checkbox"]')].find((e) => { const code = /^Тавиур \w+/.exec(name)?.[0], label = e.getAttribute("aria-label") ?? ""; return code ? label.includes(code) && label.endsWith("сонгох") : label === name || label.endsWith(`, ${name}`); }); if (!box || box.disabled) return false; box.click(); return true; }, label);

test("лизингийн портал «Итгэлд төлөх»: QPay, хэсэгчилсэн төлөлтийн хүсэлт хэвээр", async () => {
  await open(peopleServer({ role: "LEASING" }), "/workspace/leasing/itgel");
  await page.text("Итгэлд төлөх");
  await check("Тавиур 000ABC сонгох");
  await check("Тавиур 001ABC сонгох");
  await page.text("2 захиалга сонгосон");
  await page.press("QPay-ээр төлөх");
  await page.text("Банкны апп-аараа уншуулна уу");
  assert.deepEqual(writes().map((r) => [r.method, r.path, r.body]), [["POST", `${ITGEL}/pay`, { settlementIds: ["s0", "s1"], method: "QPAY" }]]);
  await check("Тавиур 002ABC сонгох");
  await page.press("Хэсэгчлэн төлөх");
  await field("Төлөх дүн", "100000");
  await page.press("Хуваарилалт харах");
  await page.text("Сонгоогүй өрөнд орохгүй");
  await page.press("QPay-ээр 100,000₮ төлөх");
  await page.waitFor("хоёр дахь төлөлт", () => !document.body.innerText.includes("Сонгоогүй өрөнд орохгүй"));
  assert.deepEqual(writes().slice(1).map((r) => [r.method, r.path, r.body]), [
    ["POST", `${ITGEL}/preview`, { settlementIds: ["s2"], amount: 100000 }],
    ["POST", `${ITGEL}/pay`, { settlementIds: ["s2"], method: "QPAY", amount: 100000, allocations: [{ settlementId: "s2", amount: 100000 }] }],
  ]);
});

test("лизингийн портал: хүлээгдэж буй QPay-г шалгах, үргэлжлүүлэх, цуцлах; данс бүртгэх, батлах товчгүй", async () => {
  const server = peopleServer({ role: "LEASING" });
  server.pending = [{ ...server.pending[0], id: "q7", method: "QPAY", bankRef: null, bankDate: null }];
  await open(server, "/workspace/leasing/itgel");
  await tab("Тооцооны хэсэг", "Хүлээгдэж байгаа");
  await page.text("QPay,");
  for (const [name, action] of [["Төлбөр шалгах", "verify"], ["Үргэлжлүүлэх", "resume"], ["Цуцлах", "cancel"]]) {
    await page.press(name);
    if (action === "cancel") { assert.equal(writes().length, 2, "асуухаас өмнө цуцлахгүй"); await page.press("Тийм, цуцлах"); }
    await page.waitFor(action, () => true);
    for (const end = Date.now() + 3_000; Date.now() < end && !page.requests.some((r) => r.path.endsWith(`/q7/${action}`)); await sleep(30));
    await sleep(500);
  }
  assert.deepEqual(writes().map((r) => r.path), ["verify", "resume", "cancel"].map((action) => `${ITGEL}/payments/q7/${action}`));
  const text = await body();
  for (const word of ["Дансны гүйлгээ бүртгэх", "Батлах", "Эзэнгүй", "Хариуцагчгүй"]) assert.ok(!text.includes(word), word);
  assert.deepEqual(page.requests.filter((r) => r.path.startsWith("/admin/") && r.path !== "/admin/auth/me"), []);
});

const missingOf = (n) => Array.from({ length: n }, (_, i) => ({ id: `m${i}`, code: `PH-1M6XF${i}`, title: `Тавиур 1M6XF${i}, 12-р сарын 20`, customerName: "Р. Уянга", confirmedAt: null, amount: 758000, itemCount: 1, paidAmount: 0, recordedMissing: i === 0 }));

test("тооцоо: дансны орлогыг хариуцагчаа сонгож, чагталж бүртгэнэ; хүсэлтийн агуулга өмнөх шигээ, 5 даралт нэг хүсэлт", async () => {
  const server = peopleServer();
  await open(server, "/leasing-settlements");
  await page.text("Тавиур 000ABC");
  await sleep(300);
  assert.deepEqual(asked(), ["exceptions", "missing-owners", "operators", "payment-options", "payments", "settlements", "summary", "unpaid-ready-holds"].map((at) => `${SETTLE}/${at}`), "өмнөх шигээ 8 хүсэлт");
  assert.equal(await page.eval(() => document.querySelectorAll('main input[type="checkbox"]').length), 0, "хариуцагчгүйгээр чагталж болохгүй");
  await field("Хариуцагч", "op1");
  await check("Тавиур 000ABC сонгох");
  await check("Тавиур 001ABC сонгох");
  await page.text("613,000₮");
  await page.press("Дансны орлого бүртгэх");
  assert.equal(await valueOf("Орсон дүн"), "613000");
  await field("Орсон дүн", "700000");
  assert.equal(await page.eval(() => [...document.querySelectorAll("dialog[open] button")].at(-1).disabled), true, "үлдэгдлээс их дүн");
  await field("Орсон дүн", "500000");
  await field("Банкны гүйлгээний дугаар", "ХААН 240112");
  server.delay = 250;
  await page.press("500,000₮ бүртгэх", 5);
  await nearby("Энэ гүйлгээний дугаар бүртгэгдсэн байна.");
  assert.equal(await valueOf("Орсон дүн"), "500000");
  await field("Банкны гүйлгээний дугаар", "ХААН 77 ");
  server.fail = { drop: true };
  await page.press("500,000₮ бүртгэх");
  await nearby("холбогдож чадсангүй");
  assert.equal(await valueOf("Банкны гүйлгээний дугаар"), "ХААН 77 ");
  server.fail = null;
  await page.press("500,000₮ бүртгэх", 5);
  await page.waitFor("цонх хаагдсан", () => !document.querySelector("dialog[open]"));
  assert.equal(writes().length, 3);
  const { bankDate, ...rest } = writes().at(-1).body;
  assert.deepEqual([writes().at(-1).path, rest, bankDate], [`${SETTLE}/bank-payment`, { settlementIds: ["s0", "s1"], method: "BANK_TRANSFER", amount: 500000, ownerAdminId: "op1", bankRef: "ХААН 77 " }, ubDay()]);
  await page.waitFor("хоёр төлбөр хүлээж байна", () => [...document.querySelectorAll('nav[aria-label="Тооцооны хэсэг"] button')][1].innerText.replace(/\s+/g, " ").endsWith("байгаа 2"));
  assert.ok(!(await body()).includes("613,000₮"), "сонголт хоосорсон");
});

test("тооцоо: батлах, буцаах хоёулаа асууж, алдаа нь дэргэдээ, шалтгаан хэвээр", async () => {
  const server = peopleServer();
  server.delay = 250;
  await open(server, "/leasing-settlements?tab=pending", PHONE);
  await page.press("Буцаах");
  await field("Яагаад буцааж байна", " дүн зөрсөн ");
  assert.deepEqual(writes(), []);
  server.fail = { status: 409, body: { error: { code: "CONFLICT", message: "Төлөв өөрчлөгдсөн байна." } } };
  await page.press("Шилжүүлгийг буцаах", 5);
  await nearby("Төлөв өөрчлөгдсөн байна.");
  assert.equal(await valueOf("Яагаад буцааж байна"), " дүн зөрсөн ");
  assert.deepEqual(writes().map((r) => [r.path, r.body]), [[`${SETTLE}/payments/pay1/reject`, { reason: "дүн зөрсөн" }]]);
  await page.press("Болих");
  await page.press("Батлах");
  await page.text("758,000₮ дансанд орсон уу?");
  assert.equal(writes().length, 1);
  await page.press("Тийм, батлах", 5);
  await nearby("Төлөв өөрчлөгдсөн байна.");
  assert.equal(writes().length, 2);
  server.fail = null;
  await page.press("Тийм, батлах", 5);
  await page.text("Баталгаа хүлээж байгаа төлбөр алга.");
  assert.deepEqual(writes().slice(1).map((r) => [r.method, r.path, r.body]), [1, 2].map(() => ["POST", `${SETTLE}/payments/pay1/confirm`, null]));
  await tab("Тооцооны хэсэг", "Түүх");
  await page.text("Баталгаажсан");
  await page.text("Цуцалсан");
});

test("тооцоо: хариуцагчгүй захиалгад асууж тооцоо үүсгэнэ, дараа нь жагсаалт шинэчлэгдэнэ", async () => {
  const server = peopleServer();
  server.missing = missingOf(3);
  await open(server, "/leasing-settlements");
  await page.text("Хариуцагчгүй 3 захиалга");
  await check("Тавиур 1M6XF2 сонгох");
  await page.press("Тооцоо үүсгэх");
  await page.text("2 захиалгын тооцоог Л. Админ дээр үүсгэх үү?");
  assert.deepEqual(writes(), []);
  const lists = sent("GET", `${SETTLE}/settlements`).length;
  server.delay = 250;
  await page.press("Тийм, үүсгэх", 5);
  await page.text("Хариуцагчгүй 1 захиалга");
  assert.deepEqual(writes().map((r) => [r.path, r.body]), [[`${SETTLE}/missing-owners/assign`, { ownerAdminId: "op1", orderIds: ["m0", "m2"] }]]);
  assert.equal(sent("GET", `${SETTLE}/settlements`).length, lists + 1);
});

test("тооцоо: шүүлт солигдмогц сонголт хоосорч, хуучин мөрийг чагталж болохгүй; хожуу хариу дарж бичихгүй", async () => {
  const server = peopleServer();
  server.slow = (path, query) => (path.endsWith("/settlements") && query.get("status") === "PARTIAL" ? 1_300 : 0);
  await open(server, "/leasing-settlements?owner=op1");
  await check("Тавиур 001ABC сонгох");
  await page.text("1 захиалга, 1 мөр.");
  await page.press("Огноо, төлөв");
  await field("Төлөв", "PARTIAL");
  await sleep(150);
  assert.ok(!(await body()).includes("1 захиалга, 1 мөр."));
  assert.ok(await page.eval(() => [...document.querySelectorAll('main tbody input[type="checkbox"]')].every((e) => e.disabled && !e.checked)));
  assert.equal(await enabled("CSV татах"), false);
  await field("Төлөв", "UNPAID");
  await page.waitFor("төлөөгүй нь", () => document.querySelectorAll("main tbody tr").length === 3);
  await sleep(1_400);
  assert.equal(await page.eval(() => document.querySelectorAll("main tbody tr").length), 3);
  assert.match(await page.eval(() => location.search), /owner=op1&status=UNPAID/);
});

test("тооцоо: олон бараатай захиалгыг мөрөөр чагтална, дээд тал нь 50, цааш үзэхэд сонголт хэвээр", async () => {
  const lines = [lineOf(0, { id: "a1", selectable: false, lockedReason: "Дансны баталгаа хүлээж байна.", displayStatus: "BANK_PENDING", statusLabel: "Баталгаа хүлээж байна" }), lineOf(0, { id: "a2", productName: "Ханын толь" }), ...Array.from({ length: 60 }, (_, i) => lineOf(i + 1))];
  const server = peopleServer({ lines });
  await open(server, "/leasing-settlements?owner=op1");
  await page.text("Дансны баталгаа хүлээж байна.");
  await check("Ханын толь сонгох");
  await page.text("1 захиалга, 1 мөр.");
  await page.press("Дараагийн мөрүүд");
  await page.text("Тавиур 060ABC");
  await page.text("1 захиалга, 1 мөр.");
  await page.press("Харагдаж байгааг сонгох");
  await page.text("50 захиалга, 50 мөр.");
  assert.ok(await page.eval(() => document.querySelector('[aria-label*="Тавиур 060ABC"][aria-label$="сонгох"]').disabled));
  await page.press("Сонголт цэвэрлэх");
  await gone("50 захиалга, 50 мөр.");
});

test("тооцоо: захиалга нээгээд буцахад сонголт хэвээр", async () => {
  await open(peopleServer(), "/leasing-settlements?owner=op1");
  await check("Тавиур 001ABC сонгох");
  await page.press("Э. Анужин");
  await page.text("Төлбөр бүртгэх");
  await page.eval(() => history.back());
  await page.text("1 захиалга, 1 мөр.");
  assert.equal(sent("GET", `${SETTLE}/settlements`).length, 1);
});

test("тооцоо: OWNER харна, дансны орлого бүртгэх, батлах товчгүй", async () => {
  await open(peopleServer({ role: "OWNER" }), "/leasing-settlements?owner=op1");
  await page.text("Тавиур 000ABC");
  assert.equal(await page.eval(() => document.querySelectorAll('main input[type="checkbox"]').length), 0);
  await tab("Тооцооны хэсэг", "Баталгаа хүлээж байгаа");
  await page.text("ХААН 240112");
  assert.equal(await enabled("Батлах"), null);
  assert.deepEqual(sent("GET", `${SETTLE}/payment-options`), []);
});

test("тооцоо бүх өргөнд: урт нэртэй ч хуудас өргөсөхгүй", async () => {
  const lines = [lineOf(0), lineOf(0, { id: "s9", sku: "SKU-1", qty: 3, lockedReason: "Түгжээтэй байна." }), lineOf(1), lineOf(2)];
  for (const [path, text] of [["/leasing-settlements?owner=op1", LONG.product], ["/leasing-settlements?tab=pending", "ХААН 240112"], ["/leasing-settlements?tab=history", "Цуцалсан"]]) {
    const server = peopleServer({ long: true, lines });
    server.missing = missingOf(2).map((order) => ({ ...order, customerName: LONG.name }));
    server.exceptions = [{ id: "e1", kind: "LATE", label: "Хоцорсон төлбөр", orderId: null, settlementPaymentId: null, qpayInvoiceId: "INV-1", reference: LONG.product, amount: 39900, note: LONG.product, createdAt: "" }];
    server.holds = 3;
    await fits(server, path, text);
  }
});
