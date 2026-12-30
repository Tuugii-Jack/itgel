/** «Бараагаар»: хоёр таб, өдрөөр, хэн захиалсан, одоо хаана, хэвлэх, Excel, «Замд болгох». Сервер хуурамч. Эхлээд `npm run build`. */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { after, afterEach, before, test } from "node:test";
import { launchChrome, sleep } from "../helpers/chrome.mjs";
import { copyBuild, startNext } from "../helpers/nextServer.mjs";
import { ADMIN, LONG } from "./admin.mjs";
import { cargoServer } from "./cargo.mjs";
import { stockServer } from "./stock.mjs";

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

const PHONE = { width: 390, height: 844 }, TABLET = { width: 768, height: 1024 }, WIDE = { width: 1280, height: 900 }, SCREENS = [PHONE, TABLET, WIDE];
const PATH = "/workspace/shop/orders/by-product", RACK = "Хувцасны өлгүүр тавиур", SHOE = "Үүдний өлгүүртэй гутлын шүүгээ", BED = "Модон ор", ASK = "«Замд» болгох уу?";
const open = async (server, query = "?state=closed", size = WIDE, path = PATH) => {
  page = await chrome.newPage({ origin: web.origin, api: server.api, ...ADMIN, ...size });
  await page.beforeLoad(`window.printed = []; URL.createObjectURL = (blob) => { blob.text().then((text) => window.printed.push(text)); return "about:blank"; }; window.open = () => ({ focus() {}, print() {}, close() {}, addEventListener() {} }); HTMLAnchorElement.prototype.click = new Proxy(HTMLAnchorElement.prototype.click, { apply(run, link) { if (!link.download) run.call(link); } });`);
  await page.goto(path + query);
};
/** SHOTS=хавтас өгвөл дэлгэцийн зураг хадгална. */
const shot = async (name) => { if (process.env.SHOTS) { await sleep(450); writeFileSync(`${process.env.SHOTS}/${name}.png`, await page.screenshot()); } };
/** Хуудас яг дэлгэцийн өргөнтэй, хүснэгтгүй. */
const flat = async () => assert.equal(await page.eval(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
const body = () => page.eval(() => document.body.innerText);
const gone = (text) => page.waitFor(`«${text}» арилсан`, (t) => !document.body.innerText.includes(t), text);
const idle = () => page.waitFor("жагсаалт шинэ", () => !document.querySelector('main [aria-busy="true"]') && document.querySelector('main input[aria-label="Бүгдийг сонгох"]')?.disabled === false);
const tabs = () => page.eval(() => [...document.querySelectorAll('nav[aria-label="Гаргалтын шүүлт"] button')].map((e) => `${e.innerText.replace(/\s+/g, " ").trim()}${e.getAttribute("aria-pressed") === "true" ? " *" : ""}`));
const tab = (start) => page.waitFor(`таб «${start}»`, (text) => { const e = [...document.querySelectorAll('nav[aria-label="Гаргалтын шүүлт"] button')].find((b) => b.innerText.trim().startsWith(text)); e?.click(); return Boolean(e); }, start);
/** Өдрийн мөрүүд: «12-р сарын 27-нд хаагдсан 2 бараа, 64 ш». */
const days = () => page.eval(() => [...document.querySelectorAll("main h2 button[aria-expanded]")].map((e) => e.innerText.replace(/\s+/g, " ").trim()));
const day = (n) => page.waitFor(`${n} дахь өдөр`, (i) => { const e = document.querySelectorAll("main h2 button[aria-expanded]")[i]; e?.click(); return Boolean(e); }, n);
const goods = () => page.eval(() => [...document.querySelectorAll("main li h3")].map((e) => e.innerText.trim()));
const see = (...names) => page.waitFor(`бараа ${names}`, (want) => JSON.stringify([...document.querySelectorAll("main li h3")].map((e) => e.innerText.trim())) === JSON.stringify(want), names);
const check = (label) => page.waitFor(`чагт «${label}»`, (text) => { const e = [...document.querySelectorAll('main input[type="checkbox"]')].find((box) => box.getAttribute("aria-label")?.startsWith(text) && !box.disabled); e?.click(); return Boolean(e); }, label);
const pressIn = (role, name, times = 1) => page.waitFor(`«${name}»`, ([where, text, n]) => { const e = [...document.querySelectorAll(`${where} button`)].find((b) => b.innerText.trim() === text && !b.disabled); for (let i = 0; e && i < n; i += 1) e.click(); return Boolean(e); }, [role, name, times]);
const button = (name) => page.eval((text) => { const e = [...document.querySelectorAll("main button")].find((b) => b.innerText.trim() === text && b.offsetParent); return !e ? "байхгүй" : e.disabled ? "off" : "on"; }, name);
const named = (label) => page.waitFor(`«${label}»`, (text) => { const e = document.querySelector(`main [aria-label="${text}"]`); e?.click(); return Boolean(e); }, label);
const search = async (text) => { await page.eval(() => { const field = document.querySelector('main input[placeholder="Барааны нэр"]'); field.focus(); field.select(); }); await page.type(text); };
const asked = (path) => page.requests.filter((r) => r.method === "GET" && r.path === path);
const daysAsked = () => asked("/admin/orders/by-product/days"), goodsAsked = () => asked("/admin/orders/by-product/goods"), buyersAsked = () => page.requests.filter((r) => /^\/admin\/rounds\/\w+\/orders$/.test(r.path));
const ships = () => page.requests.filter((r) => r.path === "/admin/cargo/ship");
const printed = (n = 0) => page.waitFor(`хэвлэсэн ${n}`, (i) => window.printed[i], n);
/** Хоёр хаагдсан бараа нэг өдөрт, нэг нь замд, нэг нь ирсэн. */
const world = (extra = {}) => { const server = stockServer({ rounds: 10, ...extra }); server.rounds[1].closeAt = server.rounds[0].closeAt; Object.assign(server.rounds[5], { shipped: true, arrivedQty: 5 }); Object.assign(server.rounds[8], { shipped: true, arrivedQty: 46 }); return server; };

for (const size of SCREENS) {
  test(`${size.width}: анхдагч нь «Захиалга авч байгаа», өдрөөр хаалттай; өдрийг нээхэд л бараа нь; «N хүн» мөрийн доор нэр, утас, сонголт, ширхэг, төлөвтэй; захиалга нээгээд буцахад байрандаа`, async () => {
    await open(world({ arrivedCount: 40 }), "", size);
    await page.text("хаагдана");
    assert.deepEqual(await tabs(), ["Захиалга авч байгаа 4 *", "Хаагдсан 6"]);
    assert.equal((await days()).length, 4);
    assert.match((await days())[0], /^\d+-р сарын \d+-нд хаагдана 1 бараа, 46 ш$/);
    assert.deepEqual([await goods(), goodsAsked().length, daysAsked().length], [[], 0, 1]);
    await flat();
    await shot(`list-open-${size.width}`);
    await tab("Хаагдсан");
    await page.text("хаагдсан");
    await idle();
    assert.match(await page.eval(() => location.search), /state=closed/);
    assert.equal((await days()).length, 5);
    assert.match((await days())[0], /хаагдсан 2 бараа, 64 ш$/);
    assert.match(await body(), /192 ш, барааны дүн [\d,]+₮\. Орсон төлбөр биш\./);
    await day(0);
    await see(RACK, SHOE);
    assert.deepEqual(goodsAsked().map((r) => r.query), ["?ids=k0%2Ck1"]);
    const text = await body();
    for (const words of ["1. Хэвлэх", "38 хүн", "160 см, хар", "1-р гаргалт, нэгж 285,000₮"]) assert.ok(text.includes(words), words);
    await flat();
    await shot(`list-closed-${size.width}`);

    await named(`${RACK}: 38 хүн`);
    await page.text("Төлбөр, цуцалсныг харах");
    assert.deepEqual(buyersAsked().map((r) => r.path), ["/admin/rounds/k0/orders"]);
    const rows = await page.eval(() => [...document.querySelectorAll('section[aria-label$=": захиалсан хүмүүс"] li')].map((e) => e.innerText.replace(/\s+/g, " ").trim()));
    assert.equal(rows.length, 36, "цуцалсан, төлөөгүй нь бүтэн хуудсанд");
    assert.match(rows[0], /^.+ \d{4}-\d{4} (160 см, хар 1 ш|1 ш 160 см, хар) Захиалсан$/);
    await flat();
    await shot(`list-people-${size.width}`);
    await page.eval(() => document.querySelectorAll('section[aria-label$=": захиалсан хүмүүс"] li button')[20].scrollIntoView({ block: "center" }));
    const at = await page.eval(() => window.scrollY);
    await page.eval(() => document.querySelectorAll('section[aria-label$=": захиалсан хүмүүс"] li button')[20].click());
    await page.waitFor("захиалга", () => location.search.includes("order=o") && Boolean(document.querySelector("main h1")));
    await page.eval(() => history.back());
    await see(RACK, SHOE);
    assert.ok(Math.abs((await page.eval(() => window.scrollY)) - at) < 3, "байрандаа");
    assert.deepEqual([daysAsked().length, goodsAsked().length, buyersAsked().length], [2, 1, 1], "буцахад дахин татахгүй");
    await page.press("Төлбөр, цуцалсныг харах");
    await page.text("Үлдэгдэлтэй");
    assert.match(await page.eval(() => location.search), /round=k0/);
    assert.equal(buyersAsked().length, 1);
    assert.deepEqual(page.errors, []);
  });

  test(`${size.width}: сонгоод хэвлэхэд яг тэр бараа, дараа нь «Ачаа»-тай ижил асуулт; «Одоо биш» гэвэл юу ч болохгүй; нэр, ирэх өдөр асуухгүй; 5 даралт нэг ачаа; буцаах`, async () => {
    await open(world(), "?state=closed", size);
    await page.text("64 ш");
    assert.deepEqual([await button("Хэвлэх"), await button("Excel"), await button("Замд болгох")], size === WIDE ? ["off", "off", "байхгүй"] : ["байхгүй", "байхгүй", "байхгүй"], "сонгоогүй бол хэвлэхгүй");
    await day(0);
    await check(`${RACK} сонгох`);
    await check(`${SHOE} сонгох`);
    await page.text("2 бараа, 64 ш");
    assert.ok(await page.eval(() => document.querySelector('main input[placeholder="Барааны нэр"]').getBoundingClientRect().width >= 170), "хайлтын бичвэр багтана");
    await page.press("Хэвлэх");
    await page.text("Сонгосон 2 бараа, 64 ш орно.");
    await flat();
    await shot(`picked-${size.width}`);
    await page.press("Сонгосныг хэвлэх");
    const html = await printed();
    assert.ok(html.includes(RACK) && html.includes(SHOE) && !html.includes(`${RACK} 4`));
    await page.text(`Хэвлэсэн 2 бараа, 64 ширхэгийг ${ASK}`);
    await flat();
    await shot(`ask-${size.width}`);
    assert.equal(await page.eval(() => [...document.querySelectorAll("main button")].filter((e) => e.innerText.trim() === "Замд болгох" && e.offsetParent).length), 1, "асуулт нээлттэй үед товч давхардахгүй");
    await page.press("Одоо биш");
    await gone(ASK);
    assert.deepEqual(ships(), []);

    await page.press("Хэвлэх");
    await page.press("Сонгосныг хэвлэх");
    await page.text(ASK);
    assert.equal(await page.eval(() => document.querySelectorAll('main input[type="date"], dialog[open]').length), 0);
    await pressIn('[role="alertdialog"]', "Замд болгох", 5);
    await page.text("2 бараа, 64 ширхэг «Замд» боллоо");
    assert.equal(ships().length, 1);
    assert.ok(ships()[0].key);
    assert.deepEqual(Object.keys(ships()[0].body), ["rounds"]);
    assert.deepEqual(ships()[0].body.rounds.map((row) => [row.roundId, row.qty]), [["k0", 46], ["k1", 18]]);
    await page.waitFor("замд", () => document.body.innerText.split("2. Замд").length === 3);
    assert.deepEqual(await tabs(), ["Захиалга авч байгаа 4", "Хаагдсан 6 *"], "хаагдсан хэвээр, хаана нь л солигдоно");
    await flat();
    await shot(`shipped-${size.width}`);
    await sleep(750);
    await page.press("Буцаах");
    await page.text("Буцаалаа. 2 бараа «Хэвлэх» хэсэгт орлоо.");
    await page.waitFor("буцсан", () => document.body.innerText.split("1. Хэвлэх").length === 3);
    assert.deepEqual(page.errors, []);
  });
}

test("хэвлэснээс хойш тоо өөрчлөгдвөл зөрүүг хэлж дахин татна, шинэ тоогоор болно", async () => {
  const server = world();
  await open(server);
  await day(0);
  await check(`${RACK} сонгох`);
  await page.press("Excel");
  await page.press("Excel татах");
  await page.text(`Excel-д авсан 1 бараа, 46 ширхэгийг ${ASK}`);
  server.rounds[0].byVariant[0].qty += 2;
  server.rounds[0].qty += 2;
  await pressIn('[role="alertdialog"]', "Замд болгох");
  await page.text("Excel-д авснаас хойш тоо өөрчлөгдсөн");
  assert.match(await body(), /Хувцасны өлгүүр тавиур, 160 см, хар: 21 ш байсан, одоо 23 ш/);
  await flat();
  await page.press("Дахин татах");
  await page.text(`Excel-д авсан 1 бараа, 48 ширхэгийг ${ASK}`);
  await pressIn('[role="alertdialog"]', "Замд болгох");
  await page.text("1 бараа, 48 ширхэг «Замд» боллоо");
  assert.deepEqual(ships().map((r) => r.body.rounds[0].qty), [46, 48]);
});

test("нээгээгүй өдрөө бүхлээр нь сонгож болно; замд яваа, ирсэн нь орохгүй, шалтгааныг хэлнэ; захиалга авч байгаа барааг хэвлэхэд асуухгүй; цаасан дээр сая шинэчлэгдсэн тоо", async () => {
  const server = world();
  await open(server);
  await page.text("64 ш");
  await check("Бүгдийг сонгох");
  await page.text("6 бараа, 192 ш");
  assert.equal(goodsAsked().length, 0, "сонгоход бараа татахгүй");
  server.rounds[0].byVariant[0].qty += 1;
  server.rounds[0].qty += 1;
  await page.press("Замд болгох");
  await page.text(`Сонгосон 4 бараа, 129 ширхэгийг ${ASK}`);
  for (const words of [`Орохгүй. ${SHOE} 5: аль хэдийн замд.`, `Орохгүй. ${RACK} 8: бүрэн ирсэн.`]) assert.ok((await body()).includes(words), words);
  await pressIn('[role="alertdialog"]', "Замд болгох");
  await page.text("4 бараа, 129 ширхэг «Замд» боллоо");
  assert.deepEqual(ships()[0].body.rounds.map((row) => row.roundId).sort(), ["k0", "k1", "k4", "k9"]);
  // Замд болгох юмгүй сонголт.
  await idle();
  await check("Бүгдийг сонгох");
  await page.press("Замд болгох");
  await page.text("Замд болгох бараа алга.");

  await tab("Захиалга авч байгаа");
  await page.text("хаагдана");
  await idle();
  await check("Бүгдийг сонгох");
  assert.equal(await button("Замд болгох"), "байхгүй");
  await page.press("Хэвлэх");
  await page.press("Сонгосныг хэвлэх");
  assert.ok((await printed()).includes(BED));
  await sleep(200);
  assert.ok(!(await body()).includes(ASK));
});

test("хариу тасарвал дахин дарахад нэг л ачаа; өөр хүн түрүүлбэл шалтгаан, шинэ байдал; ирсэн бол буцаахгүй", async () => {
  const server = world();
  await open(server);
  await day(0);
  await check(`${RACK} сонгох`);
  await page.press("Замд болгох");
  await page.text(ASK);
  server.lose = 1;
  await pressIn('[role="alertdialog"]', "Замд болгох");
  await page.text("Дахин дарна уу: давхар болохгүй.");
  await pressIn('[role="alertdialog"]', "Замд болгох");
  await page.text("1 бараа, 46 ширхэг «Замд» боллоо");
  assert.deepEqual([ships().length, ships()[0].key === ships()[1].key, server.shipKeys.size], [2, true, 1]);
  server.rounds[0].arrivedQty = 3;
  await sleep(750);
  await page.press("Буцаах");
  await page.text(`«${RACK}» ирсэн гэж бүртгэгдсэн тул буцаахгүй.`);

  await check(`${SHOE} сонгох`);
  await page.press("Замд болгох");
  await page.text(ASK);
  server.rounds[1].shipped = true;
  await pressIn('[role="alertdialog"]', "Замд болгох");
  await page.text(`«${SHOE}»: аль хэдийн замд`);
  await page.waitFor("шинэ байдал", () => document.body.innerText.includes("2. Замд, 3 ирсэн") && document.body.innerText.split("2. Замд").length === 3);
});

test("«Одоо хаана»: «Ачаа»-гийн тэр хэсэг, тэр бараатайгаа; STAFF-д зөвхөн бичвэр, хэвлэнэ ч замд болгохгүй", async () => {
  await open(world(), "?state=closed&q=тавиур");
  await see(RACK, `${RACK} 4`, `${RACK} 8`);
  const places = () => page.eval(() => [...document.querySelectorAll('main li a[href^="/workspace/shop/cargo"]')].map((e) => [e.innerText.trim(), e.getAttribute("href").replace("/workspace/shop/cargo", "")]));
  assert.deepEqual(await places(), [["1. Хэвлэх", "?stage=print&good=k0"], ["1. Хэвлэх", "?stage=print&good=k4"], ["3. Ирсэн", "?stage=arrived&good=k8"]]);
  await page.goto(`${PATH}?state=closed&q=шүүгээ`);
  await page.text("2. Замд, 5 ирсэн");
  assert.deepEqual((await places()).filter(([text]) => text.startsWith("2.")), [["2. Замд, 5 ирсэн", "?stage=transit&good=k5"]]);
  await page.close();

  await open(world({ role: "STAFF" }));
  await day(0);
  await see(RACK, SHOE);
  assert.deepEqual([await places(), (await body()).split("1. Хэвлэх").length], [[], 3]);
  await named(`${RACK}: 38 хүн`);
  await page.text("Төлбөр, цуцалсныг харах");
  await check(`${RACK} сонгох`);
  assert.equal(await button("Замд болгох"), "байхгүй");
  await page.press("Хэвлэх");
  await page.press("Сонгосныг хэвлэх");
  await printed();
  await sleep(200);
  assert.ok(!(await body()).includes(ASK));
});

test("«Ачаа»-гийн «N хүн»: тэр бараа, хүмүүс нь нээлттэй, аль ч табынх нь; «Бүх барааг харах»", async () => {
  await open(cargoServer(), "", WIDE, "/workspace/shop/cargo");
  await day(0);
  const href = await page.waitFor("хүн", () => [...document.querySelectorAll('main li a[href*="by-product"]')][0]?.getAttribute("href"));
  assert.equal(href, `${PATH}?state=closed&good=a1`);
  await page.close();

  await open(world(), "?state=closed&good=k5");
  await page.text("Нэг бараа харагдаж байна");
  await see(`${SHOE} 5`);
  await page.text("Төлбөр, цуцалсныг харах");
  assert.deepEqual([daysAsked().length, goodsAsked().length, buyersAsked().length], [1, 1, 1]);
  await shot("one-good-1280");
  await page.press("Бүх барааг харах");
  await page.waitFor("бүгд", () => document.querySelectorAll("main h2 button[aria-expanded]").length === 5);
  assert.equal(await page.eval(() => location.search), "?state=closed");
  // Захиалга авч байгаа барааны холбоос табаа өөрөө олно.
  await page.goto(`${PATH}?state=closed&good=k2`);
  await see(BED);
  assert.deepEqual(await tabs(), ["Захиалга авч байгаа *", "Хаагдсан"]);
  await page.goto(`${PATH}?good=байхгүй`);
  await page.text("Энэ бараанд захиалга алга.");
});

test("хайлт: таарсан өдрүүд өөрөө нээгдэнэ, сонголт хайлтаас хайлтад үлдэнэ; огноо; хуучин холбоос", async () => {
  const server = world();
  await open(server);
  await page.text("64 ш");
  await search("тавиур");
  await see(RACK, `${RACK} 4`, `${RACK} 8`);
  await check(`${RACK} сонгох`);
  await search("шүүгээ 9");
  await see(`${SHOE} 9`);
  await check(`${SHOE} 9 сонгох`);
  await page.text("2 бараа, 64 ш");
  await page.press("Excel");
  await page.press("Excel татах");
  const file = await printed();
  assert.ok(file.includes(RACK) && file.includes(`${SHOE} 9`) && !file.includes(`${RACK} 4`));
  await page.press("Одоо биш");
  await page.press("Шүүлт цэвэрлэх");
  await page.waitFor("бүх өдөр", () => document.querySelectorAll("main h2 button[aria-expanded]").length === 5);

  const [year, month, date] = new Date(new Date(server.rounds[4].closeAt).getTime() + 28_800_000).toISOString().slice(0, 10).split("-").map(Number);
  await page.press("Огноо");
  await page.press(String(year));
  await page.press(`${month}-р сар`);
  await page.press(`${date} (1)`);
  await see(`${RACK} 4`);
  assert.match(await page.eval(() => location.search), new RegExp(`year=${year}&month=${month}&days=${date}`));
  await shot("dates-1280");

  for (const [query, want] of [["?closed=open", "Захиалга авч байгаа 4 *"], ["?closed=all", "Хаагдсан 6 *"], ["?state=transit", "Хаагдсан 6 *"], ["?state=waiting", "Хаагдсан 6 *"], ["", "Захиалга авч байгаа 4 *"]]) {
    await page.goto(PATH + query);
    await page.text("ш, барааны дүн");
    assert.ok((await tabs()).includes(want), `${query}: ${await tabs()}`);
  }
  await page.goto(`${PATH}?state=closed&q=огт байхгүй`);
  await page.text("нэртэй бараа алга");
  await page.press("Хайлтыг цэвэрлэх");
  await page.text("хаагдсан");
});

test("30-аас олон өдрийг цааш үзнэ, давхардахгүй, алдагдахгүй", async () => {
  const server = stockServer({ rounds: 160 });
  server.rounds.forEach((round, i) => { if (round.closed) round.closeAt = new Date(Date.now() - (1 + (i % 80)) * 86_400_000).toISOString(); });
  await open(server);
  await page.text("хаагдсан");
  assert.equal((await days()).length, 30);
  assert.ok((await body()).includes("Гарсан өдрүүдэд "));
  await page.press("Өмнөхийг үзэх");
  await page.waitFor("бүх өдөр", () => ![...document.querySelectorAll("main button")].some((e) => e.innerText.trim() === "Өмнөхийг үзэх"));
  const all = await days();
  assert.deepEqual([new Set(all).size === all.length, all.reduce((total, text) => total + Number(/(\d+) бараа/.exec(text)[1]), 0)], [true, 80]);
});

test("320px, хэт урт нэр: жагсаалт, хүмүүс, сонголт, асуулт өргөсөхгүй", async () => {
  await open(world({ long: true }), "?state=closed", { width: 320, height: 700 });
  await page.text("64 ш");
  await flat();
  await day(0);
  await page.text(LONG.product);
  await named(`${LONG.product}: 38 хүн`);
  await page.text("Төлбөр, цуцалсныг харах");
  await flat();
  await check("Бүгдийг сонгох");
  await flat();
  await page.press("Хэвлэх");
  await page.press("Сонгосныг хэвлэх");
  await page.text(ASK);
  await flat();
  await pressIn('[role="alertdialog"]', "Замд болгох");
  await page.text("«Замд» боллоо");
  await flat();
  assert.ok((await body()).includes(LONG.name));
});
