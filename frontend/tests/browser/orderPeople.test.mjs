/** Админы «Захиалга»: нэг хүн нэг мөр, 3 цэс, хүний хуудас, төлөөгүйн үйлдэл. Сервер хуурамч. Эхлээд `npm run build`. */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { after, afterEach, before, test } from "node:test";
import { launchChrome, sleep } from "../helpers/chrome.mjs";
import { copyBuild, startNext } from "../helpers/nextServer.mjs";
import { ADMIN, adminServer, day, LONG, row } from "./admin.mjs";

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
const open = async (server, path = "", size = WIDE) => {
  page = await chrome.newPage({ origin: web.origin, api: server.api, ...ADMIN, ...size });
  await page.goto(`/workspace/shop${path}`);
};
const shot = async (name) => { if (process.env.SHOTS) writeFileSync(`${process.env.SHOTS}/${name}.png`, await page.screenshot()); };
const flat = async () => assert.equal(await page.eval(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
const body = () => page.eval(() => document.body.innerText);
const has = async (...words) => { const text = await body(); for (const word of words) assert.ok(text.includes(word), `«${word}» алга:\n${text}`); };
const hasNot = async (...words) => { const text = await body(); for (const word of words) assert.ok(!text.includes(word), `«${word}» байна`); };
const tabs = (label) => page.eval((name) => [...document.querySelectorAll(`nav[aria-label="${name}"] button`)].map((e) => e.innerText.replace(/\s+/g, " ").trim()), label);
const tab = (label, start) => page.waitFor(`таб «${start}»`, ([name, text]) => { const e = [...document.querySelectorAll(`nav[aria-label="${name}"] button`)].find((b) => b.innerText.trim().startsWith(text)); e?.click(); return Boolean(e); }, [label, start]);
/** Мөрүүдийн нэрс дээрээсээ яг энэ дарааллаар. */
const only = (...want) => page.waitFor(`хүмүүс ${want}`, (list) => { const seen = [...document.querySelectorAll('tbody tr a[href*="person="], main li a[href*="?person="]:not([href*="handover"])')].filter((e) => !e.getAttribute("href").includes("handover")).map((e) => (e.querySelector("strong") ?? e).innerText.trim()); return !document.querySelector('main [aria-busy="true"]') && JSON.stringify(seen) === JSON.stringify(list); }, want);
const press = (label) => page.waitFor(label, (name) => { const e = [...document.querySelectorAll("main button, main a, dialog button")].find((x) => x.getClientRects().length && !x.disabled && (x.getAttribute("aria-label") ?? x.innerText.trim()) === name); e?.click(); return Boolean(e); }, label);
const search = () => page.eval(() => decodeURIComponent(location.search));
/** «Төлөөгүй», «Цуцлагдсан»: гарчиг, буцах, хайлт, жагсаалт, Хэвлэх, Excel л. */
const plain = async () => {
  await page.settled();
  assert.deepEqual([await tabs("Хэсэг"), await tabs("Төлөв")], [[], []]);
  await hasNot("Устсан", "Бүх багц", "Шүүлт цэвэрлэх", "Сонгох");
  assert.deepEqual(await page.eval(() => [document.querySelectorAll('main input[type="checkbox"], main select').length, [...document.querySelectorAll("main button")].map((e) => e.innerText.trim()).filter((text) => ["Хэвлэх", "Excel"].includes(text)), Boolean(document.querySelector('main input[placeholder="Нэр, утас, и-мэйл"]'))]), [0, ["Хэвлэх", "Excel"], true]);
};
const wrote = (path) => page.requests.filter((r) => r.method !== "GET" && (!path || r.path === path));
const asked = (path) => page.requests.filter((r) => r.method === "GET" && r.path === path);
const lineOf = (name) => page.eval((n) => [...document.querySelectorAll("tbody tr, main li")].find((e) => e.innerText.includes(n))?.innerText.replace(/\s+/g, " ").trim(), name);

/** Болор: 4 бараа гурван цэсэнд (нэг захиалга нь төлөөгүй). Бусад нь нэг нэг. */
const shop = (extra = {}) => {
  const bolor = { id: "c0", name: "Б. Болор", phone: "99100000", email: null };
  const orders = [
    row(0, "CONFIRMED", "paid", { customer: bolor, createdAt: day(1), goods: [{ name: "Модон ор", qty: 1, amount: 400000 }, { name: "Хөвөн даавуу", qty: 2, amount: 150000 }, { name: "Сандал", qty: 4, amount: 80000, status: "IN_TRANSIT" }] }),
    row(1, "ARRIVED", "paid", { customer: bolor, createdAt: day(9), goods: [{ name: "Ус буцалгагч", qty: 1, amount: 89000, at: day(6) }], dueAmount: 18000, cargoFee: 18000 }),
    row(2, "HANDED_OVER", "paid", { customer: bolor, createdAt: day(20), goods: [{ name: "Толь", qty: 1, amount: 30000, at: day(10) }] }),
    row(3, "NEW", "unpaid", { customer: bolor, createdAt: day(0) }),
    row(4, "CONFIRMED", "paid", { createdAt: day(3), dueAmount: 20000 }),
    row(5, "ARRIVED", "paid", { createdAt: day(8), fulfilment: "PICKUP", goods: [{ name: "Гэрэл", qty: 1, amount: 50000, at: day(2) }] }),
    row(6, "ARRIVED", "paid", { createdAt: day(8), fulfilment: "DELIVERY", goods: [{ name: "Хивс", qty: 1, amount: 60000, at: day(3) }] }),
    row(7, "NEW", "claimed", { createdAt: day(0) }), row(8, "CANCELLED", "paid", { createdAt: day(4) }),
  ];
  return adminServer({ orders, ...extra });
};
/** Утсанд гурван тэнцүү нүд нэг мөрөнд; идэвхтэй нь хар хөх, цагаан бичигтэй; бичиг нь нүднээсээ халихгүй. */
const tiles = async () => {
  const seen = await page.eval(() => [...document.querySelectorAll('nav[aria-label="Захиалгын цэс"] button')].map((e) => { const box = e.getBoundingClientRect(), style = getComputedStyle(e); return { top: box.top, width: Math.round(box.width), right: box.right, on: e.getAttribute("aria-pressed") === "true", look: [style.backgroundColor, style.color].join(), fits: e.scrollWidth <= e.clientWidth }; }));
  assert.equal(seen.length, 3);
  assert.deepEqual([new Set(seen.map((e) => e.top)).size, new Set(seen.map((e) => e.width)).size, seen.every((e) => e.fits)], [1, 1, true], JSON.stringify(seen));
  assert.deepEqual(seen.map((e) => e.look === "rgb(42, 42, 101),rgb(255, 255, 255)"), seen.map((e) => e.on));
};

for (const size of SCREENS) {
  test(`${size.width}: нэг хүн нэг мөр, цэс бүрд зөвхөн тэр төлөвийн бараа, дүн; дэд шүүлт, эрэмбэ, тоо`, async () => {
    await open(shop(), "", size);
    await only("Б. Болор", "Ч. Мишээл");
    assert.deepEqual(await tabs("Захиалгын цэс"), ["Захиалсан 2", "Ирсэн 3", "Олгосон 1"]);
    assert.deepEqual(await tabs("Дэд шүүлт"), ["Бүгд", "Замд гараагүй 2", "Замд 1"]);
    const mine = await lineOf("Б. Болор");
    for (const words of ["9910-0000", "Модон ор ба 2 бараа", "3 замд гараагүй, 4 замд", "630,000₮", "Үлдэгдэл 18,000₮", "Захиалсан"]) assert.ok(mine.includes(words), `${words}: ${mine}`);
    assert.match(await lineOf("Ч. Мишээл"), /Үлдэгдэл 20,000₮/);
    // Зураг 3-аас олонгүй.
    assert.equal(await page.eval(() => [...document.querySelectorAll("tbody tr, main li")].find((e) => e.innerText.includes("Б. Болор")).querySelectorAll("img").length), 3);
    // Төлөөгүй, цуцлагдсан нь эдгээрт байхгүй.
    await hasNot("Б. Саруул", "Х. Энэрэл", "Тавиур 003ABC");
    assert.equal(await page.eval(() => [...document.querySelectorAll("main a")].filter((e) => e.innerText.trim() === "Олгох").length), 0);
    await flat();
    if (size === PHONE) await tiles();
    await shot(`people-ordered-${size.width}`);

    await tab("Дэд шүүлт", "Замд");
    await page.waitFor("замд гараагүй", () => location.search === "?sub=waiting" || location.search === "?sub=transit");
    await tab("Дэд шүүлт", "Бүгд");
    await only("Б. Болор", "Ч. Мишээл");

    await tab("Захиалгын цэс", "Ирсэн");
    // Удаан хүлээсэн нь дээрээ.
    await only("Б. Болор", "О. Сувд", "Н. Билгүүн");
    assert.deepEqual(await tabs("Дэд шүүлт"), ["Бүгд", "Аргаа сонгоогүй 1", "Дэлгүүрээс авна 1", "Хүргэлтэд 1"]);
    assert.match(await lineOf("Н. Билгүүн"), /Бүрэн төлсөн/);
    const arrived = await lineOf("Б. Болор");
    for (const words of ["Ус буцалгагч", "1 аргаа сонгоогүй", "6 хоног хүлээсэн", "89,000₮", "Үлдэгдэл 18,000₮", "Олгох"]) assert.ok(arrived.includes(words), `${words}: ${arrived}`);
    assert.ok(!(await lineOf("О. Сувд")).includes("Олгох"), "хүргэлтийн барааг дэлгүүрээс олгохгүй");
    await flat();
    await shot(`people-arrived-${size.width}`);
    await tab("Дэд шүүлт", "Хүргэлтэд");
    await only("О. Сувд");

    await tab("Захиалгын цэс", "Олгосон");
    await only("Б. Болор");
    assert.equal(await search(), "?tab=taken");
    assert.deepEqual(await tabs("Дэд шүүлт"), []);
    await flat();
    await shot(`people-taken-${size.width}`);
    assert.deepEqual(page.errors, []);
  });

  test(`${size.width}: хүний хуудас: хэсэг бүр, төлөв, захиалсан өдөр, үлдэгдэл, түүх; бараанаас захиалга руу, «Солих»; буцахад хэвээр`, async () => {
    await open(shop(), "", size);
    await only("Б. Болор", "Ч. Мишээл");
    await page.eval(() => document.querySelector('main a[href$="person=c0"]').click());
    await page.text("Хөвөн даавуу");
    assert.equal(await search(), "?person=c0");
    const heads = await page.eval(() => [...document.querySelectorAll("main h2")].map((e) => e.innerText));
    assert.deepEqual(heads.filter((text) => text !== "Түүх"), ["Захиалсан", "Ирсэн", "Олгосон", "Төлөөгүй"]);
    await has("9910-0000", "7 ширхэг, 630,000₮", "захиалсан", "аргаа сонгоогүй", "олгосон", "Үлдэгдэл", "Түүх", "Т. Админ", "Захиалга шивэх", "Бараа олгох, 1 ш", "Залгах");
    // Үлдэгдэл нь жагсаалтынхтай ижил 18,000₮; төлөөгүй сагс тусдаа.
    const owed = await page.eval(() => document.querySelector('section[aria-label="Төлбөр"]').innerText.replace(/\s+/g, " "));
    assert.match(owed, /^Үлдэгдэл 18,000₮ Сагсанд, төлөөгүй 266,000₮ /);
    assert.ok(!owed.includes("284,000"), owed);
    const links = await page.eval(() => [...document.querySelectorAll('main a[href*="orders/new"], main a[href*="handover"]')].map((e) => e.getAttribute("href")));
    assert.deepEqual(links.sort(), ["/workspace/shop/handover?person=c0", "/workspace/shop/orders/new?customer=c0"]);
    await flat();
    await shot(`person-${size.width}`);

    await press("Модон ор");
    await page.waitFor("захиалга", () => location.search.includes("order=o0"));
    await page.text("Дотоод дугаар PH-000ABC");
    const h1 = await page.eval(() => document.querySelector("h1").innerText);
    assert.match(h1, /^Хувцасны өлгүүр тавиур ба 1 бараа, \d+-р сарын \d+$/);
    await page.press("Хүний хуудас");
    await page.text("Хөвөн даавуу");
    assert.equal(await search(), "?person=c0");
    await press("Ус буцалгагч солих");
    await page.waitFor("солих", () => location.search.includes("order=o1") && location.search.includes("swap=o1-1"));
    await page.eval(() => history.back());
    await page.text("Хөвөн даавуу");
    await page.press("Захиалга");
    await only("Б. Болор", "Ч. Мишээл");
    assert.deepEqual([await search(), wrote().length], ["", 0]);
  });

  test(`${size.width}: хэд хэдэн үлдэгдэлтэй бол аль бараанд гэдгийг сонгож төлбөр бүртгэнэ, 5 даралт нэг хүсэлт`, async () => {
    const server = shop();
    await open(server, "?person=c0", size);
    await page.text("Хөвөн даавуу");
    await page.eval(() => [...document.querySelectorAll('section[aria-label="Төлбөр"] button')].find((e) => e.innerText === "Төлбөр бүртгэх").click());
    await page.text("Аль бараанд төлбөр бүртгэх вэ?");
    assert.deepEqual(await page.eval(() => [...document.querySelectorAll('[aria-label="Аль бараанд төлбөр бүртгэх вэ?"] button')].filter((e) => /₮/.test(e.innerText)).map((e) => [/[\d,]+₮/.exec(e.innerText)[0], e.innerText.includes("Сагсанд")])), [["18,000₮", false], ["266,000₮", true]]);
    await flat();
    await shot(`person-choose-${size.width}`);
    await page.eval(() => [...document.querySelectorAll('[aria-label="Аль бараанд төлбөр бүртгэх вэ?"] button')].find((e) => e.innerText.includes("18,000₮")).click());
    await page.text("Яаж авсан бэ?");
    await page.press("Бэлэн");
    await page.press("Үргэлжлүүлэх");
    await page.text("18,000₮ бэлнээр авсан уу?");
    await has("Тавиур 001ABC");
    await sleep(750);
    server.delay = 200;
    await page.press("Тийм, бүртгэх", 5);
    await page.text("Төлбөр бүртгэгдлээ.");
    await page.waitFor("цонх хаагдсан", () => !document.querySelector("dialog[open]"));
    assert.deepEqual(wrote().map((r) => [r.path, r.body.method, r.body.amount, r.body.due]), [["/admin/orders/o1/payments", "CASH", 18000, 18000]]);
    // Нэг л үлдэгдэл үлдсэн: сонголтгүй шууд нээгдэнэ.
    await page.waitFor("шинэ үлдэгдэл", () => !document.querySelector('section[aria-label="Төлбөр"]').innerText.includes("18,000₮"));
    await page.eval(() => [...document.querySelectorAll('section[aria-label="Төлбөр"] button')].find((e) => e.innerText === "Төлбөр бүртгэх").click());
    await page.text("Яаж авсан бэ?");
    assert.deepEqual(page.errors, []);
  });

  test(`${size.width}: «…»: төлөөгүйг мөрөөс нь «Захиалсан» болгоно, төлбөр бүртгэнэ; цуцлагдсан, устсан; буцах`, async () => {
    const server = shop();
    await open(server, "", size);
    await only("Б. Болор", "Ч. Мишээл");
    await page.press("Бусад захиалга, үйлдэл");
    await has("Төлөөгүй", "Цуцлагдсан", "Устсан", "Excel", "Хэвлэх", "Олноор цуцлах, багцлах");
    await flat();
    await shot(`people-more-${size.width}`);
    await press("Төлөөгүй");
    await page.text("Төлөөгүй захиалга");
    await page.text("Тавиур 007ABC");
    await flat();
    await plain();
    await shot(`unpaid-${size.width}`);
    const place = await page.eval(() => [...document.querySelectorAll("button[aria-label]")].find((e) => e.getAttribute("aria-label").includes("Тавиур 003ABC") && e.innerText === "Захиалсан болгох").getAttribute("aria-label"));
    await press(place);
    await page.text("дутуу ч «Захиалсан» болгох уу?");
    assert.deepEqual(wrote(), []);
    await page.press("Дутуу ч захиалах", 5);
    await page.text("«Захиалсан» боллоо.");
    await page.waitFor("мөр гарсан", () => !document.body.innerText.includes("Тавиур 003ABC"));
    assert.deepEqual(wrote().map((r) => [r.path, r.body.status, r.body.force]), [["/admin/orders/o3/status", "CONFIRMED", true]]);
    await page.press("Захиалга");
    await page.waitFor("жагсаалт шинэчлэгдсэн", () => [...document.querySelectorAll("tbody tr, main li")].some((e) => e.innerText.includes("Б. Болор") && e.innerText.includes("ба 3 бараа")));
    assert.equal(await search(), "");
    await page.goto("/workspace/shop?stage=cancelled");
    await page.text("Цуцлагдсан захиалга");
    await page.text("Х. Энэрэл");
    await flat();
    await plain();
    await shot(`cancelled-${size.width}`);
    await page.eval(() => document.querySelector('input[placeholder="Нэр, утас, и-мэйл"]').focus());
    await page.type("байхгүй хүн");
    await page.text("Захиалга олдсонгүй.");
    await plain();
    await page.goto("/workspace/shop?deleted=1");
    await page.text("Устсан захиалга");
  });
}

test("хуучин холбоос ижил утгатай цэсэндээ очно; тохирох цэсгүй нь жагсаалтдаа", async () => {
  const server = shop();
  for (const [from, to, ...names] of [
    ["?status=CONFIRMED", "?sub=waiting", "Б. Болор", "Ч. Мишээл"], ["?status=IN_BATCH", "?sub=waiting", "Б. Болор", "Ч. Мишээл"], ["?status=IN_TRANSIT", "?sub=transit", "Б. Болор"],
    ["?status=ARRIVED&q=сувд", "?q=сувд&tab=arrived", "О. Сувд"], ["?status=HANDED_OVER", "?tab=taken", "Б. Болор"], ["?stage=done", "?tab=taken", "Б. Болор"],
  ]) {
    await open(server, encodeURI(from));
    await only(...names);
    assert.deepEqual([await search(), await page.eval(() => document.querySelector("h1").innerText), await tabs("Хэсэг")], [to, "Захиалга", []], from);
    assert.equal(asked("/admin/orders").length, 0, `${from}: хуучин жагсаалт татахгүй`);
    await page.close();
  }
  for (const [path, title] of [["?status=NEW", "Төлөөгүй захиалга"], ["?status=NEW&stage=active", "Төлөөгүй захиалга"], ["?status=CANCELLED", "Цуцлагдсан захиалга"]]) {
    await open(server, path);
    await page.text(title);
    await plain();
    await page.close();
  }
  await open(server, "?claimed=1");
  await page.text("Шилжүүлсэн гэсэн");
  await page.goto("/workspace/shop?stage=active&status=HANDED_OVER");
  await page.waitFor("жагсаалт", () => document.querySelector('nav[aria-label="Төлөв"] [aria-pressed="true"]')?.innerText.startsWith("Олгосон, төлбөр дутуу"));
});

test("хайлт: нэр, утас, бараа, дотоод код; хоосон бол бусад цэс, төлөөгүйгээс хайх зам", async () => {
  await open(shop());
  await only("Б. Болор", "Ч. Мишээл");
  await page.eval(() => document.querySelector('input[placeholder="Нэр, утас, бараа"]').focus());
  await page.type("сандал");
  await only("Б. Болор");
  await page.goto("/workspace/shop?q=PH-005ABC");
  await page.text("Хайсан хүн, бараа «Захиалсан» цэсэнд алга.");
  await press("Ирсэн, 1");
  await only("Н. Билгүүн");
  await page.goto("/workspace/shop?q=PH-007ABC");
  await page.text("Хайсан хүн, бараа");
  await press("Төлөөгүй, цуцлагдсанаас хайх");
  await page.text("Тавиур 007ABC");
  assert.match(await search(), /list=1/);
});

test("STAFF: төлбөр, «Солих», түүх, захиалга шивэх, код байхгүй; OWNER түүх, кодыг харна ч төлбөр бүртгэхгүй", async () => {
  await open(shop({ role: "STAFF" }), "?person=c0");
  await page.text("Хөвөн даавуу");
  await hasNot("Төлбөр бүртгэх", "Солих", "Түүх", "Захиалга шивэх", "Захиалсан болгох");
  await has("Бараа олгох, 1 ш");
  await page.goto("/workspace/shop?order=o0");
  await page.text("Хувцасны өлгүүр тавиур");
  await page.settled();
  await hasNot("Дотоод дугаар", "PH-");
  await page.goto("/workspace/shop?status=NEW");
  await page.text("Тавиур 007ABC");
  await hasNot("Төлбөр бүртгэх", "Захиалсан болгох");
  await page.close();
  await open(shop({ role: "OWNER" }), "?person=c0");
  await page.text("Хөвөн даавуу");
  await has("Түүх");
  await hasNot("Төлбөр бүртгэх", "Солих");
  await page.goto("/workspace/shop?order=o0");
  await page.text("Дотоод дугаар PH-000ABC");
});

test("Excel, хэвлэх: одоогийн цэс, шүүлт, хайлтын дагуу; «Дотоод дугаар» зөвхөн Excel-д, анхдагчаар унтраастай, хуучин сонголтоос авахгүй", async () => {
  const server = shop();
  server.hook = ({ path }) => (path === "/admin/orders/export" ? { body: { data: [{ ...server.orders[1], items: [], paymentStateLabel: "Бүрэн төлсөн" }] } } : null);
  await open(server, "?tab=arrived&sub=none&q=болор");
  await only("Б. Болор");
  await page.eval(() => {
    localStorage.setItem("itgel.admin.orderExportColumns", JSON.stringify({ orderCode: true, note: false }));
    window.files = [];
    URL.createObjectURL = (blob) => { blob.text().then((text) => window.files.push(text)); return "about:blank"; };
    HTMLAnchorElement.prototype.click = function () { if (!this.download) this.dispatchEvent(new MouseEvent("click", { bubbles: true })); };
  });
  await page.press("Бусад захиалга, үйлдэл");
  await page.press("Excel");
  await page.text("Дотоод дугаар");
  const box = (name) => page.eval((n) => [...document.querySelectorAll("label")].find((e) => e.innerText.trim() === n)?.querySelector("input").checked ?? null, name);
  assert.deepEqual([await box("Дотоод дугаар"), await box("Тэмдэглэл"), await box("Нэр")], [false, false, true]);
  await page.press("Excel татах");
  const csv = await page.waitFor("файл", () => window.files[0]);
  assert.ok(csv.includes("Б. Болор") && !csv.includes("PH-") && !csv.includes("Дотоод дугаар"), csv);
  const query = new URLSearchParams(asked("/admin/orders/export")[0].query);
  assert.deepEqual([query.get("tab"), query.get("sub"), query.get("q")], ["arrived", "none", "болор"]);
  await page.press("Хэвлэх");
  await page.waitFor("хэвлэх талбар", () => !document.body.innerText.includes("Дотоод дугаар"));
});

test("удаан сүлжээнд цэс солих, өөр хүн нээхэд хожуу хариу дарахгүй; алдаанд дахин оролдоно", async () => {
  const server = shop();
  await open(server);
  await only("Б. Болор", "Ч. Мишээл");
  const { api } = server;
  let slow = true;
  server.hook = ({ path, query }) => (slow && path === "/admin/orders/people" && query.includes("tab=arrived") ? { delay: 900, body: { data: [], meta: { total: 0, page: 1, pageSize: 30, pages: 1, counts: { ordered: 9, arrived: 9, taken: 9 }, subs: {} } } } : null);
  await tab("Захиалгын цэс", "Ирсэн");
  await sleep(100);
  await tab("Захиалгын цэс", "Олгосон");
  await only("Б. Болор");
  await sleep(1_000);
  await only("Б. Болор");
  slow = false;
  server.hook = ({ path }) => (path === "/admin/orders/people/c0" ? { status: 503, body: { error: { code: "DOWN", message: "Сервер завгүй байна." } } } : null);
  await page.goto("/workspace/shop?person=c0");
  await page.text("Сервер завгүй байна.");
  server.hook = null;
  await page.press("Дахин оролдох");
  await page.text("Хөвөн даавуу");
  assert.ok(api);
});

test("320px, хэт урт нэр: жагсаалт, хүний хуудас өргөсөхгүй", async () => {
  const server = shop();
  for (const order of server.orders) { order.customer = { ...order.customer, name: LONG.name }; order.title = `${LONG.product}, 12-р сарын 28`; if (order.goods) order.goods = order.goods.map((line, i) => ({ ...line, name: `${LONG.product}${i}` })); }
  for (const path of ["", "?tab=arrived", "?person=c0", "?status=NEW", "?list=1"]) {
    await open(server, path, { width: 320, height: 700 });
    await page.text(path.includes("person") ? "Захиалга шивэх" : LONG.name);
    await flat();
    if (!path || path.includes("tab")) { await tiles(); await shot(`people-320${path.includes("tab") ? "-arrived" : ""}`); }
    await page.close();
  }
  page = undefined;
});
