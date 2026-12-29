/** «Бараагаар»: гурван хэсэг, сонголт, хэвлэсний дараах асуулт, «Замд болгох», буцаах. Сервер хуурамч. Эхлээд `npm run build`. */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { after, afterEach, before, test } from "node:test";
import { launchChrome, sleep } from "../helpers/chrome.mjs";
import { copyBuild, startNext } from "../helpers/nextServer.mjs";
import { ADMIN, LONG } from "./admin.mjs";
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

const PHONE = { width: 390, height: 844 }, WIDE = { width: 1280, height: 900 }, SCREENS = [PHONE, WIDE];
const PATH = "/workspace/shop/orders/by-product";
const open = async (server, query = "", size = WIDE) => {
  page = await chrome.newPage({ origin: web.origin, api: server.api, ...ADMIN, ...size });
  await page.goto(PATH + query);
  await page.eval(() => { window.printed = []; URL.createObjectURL = (blob) => { blob.text().then((text) => window.printed.push(text)); return "about:blank"; }; window.open = () => ({ focus() {}, print() {}, close() {}, addEventListener() {}, document: { readyState: "complete" } }); const click = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (!this.download) click.call(this); }; });
};
const shot = async (name) => { if (process.env.SHOTS) await sleep(400); if (process.env.SHOTS) writeFileSync(`${process.env.SHOTS}/${name}.png`, await page.screenshot()); };
const flat = async () => assert.equal(await page.eval(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
const body = () => page.eval(() => document.body.innerText);
const tabs = () => page.eval(() => [...document.querySelectorAll('nav[aria-label="Гаргалтын шүүлт"] button')].map((e) => e.innerText.replace(/\s+/g, " ").trim()));
const tab = (start) => page.waitFor(`таб «${start}»`, (text) => { const e = [...document.querySelectorAll("main nav button, dialog nav button")].find((b) => b.innerText.replace(/\s+/g, " ").trim().startsWith(text)); e?.click(); return Boolean(e); }, start);
const cards = () => page.eval(() => [...document.querySelectorAll("main li h2")].map((e) => e.innerText.trim()));
const only = (...names) => page.waitFor(`бараа ${names}`, (want) => !document.querySelector('main [aria-busy="true"]') && JSON.stringify([...document.querySelectorAll("main li h2")].map((e) => e.innerText.trim())) === JSON.stringify(want), names);
const pick = (name) => page.waitFor(`${name} сонгох`, (n) => { const e = document.querySelector(`main input[type="checkbox"][aria-label^="${n}, "]`); if (!e || e.disabled) return false; e.click(); return true; }, name);
const inDialog = (name, times = 1) => page.waitFor(`цонх: «${name}»`, ([n, k]) => { const e = [...document.querySelectorAll("dialog[open] button")].find((b) => b.innerText.trim() === n && !b.disabled); for (let i = 0; e && i < k; i += 1) e.click(); return Boolean(e); }, [name, times]);
const value = (label, next) => page.waitFor(`«${label}» бичих`, ([name, text]) => { const field = [...document.querySelectorAll("dialog label")].find((e) => e.innerText.startsWith(name))?.querySelector("input, select"); if (!field || field.disabled || (field.tagName === "SELECT" && ![...field.options].some((o) => o.value === text))) return false; Object.getOwnPropertyDescriptor(field.constructor.prototype, "value").set.call(field, text); field.dispatchEvent(new Event(field.tagName === "SELECT" ? "change" : "input", { bubbles: true })); return true; }, [label, next]);
const valueOf = (label) => page.eval((name) => [...document.querySelectorAll("dialog label")].find((e) => e.innerText.startsWith(name))?.querySelector("input, select")?.value, label);
const ships = () => page.requests.filter((r) => r.path === "/admin/batches/ship");
const printed = (n = 0) => page.waitFor(`хэвлэсэн ${n}`, (i) => window.printed[i], n);
const RACK = "Хувцасны өлгүүр тавиур", SHOE = "Үүдний өлгүүртэй гутлын шүүгээ", BED = "Модон ор", COAT = "Охидын ягаан куртик";
const ASK = "Эдгээрийг «Замд» болгох уу?";

for (const size of SCREENS) {
  test(`${size.width}: гурван хэсэг тоотой, «Бүгд»; сонгоод хэвлэхэд яг тэр бараа, дараа нь асууна; «Одоо биш» гэвэл юу ч болохгүй; «Замд болгох» маягт, 5 даралт нэг ачаа; буцаах`, async () => {
    const server = stockServer({ rounds: 6 });
    await open(server, "", size);
    await only(RACK, SHOE, `${RACK} 4`, `${SHOE} 5`);
    assert.deepEqual(await tabs(), ["Захиалга авч байгаа 2", "Замд гараагүй 4", "Замд 0", "Бүгд"]);
    await flat();
    await shot(`ship-list-${size.width}`);
    await pick(RACK);
    await pick(SHOE);
    await page.text("2 бараа, 64 ширхэг сонгосон");
    await flat();
    await shot(`ship-picked-${size.width}`);
    await page.press("Хэвлэх, 2");
    await page.text("Сонгосон 2 бараа, 64 ширхэг орно.");
    await page.press("Сонгосныг хэвлэх");
    const html = await printed();
    assert.ok(html.includes(RACK) && html.includes(SHOE) && !html.includes(`${RACK} 4`));
    await page.text(`Хэвлэсэн 2 бараа, 64 ширхэг. ${ASK}`);
    await flat();
    await shot(`ship-ask-${size.width}`);
    await page.press("Одоо биш");
    await page.waitFor("асуулт хаагдсан", (text) => !document.body.innerText.includes(text), ASK);
    assert.deepEqual(ships(), []);

    await page.press("Сонгосныг хэвлэх");
    await page.text(ASK);
    await page.eval(() => [...document.querySelectorAll('[role="alertdialog"] button')].find((e) => e.innerText.trim() === "Замд болгох").click());
    await page.text("Шинэ ачаа");
    assert.match(await valueOf("Ачааны нэр"), /^\d+-р сарын \d+-(ны|ний) ачаа$/);
    assert.match(await valueOf("Ирж эхлэх өдөр"), /^\d{4}-\d\d-\d\d$/);
    assert.ok((await valueOf("Ирж дуусах өдөр")) >= (await valueOf("Ирж эхлэх өдөр")));
    await flat();
    await shot(`ship-form-${size.width}`);
    await value("Ачааны нэр", "Шинэ жилийн ачаа");
    server.delay = 250;
    await inDialog("Замд болгох", 5);
    await page.text("2 бараа «Замд» боллоо");
    server.delay = 0;
    assert.equal(ships().length, 1);
    const sent = ships()[0];
    assert.ok(sent.key);
    assert.deepEqual([sent.body.name, sent.body.rounds.map((row) => [row.roundId, row.qty]), sent.body.batchId], ["Шинэ жилийн ачаа", [["k0", 46], ["k1", 18]], undefined]);
    await only(`${RACK} 4`, `${SHOE} 5`);
    assert.deepEqual(await tabs(), ["Захиалга авч байгаа 2", "Замд гараагүй 2", "Замд 2", "Бүгд"]);
    await flat();
    await shot(`ship-done-${size.width}`);
    await tab("Замд 2");
    await only(RACK, SHOE);
    assert.match(await body(), /«Шинэ жилийн ачаа», ирэх/);
    await flat();
    await shot(`ship-transit-${size.width}`);
    await page.press("Буцаах");
    await page.text("Буцаалаа. 2 бараа «Замд гараагүй» болсон.");
    await page.waitFor("хоосорсон", () => document.querySelectorAll("main li h2").length === 0);
    await tab("Замд гараагүй");
    await only(RACK, SHOE, `${RACK} 4`, `${SHOE} 5`);
    assert.deepEqual(page.errors, []);
  });

  test(`${size.width}: хэвлэснээс хойш тоо өөрчлөгдвөл зөрүүг хэлж дахин хэвлэхийг санал болгоно, шинэ тоогоор болно`, async () => {
    const server = stockServer({ rounds: 6 });
    await open(server, "", size);
    await pick(RACK);
    await page.press("Excel, 1");
    await page.press("Excel татах");
    await page.text(`Excel-д авсан 1 бараа, 46 ширхэг. ${ASK}`);
    server.rounds[0].byVariant[0].qty += 2;
    server.rounds[0].qty += 2;
    await page.eval(() => [...document.querySelectorAll('[role="alertdialog"] button')].find((e) => e.innerText.trim() === "Замд болгох").click());
    await inDialog("Замд болгох");
    await page.text("Хэвлэснээс хойш тоо өөрчлөгдсөн");
    assert.match(await body(), /Хувцасны өлгүүр тавиур, 160 см, хар: 21 ш байсан, одоо 23 ш/);
    await flat();
    await shot(`ship-changed-${size.width}`);
    assert.equal(server.batches[0].id, "b2", "ачаа үүсээгүй");
    await inDialog("Дахин хэвлэх");
    await page.text(`Excel-д авсан 1 бараа, 48 ширхэг. ${ASK}`);
    await page.eval(() => [...document.querySelectorAll('[role="alertdialog"] button')].find((e) => e.innerText.trim() === "Замд болгох").click());
    await inDialog("Замд болгох");
    await page.text("1 бараа «Замд» боллоо");
    assert.deepEqual(ships().map((r) => r.body.rounds[0].qty), [46, 48]);
  });
}

test("«Бүгдийг сонгох»: захиалга авч байгаа, замд яваа, бэлэн, ирсэн нь орохгүй, шалтгааныг хэлнэ; товч яг болох барааны тоотой", async () => {
  const server = stockServer({ rounds: 6 });
  Object.assign(server.rounds[1], { batch: { id: "b1", name: "12-р сарын 3-р ачаа", etaFrom: null, etaTo: null } });
  Object.assign(server.rounds[4], { state: "ready", closeAt: server.rounds[4].closeAt });
  await open(server, "?state=all");
  await page.waitFor("бүгд", () => document.querySelectorAll("main li h2").length === 6);
  await page.eval(() => [...document.querySelectorAll("main label")].find((e) => e.innerText.trim() === "Бүгдийг сонгох").click());
  await page.text("6 бараа,");
  const bar = await page.eval(() => document.querySelector('[aria-label="Сонгосон бараа"]').innerText);
  for (const words of [`${BED}, ${COAT}: захиалга авч байгаа`, `${SHOE}: аль хэдийн замд`, `${RACK} 4: бэлэн бараа`, "Замд болгох, 2"]) assert.ok(bar.includes(words), `${words}: ${bar}`);
  await page.press("Замд болгох, 2");
  await page.text("2 бараа, 64 ширхэг");
  await inDialog("Замд болгох");
  await page.text("2 бараа «Замд» боллоо");
  assert.deepEqual(ships()[0].body.rounds.map((row) => row.roundId), ["k0", "k5"]);
  // Захиалга авч байгаа барааг л хэвлэвэл асуухгүй.
  await tab("Захиалга авч байгаа");
  await only(BED, COAT);
  await page.press("Хэвлэх");
  await page.press("Сонгосныг хэвлэх");
  await printed();
  await sleep(200);
  assert.ok(!(await body()).includes(ASK));
});

test("байгаа ачаанд нэмэх: ирэх өдөр нь тэр ачааных; хариу тасарвал дахин дарахад нэг л ачаа; өөр хүн түрүүлбэл шалтгаан", async () => {
  const server = stockServer({ rounds: 6 });
  await open(server);
  await pick(RACK);
  await page.press("Замд болгох, 1");
  await tab("Байгаа ачаанд нэмэх");
  assert.equal(await page.eval(() => [...document.querySelectorAll("dialog button")].find((e) => e.innerText.trim() === "Замд болгох").disabled), true, "ачаа сонгоогүй");
  await value("Аль ачаанд", "b1");
  await page.text("Ирэх өдөр нь тэр ачааных:");
  server.lose = 1;
  await inDialog("Замд болгох");
  await page.text("давхар ачаа үүсэхгүй");
  await inDialog("Замд болгох");
  await page.text("1 бараа «Замд» боллоо");
  assert.deepEqual([ships().length, ships()[0].key === ships()[1].key, ships()[1].body.batchId, "etaFrom" in ships()[1].body, server.shipKeys.size], [2, true, "b1", false, 1]);

  await pick(SHOE);
  await page.press("Замд болгох, 1");
  await page.text("Ачааны нэр");
  server.rounds[1].batch = { id: "b4", name: "12-р сарын 4-р ачаа", etaFrom: null, etaTo: null };
  await inDialog("Замд болгох");
  await page.text("аль хэдийн «12-р сарын 4-р ачаа»-нд орсон");
  await page.waitFor("жагсаалт шинэчлэгдсэн", (name) => ![...document.querySelectorAll("main li h2")].some((e) => e.innerText.trim() === name), SHOE);
});

test("ирсэн гэж бүртгэгдсэн бол буцаахгүй, шалтгаан нь товчны дэргэд; STAFF хэвлэнэ ч замд болгохгүй; хуучин холбоос", async () => {
  const server = stockServer({ rounds: 6 });
  await open(server);
  await pick(RACK);
  await page.press("Замд болгох, 1");
  await inDialog("Замд болгох");
  await page.text("1 бараа «Замд» боллоо");
  server.rounds[0].arrivedQty = 3;
  await page.press("Буцаах");
  await page.text(`«${RACK}» ирсэн гэж бүртгэгдсэн тул буцаахгүй.`);
  await page.close();

  await open(stockServer({ role: "STAFF", rounds: 6 }));
  await pick(RACK);
  await page.text("1 бараа, 46 ширхэг сонгосон");
  assert.ok(!(await body()).includes("Замд болгох"));
  await page.press("Хэвлэх, 1");
  await page.press("Сонгосныг хэвлэх");
  await printed();
  await sleep(200);
  assert.ok(!(await body()).includes(ASK));
  await page.goto(`${PATH}?closed=open`);
  await page.waitFor("нээлттэй", () => document.querySelector('nav[aria-label="Гаргалтын шүүлт"] [aria-pressed="true"]')?.innerText.startsWith("Захиалга авч байгаа"));
  // Таб дарагдсан нь жагсаалт ирсэн гэсэн үг биш.
  await page.waitFor(BED, (name) => !document.querySelector('main [aria-busy="true"]') && [...document.querySelectorAll("main li h2")].some((e) => e.innerText.trim() === name), BED);
});

for (const size of SCREENS) {
  test(`${size.width}: хуудсаа хаасны дараа багцын хуудаснаас буцаана: үйлдэл бүр огноо, бараа, ширхэгтэй; асуулттай; ирсэн бол товчны оронд шалтгаан`, async () => {
    const server = stockServer({ rounds: 6 }), url = "/workspace/shop/batches?batch=s1&tab=products";
    const ship = async (name, into) => {
      await open(server, "", size);
      await pick(name);
      await page.press("Замд болгох, 1");
      await page.text("Ачааны нэр");
      if (into) { await tab("Байгаа ачаанд"); await value("Аль ачаанд", into); }
      await inDialog("Замд болгох");
      await page.text("1 бараа «Замд» боллоо");
      await page.close();
    };
    await ship(RACK);
    await ship(SHOE, "s1");
    await open(server, "", size);
    const rows = () => page.eval(() => [...document.querySelectorAll("main section li, main li")].filter((e) => / бараа, \d+ ширхэг/.test(e.innerText)).map((e) => e.innerText.replace(/\s+/g, " ").trim()));
    await page.goto(url);
    await page.text("Замд болгосон");
    const seen = await rows();
    assert.equal(seen.length, 2, await body());
    for (const [i, qty] of [18, 46].entries()) assert.match(seen[i], new RegExp(`^1 бараа, ${qty} ширхэг .*\\d+:\\d\\d, Т. Админ Буцаах$`));
    await flat();
    await shot(`batch-undo-${size.width}`);

    // Нэг нь ирсэн: түүнд шалтгаан, нөгөөд нь товч.
    server.rounds.find((round) => round.name === RACK).arrivedQty = 2;
    await page.goto(url);
    await page.text(`«${RACK}» ирсэн гэж бүртгэгдсэн тул буцаахгүй.`);
    assert.deepEqual((await rows()).map((text) => text.endsWith("Буцаах")), [true, false]);
    await shot(`batch-undo-arrived-${size.width}`);
    server.rounds.find((round) => round.name === RACK).arrivedQty = 0;
    await page.goto(url);
    await page.waitFor("хоёр товч", () => [...document.querySelectorAll("main button")].filter((e) => e.innerText.trim() === "Буцаах").length === 2);

    // Дээд мөр нь сүүлд нэмсэн: буцаахад ачаа, нөгөө бараа нь хэвээр.
    const undoTop = () => page.eval(() => [...document.querySelectorAll("main button")].find((e) => e.innerText.trim() === "Буцаах").click());
    await undoTop();
    await page.text("1 барааг «Замд гараагүй» болгож буцаах уу?");
    await flat();
    await shot(`batch-undo-ask-${size.width}`);
    await page.press("Үгүй");
    await undoTop();
    await page.press("Тийм, буцаах");
    await page.text("Буцаасан, ");
    const undone = () => page.requests.filter((r) => r.path.endsWith("/undo")).map((r) => r.path);
    assert.deepEqual(undone(), ["/admin/batches/shipments/sh2/undo"]);
    assert.deepEqual([SHOE, RACK].map((name) => server.rounds.find((round) => round.name === name).batch?.id), [undefined, "s1"]);
    // Ачааг үүсгэсэн, сүүлийн бараа: хоосорсон ачаа арилж, жагсаалт руу буцна.
    await undoTop();
    await page.press("Тийм, буцаах");
    await page.text("Хоосорсон ачаа арилсан.");
    assert.equal(undone().length, 2);
    await page.waitFor("жагсаалт руу", () => !location.search.includes("batch="));
  });
}

test("320px, хэт урт нэр: жагсаалт, сонголт, асуулт, маягт өргөсөхгүй", async () => {
  await open(stockServer({ rounds: 6, long: true }), "", { width: 320, height: 700 });
  await page.text(LONG.product);
  await page.eval(() => [...document.querySelectorAll("main label")].find((e) => e.innerText.trim() === "Бүгдийг сонгох").click());
  await page.text("4 бараа,");
  await flat();
  await page.press("Хэвлэх, 4");
  await page.press("Сонгосныг хэвлэх");
  await page.text(ASK);
  await flat();
  await page.press("Замд болгох, 4");
  await page.text("Ачааны нэр");
  await flat();
  await inDialog("Замд болгох");
  await page.text("4 бараа «Замд» боллоо");
  await flat();
});
