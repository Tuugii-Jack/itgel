/** Олголт, хүргэлт, буцаалт, багц, бараагаар: ADMIN, STAFF хоёр эрхээр. Сервер хуурамч. Эхлээд `npm run build`. */
import assert from "node:assert/strict";
import { after, afterEach, before, test } from "node:test";
import { launchChrome, sleep } from "../helpers/chrome.mjs";
import { copyBuild, startNext } from "../helpers/nextServer.mjs";
import { ADMIN, row } from "./admin.mjs";
import { smsToken, stockServer, ubDay } from "./stock.mjs";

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
const set = (selector, value) => page.waitFor(selector, ([s, text]) => {
  const field = document.querySelector(s);
  if (!field || field.disabled) return false;
  Object.getOwnPropertyDescriptor(field.constructor.prototype, "value").set.call(field, text);
  field.dispatchEvent(new Event("input", { bubbles: true }));
  return true;
}, [selector, value]);
/** Таб: «Бараа 3» гэж тоотой нь эсвэл эхний үгээр нь. */
const tab = (nav, name) => page.waitFor(`таб «${name}»`, ([label, start]) => { const found = [...document.querySelectorAll(`nav[aria-label="${label}"] button`)].find((e) => e.innerText.replace(/\s+/g, " ").trim().startsWith(start)); found?.click(); return Boolean(found); }, [nav, name]);
const valueOf = (selector) => page.eval((s) => document.querySelector(s)?.value, selector);
/** Утсан дээр хүснэгтгүй, хуудас яг дэлгэцийн өргөнтэй. `innerWidth`-тэй харьцуулахгүй: агуулга дагаж томордог. */
let screen = 0;
const flat = async () => {
  const [width, tables] = await page.eval(() => [document.documentElement.scrollWidth, document.querySelectorAll("main table").length]);
  if (width !== screen || tables > 0) console.log(`# өргөн ${width} / ${screen}, хүснэгт ${tables}`);
  return width === screen && tables === 0;
};
/** Хуудсан дотроо: товч гарч ирмэгц хагас секунд тасралтгүй дарна. Удаан машин дээр ч давхар даралтыг яг дуурайна. */
const hammer = (name) => page.eval((n) => new Promise((done) => {
  let seen = 0;
  const timer = setInterval(() => {
    const found = [...document.querySelectorAll("button")].find((e) => e.getClientRects().length && e.innerText.trim() === n);
    if (found) { seen ||= Date.now(); found.click(); }
    if (seen && Date.now() - seen > 500) { clearInterval(timer); done(true); }
  }, 15);
}), name);
const refused = { status: 409, body: { error: { code: "CONFLICT", message: "Төлөв өөрчлөгдсөн байна." } } };
const HIDDEN = ["Шалгах төлбөр", "Тайлан", "Данс руу", "5012344417", "Хаан банк", "Захиалга оруулах", "Ачааны багц", "Тохиргоо"];
const hidesOffice = async (where) => { const text = await body(); for (const word of HIDDEN) assert.ok(!text.includes(word), `${where}: ${word}`); };

/* ---------- Хүлээлгэн өгөх ---------- */

