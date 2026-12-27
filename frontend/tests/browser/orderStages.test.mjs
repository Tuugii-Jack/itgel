/** Захиалгын жагсаалт: Идэвхтэй, Дууссан, Цуцлагдсан. Сервер хуурамч. Эхлээд `npm run build`. */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { after, afterEach, before, test } from "node:test";
import { launchChrome } from "../helpers/chrome.mjs";
import { copyBuild, startNext } from "../helpers/nextServer.mjs";
import { ADMIN, adminServer, row } from "./admin.mjs";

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

const PHONE = { width: 390, height: 844 }, WIDE = { width: 1280, height: 900 };
const at = new Date(Date.now() - 60_000).toISOString();
/** Дууссан 2, олгосон ч төлбөр дутуу 1, цуцалсан 1, бусад нь явж байгаа. */
const orders = () => [
  row(0, "NEW", "unpaid"), row(1, "ARRIVED", "paid", { fulfilment: "PICKUP" }),
  row(2, "HANDED_OVER", "paid", { cargoFee: 18000, dueAmount: 18000, paymentState: "PARTIAL", by: "PICKUP" }),
  row(3, "HANDED_OVER", "paid", { cargoFee: 5000, paidAmount: 271000, handedOverAt: at, by: "DELIVERY", courier: "Б. Болд" }),
  row(4, "HANDED_OVER", "paid", { handedOverAt: at }), row(5, "CANCELLED"),
];
const open = async (server, path = "", size = WIDE) => {
  page = await chrome.newPage({ origin: web.origin, api: server.api, ...ADMIN, ...size });
  await page.goto(`/workspace/shop${path}`);
};
const shot = async (name) => { if (process.env.SHOTS) writeFileSync(`${process.env.SHOTS}/${name}.png`, await page.screenshot()); };
const flat = async () => assert.equal(await page.eval(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
const tabs = (label) => page.eval((name) => [...document.querySelectorAll(`nav[aria-label="${name}"] button`)].map((e) => e.innerText.replace(/\s+/g, " ").trim()), label);
const on = (label) => page.eval((name) => document.querySelector(`nav[aria-label="${name}"] [aria-pressed="true"]`)?.innerText.replace(/\s+/g, " ").trim() ?? null, label);
const tab = (label, start) => page.waitFor(`таб «${start}»`, ([name, text]) => { const e = [...document.querySelectorAll(`nav[aria-label="${name}"] button`)].find((b) => b.innerText.trim().startsWith(text)); e?.click(); return Boolean(e); }, [label, start]);
/** Мөр бүр: код → мөрийн бичвэр. Компьютерт хүснэгт, утсанд карт. */
const rows = () => page.eval(() => Object.fromEntries([...document.querySelectorAll("tbody tr, main li")].map((e) => [/PH-\w+/.exec(e.innerText)?.[0], e.innerText.replace(/\s+/g, " ").trim()]).filter(([code]) => code)));
const only = (...codes) => page.waitFor(`мөрүүд ${codes}`, (want) => { const seen = [...document.querySelectorAll("tbody tr, main li")].map((e) => /PH-\w+/.exec(e.innerText)?.[0]).filter(Boolean); return !document.querySelector('main [aria-busy="true"]') && seen.length === want.length && want.every((code) => seen.includes(code)); }, codes);
const asked = () => new URLSearchParams(page.requests.filter((r) => r.method === "GET" && r.path === "/admin/orders").at(-1).query);

for (const size of [PHONE, WIDE]) {
  test(`${size.width}: Идэвхтэй анхдагч, «Төлбөр дутуу» тэндээ үлдэнэ; Дууссан мөрөнд яаж авсан, хүргэгч, цаг, төлсөн дүн`, async () => {
    await open(adminServer({ orders: orders() }), "", size);
    await only("PH-000ABC", "PH-001ABC", "PH-002ABC");
    assert.deepEqual(await tabs("Хэсэг"), ["Идэвхтэй 3", "Дууссан", "Цуцлагдсан"]);
    assert.deepEqual((await tabs("Төлөв")).map((text) => text.replace(/ \d+$/, "")), ["Бүгд", "Шинэ", "Төлбөр шалгах", "Баталгаажсан", "Багцад", "Зам дээр", "Ирсэн", "Өгсөн, төлбөр дутуу"]);
    const active = await rows();
    assert.match(active["PH-002ABC"], /Төлбөр дутуу/);
    assert.match(active["PH-002ABC"], /Карго 18,000₮ дутуу/);
    assert.ok(!Object.values(active).some((text) => text.includes("Дууссан")));
    await flat();
    await shot(`orders-active-${size.width}`);

    await tab("Хэсэг", "Дууссан");
    await only("PH-003ABC", "PH-004ABC");
    const done = await rows();
    for (const words of ["Дууссан", "Хүргэлтээр, Б. Болд", "271,000₮", "Бүрэн төлсөн"]) assert.ok(done["PH-003ABC"].includes(words), `${words}: ${done["PH-003ABC"]}`);
    assert.match(done["PH-003ABC"], /Дууссан өнөөдөр \d\d:\d\d|Дууссан өчигдөр \d\d:\d\d/);
    assert.match(done["PH-004ABC"], /Дэлгүүрээс/);
    // Төлөвийн шүүлтүүр зөвхөн Идэвхтэйд.
    assert.deepEqual([await tabs("Төлөв"), await page.eval(() => location.search), asked().get("stage")], [[], "?stage=done", "done"]);
    await flat();
    await shot(`orders-done-${size.width}`);

    await tab("Хэсэг", "Цуцлагдсан");
    await only("PH-005ABC");
    await tab("Хэсэг", "Идэвхтэй");
    await only("PH-000ABC", "PH-001ABC", "PH-002ABC");
    assert.equal(await page.eval(() => location.search), "");
    assert.deepEqual(page.errors, []);
  });

  test(`${size.width}: дэлгэрэнгүйд «Дууссан», эсвэл «Дуусахад N зүйл дутуу»`, async () => {
    const list = orders();
    list[1].missing = [{ kind: "WAITING", name: "Сандал", qty: 4 }, { kind: "TO_HAND", name: "Сандал", qty: 2 }, { kind: "TO_DELIVER", name: "Модон ор", qty: 1 }, { kind: "SHOP_DUE", amount: 5000 }, { kind: "LEASING_DUE", amount: 60000 }];
    await open(adminServer({ orders: list }), "?order=o1", size);
    await page.text("Дуусахад 5 зүйл дутуу");
    for (const words of ["Сандал: 4 ширхэг ирээгүй", "Сандал: 2 ширхэг өгөөгүй", "Модон ор: 1 ширхэг хүргэгдээгүй", "Төлбөр 5,000₮ дутуу", "Лизингийн үлдэгдэл 60,000₮ дутуу"]) await page.text(words);
    await flat();
    await shot(`order-missing-${size.width}`);
    await page.goto("/workspace/shop?order=o3");
    await page.text("Хүргэлтээр, Б. Болд");
    const text = await page.eval(() => document.querySelector("main").innerText);
    assert.match(text, /Дууссан (өнөөдөр|өчигдөр) \d\d:\d\d/);
    assert.ok(!text.includes("зүйл дутуу"));
    // Гараар «Дууссан» болгох товч байхгүй.
    assert.equal(await page.eval(() => [...document.querySelectorAll("button")].filter((e) => e.innerText.includes("Дууссан")).length), 0);
    await page.goto("/workspace/shop?order=o5");
    await page.text("Захиалга цуцлагдсан");
    assert.ok(!(await page.eval(() => document.querySelector("main").innerText)).includes("зүйл дутуу"));
  });
}

test("өмнөх холбоосууд ажиллана: төлөв, хайлт, багцаар дууссан захиалга ч олдоно", async () => {
  await open(adminServer({ orders: orders() }), "?status=HANDED_OVER");
  await only("PH-002ABC", "PH-003ABC", "PH-004ABC");
  assert.deepEqual([await on("Хэсэг"), (await on("Төлөв")).replace(/ \d+$/, ""), asked().get("stage"), asked().get("status")], ["Бүх захиалга", "Өгсөн", null, "HANDED_OVER"]);
  await page.goto("/workspace/shop?q=PH-003ABC");
  await only("PH-003ABC");
  assert.equal(await on("Хэсэг"), "Бүх захиалга 1");
  await page.goto("/workspace/shop?status=CANCELLED");
  await only("PH-005ABC");
  assert.equal(await on("Хэсэг"), "Цуцлагдсан 1");
  await page.goto("/workspace/shop?status=ARRIVED");
  await only("PH-001ABC");
  assert.match(await on("Хэсэг"), /^Идэвхтэй/);
  await page.goto("/workspace/shop?claimed=1");
  await page.waitFor("төлбөр шалгах", () => document.querySelector('nav[aria-label="Төлөв"] [aria-pressed="true"]')?.innerText.startsWith("Төлбөр шалгах"));
});

test("Идэвхтэй доторх «Өгсөн, төлбөр дутуу» дууссаныг оруулахгүй; хэсэг доторх хайлт тэр хэсэгтээ", async () => {
  await open(adminServer({ orders: orders() }));
  await tab("Төлөв", "Өгсөн");
  await only("PH-002ABC");
  assert.equal(await page.eval(() => location.search), "?stage=active&status=HANDED_OVER");
  await tab("Төлөв", "Бүгд");
  await only("PH-000ABC", "PH-001ABC", "PH-002ABC");
  assert.equal(await page.eval(() => location.search), "");
  await page.goto("/workspace/shop?stage=done&q=PH-002ABC");
  await page.text("Захиалга олдсонгүй.");
  assert.equal(asked().get("stage"), "done");
  // Дууссан захиалга хараахан алга: яагаад хоосныг хэлнэ.
  await page.close();
  await open(adminServer({ orders: orders().slice(0, 2) }), "?stage=done");
  await page.text("Дууссан захиалга алга.");
});

test("Excel, хэвлэлт нээлттэй хэсгээрээ", async () => {
  const server = adminServer({ orders: orders() }), api = server.api, exports = [];
  server.api = (request) => { if (request.path === "/admin/orders/export") { exports.push(new URLSearchParams(request.query).get("stage")); return { body: { data: [] } }; } return api(request); };
  await open(server, "?stage=done");
  await only("PH-003ABC", "PH-004ABC");
  await page.press("Excel");
  await page.press("Excel татах");
  await page.text("Хэвлэх, татах захиалга олдсонгүй.");
  assert.deepEqual(exports, ["done"]);
});
