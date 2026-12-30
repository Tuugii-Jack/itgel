/** Олгох үеийн төлбөр: карт, бэлэн, данс, QPay; «Өнөөдрийн касс». Сервер хуурамч. Эхлээд `npm run build`. */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { after, afterEach, before, test } from "node:test";
import { launchChrome, sleep } from "../helpers/chrome.mjs";
import { copyBuild, startNext } from "../helpers/nextServer.mjs";
import { ADMIN, row } from "./admin.mjs";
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
const open = async (server, path, size = WIDE) => {
  page = await chrome.newPage({ origin: web.origin, api: server.api, ...ADMIN, ...size });
  await page.goto(`/workspace/shop/handover${path}`);
};
const shot = async (name) => { if (process.env.SHOTS) writeFileSync(`${process.env.SHOTS}/${name}.png`, await page.screenshot()); };
const flat = async () => assert.equal(await page.eval(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
const body = () => page.eval(() => document.body.innerText);
const wrote = () => page.requests.filter((r) => r.method !== "GET");
const ways = () => page.eval(() => [...document.querySelectorAll('nav[aria-label="Төлбөрийн арга"] button')].map((e) => e.innerText.trim()));
const way = (name) => page.waitFor(`арга «${name}»`, (text) => { const e = [...document.querySelectorAll('nav[aria-label="Төлбөрийн арга"] button')].find((b) => b.innerText.trim() === text && !b.disabled); e?.click(); return Boolean(e); }, name);
const alert = (text) => page.waitFor(`алдаа «${text}»`, (t) => [...document.querySelectorAll('[role="alert"]')].some((e) => e.innerText.includes(t)), text);
const type = (value) => page.waitFor("гүйлгээний дугаар", (text) => { const e = [...document.querySelectorAll("label")].find((x) => x.innerText.startsWith("Гүйлгээний дугаар"))?.querySelector("input"); if (!e) return false; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, text); e.dispatchEvent(new Event("input", { bubbles: true })); return true; }, value);
/** Асуултыг уншаад батална: дөнгөж гарч ирсэн үед нь дарсныг дэлгэц үл тооно. */
const yes = async (times) => { await sleep(750); await page.press("Тийм, авсан", times); };
const DUE = "?code=PH-001ABC";
const ITEMS = [{ itemId: "o1-a", qty: 1, expectedHandedQty: 0 }, { itemId: "o1-b", qty: 3, expectedHandedQty: 0 }];

for (const size of SCREENS) {
  test(`${size.width}: картаар: асууна, 5 даралт нэг хүсэлт, төлбөр ба олголт хамт`, async () => {
    const server = stockServer();
    await open(server, DUE, size);
    await page.text("Яаж төлөх вэ");
    assert.deepEqual(await ways(), ["QPay", "Карт", "Бэлэн", "Дансаар"]);
    // QPay анхдагч: өмнөх шигээ хэрэглэгч өөрөө төлнө.
    await page.text("Төлбөр орохыг хүлээж байна");
    await page.text("QPay-ээр төлнө");
    await way("Карт");
    await page.text("18,000₮ авч, 4 ш өгөх");
    assert.ok(!(await body()).includes("Хэрэглэгч захиалгынхаа хуудаснаас"));
    await flat();
    await shot(`pay-${size.width}`);
    // Товчны яг байранд гарч ирсэн «Тийм»-ийг давхар товшилт дарахгүй.
    await page.press("18,000₮ авч, 4 ш өгөх", 6);
    await page.text("18,000₮-ийг картаар авсан уу?");
    await sleep(200);
    assert.ok(!(await body()).includes("үлдэгдлээ төлсний дараа"));
    await flat();
    await shot(`pay-ask-${size.width}`);
    assert.deepEqual(wrote(), []);
    await page.press("Үгүй");
    await page.waitFor("асуулт хаагдсан", () => !document.body.innerText.includes("авсан уу?"));
    assert.deepEqual(wrote(), []);
    await page.press("18,000₮ авч, 4 ш өгөх");
    server.delay = 250;
    await yes(5);
    await page.text("18,000₮ картаар авч, 4 ширхэг өгсөн.");
    assert.deepEqual(wrote().map((r) => [r.method, r.path, r.body]), [["POST", "/admin/handover/pay", { items: ITEMS, method: "CARD", dues: [{ orderId: "o1", amount: 18000 }] }]]);
    assert.match(wrote()[0].key, /^[\w-]{20,}$/);
    assert.deepEqual(page.errors, []);
  });

  test(`${size.width}: «Өнөөдрийн касс»: арга бүрийн тоо, дүн, буцаалт, хэн бүртгэсэн`, async () => {
    const server = stockServer(), at = new Date().toISOString(), entry = (id, method, amount, by, extra = {}) => ({ id, at, kind: "PAYMENT", method, amount, by, orderId: "o1", title: "Тавиур 001ABC, 12-р сарын 20", name: "Б. Болор", ...extra });
    server.cash = [entry("1", "CARD", 18000, "Т. Админ"), entry("2", "CARD", 7000, "Б. Ажилтан"), entry("3", "CASH", 18000, "Б. Ажилтан"), entry("4", "CASH", 18000, "Т. Админ", { kind: "REFUND" }), entry("5", "BANK_TRANSFER", 5000, "Т. Админ"), entry("6", "QPAY", 39900, "Автоматаар")];
    await open(server, "", size);
    await page.press("Өнөөдрийн касс");
    await page.text("Хэн бүртгэсэн");
    const sums = await page.eval(() => [...document.querySelectorAll("[data-method]")].map((e) => e.innerText.replace(/\s+/g, " ").trim()));
    assert.deepEqual(sums, ["Карт, 2 удаа 25,000₮", "Бэлэн, 1 удаа 18,000₮ Буцаасан 18,000₮", "Данс, 1 удаа 5,000₮", "QPay, 1 удаа 39,900₮"]);
    const text = (await body()).replace(/\s+/g, " ");
    for (const words of ["Нийт, буцаалтыг хассан 69,900₮", "Б. Ажилтан Карт 7,000₮, Бэлэн 18,000₮", "Т. Админ Карт 18,000₮, Бэлэн 0₮, Данс 5,000₮", "Автоматаар QPay 39,900₮"].map((words) => words.replace("Бэлэн 0₮", "Бэлэн -18,000₮"))) assert.ok(text.includes(words) || text.includes(words.replace("-18", "−18")), `${words}\n${text}`);
    await flat();
    await shot(`cashbox-${size.width}`);
    assert.equal(await page.eval(() => new URLSearchParams(location.search).get("tab")), "cash");
    // Мөр дарахад тэр захиалга нээгдэнэ.
    await page.eval(() => document.querySelector('main li a[href*="order=o1"]').click());
    await page.waitFor("захиалга", () => location.pathname === "/workspace/shop" && [...document.querySelectorAll("h1, h2")].some((e) => e.innerText.includes("Хувцасны өлгүүр тавиур")));
  });
}

test("бэлэн: олгосон бүртгэл кассанд орно; дансаар: дугаар заавал, дугаартайгаа илгээнэ", async () => {
  const server = stockServer({ arrivedCount: 8 });
  await open(server, DUE);
  await way("Бэлэн");
  await page.press("18,000₮ авч, 4 ш өгөх");
  await page.text("18,000₮-ийг бэлнээр авсан уу?");
  await yes();
  await page.text("18,000₮ бэлнээр авч, 4 ширхэг өгсөн.");
  await page.goto("/workspace/shop/handover?code=PH-005ABC");
  await way("Дансаар");
  await page.press("18,000₮ авч, 4 ш өгөх");
  await alert("гүйлгээний дугаарыг бичнэ үү");
  assert.equal(wrote().length, 1);
  await type(" хб 123 ");
  await page.press("18,000₮ авч, 4 ш өгөх");
  await page.text("18,000₮-ийг дансаар авсан уу?");
  await yes();
  await page.text("18,000₮ дансаар авч, 4 ширхэг өгсөн.");
  assert.deepEqual([wrote()[1].body.method, wrote()[1].body.reference], ["BANK_TRANSFER", "хб 123"]);
  await page.press("Өнөөдрийн касс");
  await page.text("Данс, 1 удаа");
  await page.text("Бэлэн, 1 удаа");
});

test("дүн өөрчлөгдсөн бол хадгалахгүй, шинэ дүнг харуулна; дараагийн асуулт шинэ дүнтэй", async () => {
  const server = stockServer();
  await open(server, DUE);
  await way("Карт");
  await page.press("18,000₮ авч, 4 ш өгөх");
  await page.text("авсан уу?");
  Object.assign(server.orders[1], { shopDueAmount: 21000, dueAmount: 21000, cargoFee: 21000 });
  await yes();
  await alert("Төлөх дүн өөрчлөгдсөн байна.");
  await page.text("21,000₮ авч, 4 ш өгөх");
  assert.equal(server.cash.length, 0);
  await page.press("21,000₮ авч, 4 ш өгөх");
  await page.text("21,000₮-ийг картаар авсан уу?");
  await yes();
  await page.text("21,000₮ картаар авч");
  assert.deepEqual(wrote().map((r) => r.body.dues[0].amount), [18000, 21000]);
  assert.notEqual(wrote()[0].key, wrote()[1].key);
});

test("яг тэр мөчид QPay-ээр төлөгдсөн бол дахин мөнгө авахгүй гэж хэлж, төлбөргүй олгоно", async () => {
  const server = stockServer();
  await open(server, DUE);
  await way("Карт");
  await page.press("18,000₮ авч, 4 ш өгөх");
  server.qpayPaid = true;
  await yes();
  await alert("Дахин мөнгө бүү ав.");
  await page.text("Хүлээлгэн өгөх, 4 ш");
  assert.deepEqual(await ways(), []);
  await page.press("Хүлээлгэн өгөх, 4 ш");
  await page.text("4 ширхэг өгсөн.");
  assert.deepEqual([server.cash.length, wrote().map((r) => r.path)], [0, ["/admin/handover/pay", "/admin/handover/partial"]]);
});

test("хариу нь тасарвал асуулт хэвээр, дахин дарахад ижил түлхүүр: нэг л төлбөр", async () => {
  const server = stockServer();
  await open(server, DUE);
  await way("Бэлэн");
  await page.press("18,000₮ авч, 4 ш өгөх");
  server.lose = 1;
  await yes();
  await alert("давхар бүртгэхгүй");
  await yes();
  await page.text("18,000₮ бэлнээр авч, 4 ширхэг өгсөн.");
  assert.equal(server.cash.length, 1);
  assert.deepEqual([wrote().length, wrote()[0].key === wrote()[1].key], [2, true]);
});

test("нэг хүний хэд хэдэн захиалга: зөвхөн сонгосон барааных нь үлдэгдэл", async () => {
  // Өөр өдөр захиалсан: бараа бүрийн доор аль өдрийнх нь бичээстэй.
  const orders = [row(0, "ARRIVED", "paid", { cargoFee: 18000, dueAmount: 18000, shopDueAmount: 18000, paymentState: "PARTIAL" }), row(1, "ARRIVED", "paid", { cargoFee: 7000, dueAmount: 7000, shopDueAmount: 7000, paymentState: "PARTIAL" })];
  Object.assign(orders[1], { customer: orders[0].customer, title: "Тавиур 001ABC, 12-р сарын 1" });
  const server = stockServer({ orders });
  await open(server, `?q=${orders[0].customer.phone}`);
  await page.text("25,000₮");
  await way("Карт");
  await page.text("25,000₮ авч, 8 ш өгөх");
  for (const id of ["Цэнхэр", "Цагаан"]) await page.eval((color) => document.querySelector(`input[type="checkbox"][aria-label*="${color}"][aria-label$=", 12-р сарын 1-ний захиалга"]`).click(), id);
  await page.press("18,000₮ авч, 4 ш өгөх");
  await yes();
  await page.text("18,000₮ картаар авч, 4 ширхэг өгсөн.");
  assert.deepEqual(wrote()[0].body.dues, [{ orderId: "o0", amount: 18000 }]);
});

for (const size of SCREENS) {
  test(`${size.width}: заримыг нь хүргүүлэх захиалга: бүтэн үлдэгдлээ картаар, хүргэлтийн бараа олгогдохгүй; зөвхөн хүргэлттэйд QPay л`, async () => {
    const server = stockServer({ arrivedCount: 8 });
    server.deliver("o1", ["o1-b"]);
    await open(server, DUE, size);
    await way("Карт");
    await page.text("18,000₮ авч, 1 ш өгөх");
    await flat();
    await shot(`pay-mixed-${size.width}`);
    await page.press("18,000₮ авч, 1 ш өгөх");
    await page.text("18,000₮-ийг картаар авсан уу?");
    await yes();
    await page.text("18,000₮ картаар авч, 1 ширхэг өгсөн.");
    assert.deepEqual(wrote().map((r) => [r.path, r.body.items, r.body.dues]), [["/admin/handover/pay", [ITEMS[0]], [{ orderId: "o1", amount: 18000 }]]]);
    server.deliver("o5", ["o5-a", "o5-b", "o5-c"]);
    await page.goto("/workspace/shop/handover?code=PH-005ABC");
    await page.text("Эхлээд төлөх ёстой");
    await page.settled();
    assert.deepEqual(await ways(), []);
    assert.deepEqual(page.errors, []);
  });
}

test("STAFF: карт, бэлэн л; зөвхөн өөрийн касс. OWNER: QPay л, кассыг бүтнээр. Лизингийн үлдэгдэлтэй захиалгад QPay л", async () => {
  const staff = stockServer({ role: "STAFF" }), at = new Date().toISOString();
  staff.cash = [{ id: "1", at, kind: "PAYMENT", method: "CARD", amount: 7000, by: "Т. Админ", orderId: "o1", title: "Тавиур 001ABC, 12-р сарын 20", name: "Б. Болор" }, { id: "2", at, kind: "PAYMENT", method: "CARD", amount: 90000, by: "Өөр ажилтан", orderId: "o2", title: "Тавиур 002ABC, 12-р сарын 20", name: "Б. Болор" }];
  await open(staff, DUE, PHONE);
  await page.waitFor("STAFF-ийн аргууд", () => document.querySelectorAll('nav[aria-label="Төлбөрийн арга"] button').length === 3);
  assert.deepEqual(await ways(), ["QPay", "Карт", "Бэлэн"]);
  await page.goto("/workspace/shop/handover?tab=cash");
  await page.text("Таны бүртгэсэн төлбөр");
  const text = await body();
  assert.ok(text.includes("7,000₮") && !text.includes("90,000₮") && !text.includes("Хэн бүртгэсэн"));
  await page.close();
  const owner = stockServer({ role: "OWNER" });
  owner.cash = staff.cash;
  await open(owner, DUE);
  await page.text("Төлбөр орохыг хүлээж байна");
  await page.waitFor("OWNER төлбөр авахгүй", () => !document.querySelector('nav[aria-label="Төлбөрийн арга"]'));
  await page.press("Өнөөдрийн касс");
  await page.text("Дэлгүүрт орсон бүх төлбөр");
  await page.text("Хэн бүртгэсэн");
  assert.ok((await body()).includes("97,000₮"));
  await shot("cashbox-owner-1280");
  assert.deepEqual(wrote(), []);
  await page.close();
  const server = stockServer();
  await open(server, "?code=PH-003ABC");
  await page.text("Лизингийн үлдэгдэл");
  assert.deepEqual(await ways(), []);
});

for (const size of SCREENS) {
  test(`${size.width}: лизинггүй хүнд «Лизингийн үлдэгдэл» гарахгүй, лизингтэйд зөвхөн лизингийнх нь`, async () => {
    // Нэг хүний төлсөн, карго дутуу, лизинг гурван захиалга.
    const server = stockServer(), mixed = stockServer(), both = { id: "both", name: "Б. Хоёулаа", phone: "99112233", email: null };
    mixed.orders.slice(1, 4).forEach((order) => { order.customer = both; });
    const due = () => page.eval(() => document.querySelector('section[aria-label="Төлбөр"]')?.innerText ?? "");
    await open(server, "?person=c0", size);
    await page.text("Төлбөр бүрэн төлөгдсөн");
    assert.ok(!(await body()).includes("Лизингийн үлдэгдэл"));
    await flat();
    await shot(`due-paid-${size.width}`);
    await page.goto("/workspace/shop/handover?person=c1");
    await page.text("Эхлээд төлөх ёстой");
    assert.ok((await due()).includes("18,000₮") && !(await due()).includes("Лизинг"));
    await flat();
    await shot(`due-cargo-${size.width}`);
    await page.close();
    await open(mixed, "?person=both", size);
    await page.text("Лизингийн үлдэгдэл");
    assert.match(await due(), /Эхлээд төлөх ёстой\s+18,000₮[\s\S]*Лизингийн үлдэгдэл\s+60,000₮/);
    await flat();
    await shot(`due-mixed-${size.width}`);
    assert.deepEqual(page.errors, []);
  });
}