test("олголт: өөр хүн сонгомогц өмнөх хүний барааг олгож болохгүй, хоцорсон хариу дарж бичихгүй", async () => {
  const server = stockServer({ arrivedCount: 8 });
  await open(server, "/handover?code=PH-000ABC");
  await page.text("Хүлээлгэн өгөх, 4 ш");
  server.slow["PH-002ABC"] = 900;
  await click('a[href*="PH-002ABC"]');
  await page.waitFor("шинэ хүний мэдээлэл иртэл товч идэвхгүй", () => ![...document.querySelectorAll("button")].some((e) => e.innerText.trim().startsWith("Хүлээлгэн өгөх, ") && !e.disabled));
  await click('a[href*="PH-004ABC"]');
  await page.waitFor("4 дэх хүн", () => document.querySelector('[aria-label="Олгох бараа"]')?.innerText.includes("PH-004ABC"));
  await sleep(1_100);
  assert.ok(await page.eval(() => !document.querySelector('[aria-label="Олгох бараа"]').innerText.includes("PH-002ABC")));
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

test("олголт: лизингийн үлдэгдлийг дэлгүүрт авахгүй гэж хэлнэ, бараа түгжээтэй", async () => {
  await open(stockServer(), "/handover?code=PH-003ABC", PHONE);
  await page.text("60,000₮");
  assert.match(await body(), /Лизингийн дансанд төлнө[^]*бүү ав/);
  assert.notEqual(await button("Хүлээлгэн өгөх, "), "on");
});

test("олголт утсан дээр: жагсаалт, нэг хүний бараа тус тусдаа, буцахад дахин татахгүй", async () => {
  await open(stockServer(), "/handover", PHONE);
  await page.text("Хүлээж байгаа 4 захиалга");
  assert.deepEqual(asked(), ["/admin/orders"], "жагсаалтын хуудас ганц хүсэлттэй");
  const text = await body();
  for (const word of ["Төлөгдсөн", "18,000₮ төлөх", "Лизинг, 60,000₮"]) assert.ok(text.includes(word), word);
  assert.ok(await flat());
  await click('a[href*="PH-002ABC"]');
  await page.text("Одоо өгөх бараа");
  assert.match(await page.eval(() => location.search), /code=PH-002ABC/);
  assert.ok(!(await body()).includes("Хүлээж байгаа"));
  await page.eval(() => history.back());
  await page.text("Хүлээж байгаа 4 захиалга");
  assert.equal(sent("GET", "/admin/orders").length, 1);
});

test("олголт: нэрээр хайхад олон хүнээс сонгоно, хайлт ба хүн URL-д, хэд хэдэн захиалгын барааг нэг дор өгнө", async () => {
  const same = { id: "c50", name: "Ж. Оюун", phone: "88116060", email: null };
  const server = stockServer({ orders: [row(50, "ARRIVED", "paid", { customer: same }), row(51, "ARRIVED", "paid", { customer: same }), row(52, "ARRIVED", "paid", { customer: { ...same, id: "c52", phone: "88119999" } })] });
  await open(server, "/handover");
  await page.text("Хүлээж байгаа 3 захиалга");
  await page.eval(() => document.querySelector('input[placeholder="Утас, нэр, код"]').focus());
  await page.type("оюун");
  await page.press("Хайх");
  await page.text("2 хэрэглэгч олдлоо");
  await click('[data-customer="c50"]');
  await page.text("Хүлээлгэн өгөх, 8 ш");
  assert.match(await page.eval(() => decodeURIComponent(location.search)), /q=оюун.*customer=c50/);
  await page.goto(SHOP + (await page.eval(() => location.pathname.slice("/workspace/shop".length) + location.search)));
  await page.text("Хүлээлгэн өгөх, 8 ш");
  const text = await page.eval(() => document.querySelector('[aria-label="Олгох бараа"]').innerText);
  assert.ok(text.includes("PH-050ABC") && text.includes("PH-051ABC") && !text.includes("PH-052ABC"));
});

test("хэсэгчлэн олгоход баримт дээр одоо өгөх тоо гарна, захиалсан бүх тоо биш", async () => {
  await open(stockServer(), "/handover?code=PH-000ABC");
  await page.text("Одоо өгөх бараа");
  await page.eval(() => { window.printed = []; URL.createObjectURL = (blob) => { blob.text().then((text) => window.printed.push(text)); return "about:blank"; }; window.open = () => null; });
  await click('[role="group"][aria-label*="Цагаан"] [aria-label="Хасах"]');
  await page.press("Баримт хэвлэх");
  const html = await page.waitFor("хэвлэсэн", () => window.printed[0]);
  const rows = [...html.matchAll(/<span class="qty">(\d+) ш<\/span>/g)].map((match) => match[1]);
  assert.deepEqual(rows, ["1", "2"], "3 захиалснаас 2-ыг өгнө; ирээгүй мөр гарахгүй");
  assert.match(html, /Нийт: 3 ш/);
});

test("өгсөн түүх URL-д, түүний хүсэлт нээхэд л явна, баримт дахин хэвлэнэ", async () => {
  await open(stockServer(), "/handover");
  await page.text("Хүлээж байгаа 4 захиалга");
  assert.equal(sent("GET", "/admin/handover/history").length, 0);
  await tab("Олголтын хэсэг", "Өгсөн түүх");
  await page.text("О. Сувд");
  assert.match(await page.eval(() => location.search), /tab=done/);
  assert.equal(sent("GET", "/admin/handover/history").length, 1);
  assert.equal(await button("Баримт хэвлэх"), "on");
});

test("олголт: 100-аас олон захиалга ирсэн бол үлдсэнийг нь ч үзнэ", async () => {
  await open(stockServer({ arrivedCount: 240 }), "/handover");
  await page.text("Хүлээж байгаа 240 захиалга");
  await page.press("Цааш үзэх, 140 үлдсэн");
  await page.waitFor("200 мөр", () => document.querySelectorAll('a[href*="code=PH-"]').length === 200);
});

/* ---------- Хүргэлт ---------- */

const dayCard = (ahead) => `button[aria-label^="${Number(ubDay(ahead).slice(5, 7))}-р сарын ${Number(ubDay(ahead).slice(8))}"]`;

test("хүргэлт: өдөр солигдож байхад хуучин мөр дээр юу ч хийх боломжгүй", async () => {
  const server = stockServer();
  await open(server, "/deliveries");
  await page.text("6 хүргэлтээс 2 нь хүргэгдсэн");
  assert.equal(await button("Хүргэсэн"), "on");
  server.delay = 1_000;
  await click(dayCard(1));
  await page.waitFor("хуучин мөр түгжигдсэн", () => [...document.querySelectorAll("main button")].filter((e) => ["Хүргэсэн", "Хэвлэж өгөх"].includes(e.innerText.trim())).every((e) => e.disabled));
  assert.ok((await body()).includes("PH-000DEL"), "жагсаалт анивчиж хоосрохгүй");
  await gone("PH-000DEL");
  assert.equal(await button("Хүргэсэн"), "on");
  assert.deepEqual(writes(), []);
});

test("хүргэлт: «Хүргэсэн» асууна, 5 даралт нэг хүсэлт, алдаа мөрөндөө, бичсэн нэр хэвээр", async () => {
  const server = stockServer();
  await open(server, "/deliveries");
  await page.text("Хүннү хотхон");
  await set('input[aria-label="Н. Билгүүн, хүргэх хүн"]', "Т. Жолооч");
  await page.eval(() => [...document.querySelectorAll("tbody tr")].find((e) => e.innerText.includes("PH-000DEL")).querySelectorAll("button").forEach((e) => e.innerText.trim() === "Хүргэсэн" && e.click()));
  await page.text("хүргэсэн үү?");
  assert.deepEqual(writes(), []);
  server.fail = { status: 409, body: { error: { code: "QPAY_REQUIRED", message: "Хэрэглэгч QPay төлбөрөө бүрэн төлнө." } } };
  server.delay = 250;
  await page.press("Тийм, хүргэсэн", 5);
  await nearby("Хэрэглэгч QPay төлбөрөө бүрэн төлнө.");
  assert.equal(writes().length, 1);
  server.fail = null;
  await page.press("Тийм, хүргэсэн", 5);
  await page.text("6 хүргэлтээс 3 нь хүргэгдсэн");
  assert.deepEqual(writes().map((r) => [r.path, r.body]), Array(2).fill(["/admin/deliveries/d0", { status: "DELIVERED" }]));
  assert.ok(await page.eval(() => [...document.querySelectorAll("tbody input")].some((e) => e.value === "Т. Жолооч")), "өөр мөрд бичсэн нэр арилаагүй");
  await page.press("Хадгалах", 5);
  await page.waitFor("хадгалагдсан", () => ![...document.querySelectorAll("tbody button")].some((e) => e.innerText.trim() === "Хадгалах"));
  await page.settled();
  assert.deepEqual(writes().slice(2).map((r) => [r.path, r.body]), [["/admin/deliveries/d2", { courierName: "Т. Жолооч", status: "ASSIGNED" }]]);
});

test("хүргэлт: хадгалаагүй бичсэн хүргэх хүний нэр «Хүргэсэн»-тэй хамт хадгалагдана", async () => {
  const server = stockServer();
  await open(server, "/deliveries");
  await page.text("Хүннү хотхон");
  const name = 'tbody input[aria-label$="хүргэх хүн"]';
  const first = await page.eval((selector) => document.querySelector(selector).getAttribute("aria-label"), name);
  await set(`input[aria-label="${first}"]`, "Т. Жолооч");
  await page.eval((selector) => [...document.querySelector(selector).closest("tr").querySelectorAll("button")].find((e) => e.innerText.trim() === "Хүргэсэн").click(), name);
  await page.text("Хүргэх хүн: Т. Жолооч");
  server.fail = { status: 409, body: { error: { code: "CONFLICT", message: "Төлбөр дутуу." } } };
  await page.press("Тийм, хүргэсэн");
  await nearby("Төлбөр дутуу.");
  assert.equal(await page.eval((label) => document.querySelector(`input[aria-label="${label}"]`).value, first), "Т. Жолооч", "алдааны дараа бичсэн нэр хэвээр");
  server.fail = null;
  await page.press("Тийм, хүргэсэн", 5);
  await page.text("6 хүргэлтээс 3 нь хүргэгдсэн");
  assert.deepEqual(writes().map((r) => r.body), Array(2).fill({ status: "DELIVERED", courierName: "Т. Жолооч" }));
  assert.ok((await body()).includes("Т. Жолооч"));
});

test("хүргэлт: өдөр, дүүрэг, төлөв, хайлт URL-д; дахин нээхэд хэвээр, хүсэлтийн тоо өмнөх шигээ", async () => {
  await open(stockServer(), "/deliveries");
  await page.text("Хүннү хотхон");
  assert.deepEqual(asked(), ["/admin/deliveries", "/admin/deliveries/history"]);
  await tab("Дүүрэг", "Сүхбаатар 1");
  await gone("Хүннү хотхон");
  assert.equal(await page.eval(() => new URLSearchParams(location.search).get("district")), "Сүхбаатар");
  assert.equal(sent("GET", "/admin/deliveries").length, 1, "дүүрэг солиход дахин татахгүй");
  await page.goto(`${SHOP}/deliveries?days=${ubDay(0)},${ubDay(1)}&status=DELIVERED&q=PH-004`);
  await page.text("PH-004DEL");
  const text = await body();
  assert.ok(!text.includes("PH-005DEL") && !text.includes("PH-000DEL"));
  assert.match(sent("GET", "/admin/deliveries").at(-1).query, /status=DELIVERED/);
});

test("хүргэлт: хэвлэх жагсаалтад хүргэсэн нь орохгүй", async () => {
  await open(stockServer(), "/deliveries");
  await page.text("Хүннү хотхон");
  await page.eval(() => { window.printed = []; URL.createObjectURL = (blob) => { blob.text().then((text) => window.printed.push(text)); return "about:blank"; }; window.open = () => null; });
  await page.press("Хэвлэж өгөх");
  const html = await page.waitFor("хэвлэсэн", () => window.printed[0]);
  assert.ok(html.includes("PH-000DEL") && !html.includes("PH-004DEL"));
});

test("хүргэлтийн түүх: өдрөө сонгож үзнэ, хаяг нь URL-д", async () => {
  await open(stockServer(), "/deliveries?tab=history");
  await page.text("Б. Жолооч");
  await page.text("PH-000DEL");
  assert.equal(await button("Өдрийг хэвлэх"), "on");
  assert.deepEqual(asked(), ["/admin/deliveries", "/admin/deliveries/history"]);
  // Түүхэнд ч дүүргээр нь ялгаж хэвлэнэ.
  await tab("Дүүрэг", "Сүхбаатар");
  await gone("PH-000DEL");
  await page.text("PH-002DEL");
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

/* ---------- Багц ---------- */

test("багцын жагсаалт: шүүлт, хуудас URL-д; нэг багцыг шууд нээхэд жагсаалт татахгүй, буцахад дахин татахгүй", async () => {
  await open(stockServer({ batches: 30 }), "/batches?batch=b2");
  await page.text("Энэ удаа ирсэн тоо");
  assert.deepEqual(asked(), ["/admin/batches/b2"]);
  await page.press("Ачааны багц", 1);
  await page.text("23 ш дутуу");
  assert.ok(await page.eval(() => document.querySelector('nav[aria-label="Ирэлт"]').innerText.replace(/\s+/g, " ").includes("Бүгд 34")));
  const lists = () => sent("GET", "/admin/batches").length;
  assert.equal(lists(), 1);
  await page.press("Дараах");
  await page.waitFor("2-р хуудас", () => new URLSearchParams(location.search).get("page") === "2");
  await tab("Ирэлт", "Замд яваа 1");
  await page.text("12-р сарын 3-р ачаа");
  await gone("12-р сарын 1-р ачаа");
  assert.equal(await page.eval(() => location.search), "?progress=in_transit", "шүүлт солиход эхний хуудас");
  const before = lists();
  await page.eval(() => [...document.querySelectorAll("main a, main button")].find((e) => e.innerText.trim() === "Нээх").click());
  await page.text("Энэ удаа ирсэн тоо");
  await page.eval(() => history.back());
  await page.text("12-р сарын 3-р ачаа");
  await sleep(200);
  assert.equal(lists(), before);
});

test("ачаа хүлээн авах: хуваарилалтыг харсны дараа л бүртгэнэ, тоо солибол дахин шалгуулна, 5 даралт нэг хүсэлт", async () => {
  const server = stockServer();
  await open(server, "/batches?batch=b2", PHONE);
  await page.text("Энэ удаа ирсэн тоо");
  assert.ok(!(await body()).includes("120 см, цагаан\n5 захиалсан\n−"), "бүрэн ирсэн мөр тоолууртай биш");
  await set('input[aria-label="Хувцасны өлгүүр тавиур 160 см, хар энэ удаа ирсэн"]', "3");
  await page.press("Хэнд оногдохыг харах", 5);
  await page.text("PH-002ABC");
  assert.equal(sent("POST", "/admin/batches/b2/arrivals/preview").length, 1);
  await click('[role="group"][aria-label="Хувцасны өлгүүр тавиур 160 см, хар"] [aria-label="Нэмэх"]');
  assert.notEqual(await button("Хүлээн авах, "), "on", "тоо солигдсон: хуучин хуваарилалтаар бүртгэхгүй");
  // Давхар даралтын хоёр дахь нь: товч яг тэр байрлалдаа солигдсон, хуваарилалтыг хараахан уншаагүй.
  const twice = hammer("Хүлээн авах, 4 ш");
  await page.press("Хэнд оногдохыг харах");
  await twice;
  await sleep(500);
  assert.deepEqual(sent("POST", "/admin/batches/b2/arrivals"), []);
  server.fail = { status: 500, body: { error: { code: "INTERNAL", message: "Сервер завгүй байна." } } };
  server.delay = 250;
  await page.press("Хүлээн авах, 4 ш", 5);
  await nearby("Сервер завгүй байна.");
  assert.equal(await valueOf('input[aria-label="Хувцасны өлгүүр тавиур 160 см, хар энэ удаа ирсэн"]'), "4");
  server.fail = null;
  await page.press("Хүлээн авах, 4 ш", 5);
  await page.waitFor("ирсэн", () => /Ирсэн\s*45 ш/.test(document.body.innerText));
  const saved = sent("POST", "/admin/batches/b2/arrivals");
  assert.equal(saved.length, 2);
  assert.deepEqual(saved[1].body, { lines: [{ roundId: "g1", selections: { Сонголт: "160 см, хар" }, addQty: 4 }], expected: [{ roundId: "g1", selections: { Сонголт: "160 см, хар" }, arrivedQty: 8 }], notes: [] });
});

test("хариу ирсэн ч дэлгэц шинэчлэгдээгүй агшинд дарсан хоёр дахь даралт үйлдлийг давтахгүй", async () => {
  const server = stockServer();
  await open(server, "/batches?batch=b2", PHONE);
  await page.text("Энэ удаа ирсэн тоо");
  await set('input[aria-label="Хувцасны өлгүүр тавиур 160 см, хар энэ удаа ирсэн"]', "3");
  // Удаан утас: React хариуг авсан ч зурах ажил нь хоцорно (scheduler MessageChannel-аар дарааллаа авдаг).
  await page.eval(() => {
    const send = MessagePort.prototype.postMessage;
    MessagePort.prototype.postMessage = function (...args) { setTimeout(() => send.apply(this, args), 600); };
  });
  const previews = () => sent("POST", "/admin/batches/b2/arrivals/preview").length;
  await page.press("Хэнд оногдохыг харах");
  await sleep(250);
  await page.sends("POST", "/admin/batches/b2/arrivals/preview");
  assert.equal(previews(), 1);
  await page.press("Хэнд оногдохыг харах");
  await page.text("PH-002ABC");
  assert.equal(previews(), 1);
});

test("дутууг бүгдийг бөглөх, цэвэрлэх, нийт тоог шалтгаантай засах үйлдлүүд байсаар", async () => {
  const server = stockServer();
  await open(server, "/batches?batch=b2");
  await page.text("Энэ удаа ирсэн тоо");
  await page.press("Дутууг бүгдийг бөглөх");
  await page.text("Нийт авах");
  assert.ok(/Нийт авах\s*23 ш/.test(await body()));
  await page.press("Цэвэрлэх");
  assert.ok(/Нийт авах\s*0 ш/.test(await body()));
  await page.press("Нийт тоог засах");
  await set('input[aria-label="Хувцасны өлгүүр тавиур 160 см, хар нийт ирсэн"]', "7");
  await page.press("Засвар хадгалах");
  await nearby("шалтгаан");
  assert.deepEqual(writes(), []);
  await set('input[aria-label="Засварлах шалтгаан"]', "Буруу тоолсон");
  await page.press("Засвар хадгалах", 5);
  await page.waitFor("засагдсан", () => /Ирсэн\s*40 ш/.test(document.body.innerText));
  assert.deepEqual(writes().map((r) => r.body), [{ lines: [{ roundId: "g1", selections: { Сонголт: "160 см, хар" }, arrivedQty: 7 }], seen: [{ roundId: "g1", selections: { Сонголт: "160 см, хар" }, arrivedQty: 8 }], reason: "Буруу тоолсон", notes: [] }]);
});

test("нийт тоог өөр ажилтан түрүүлж зассан бол шинэ тоог харуулна, бичсэн нь хэвээр", async () => {
  const server = stockServer();
  await open(server, "/batches?batch=b2");
  await page.press("Нийт тоог засах");
  const field = 'input[aria-label="Хувцасны өлгүүр тавиур 160 см, хар нийт ирсэн"]';
  await set(field, "7");
  await set('input[aria-label="Засварлах шалтгаан"]', "Буруу тоолсон");
  server.batches.find((batch) => batch.id === "b2").products[0].variants[0].arrivedQty = 10;
  await page.press("Засвар хадгалах");
  await nearby("одоо 10");
  assert.equal(await page.eval((selector) => document.querySelector(selector).value, field), "7");
  await page.waitFor("шинэ тоо мөрөндөө", () => [...document.querySelectorAll("tbody tr")].some((e) => /160 см, хар/.test(e.innerText) && e.cells[2]?.innerText === "10"));
  await page.press("Засвар хадгалах");
  await page.waitFor("засагдсан", () => !document.body.innerText.includes("Нийт ирсэн тоог засах"));
  assert.deepEqual(writes().map((r) => r.body.seen[0].arrivedQty), [8, 10]);
});

test("0 карготой сонголт эхний сонголтын үнээр харагдахгүй; зөвхөн өөрчилсөн барааг илгээнэ; хадгалаагүй үнэтэй багц шилжихгүй", async () => {
  const server = stockServer();
  const { products } = server.batches.find((batch) => batch.id === "b1");
  products[0].variants[1].cargoFee = 0;
  await open(server, "/batches?batch=b1&tab=cargo", PHONE);
  const field = 'input[aria-label="Модон ор 160 × 200 нэгж карго"]';
  await page.waitFor("карго маягт", (selector) => Boolean(document.querySelector(selector)), field);
  assert.deepEqual([await valueOf(field), await valueOf(`input[aria-label="Модон ор ${products[0].variants[1].label} нэгж карго"]`)], ["5000", ""]);
  await set(field, "7500");
  await page.press("«Агуулахад» болгох");
  await page.press("Тийм, шилжүүлэх");
  await page.text("Карго үнийг бичсэн ч хадгалаагүй байна");
  await gone("шат руу шилжүүлэх үү?");
  assert.deepEqual(writes(), []);
  await page.press("Карго хадгалах");
  await page.press("Тийм, хадгалах", 5);
  await gone("Карго үнийг хадгалах уу?");
  await gone("Карго үнийг бичсэн ч хадгалаагүй байна");
  const items = sent("POST", "/admin/batches/b1/cargo-fees")[0].body.items;
  assert.deepEqual(items.map((item) => item.roundId), [products[0].roundId]);
  assert.deepEqual(items[0].variants.slice(0, 2).map((v) => [v.cargoFee, v.seen]), [[7500, 5000], [0, 0]]);
});

test("карго хадгалах нь мөнгөний өөрчлөлт: асууна, алдаа дэргэд, таб солиход бичсэн нь хэвээр", async () => {
  const server = stockServer();
  await open(server, "/batches?batch=b1&tab=cargo", PHONE);
  const field = 'input[aria-label="Модон ор 160 × 200 нэгж карго"]';
  await set(field, "7500");
  await tab("Ачааны ажлууд", "Бараа 1");
  await tab("Ачааны ажлууд", "Карго");
  // Хоёр таб дараалан дарахад сүүлчийнх нь үлдэнэ: хаяг нь зурагдсаны дараа тогтдог.
  await page.waitFor("карго таб", () => location.search.includes("tab=cargo") && [...document.querySelectorAll("button")].some((e) => e.innerText.trim() === "Карго хадгалах" && e.getClientRects().length > 0));
  assert.equal(await valueOf(field), "7500");
  assert.ok(await flat());
  await page.press("Карго хадгалах");
  await page.text("460,000₮");
  assert.deepEqual(writes(), []);
  server.fail = refused;
  server.delay = 250;
  await page.press("Тийм, хадгалах", 5);
  await nearby("Төлөв өөрчлөгдсөн байна.");
  assert.equal(await valueOf(field), "7500");
  server.fail = null;
  await page.press("Тийм, хадгалах", 5);
  await gone("Карго үнийг хадгалах уу?");
  assert.equal(sent("POST", "/admin/batches/b1/cargo-fees").length, 2);
  assert.deepEqual(sent("POST", "/admin/batches/b1/cargo-fees")[1].body.items[0].variants.map((v) => v.cargoFee), [7500, 5000]);
});

test("багцын шат солих, бараа салгах, захиалга хасах бүгд асууна", async () => {
  const server = stockServer();
  await open(server, "/batches?batch=b1");
  await page.press("«Агуулахад» болгох");
  await page.text("Агуулахад» шат руу шилжүүлэх үү?");
  await page.press("Үгүй");
  await tab("Ачааны ажлууд", "Бараа 1");
  await page.press("Хасах");
  await page.text("«Модон ор» барааг багцаас хасах уу?");
  await page.press("Үгүй");
  await tab("Ачааны ажлууд", "Захиалга");
  await page.text("PH-001ABC");
  await page.eval(() => [...document.querySelectorAll("tbody tr")].find((e) => e.innerText.includes("PH-001ABC")).querySelectorAll("button").forEach((e) => e.innerText.trim() === "Хасах" && e.click()));
  await page.text("PH-001ABC захиалгыг багцаас хасах уу?");
  assert.deepEqual(writes(), []);
  server.delay = 200;
  await page.press("Тийм, хасах", 5);
  await page.text("Хассан захиалга");
  assert.deepEqual(writes().map((r) => r.path), ["/admin/batches/b1/orders/o1/omit"]);
  await page.press("«Агуулахад» болгох");
  await page.press("Тийм, шилжүүлэх", 5);
  await page.text("Шат буцаах");
  assert.equal(sent("POST", "/admin/batches/b1/advance").length, 1);
});

test("багцын шат: бичигдсэн ч хариу нь тасарвал шинэ шатыг харуулна, хоёр шат алгасахгүй", async () => {
  const server = stockServer();
  await open(server, "/batches?batch=b1");
  await page.press("«Агуулахад» болгох");
  server.lose = 1;
  await page.press("Тийм, шилжүүлэх", 5);
  await page.text("Багцыг дахин уншлаа");
  await page.text("«Дууссан» болгох");
  assert.equal(server.batches.find((batch) => batch.id === "b1").stage, "AT_WAREHOUSE");
  assert.deepEqual(sent("POST", "/admin/batches/b1/advance").map((r) => r.body), [{ from: "IN_TRANSIT" }]);
});

test("багц үүсгэсэн ч хариу нь тасарвал дахин дарахад хоёр дахь хоосон багц үүсэхгүй", async () => {
  const server = stockServer();
  await open(server, "/batches");
  await page.text("Шинэ багц үүсгэх");
  await page.eval(() => [...document.querySelectorAll("summary")].find((e) => e.innerText.includes("Шинэ багц үүсгэх")).click());
  await set('input[placeholder^="Жишээ: 1-р сарын"]', "Шинэ ачаа");
  server.lose = 1;
  await page.press("Үүсгэх", 5);
  await page.text("Дахин дарахад давхар үүсэхгүй");
  await page.press("Үүсгэх", 3);
  await page.waitFor("багц нээгдсэн", () => location.search.includes("batch="));
  assert.equal(sent("POST", "/admin/batches").length, 1);
  assert.equal(server.batches.filter((batch) => batch.name === "Шинэ ачаа").length, 1);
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
  await page.text("PH-002ABC");
  await sleep(1_100);
  assert.equal(await page.eval(() => new URLSearchParams(location.search).get("code")), "PH-002ABC");
  await page.text("Одоо өгөх бараа");
});

test("бөөн SMS: асуухад харсан хүмүүст л явна. Жагсаалт өөрчлөгдсөн бол илгээхгүй, дахин шалгуулна", async () => {
  const server = stockServer();
  await open(server, "/batches?batch=b2&tab=orders");
  await page.press("Бүгдэд илгээх, 12 SMS");
  await page.text("12 хүнд 12 SMS илгээх үү?");
  assert.ok((await body()).includes("660₮"));
  server.smsExtra = 3;
  await hammer("Тийм, илгээх");
  await nearby("Жагсаалт өөрчлөгдсөн");
  assert.deepEqual(sent("POST", "/admin/batches/b2/arrival-sms"), [], "асуугаагүй 3 хүнд явах байсан");
  await page.text("15 хүнд 15 SMS илгээх үү?");
  await sleep(1_100);
  server.delay = 150;
  await page.press("Тийм, илгээх", 5);
  await gone("SMS илгээх үү?");
  const sends = sent("POST", "/admin/batches/b2/arrival-sms");
  assert.deepEqual(sends.map((r) => r.body.orderIds.length), [8, 7], "багцаар, хүн бүрд нэг удаа");
  assert.equal(new Set(sends.flatMap((r) => r.body.orderIds)).size, 15);
  assert.equal(new Set(sends.map((r) => r.body.sendKey)).size, 1);
  assert.equal(sends[0].body.previewToken.length, smsToken([]).length);
});

const numbers = (label) => page.waitFor(label, (name) => { const list = document.querySelector(`dl[aria-label="${name}"]`); return list && [...list.children].map((e) => `${e.querySelector("dt").innerText} ${e.querySelector("dd").innerText}`); }, label);
/** Нэг хүн гурван захиалгатай; утасгүй, өмнө илгээсэн, бараа нь ирээгүй хоёр захиалгатай нэг хүн. */
const mixed = (extra) => (draft) => ({
  ...draft, template: true, priceEach: 70, ...extra,
  recipients: draft.recipients.map((row, i) => (i < 3 ? { ...row, customerId: "same", name: "Б. Давхар", phone: "99887766" } : row)),
  skipped: [["no_phone", "k1", "Утас алга"], ["already_sent", "k2", "Аль хэдийн илгээсэн"], ["not_arrived", "k3", "Бараа ирээгүй"], ["not_arrived", "k3", "Бараа ирээгүй"]].map(([kind, customerId, reason], i) => ({ orderId: `z${i}`, code: `PH-Z0${i}`, customerId, name: null, kind, reason, status: null, error: null })),
});

test("бараа ирсэн SMS: илгээхээс өмнө хүн, дугаар, SMS, үнэ, дүн, давхар авах хүн, алгасах шалтгаан; өргөн бүрт", async () => {
  for (const width of [320, 390, 1280]) {
    const server = stockServer();
    server.smsDraft = mixed();
    await open(server, "/batches?batch=b2&tab=orders", { width, height: 900 });
    assert.deepEqual(await numbers("Илгээх SMS"), ["Хүн 10", "Дугаар 10", "SMS 12", "Нэг SMS 70₮", "Нийт дүн 840₮"]);
    const text = await body();
    for (const part of ["НӨАТ ороогүй", "1 хүнд нэгээс олон SMS очно", "Б. Давхар 9988-7766: 3 захиалга, 3 SMS", "Алгасах 3 хүн:", "утасгүй 1", "өмнө илгээсэн 1", "бараа ирээгүй 1"]) assert.ok(text.includes(part), part);
    assert.ok(!text.includes("үлдэгдэл дууссан"));
    await page.press("Бүгдэд илгээх, 12 SMS");
    await page.text("10 хүнд 12 SMS илгээх үү?");
    await page.text("12 SMS, ойролцоогоор 840₮");
    assert.equal(await page.eval(() => document.documentElement.scrollWidth), width);
    assert.deepEqual(writes(), []);
    await page.close();
    page = undefined;
  }
});

test("бараа ирсэн SMS: үнэ мэдэгдэхгүй бол дүн зохиохгүй, урт бичвэр хоёр SMS", async () => {
  const server = stockServer();
  server.smsDraft = (draft) => ({ ...draft, priceEach: null, recipients: draft.recipients.map((row) => ({ ...row, segments: 2 })) });
  server.smsReply = () => ({ spent: null });
  await open(server, "/batches?batch=b2&tab=orders", PHONE);
  assert.deepEqual(await numbers("Илгээх SMS"), ["Хүн 12", "Дугаар 12", "SMS 24", "Нэг SMS Үнэ мэдэгдэхгүй"]);
  await page.press("Бүгдэд илгээх, 24 SMS");
  await page.text("24 SMS. Үнэ нь мэдэгдэхгүй.");
  await page.press("Тийм, илгээх");
  assert.deepEqual(await numbers("Үр дүн"), ["Явсан 12", "Яваагүй 0", "Тодорхойгүй 0"]);
  await page.text("зарцуулсан дүнг бичээгүй");
});

test("бараа ирсэн SMS: дууссаны дараа явсан, яваагүй, тодорхойгүй, зарцуулсан; үлдэгдэл дуусвал улаан анхааруулга", async () => {
  const server = stockServer();
  server.smsDraft = mixed();
  // Эхний хэсэгт нэг яваагүй, хоёр нь хариугүй. Хоёр дахь хэсэгт үлдэгдэл дуусаж зогсоно.
  let part = 0;
  server.smsReply = (go) => ((part += 1) === 1 ? { sent: 5, pending: 5, unknown: 2, failed: [{ orderId: go[0].orderId, code: go[0].code, error: "Дугаар буруу" }], spent: 350 } : { sent: 1, pending: 1, unsent: 2, failed: [{ orderId: go[1].orderId, code: go[1].code, error: "x" }], spent: 70, stopped: "verify.mn-ийн үлдэгдэл дууссан." });
  await open(server, "/batches?batch=b2&tab=orders", PHONE);
  await page.press("Бүгдэд илгээх, 12 SMS");
  server.smsDraft = mixed();
  await page.press("Тийм, илгээх");
  assert.deepEqual(await numbers("Үр дүн"), ["Явсан 6", "Яваагүй 4", "Тодорхойгүй 2", "Зарцуулсан 420₮"]);
  await page.text("явсан байж болно, тэгвэл 140₮ хүртэл нэмж хасагдана");
  await nearby("үлдэгдэл дууссан");
  await page.close();

  const poor = stockServer();
  poor.smsDraft = mixed({ lowBalance: true });
  await open(poor, "/batches?batch=b2&tab=orders", PHONE);
  await nearby("verify.mn-ийн үлдэгдэл дууссан байна");
  assert.equal(await page.eval(() => document.querySelector('[role="alert"] a').href), "https://verify.mn/");
  await page.press("Бүгдэд илгээх, 12 SMS");
  await page.text("10 хүнд 12 SMS илгээх үү?");
  await nearby("verify.mn-ийн үлдэгдэл дууссан байна");
});

test("бараа ирсэн SMS: хариу тасарвал явсан гэж ч, яваагүй гэж ч хэлэхгүй", async () => {
  const server = stockServer();
  server.smsDraft = mixed();
  const { api } = server;
  let chunk = 0;
  server.api = (entry) => { const reply = api(entry); return entry.path.endsWith("/arrival-sms") && (chunk += 1) === 2 ? { drop: true } : reply; };
  await open(server, "/batches?batch=b2&tab=orders", PHONE);
  await page.press("Бүгдэд илгээх, 12 SMS");
  await page.press("Тийм, илгээх");
  assert.deepEqual(await numbers("Үр дүн"), ["Явсан 8", "Яваагүй 0", "Тодорхойгүй 4", "Зарцуулсан 440₮"]);
  await nearby("8 / 12 дугаарын хүсэлт дууссан");
});

test("багцын дэлгэц утсанд: таб бүр хажуу тийш гүйхгүй, 240 захиалгатай ч нээгдэнэ", async () => {
  await open(stockServer({ riders: 240 }), "/batches?batch=b1", { width: 360, height: 780 });
  await page.text("Энэ удаа ирсэн тоо");
  for (const [name, text] of [["Карго", "Карго хадгалах"], ["Бараа 1", "Бараа нэмэх"], ["Захиалга", "PH-239ABC"], ["Түүх", "Ирэлт бүртгэсэн"]]) {
    await tab("Ачааны ажлууд", name);
    await page.text(text);
    assert.ok(await flat(), name);
  }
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
  await tab("Гаргалтын шүүлт", "Хаагдаагүй");
  await page.waitFor("Excel түгжигдсэн", () => [...document.querySelectorAll("button")].find((e) => e.innerText.trim() === "Excel").disabled);
  assert.ok((await body()).includes("Хувцасны өлгүүр тавиур"), "хуучин жагсаалт харагдсаар");
  assert.equal(await button("Хэвлэх"), "off");
  await page.text("Охидын ягаан куртик");
  await page.waitFor("шинэ", () => !document.body.innerText.includes("Хувцасны өлгүүр тавиур"));
  assert.match(await page.eval(() => location.search), /closed=open/);
  assert.equal(await button("Excel"), "on");
  await page.press("Excel");
  await page.text("Худалдан авагчид");
  assert.equal(await button("Excel татах"), "on");
});

/* ---------- Эрх ---------- */

test("STAFF: барааг олгоно, хүргэлт, буцаалтыг зөвхөн харна; данс, тайлан, багц гарахгүй", async () => {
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
  assert.equal(await page.eval(() => [...document.querySelectorAll("tbody button, tbody input")].length), 0);
  await page.goto(`${SHOP}/returns?month=${month}&days=${month}-20`);
  await page.text("148,500₮");
  await hidesOffice("буцаалт");
  assert.equal(await page.eval(() => document.querySelectorAll('main input[type="checkbox"]').length), 0);
  await page.goto(`${SHOP}/orders/by-product`);
  await page.text("Хувцасны өлгүүр тавиур");
  await hidesOffice("бараагаар");
  await page.goto(`${SHOP}/batches`);
  await page.waitFor("буцаагдсан", () => !location.pathname.endsWith("/batches"));
  assert.deepEqual(page.requests.filter((r) => r.path.startsWith("/admin/batches")), []);
  assert.equal(writes().length, 1);
});

test("360px: бүх жагсаалт карт, хажуу тийш гүйхгүй", async () => {
  const server = stockServer({ arrivedCount: 60, deliveries: 60, payouts: 60, batches: 12 });
  const size = { width: 360, height: 780 };
  await open(server, "/handover", size);
  for (const [path, text] of [["/handover", "Хүлээж байгаа"], ["/handover?code=PH-001ABC", "Одоо өгөх бараа"], ["/handover?tab=done", "О. Сувд"], ["/deliveries", "Хүннү хотхон"], ["/deliveries?tab=history", "PH-000DEL"], [`/returns?month=${month}&days=${month}-20`, "148,500₮"], ["/batches", "23 ш дутуу"], ["/orders/by-product", "46 ш"], ["/orders/by-product?round=k0", "Үлдэгдэлтэй"]]) {
    await page.goto(SHOP + path);
    await page.text(text);
    assert.ok(await flat(), path);
  }
});

test("360px: хуваагдах зайгүй урт нэр, багц, бараа, хаягтай ч хуудас яг дэлгэцийн өргөнтэй", async () => {
  const server = stockServer({ long: true });
  const wide = [];
  const check = async (name) => { await sleep(120); if (!(await flat())) wide.push(name); };
  await open(server, "/handover", { width: 360, height: 780 });
  for (const [path, text, act] of [
    ["/handover", "Хүлээж байгаа"], ["/handover?code=PH-001ABC", "Одоо өгөх бараа"], ["/handover?q=9910", "хэрэглэгч олдлоо"], ["/handover?tab=done", "О. Сувд"],
    ["/deliveries", "PH-000DEL", async () => { await page.press("Хүргэсэн"); await page.text("хүргэсэн үү?"); }], ["/deliveries?tab=history", "PH-000DEL"],
    [`/returns?month=${month}&days=${month}-20`, "148,500₮", async () => { await click('li input[type="checkbox"]'); await page.press("Шилжүүлсэн гэж тэмдэглэх"); }], [`/returns?month=${month}&days=${month}-20&tab=goods`, "297,000₮"],
    ["/batches", "23 ш дутуу"], ["/batches?batch=b2", "Энэ удаа ирсэн", async () => { await page.press("Бүгдийг бөглөх"); await page.press("Хэнд оногдохыг харах"); await page.text("PH-001ABC"); }],
    ["/batches?batch=b1&tab=cargo", "Карго хадгалах"], ["/batches?batch=b1&tab=products", "Бараа нэмэх", async () => { await page.press("Хасах"); }], ["/batches?batch=b2&tab=orders", "PH-001ABC", async () => { await page.press("Бүгдэд илгээх, 12 SMS"); }], ["/batches?batch=b2&tab=history", "Ирэлт бүртгэсэн"],
    ["/orders/by-product", "46 ш", async () => { await page.press("Хэн авсныг харах"); await page.text("Бүх 38 хүн"); }], ["/orders/by-product?round=k0", "Үлдэгдэлтэй"],
  ]) {
    await page.goto(SHOP + path);
    await page.text(text);
    await check(path);
    if (act) { await act(); await check(`${path}: үйлдлийн дараа`); }
  }
  assert.deepEqual(wide, []);
});
