/** «Ачаа»: Хэвлэх, Замд, Ирсэн, SMS. Сервер хуурамч: `cargo.mjs`. Эхлээд `npm run build`. */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { after, afterEach, before, test } from "node:test";
import { launchChrome, sleep } from "../helpers/chrome.mjs";
import { copyBuild, startNext } from "../helpers/nextServer.mjs";
import { ADMIN } from "./admin.mjs";
import { BED, CHAIR, COAT, cargoServer, LAMP, RACK, SHOE } from "./cargo.mjs";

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
const CARGO = "/workspace/shop/cargo";
const open = async (server, query = "", size = WIDE, path = CARGO) => {
  page = await chrome.newPage({ origin: web.origin, api: server.api, ...ADMIN, ...size });
  await page.beforeLoad(`window.printed = []; URL.createObjectURL = (blob) => { blob.text().then((text) => window.printed.push(text)); return "about:blank"; }; window.open = () => ({ focus() {}, print() {}, close() {}, addEventListener() {} });`);
  await page.goto(path + query);
};
/** SHOTS=хавтас өгвөл дэлгэцийн зураг хадгална. */
const shot = async (name) => { if (process.env.SHOTS) { await sleep(450); writeFileSync(`${process.env.SHOTS}/${name}.png`, await page.screenshot()); } };
/** Хуудас яг дэлгэцийн өргөнтэй, утсанд ч хүснэгтгүй, гүйдэг хүснэгтгүй. */
const flat = async () => assert.equal(await page.eval(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
const body = () => page.eval(() => document.body.innerText);
const gone = (text) => page.waitFor(`«${text}» алга болох`, (t) => !document.body.innerText.includes(t), text);
const sent = (path) => page.requests.filter((r) => r.path === `/admin/cargo${path}`);
const writes = () => page.requests.filter((r) => r.method !== "GET" && !/preview$|\/of$/.test(r.path));
const query = (want) => page.waitFor(`хаяг «${want}»`, (text) => location.search === text, want);
/** Өдрийн мөрийг нээнэ, хаана. */
const day = (title) => page.waitFor(`өдөр «${title}»`, (text) => { const e = [...document.querySelectorAll("main li button[aria-expanded]")].find((b) => b.innerText.trim().startsWith(text)); e?.click(); return Boolean(e); }, title);
const days = () => page.eval(() => [...document.querySelectorAll("main li button[aria-expanded]")].map((e) => e.innerText.replace(/\s+/g, " ").trim()));
const daysAre = (...want) => page.waitFor(`өдрүүд ${want}`, (list) => !document.querySelector('main [aria-busy="true"]') && JSON.stringify([...document.querySelectorAll("main li button[aria-expanded]")].map((e) => e.innerText.replace(/\s+/g, " ").trim())) === list, JSON.stringify(want));
/** Чагт: «… сонгох», өдрийнх «…: бүгдийг сонгох». */
const tick = (label) => page.waitFor(`чагт «${label}»`, (text) => { const e = [...document.querySelectorAll('main input[type="checkbox"]')].find((b) => b.getAttribute("aria-label").startsWith(text)); if (!e || e.disabled) return false; e.click(); return true; }, label);
const ticked = () => page.eval(() => [...document.querySelectorAll('main li input[type="checkbox"]:checked')].map((e) => e.getAttribute("aria-label")));
const fill = (label, value) => page.waitFor(`талбар «${label}»`, ([name, text]) => {
  const field = [...document.querySelectorAll("input, select")].find((e) => e.getClientRects().length && (e.getAttribute("aria-label") === name || e.closest("label")?.innerText.trim().startsWith(name)));
  if (!field || field.disabled) return false;
  Object.getOwnPropertyDescriptor(field.constructor.prototype, "value").set.call(field, text);
  field.dispatchEvent(new Event(field.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
  return true;
}, [label, value]);
const valueOf = (label) => page.eval((name) => document.querySelector(`input[aria-label="${name}"]`)?.value ?? null, label);
/** Мөрийн «…». */
const more = (name) => page.waitFor(`«…» ${name}`, (text) => { const e = [...document.querySelectorAll("main li button")].find((b) => b.getAttribute("aria-label")?.startsWith(text)); e?.click(); return Boolean(e); }, name);
const step = (name) => page.waitFor(`алхам «${name}»`, (n) => { const e = [...document.querySelectorAll('nav[aria-label="Ачааны алхам"] button')].find((b) => b.innerText.includes(n)); e?.click(); return Boolean(e); }, name);
const fee = (name) => `${name}: нэг ширхгийн карго`;

for (const size of SCREENS) {
  test(`${size.width}: 4 том товч тоогүй, өдрийн хаалттай мөр; нээхэд л бараа нь татагдана; хэвлээд «Замд» болгож, буцаана`, async () => {
    const server = cargoServer();
    await open(server, "", size);
    await daysAre("Өчигдөр хаагдсан 2 бараа, 13 ш", `${(await page.waitFor("өдрүүд", () => document.querySelectorAll("main li button[aria-expanded]")[1]?.innerText))?.split("\n")[0]} 1 бараа, 7 ш`);
    assert.deepEqual(await page.eval(() => [...document.querySelectorAll('nav[aria-label="Ачааны алхам"] button')].map((e) => [e.innerText.replace(/\s+/g, " ").trim(), e.getAttribute("aria-current"), Math.round(e.getBoundingClientRect().height) >= 58])), [["1 Хэвлэх", "step", true], ["2 Замд", null, true], ["3 Ирсэн", null, true], ["4 SMS", null, true]]);
    assert.equal(sent("/goods").length, 0, "хаалттай өдрийн барааг татахгүй");
    await flat();
    await shot(`cargo-print-${size.width}`);
    await day("Өчигдөр хаагдсан");
    await page.text("Тоонд ороогүй: 2 ш төлөөгүй.");
    assert.equal(sent("/goods").length, 1);
    await tick(`${RACK} сонгох`);
    await page.press("Хэвлэх, 1");
    await page.text("Хэвлэсэн 1 бараа, 10 ширхэгийг «Замд» болгох уу?");
    const html = await page.waitFor("хэвлэсэн", () => window.printed[0]);
    assert.ok(html.includes(RACK) && !html.includes(SHOE));
    await flat();
    await shot(`cargo-print-ask-${size.width}`);
    await page.press("Одоо биш");
    await gone("болгох уу?");
    assert.deepEqual(writes(), []);
    await tick(`${SHOE} сонгох`);
    await page.press("Хэвлэх, 2");
    await page.text("Хэвлэсэн 2 бараа, 13 ширхэгийг «Замд» болгох уу?");
    await page.press("Замд болгох", 4);
    await page.text("2 бараа, 13 ширхэг «Замд» боллоо");
    assert.equal(sent("/ship").length, 1, "олон дарахад нэг хүсэлт");
    assert.deepEqual(Object.keys(sent("/ship")[0].body), ["rounds"], "нэр, ирэх өдөр асуухгүй, илгээхгүй");
    await flat();
    await shot(`cargo-shipped-${size.width}`);
    await page.waitFor("замд орсон өдөр хэвлэхээс гарах", () => document.querySelectorAll("main li button[aria-expanded]").length === 1);
    // «Замд болгох»-ын яг оронд «Буцаах» гардаг: олон дарсны сүүлийнх нь сая хийснийг буцаахгүй.
    await sleep(750);
    assert.equal(sent("/undo").length, 0);
    await page.press("Буцаах");
    await page.text("Буцаалаа. 2 бараа «Хэвлэх» хэсэгт орлоо.");
    await page.waitFor("өдөр буцаж гарсан", () => document.querySelectorAll("main li button[aria-expanded]").length === 2);
  });

  test(`${size.width}: удаан яваа нь дээрээ; өөр өдрийн 3 барааг нэг дор ирсэн болгоно: дутуу тоо, сонголтын карго, хоосон ба 0 карго; бүхэлд нь буцаана`, async () => {
    const server = cargoServer();
    await open(server, "?stage=transit", size);
    await page.text("15 хоносон");
    assert.deepEqual((await days()).map((text) => text.split(" хоносон")[0]), ["15", "3"]);
    await day("15 хоносон");
    await day("3 хоносон");
    for (const name of [COAT, CHAIR, LAMP]) await tick(`${name} сонгох`);
    await page.text("Ирсэн гэж сонгосон 3 бараа");
    assert.equal(await valueOf(fee(COAT)), "5000", "сүүлийн үнээр бөглөгдсөн");
    assert.equal(await valueOf(fee(LAMP)), "8000");
    await page.press("Ирсэн болгох, 16 ширхэг");
    await page.text("Карго бичнэ үү");
    assert.equal(await page.eval(() => document.activeElement?.getAttribute("aria-label")), fee(CHAIR), "хоосон карго руу шууд");
    assert.deepEqual(writes(), []);
    await fill(fee(CHAIR), "0");
    // Охидын куртик дутуу: ягаан 5-аас 3, цэнхэр 3 нь өөр үнэтэй.
    await page.waitFor("дутуу ирсэн", (name) => { const e = [...document.querySelectorAll('section[aria-label="Ирсэн гэж сонгосон"] > ul > li')].find((row) => row.innerText.includes(name)); const b = [...(e?.querySelectorAll("button") ?? [])].find((x) => x.innerText.trim() === "Дутуу ирсэн"); b?.click(); return Boolean(b); }, COAT);
    await fill(`${COAT}, Ягаан ширхэг`, "3");
    await fill(fee(`${COAT}, Цэнхэр`), "6500");
    await flat();
    await shot(`cargo-transit-${size.width}`);
    await page.press("Ирсэн болгох, 14 ширхэг");
    await page.text("Карго 0₮, үнэгүй юу?");
    assert.deepEqual(writes(), []);
    await shot(`cargo-zero-${size.width}`);
    await page.press("Тийм, үнэгүй", 4);
    await page.text("3 бараа, 14 ширхэг «Ирсэн» боллоо");
    assert.equal(sent("/receive").length, 1);
    const asked = sent("/receive")[0].body;
    assert.deepEqual([asked.zeroOk, asked.lines.map((line) => [line.roundId, Object.values(line.selections).join(), line.seen, line.add, line.cargoFee])], [true, [["t1", "Ягаан", 0, 3, 5000], ["t1", "Цэнхэр", 0, 3, 6500], ["t2", "", 0, 4, 0], ["t3", "", 2, 4, 8000]]]);
    await page.waitFor("үлдсэн нь «Замд» хэвээр", () => document.querySelectorAll("main li button[aria-expanded]").length === 1);
    assert.match((await days())[0], /^15 хоносон .*1 бараа, 2 ш$/);
    await flat();
    await shot(`cargo-received-${size.width}`);
    await sleep(750);
    assert.equal(sent("/arrivals/undo").length, 0);
    await page.press("Буцаах");
    await page.text("Буцаалаа. 14 ширхэг «Замд» боллоо.");
    assert.deepEqual(sent("/arrivals/undo").map((r) => r.body), [{ groupId: "g2" }]);
    assert.equal(server.groups[0].undoneAt, undefined, "өмнөх ирэлт хэвээр");
  });

  test(`${size.width}: ирэлт бүр нэг мөр; нэгийг нь буцаана; «SMS рүү» дарахад тэр барааны хүмүүс чагтлагдсан`, async () => {
    const server = cargoServer();
    await open(server, "?stage=arrived", size);
    await day("Өчигдөр ирсэн");
    await page.text("карго 8,000₮");
    await flat();
    await shot(`cargo-arrived-${size.width}`);
    await tick(`${LAMP} сонгох`);
    await page.press("SMS рүү, 1 бараа");
    await query("?stage=sms");
    await page.text("1 хүн");
    // Дулаан буцалгагчийн хүн: Анужин. Дөрөв дэх нь бараагаа аваад жагсаалтад алга.
    assert.deepEqual((await ticked()).filter((label) => !label.includes("бүгдийг")), ["Э. Анужин сонгох"]);
    await flat();
    await shot(`cargo-sms-${size.width}`);
    await step("Ирсэн");
    // SMS хэсэгт ч «Өчигдөр ирсэн» мөр бий: шинэ хэсэг нь зурагдсаныг хүлээнэ.
    await daysAre("Өчигдөр ирсэн 1 бараа, 2 ш");
    await day("Өчигдөр ирсэн");
    await page.press("Буцаах");
    await page.text(`${LAMP}: 2 ширхгийг буцаах уу?`);
    server.blocked = "Буцаахгүй. Э. Анужин каргогоо төлсөн байна.";
    await page.press("Тийм, буцаах");
    await page.waitFor("шалтгаан мөрөндөө", (text) => [...document.querySelectorAll('main li [role="alert"]')].some((e) => e.innerText.includes(text)), server.blocked);
    server.blocked = null;
    server.told = 1;
    await page.press("Буцаах");
    await page.press("Тийм, буцаах");
    await page.text("1 хүнд «бараа ирлээ» SMS явчихсан байгаа.");
    await page.text("Ирсэн бараа алга.");
    assert.deepEqual(sent("/arrivals/undo").at(-1).body, { groupId: "g0", roundId: "t3" });
  });

  test(`${size.width}: SMS: шинэ хүнд дүнтэй асууж явуулна, өмнө нь явсанд тусад нь «дахин» асууна; явсны дараа жагсаалтад хэвээр`, async () => {
    const server = cargoServer();
    await open(server, "?stage=sms", size);
    await day("Өчигдөр ирсэн");
    await page.text("3 бараа, 4 ш");
    await page.waitFor("чип", () => [...document.querySelectorAll("main nav button")].some((e) => e.innerText.replace(/\s+/g, " ").trim() === "SMS яваагүй 2"));
    await flat();
    await tick("Бүгдийг сонгох");
    await page.press("SMS явуулах, 4 хүн");
    await page.text("2 хүнд 2 SMS явуулах уу?");
    const text = await body();
    for (const part of ["2 SMS, ойролцоогоор 110₮", "72220011", "Алгасах 1 хүн: утасгүй 1", "Өмнө нь SMS явсан 1 хүнийг дараа нь тусад нь асууна."]) assert.ok(text.includes(part), part);
    await flat();
    await shot(`cargo-sms-ask-${size.width}`);
    await sleep(1_050);
    await page.press("Тийм, явуулах", 4);
    await page.text("Өмнө нь SMS явсан 1 хүнд дахин явуулах уу?");
    assert.deepEqual([sent("/sms").length, server.sms], [1, ["c0", "c1"]]);
    await flat();
    await shot(`cargo-sms-again-${size.width}`);
    await sleep(1_050);
    await page.press("Тийм, дахин явуулах");
    await page.waitFor("явсан", (n) => !document.body.innerText.includes("дахин явуулах уу?") && document.body.innerText.includes(n), "Бүгдэд SMS явсан");
    assert.deepEqual([sent("/sms").length, sent("/sms")[1].body.resend, server.sms], [2, true, ["c0", "c1", "c2"]]);
    assert.ok((await body()).includes("Б. Болор"), "бараагаа автал жагсаалтад үлдэнэ");
  });
}

test("хэвлэснээс хойш тоо өөрчлөгдсөн бол юу ч өөрчлөхгүй, шинэ тоогоор дахин хэвлэнэ", async () => {
  const server = cargoServer();
  await open(server);
  await day("Өчигдөр хаагдсан");
  await tick(`${RACK} сонгох`);
  await page.press("Хэвлэх, 1");
  await page.text("10 ширхэгийг «Замд» болгох уу?");
  server.rounds[0].variants[0].ordered = 7;
  await page.press("Замд болгох");
  await page.text("Хэвлэснээс хойш тоо өөрчлөгдсөн");
  assert.match(await body(), /Хар.*6.*7/);
  assert.equal(server.rounds[0].shipped, null);
  await page.press("Дахин хэвлэх");
  await page.text("Хэвлэсэн 1 бараа, 11 ширхэгийг «Замд» болгох уу?");
  await page.waitFor("хоёр дахь цаас", () => window.printed.length === 2);
  await page.press("Замд болгох");
  await page.text("1 бараа, 11 ширхэг «Замд» боллоо");
  assert.notEqual(sent("/ship")[0].key, sent("/ship")[1].key);
});

test("өдрийн мөрийн «Хэвлэх»: нээхгүйгээр тэр өдрийн бүх бараа; хэвлэлгүйгээр ч «Замд» болгож болно", async () => {
  await open(cargoServer());
  await page.waitFor("өдрийн товч", () => { const e = document.querySelector('button[aria-label="Өчигдөр хаагдсан: хэвлэх"]'); e?.click(); return Boolean(e); });
  await page.text("Хэвлэсэн 2 бараа, 13 ширхэгийг «Замд» болгох уу?");
  await page.press("Одоо биш");
  await tick("Бүгдийг сонгох");
  await page.press("Замд болгох");
  await page.text("Сонгосон 3 бараа, 20 ширхэгийг «Замд» болгох уу?");
  assert.equal(await page.eval(() => window.printed.length), 1);
});

test("хайлт: таарсан өдрүүд өөрөө нээгдэнэ, URL-д; сонголт хайлт солиход хэвээр", async () => {
  await open(cargoServer());
  await day("Өчигдөр хаагдсан");
  await tick(`${SHOE} сонгох`);
  await page.eval((text) => { const e = document.querySelector('main input[type="search"], main input[placeholder="Барааны нэр"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, text); e.dispatchEvent(new Event("input", { bubbles: true })); }, "модон");
  await page.waitFor("хайсан бараа өөрөө нээгдсэн", (name) => [...document.querySelectorAll("main li h3")].map((e) => e.innerText.trim()).join() === name, BED);
  await page.text("1 бараа, 3 ш");
  assert.ok((await page.eval(() => decodeURIComponent(location.search))).includes("q=модон"));
  await tick(`${BED} сонгох`);
  await page.text("2 бараа, 10 ш");
});

test("«Бүгдэд ижил карго» бүх нүдийг бөглөнө; хоёр админ зэрэг бүртгэвэл давхар орохгүй, бичсэн нь хэвээр", async () => {
  const server = cargoServer();
  await open(server, "?stage=transit");
  await page.text("15 хоносон");
  await tick("Бүгдийг сонгох");
  await page.text("Ирсэн гэж сонгосон 3 бараа");
  await fill("Бүгдэд ижил карго", "7000");
  for (const name of [COAT, CHAIR, LAMP]) assert.equal(await valueOf(fee(name)), "7000");
  await page.text("карго 112,000₮");
  // Энэ хооронд өөр админ буцалгагчийн 1 ширхгийг бүртгэв.
  server.rounds.find((row) => row.name === LAMP).variants[0].arrived = 3;
  await page.press("Ирсэн болгох, 16 ширхэг");
  await page.waitFor("алдаа", () => document.querySelector('main [role="alert"]')?.innerText.includes("Өөр ажилтан"));
  await page.press("Ирсэн болгох, 15 ширхэг");
  await page.text("3 бараа, 15 ширхэг «Ирсэн» боллоо");
  assert.deepEqual(sent("/receive").at(-1).body.lines.map((line) => [line.seen, line.add, line.cargoFee]), [[0, 5, 7000], [0, 3, 7000], [0, 4, 7000], [3, 3, 7000]]);
});

test("«Ирсэн болгох»-ын хариу тасарвал дахин дарахад давхар бүртгэгдэхгүй", async () => {
  const server = cargoServer();
  await open(server, "?stage=transit");
  await day("15 хоносон");
  await tick(`${COAT} сонгох`);
  server.lose = 1;
  await page.press("Ирсэн болгох, 8 ширхэг");
  await page.text("Хариу ирсэнгүй, бүртгэгдсэн байж магадгүй.");
  await page.press("Ирсэн болгох, 8 ширхэг");
  await page.text("1 бараа, 8 ширхэг «Ирсэн» боллоо");
  assert.equal(sent("/receive")[0].key, sent("/receive")[1].key);
  assert.equal(server.groups.length, 2);
});

test("SMS: асууснаас хойш жагсаалт өөрчлөгдсөн бол илгээхгүй, дахин шалгуулна; хариу тасарвал явсан гэж ч, яваагүй гэж ч хэлэхгүй", async () => {
  const server = cargoServer();
  await open(server, "?stage=sms");
  await page.waitFor("өдрийн товч", () => { const e = document.querySelector('button[aria-label="Өчигдөр ирсэн: 2 хүнд SMS явуулах"]'); e?.click(); return Boolean(e); });
  await page.text("2 хүнд 2 SMS явуулах уу?");
  server.people.splice(0, 1);
  await sleep(1_050);
  await page.press("Тийм, явуулах");
  await page.text("Жагсаалт өөрчлөгдсөн байна. Илгээгээгүй.");
  await page.text("1 хүнд 1 SMS явуулах уу?");
  assert.deepEqual([sent("/sms").length, server.sms], [0, []]);
  server.lose = 1;
  await sleep(1_050);
  await page.press("Тийм, явуулах");
  await page.waitFor("тодорхойгүй", () => /Тодорхойгүй 1 SMS-ийн хариу ирээгүй/.test(document.querySelector("main")?.innerText ?? ""));
  assert.deepEqual([sent("/sms").length, server.sms], [1, ["c1"]]);
});

test("SMS: явсны дараа «дахин» асуух хүртэл өмнөх асуулт байрандаа түгжээтэй: сая явсан хүмүүсийг дахин асуухгүй; уншаагүй асуултыг давхар даралт батлахгүй", async () => {
  const server = cargoServer();
  await open(server, "?stage=sms");
  await page.text("Өчигдөр ирсэн");
  await tick("Бүгдийг сонгох");
  await page.press("SMS явуулах, 4 хүн");
  await page.text("2 хүнд 2 SMS явуулах уу?");
  await page.eval(() => [...document.querySelectorAll("main button")].find((e) => e.innerText.trim() === "Тийм, явуулах").click());
  await sleep(150);
  assert.deepEqual(server.sms, [], "асуулт сая гарсан: уншаагүй");
  await sleep(1_050);
  server.slow["/sms/preview"] = 900;
  await page.press("Тийм, явуулах");
  await page.waitFor("явсан", () => document.querySelector('main section[aria-label="SMS-ийн үр дүн"]') !== null);
  // Асуулт байрандаа, өдрийн товч түгжээтэй.
  assert.deepEqual(await page.eval(() => { const day = document.querySelector('button[aria-label^="Өчигдөр ирсэн: 2 хүнд SMS"]'), state = [document.body.innerText.includes("2 хүнд 2 SMS явуулах уу?"), day?.disabled ?? true]; day?.click(); return state; }), [true, true]);
  await page.text("Өмнө нь SMS явсан 1 хүнд дахин явуулах уу?");
  await sleep(300);
  assert.ok((await body()).includes("Өмнө нь SMS явсан 1 хүнд дахин явуулах уу?"));
  assert.deepEqual([sent("/sms").length, server.sms], [1, ["c0", "c1"]]);
});

test("SMS: үнэ мэдэгдэхгүй бол дүн зохиохгүй; үлдэгдэл дууссан бол зогсож, явсан тоог үнэнээр; нэг хүнд нэг SMS", async () => {
  const server = cargoServer();
  server.price = null;
  await open(server, "?stage=sms&filter=unsent");
  await page.waitFor("шүүсэн", () => [...document.querySelectorAll("main li button[aria-expanded]")].length === 1);
  await tick("Бүгдийг сонгох");
  await page.press("SMS явуулах, 2 хүн");
  await page.text("2 SMS. Үнэ нь мэдэгдэхгүй.");
  server.smsReply = (rows) => ({ sent: 1, delivered: 1, unsent: rows.length - 1, skipped: 0, spent: null, stopped: "SMS үлдэгдэл дууссан. Цэнэглээд дахин илгээнэ үү.", failed: [] });
  await sleep(1_050);
  await page.press("Тийм, явуулах");
  await page.text("SMS үлдэгдэл дууссан.");
  assert.equal(sent("/sms").length, 1);
  assert.deepEqual(new Set(sent("/sms")[0].body.customerIds).size, 2);
});

test("SMS жагсаалт: шүүлт, хайлт нэр, утас, бараагаар; «Олгох» тэр хүнийг нээж, буцах холбоостой", async () => {
  await open(cargoServer(), "?stage=sms");
  const names = () => page.eval(() => [...document.querySelectorAll("main li h3")].map((e) => e.innerText.trim()));
  const search = (text) => page.eval((value) => { const e = document.querySelector('main input[placeholder="Нэр, утас, бараа"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, value); e.dispatchEvent(new Event("input", { bubbles: true })); }, text);
  const only = (...want) => page.waitFor(`хүмүүс ${want}`, (list) => JSON.stringify([...document.querySelectorAll("main li h3")].map((e) => e.innerText.trim())) === list, JSON.stringify(want));
  await page.text("Өчигдөр ирсэн");
  for (const [text, ...want] of [["1002", "Д. Номин"], ["модон", "Б. Болор"], ["анужин", "Э. Анужин"]]) { await search(text); await only(...want); }
  await search("");
  await page.waitFor("чип", () => { const e = [...document.querySelectorAll("main nav button")].find((b) => b.innerText.startsWith("Агуулахын мөнгөтэй")); e?.click(); return Boolean(e); });
  await query("?stage=sms&filter=storage");
  // Хаяг түрүүлж солигдоно: шүүсэн жагсаалт зурагдсаны дараа өдрийг нээнэ.
  await page.waitFor("шүүсэн нэг өдөр", () => document.querySelectorAll("main li button[aria-expanded]").length === 1);
  await day((await days())[0].split(" 1 хүн")[0]);
  await only("Д. Номин");
  assert.deepEqual(await names(), ["Д. Номин"]);
  await page.text("14,000₮");
  await page.press("Олгох");
  await page.waitFor("олгох хуудас", () => location.pathname === "/workspace/shop/handover" && location.search === "?person=c2&from=cargo");
  assert.equal(await page.waitFor("буцах холбоос", () => [...document.querySelectorAll("main a")].find((e) => e.innerText.trim() === "SMS жагсаалт")?.getAttribute("href")), "/workspace/shop/cargo?stage=sms");
});

test("мөрийн «…»: гэмтэл тэмдэглэх, тоо засах (багасгахад шалтгаантай), карго засахад хэдэн хүнд өөрчлөгдсөнийг хэлнэ", async () => {
  const server = cargoServer();
  await open(server, "?stage=transit");
  await day("3 хоносон");
  await more(LAMP);
  await page.text("6 захиалсан, 2 ирсэн, 4 ирээгүй. Карго 8,000₮");
  await page.press("Гэмтэл, зөрүү бүртгэх");
  await fill("Тайлбар", "Хайрцаг нь хагарсан");
  await page.press("Тэмдэглэл хадгалах", 3);
  await page.text("Тэмдэглэл хадгалагдлаа.");
  await page.text("Гэмтэлтэй, 1 ш");
  const notes = page.requests.filter((r) => r.path === "/admin/batches/b2/arrivals");
  assert.deepEqual([notes.length, notes[0].body.lines[0].arrivedQty, notes[0].body.seen[0].arrivedQty], [1, 2, 2], "ирсэн тоо хэвээр");
  await page.press("Ирсэн тоог засах");
  await fill("Сонголтгүй нийт ирсэн ширхэг", "1");
  await page.waitFor("шалтгаангүй бол түгжээтэй", () => [...document.querySelectorAll("dialog button")].find((e) => e.innerText.trim() === "Засвар хадгалах")?.disabled);
  await fill("Шалтгаан", "Буруу тоолсон");
  await page.press("Засвар хадгалах");
  await page.text("1 ш «Замд» болсон.");
  await page.press("Карго үнэ засах");
  await fill("Сонголтгүй: нэг ширхгийн карго", "9000");
  await page.press("Карго хадгалах");
  await page.text("Каргогоо төлөөгүй хүмүүсийн төлөх дүн шинээр бодогдоно, төлсөнд хуучнаараа.");
  await page.press("Тийм, хадгалах");
  await page.text("2 хүнд өөрчлөгдсөн. Төлсөн 1 хүнд хуучнаараа.");
  assert.equal(server.rounds.find((row) => row.name === LAMP).variants[0].fee, 9000);
  await page.text("Засварын түүх");
  const text = await body();
  for (const part of ["Ирсэн тоог зассан", "Сонголтгүй: нийт 1 ш", "Шалтгаан: Буруу тоолсон", "Карго үнэ зассан", "9,000₮"]) assert.ok(text.includes(part), part);
});

test("мөрийн «…»: ирсэн тоог өөр ажилтан түрүүлж зассан бол шинэ тоог харуулна, бичсэн нь хэвээр", async () => {
  const server = cargoServer();
  await open(server, "?stage=transit");
  await day("3 хоносон");
  await more(LAMP);
  await page.press("Ирсэн тоог засах");
  await fill("Сонголтгүй нийт ирсэн ширхэг", "1");
  await fill("Шалтгаан", "Буруу тоолсон");
  server.rounds.find((row) => row.name === LAMP).variants[0].arrived = 4;
  await page.press("Засвар хадгалах");
  await page.text("түрүүлж зассан байна");
  await page.text("6 захиалсан, 4 ирсэн, 2 ирээгүй");
  assert.equal(await valueOf("Сонголтгүй нийт ирсэн ширхэг"), "1");
  await page.press("Засвар хадгалах");
  await page.text("3 ш «Замд» болсон.");
  assert.deepEqual(page.requests.filter((r) => r.path === "/admin/batches/b2/arrivals").map((r) => r.body.seen[0].arrivedQty), [2, 4]);
});

for (const size of SCREENS) {
  test(`${size.width}: хуудсаа хаасны дараа «…» дотроос «Замд болгосон»-ыг буцаана: асуулттай; ирсэн бол товчны оронд шалтгаан`, async () => {
    const server = cargoServer();
    await open(server, "", size);
    await day("Өчигдөр хаагдсан");
    for (const name of [RACK, SHOE]) {
      await tick(`${name} сонгох`);
      await page.press("Замд болгох");
      await page.waitFor("асуулт", () => { const e = [...document.querySelectorAll("main section button, main [role=status] button, main button")].filter((b) => b.innerText.trim() === "Замд болгох" && b.getClientRects().length).at(-1); return Boolean(document.body.innerText.includes("«Замд» болгох уу?") && e); });
      await page.eval(() => [...document.querySelectorAll("main button")].filter((b) => b.innerText.trim() === "Замд болгох" && b.getClientRects().length && !b.disabled && !b.closest("[data-bottom-bar]")).at(-1).click());
      await page.text("«Замд» боллоо");
      await page.press("Хаах");
    }
    assert.deepEqual(server.shipments.map((row) => row.pieces), [10, 3]);
    server.rounds.find((row) => row.name === SHOE).variants[0].arrived = 2;
    await page.goto(`${CARGO}?stage=transit&good=a2`);
    await more(SHOE);
    await page.text("Замд болгосон");
    await page.text(`«${SHOE}» ирсэн гэж бүртгэгдсэн тул буцаахгүй.`);
    assert.equal(await page.eval(() => [...document.querySelectorAll("dialog button")].filter((e) => e.innerText.trim() === "Буцаах").length), 0);
    await page.goto(`${CARGO}?stage=transit&good=a1`);
    await more(RACK);
    await page.text("1 бараа, 10 ширхэг");
    await flat();
    await shot(`cargo-more-${size.width}`);
    await page.press("Буцаах");
    await page.text("Хамт гарсан 1 барааг бүгдийг нь «Хэвлэх» рүү буцаах уу?");
    await page.press("Үгүй");
    await page.press("Буцаах");
    await page.press("Тийм, буцаах", 3);
    await page.waitFor("буцаасан", () => !document.querySelector("dialog[open]"));
    await query("?stage=transit");
    assert.ok(!(await body()).includes("Холбоосын бараа энэ хэсэгт алга"));
    assert.deepEqual(page.requests.filter((r) => r.path.endsWith("/undo")).map((r) => r.path), ["/admin/cargo/shipments/s1/undo"]);
    assert.deepEqual([RACK, SHOE].map((name) => server.rounds.find((row) => row.name === name).batchId), [null, "ns2"]);
  });
}

test("хариу ирсэн ч дэлгэц шинэчлэгдээгүй агшинд дарсан хоёр дахь даралт үйлдлийг давтахгүй", async () => {
  const server = cargoServer();
  await open(server, "?stage=transit", PHONE);
  await day("15 хоносон");
  await tick(`${COAT} сонгох`);
  await page.text("Ирсэн гэж сонгосон");
  // Удаан утас: React хариуг авсан ч зурах ажил нь хоцорно (scheduler MessageChannel-аар дарааллаа авдаг).
  await page.eval(() => {
    const send = MessagePort.prototype.postMessage;
    MessagePort.prototype.postMessage = function (...args) { setTimeout(() => send.apply(this, args), 600); };
  });
  await page.press("Ирсэн болгох, 8 ширхэг");
  await sleep(250);
  await page.sends("POST", "/admin/cargo/receive");
  await page.press("Ирсэн болгох, 8 ширхэг");
  await page.text("1 бараа, 8 ширхэг «Ирсэн» боллоо");
  assert.equal(sent("/receive").length, 1);
});

test("хуучин «Ачааны багц» хаяг шинэ рүү; цэсэнд «Ачаа»; холбоосоор тэр бараатайгаа нээгдэнэ", async () => {
  await open(cargoServer(), "?batch=b2&tab=receive", WIDE, "/workspace/shop/batches");
  await page.waitFor("шинэ хаяг", () => location.pathname === "/workspace/shop/cargo");
  await page.text("Өчигдөр хаагдсан");
  assert.deepEqual(await page.eval(() => [...document.querySelectorAll('nav a[href^="/workspace/shop/cargo"], nav a[href*="batches"]')].map((e) => [e.innerText.trim(), e.getAttribute("href")])), [["Ачаа", "/workspace/shop/cargo"]]);
  await page.goto(`${CARGO}?stage=transit&good=t2`);
  await page.waitFor("бараа нээлттэй", (name) => [...document.querySelectorAll("main li h3")].some((e) => e.innerText.trim() === name), CHAIR);
  assert.ok(!(await page.eval(() => [...document.querySelectorAll("main li h3")].map((e) => e.innerText.trim()))).includes(COAT), "бусад өдөр хаалттай");
  await page.goto(`${CARGO}?stage=print&good=t2`);
  await page.text("Холбоосын бараа энэ хэсэгт алга");
});

test("STAFF: цэсэнд «Ачаа» алга, шууд хаягаар ч сервер татгалзана", async () => {
  await open(cargoServer({ role: "STAFF" }));
  await page.settled();
  const text = await body();
  assert.ok(!text.includes("Өчигдөр хаагдсан"));
  assert.equal(await page.eval(() => document.querySelectorAll('nav a[href="/workspace/shop/cargo"]').length), 0);
  assert.deepEqual(writes(), []);
});

test("360px: урт нэр, 300 бараатай ч хуудас яг дэлгэцийн өргөнтэй, бараа нь нээхэд л татагдана", async () => {
  await open(cargoServer({ long: true, many: 300 }), "", { width: 360, height: 740 });
  await page.text("Өчигдөр хаагдсан");
  assert.equal(sent("/goods").length, 0);
  for (const stage of ["", "?stage=transit", "?stage=arrived", "?stage=sms"]) {
    if (stage) await page.goto(CARGO + stage);
    await page.waitFor("өдөр", (at) => { const e = location.search === at && document.querySelector("main li button[aria-expanded]"); if (e) e.click(); return Boolean(e); }, stage);
    await page.waitFor("бараа, хүн", () => document.querySelectorAll("main li h3").length > 0);
    await tick("Бүгдийг сонгох");
    await page.settled();
    await flat();
  }
});
