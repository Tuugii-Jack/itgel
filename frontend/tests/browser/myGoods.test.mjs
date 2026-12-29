/** Миний захиалга: бараа бүр байдлаараа, өөр өөр захиалгын барааг хамт авах. Сервер хуурамч. Эхлээд `npm run build`. */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { after, afterEach, before, test } from "node:test";
import { launchChrome, sleep } from "../helpers/chrome.mjs";
import { copyBuild, startNext } from "../helpers/nextServer.mjs";
import { authServer, myOrder, shopApi, SHOPPER, store } from "./shop.mjs";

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
const item = (id, name, extra = {}) => ({ id, productId: id, roundId: id, name, qty: 1, unitPrice: 1000, total: 1000, selections: {}, cancelled: false, itemStatus: "waiting", arrivedQty: 0, handedOverQty: 0, pickableQty: 0, waitingQty: 1, cargoFee: 0, fulfilment: null, onTheWay: false, ...extra });
const here = (id, name, extra = {}) => item(id, name, { itemStatus: "arrived", arrivedQty: 1, pickableQty: 1, waitingQty: 0, ...extra });
const order = (code, items, extra = {}) => ({ ...myOrder(code, 1), items, itemCount: items.length, handedOverAt: null, ...extra });
const ARRIVED = { status: "ARRIVED", statusLabel: "Ирсэн", canChooseFulfilment: true };

/** Дүрэм нь backend/src/modules/orders/chooseFulfilment.ts-тэй ижил: бүгд, эсвэл аль нь ч үгүй. */
function goodsServer(orders) {
  const server = { orders, delay: 0, lose: 0, fail: null };
  server.api = shopApi({
    "GET /store": () => ({ body: { data: { ...store, deliveryDistricts: ["Баянгол", "Хан-Уул"] } } }),
    dynamic: ({ method, path, query, body }) => {
      if (path === "/me/orders") {
        const page = Number(new URLSearchParams(query).get("page") ?? 1), size = server.pageSize ?? 50;
        return { delay: server.delay, body: { data: orders.slice((page - 1) * size, page * size), meta: { page, pages: Math.ceil(orders.length / size), total: orders.length, activeCount: orders.filter((row) => !["HANDED_OVER", "CANCELLED"].includes(row.status)).length, totalSpent: 0 } } };
      }
      if (method === "POST" && path === "/me/goods/fulfilment") {
        if (server.fail) return { delay: server.delay, ...server.fail };
        const own = orders.filter((row) => row.items.some((it) => body.itemIds.includes(it.id))), same = own.every((row) => row.items.every((it) => !body.itemIds.includes(it.id) || it.fulfilment === body.type));
        const taken = own.find((row) => row.items.some((it) => body.itemIds.includes(it.id) && it.fulfilment));
        if (taken && !same) return { status: 409, body: { error: { code: "CONFLICT", message: `«${taken.items[0].name}»: "${taken.items[0].name}" аль хэдийн авах аргатай эсвэл ирээгүй байна. Хуудсаа шинэчлээд дахин сонгоно уу.`, details: { code: "ORDER_CHANGED", orderCode: taken.code } } } };
        for (const row of own) {
          row.items = row.items.map((it) => (body.itemIds.includes(it.id) ? { ...it, fulfilment: body.type } : it));
          row.dueAmount = row.cargoFee = row.items.reduce((sum, it) => sum + it.cargoFee, 0);
          row.canChooseFulfilment = row.items.some((it) => it.pickableQty > 0 && !it.fulfilment);
        }
        if (server.lose) { server.lose -= 1; return { drop: true }; }
        return { delay: server.delay, body: { data: { orders: own.map((row) => ({ code: row.code, fulfilment: body.type, cargoPayMethod: null, deliveryFee: 0, dueAmount: row.dueAmount, cargoFee: row.cargoFee, storageFee: 0, delivery: null, canChooseFulfilment: row.canChooseFulfilment })) } } };
      }
      const one = orders.find((row) => path === `/orders/${row.code}`);
      return one ? { body: { data: { ...one, paymentClaimedAt: null, batch: null } } } : null;
    },
  });
  return server;
}
/** Долоон хэсэг бүгдэд нь нэг нэг мөр, нэг нь хуваагдсан. */
const everything = () => goodsServer([
  order("PH-PAY111", [item("a", "Модон ор")], { status: "NEW", statusLabel: "Шинэ", paidAmount: 0, dueAmount: 285000, paymentState: "UNPAID" }),
  order("PH-ARR111", [here("b", "Ус буцалгагч", { selections: { Өнгө: "Цагаан" } }), item("c", "Сандал", { qty: 10, itemStatus: "arrived", arrivedQty: 6, handedOverQty: 2, pickableQty: 4, waitingQty: 4, onTheWay: true, cargoFee: 5000 })], { ...ARRIVED }),
  order("PH-ARR222", [here("d", "Гутлын шүүгээ", { cargoFee: 3000 })], { ...ARRIVED }),
  order("PH-LSG111", [here("e", "Хөргөгч")], { ...ARRIVED, isLeasing: true, leasingFee: 1000, leasingFeePaid: true, leasingPrincipalDue: 60000, nextPayKind: "PRINCIPAL", dueAmount: 60000, paidAmount: 1000, paymentState: "PARTIAL" }),
  order("PH-DLV111", [here("f", "Хувцасны өлгүүр", { fulfilment: "DELIVERY" })], { ...ARRIVED, canChooseFulfilment: false }),
  order("PH-CNF111", [item("g", "Аяга"), item("h", "Таваг", { cancelled: true, itemStatus: "cancelled", refundPayoutOn: "2027-01-10" })]),
  order("PH-HND111", [item("i", "Дэнлүү", { itemStatus: "handed_over", handedOverQty: 1, arrivedQty: 1, waitingQty: 0, handedOverAt: "2026-12-21T04:00:00.000Z" })], { status: "HANDED_OVER", statusLabel: "Олгосон" }),
]);

const open = async (server, size = PHONE, path = "/t") => {
  page = await chrome.newPage({ origin: web.origin, api: server.api, storage: SHOPPER, ...size });
  await page.goto(path);
};
const shot = async (name) => { if (process.env.SHOTS) writeFileSync(`${process.env.SHOTS}/${name}.png`, await page.screenshot()); };
const body = () => page.eval(() => document.body.innerText);
const flat = async () => assert.equal(await page.eval(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
const sections = () => page.eval(() => Object.fromEntries([...document.querySelectorAll("main section[aria-label]")].map((e) => [e.getAttribute("aria-label"), [...e.querySelectorAll("li > div:first-child > a")].map((row) => row.innerText.split("\n").slice(0, 2).join(" | "))])));
const pick = (name) => page.waitFor(`${name}: сонгох`, (text) => { const e = document.querySelector(`main input[type="checkbox"][aria-label^="${text}"]`); e?.click(); return Boolean(e); }, name);
const picks = () => page.eval(() => [...document.querySelectorAll('main input[type="checkbox"]')].map((e) => [e.getAttribute("aria-label").replace(": сонгох", ""), e.checked]));
const press = (start) => page.waitFor(`«${start}»`, (text) => { const e = [...document.querySelectorAll("button")].find((b) => b.getClientRects().length && !b.disabled && b.innerText.trim().startsWith(text)); e?.click(); return Boolean(e); }, start);
const chosen = () => page.requests.filter((r) => r.path === "/me/goods/fulfilment");
const address = () => page.eval(() => {
  const set = (element, value) => { Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), "value").set.call(element, value); element.dispatchEvent(new Event(element.tagName === "SELECT" ? "change" : "input", { bubbles: true })); };
  set(document.querySelector("main select"), "Хан-Уул");
  set(document.querySelector("main input:not([type=checkbox])"), "5-р хороо");
  set(document.querySelector("main textarea"), "12-р байр, 40 тоот");
});

for (const size of SCREENS) {
  test(`${size.width}: бараа бүр байдлаараа хэсэгт, хуваагдсан ширхэг тоотойгоо; хоосон хэсэг гарахгүй; код, код хайх хэсэг байхгүй`, async () => {
    await open(everything(), size);
    await page.text("Миний захиалга");
    await page.text("Хувцасны өлгүүр");
    assert.deepEqual(await sections(), {
      "Төлөх": ["Модон ор | 1 ширхэг"],
      "Авахад бэлэн": ["Ус буцалгагч | Цагаан, 1 ширхэг", "Сандал | 10 ширхгээс 4", "Гутлын шүүгээ | 1 ширхэг", "Хөргөгч | 1 ширхэг"],
      "Хүргэлтээр очиж байгаа": ["Хувцасны өлгүүр | 1 ширхэг"],
      "Замд яваа": ["Сандал | 10 ширхгээс 4"],
      "Захиалсан": ["Аяга | 1 ширхэг"],
      "Авсан": ["Сандал | 10 ширхгээс 2", "Дэнлүү | 1 ширхэг"],
      "Цуцлагдсан ба буцаалт": ["Таваг | 1 ширхэг"],
    });
    const text = await body();
    for (const words of ["12-р сарын 20-нд захиалсан", "Лизингийн үлдэгдэл 60,000₮ дутуу. Төлсний дараа авна.", "Модон ор, барааны төлбөр", "285,000₮", "12-р сарын 21-нд авсан"]) assert.ok(text.includes(words), words);
    // Лизингийн үлдэгдэлтэй бараа сонгогдохгүй.
    assert.deepEqual(await picks(), [["Ус буцалгагч, Цагаан", true], ["Сандал", true], ["Гутлын шүүгээ", true]]);
    await flat();
    await shot(`goods-${size.width}`);
    assert.equal(await page.eval(() => document.querySelectorAll("main input:not([type=checkbox])").length), 0);
    assert.equal(await page.eval(() => [...document.querySelectorAll("nav[aria-label=\"Үндсэн цэс\"] a")].map((e) => e.innerText.trim()).join()), "Нүүр,Миний захиалга,Сагс,Профайл");
    await page.eval(() => [...document.querySelectorAll('section[aria-label="Замд яваа"] a')][0].click());
    await page.waitFor("захиалгын дэлгэрэнгүй", () => location.pathname === "/t/PH-ARR111");
    assert.deepEqual(page.errors, []);
  });

  test(`${size.width}: өөр өөр захиалгын барааг нэг хаягаар: каргыг захиалга бүрээр, 5 даралт нэг хүсэлт`, async () => {
    const server = everything();
    await open(server, size);
    await pick("Ус буцалгагч");
    await press("Авах аргаа сонгох (2)");
    await page.text("2 бараа тань ирлээ");
    await page.text("2 захиалгаас");
    await press("Хүргүүлнэ");
    await page.text("Карго, Ус буцалгагч ба 1 бараа, 12-р сарын 20");
    const text = await body();
    for (const words of ["Ус буцалгагч ба 1 бараа, 12-р сарын 20-нд захиалсан", "Карго, Гутлын шүүгээ, 12-р сарын 20", "5,000₮", "3,000₮", "8,000₮"]) assert.ok(text.includes(words), words);
    await address();
    await flat();
    await shot(`together-${size.width}`);
    server.delay = 200;
    await page.press("Карго төлөөд баталгаажуулах", 5);
    await page.text("Хүргэлт сонгогдлоо");
    server.delay = 0;
    assert.deepEqual(chosen().map((r) => r.body), [{ type: "DELIVERY", itemIds: ["c", "d"], payMethod: "QPAY", district: "Хан-Уул", khoroo: "5-р хороо", address: "12-р байр, 40 тоот" }]);
    assert.deepEqual(await page.eval(() => [...document.querySelectorAll("main li")].map((e) => e.innerText.replace(/\s+/g, " ").trim())), ["Ус буцалгагч ба 1 бараа, 12-р сарын 20, карго 5,000₮ Төлөх", "Гутлын шүүгээ, 12-р сарын 20, карго 3,000₮ Төлөх"]);
    await flat();
    await shot(`cargo-${size.width}`);
    await page.press("Дараа төлөх");
    await page.text("Миний захиалга");
    await page.waitFor("шинэ байдал", () => document.querySelector('section[aria-label="Хүргэлтээр очиж байгаа"]')?.innerText.includes("Гутлын шүүгээ"));
    const now = await sections();
    assert.deepEqual([now["Авахад бэлэн"], now["Хүргэлтээр очиж байгаа"]], [["Ус буцалгагч | Цагаан, 1 ширхэг", "Хөргөгч | 1 ширхэг"], ["Сандал | 10 ширхгээс 4", "Гутлын шүүгээ | 1 ширхэг", "Хувцасны өлгүүр | 1 ширхэг"]]);
    assert.deepEqual(page.errors, []);
  });
}

for (const size of SCREENS) {
  test(`${size.width}: хүргэлтээр очиж байгааг бэлдэж байгаа, жолоочид өгсөн гэж ялгана; өөр хаяг бичвэл хамт очихыг нь хэлнэ`, async () => {
    const place = { district: "Хан-Уул", khoroo: "5-р хороо", addressText: "12-р байр, 40 тоот" }, ship = { fulfilment: "DELIVERY" };
    const server = goodsServer([
      order("PH-MIX111", [item("a", "Сандал", { qty: 3, itemStatus: "arrived", arrivedQty: 3, pickableQty: 3, waitingQty: 0, ...ship }), here("b", "Ширээ")], { ...ARRIVED, delivery: { ...place, status: "ASSIGNED" }, withCourier: { a: 2 } }),
      order("PH-OUT111", [here("c", "Аяга", ship)], { ...ARRIVED, canChooseFulfilment: false, withCourier: { c: 1 } }),
      order("PH-OLD111", [here("d", "Дэнлүү", ship)], { ...ARRIVED, canChooseFulfilment: false }),
    ]);
    await open(server, size);
    await page.text("Дэнлүү");
    const rows = () => page.eval(() => [...document.querySelectorAll('section[aria-label="Хүргэлтээр очиж байгаа"] li > div:first-child > a')].map((e) => { const text = e.innerText.split("\n").map((t) => t.trim()).filter(Boolean); return [text[0], text[1], text.at(-1)].join(" | "); }));
    assert.deepEqual(await rows(), ["Сандал | 3 ширхгээс 2 | Жолоочид өгсөн", "Сандал | 3 ширхгээс 1 | Бэлдэж байна", "Аяга | 1 ширхэг | Жолоочид өгсөн", "Дэнлүү | 1 ширхэг | Хүргэлтээр очно"]);
    await flat();
    await page.eval(() => document.querySelector('section[aria-label="Хүргэлтээр очиж байгаа"]').scrollIntoView({ block: "center" }));
    await shot(`delivering-${size.width}`);
    await press("Авах аргаа сонгох (1)");
    await press("Хүргүүлнэ");
    await page.waitFor("хаяг", () => Boolean(document.querySelector("main select")));
    await address();
    await page.waitFor("ижил хаягт анхааруулахгүй", () => !document.body.innerText.includes("Бэлдэж байгаа бараа ч энэ хаягаар очно"));
    await page.eval(() => { const e = document.querySelector("main textarea"); e.focus(); e.setSelectionRange(e.value.length, e.value.length); });
    await page.type(", 2 орц");
    await page.text("Бэлдэж байгаа бараа ч энэ хаягаар очно");
    await page.text("Сандал (12-р сарын 20)");
    assert.deepEqual(chosen(), []);
    await flat();
    assert.deepEqual(page.errors, []);
  });
}

test("өөрөө очиж авна: хоёр захиалга хамт; төлөх каргог захиалга бүрд нь жагсаалтад үзүүлнэ", async () => {
  const server = everything();
  await open(server);
  await press("Авах аргаа сонгох (3)");
  await page.text("3 бараа тань ирлээ");
  await page.press("Баталгаажуулах");
  await page.text("Авах арга хадгалагдлаа.");
  await page.waitFor("жагсаалт", () => document.querySelector('section[aria-label="Авахад бэлэн"]')?.innerText.includes("Дэлгүүрээс очиж авна"));
  assert.deepEqual(chosen().map((r) => r.body), [{ type: "PICKUP", itemIds: ["b", "c", "d"] }]);
  assert.deepEqual(await picks(), []);
  const ready = await page.eval(() => document.querySelector('section[aria-label="Авахад бэлэн"]').innerText.replace(/\s+/g, " "));
  assert.match(ready, /Ус буцалгагч ба 1 бараа, карго 5,000₮/);
  assert.match(ready, /Гутлын шүүгээ, карго 3,000₮/);
});

test("өөр төхөөрөмж түрүүлсэн бол шалтгааныг нь хэлж, сонголт, хаяг хэвээр; буцахад шинэ байдал", async () => {
  const server = everything();
  await open(server);
  await press("Авах аргаа сонгох (3)");
  await press("Хүргүүлнэ");
  await page.waitFor("хаяг", () => Boolean(document.querySelector("main select")));
  await address();
  const taken = server.orders.find((row) => row.code === "PH-ARR222");
  taken.items = [{ ...taken.items[0], fulfilment: "PICKUP" }];
  taken.canChooseFulfilment = false;
  await page.press("Карго төлөөд баталгаажуулах");
  await page.waitFor("алдаа", () => document.querySelector('main [role="alert"]')?.innerText.includes('«Гутлын шүүгээ»: "Гутлын шүүгээ" аль хэдийн авах аргатай'));
  assert.equal(await page.eval(() => document.querySelector("main textarea").value), "12-р байр, 40 тоот");
  assert.deepEqual(server.orders.find((row) => row.code === "PH-ARR111").items.map((it) => it.fulfilment), [null, null], "нөгөө захиалга нь ч хадгалагдаагүй");
  await press("Жагсаалт руу буцах").catch(() => page.eval(() => document.querySelector('button[aria-label="Буцах"]').click()));
  await page.text("Миний захиалга");
  await page.waitFor("шинэ байдал", () => document.querySelector('section[aria-label="Авахад бэлэн"]')?.innerText.includes("Дэлгүүрээс очиж авна"));
});

test("хариу нь тасарвал дахин дарахад алдаа биш, нэг л удаа хадгалагдана", async () => {
  const server = everything();
  await open(server);
  await press("Авах аргаа сонгох (3)");
  server.lose = 1;
  await page.press("Баталгаажуулах");
  await page.waitFor("алдаа", () => document.querySelector('main [role="alert"]')?.innerText.trim());
  await page.press("Баталгаажуулах");
  await page.text("Авах арга хадгалагдлаа.");
  assert.equal(chosen().length, 2);
  assert.deepEqual(chosen()[0].body, chosen()[1].body);
});

test("авахад бэлэн бараа хуудаслалтын ард нуугдахгүй; дууссан хуучин нь товчоор", async () => {
  const done = (i) => order(`PH-OLD00${i}`, [item(`o${i}`, `Хуучин ${i}`, { itemStatus: "handed_over", handedOverQty: 1, waitingQty: 0 })], { status: "HANDED_OVER" });
  const server = goodsServer([done(1), done(2), done(3), order("PH-ARR111", [here("b", "Ус буцалгагч")], ARRIVED), done(4), done(5)]);
  server.pageSize = 2;
  await open(server);
  await page.text("Ус буцалгагч");
  assert.deepEqual((await sections())["Авсан"], ["Хуучин 1 | 1 ширхэг", "Хуучин 2 | 1 ширхэг", "Хуучин 3 | 1 ширхэг"]);
  await page.press("Өмнөх захиалгуудыг үзэх");
  await page.text("Хуучин 5");
  assert.ok(!(await body()).includes("Өмнөх захиалгуудыг үзэх"));
  assert.deepEqual(page.requests.filter((r) => r.path === "/me/orders").map((r) => new URLSearchParams(r.query).get("page")), ["1", "2", "3"]);
});

for (const size of SCREENS) {
  test(`${size.width}: нэвтрээгүй хүн шууд утсаараа нэвтэрч, өөрийнхөө барааг харна; код бичих хэсэг байхгүй`, async () => {
    const auth = authServer(), goods = everything();
    const routes = { ...auth.routes, dynamic: ({ path, method, query, body }) => (path === "/me/orders" || path === "/store" ? goods.api({ path, method, query, body }) : null) };
    page = await chrome.newPage({ origin: web.origin, api: shopApi(routes), external: auth.external, ...size });
    await page.goto("/t");
    await page.text("Утсаараа нэвтрэх");
    await page.settled();
    assert.deepEqual(await page.eval(() => [...document.querySelectorAll("main input")].map((e) => e.type)), ["tel"]);
    assert.deepEqual(page.requests.filter((r) => r.path === "/me/orders"), []);
    await flat();
    await shot(`guest-${size.width}`);
    await page.eval(() => document.querySelector("input[type=tel]").focus());
    await page.type("99112233");
    await page.press("Үргэлжлүүлэх");
    await page.text("Мессежээ илгээнэ үү");
    auth.receive();
    await page.text("Модон ор");
    assert.equal(await page.eval(() => location.pathname), "/t");
    await page.text("Авахад бэлэн");
    assert.deepEqual(page.errors, []);
  });
}

test("ижил бараатай, ижил өдрийн хоёр захиалга цагаараа, өөр өдрийнх нь өдрөөрөө ялгагдана; төлбөр тус тусдаа", async () => {
  const cargo = { ...ARRIVED, paidAmount: 1000, subtotal: 1000, cargoFee: 45000, dueAmount: 45000, unpaidCargoFee: 45000, paymentState: "PARTIAL" };
  const server = goodsServer([
    order("PH-ONE111", [here("a", "Модон ор", { cargoFee: 45000 })], { ...cargo, createdAt: "2026-12-20T02:05:00.000Z" }),
    order("PH-TWO111", [here("b", "Модон ор", { cargoFee: 45000 })], { ...cargo, createdAt: "2026-12-20T06:30:00.000Z" }),
    order("PH-TRE111", [here("c", "Модон ор", { cargoFee: 45000 })], { ...cargo, createdAt: "2026-12-22T06:30:00.000Z" }),
  ]);
  await open(server);
  await page.waitFor("гурван төлбөр", () => document.body.innerText.split("Модон ор, карго").length === 4 && [...document.querySelectorAll("main a")].filter((e) => e.innerText.trim() === "Төлөх").length === 3);
  assert.deepEqual(await page.eval(() => [...document.querySelectorAll("main a")].filter((e) => e.innerText.trim() === "Төлөх").map((e) => [e.getAttribute("href"), e.getAttribute("aria-label")])), ["PH-ONE111", "PH-TWO111", "PH-TRE111"].map((code) => [`/t/${code}`, "Модон ор, карго: төлөх"]));
  await press("Авах аргаа сонгох (3)");
  await page.text("3 захиалгаас");
  assert.deepEqual(await page.eval(() => [...document.querySelectorAll("main h3")].map((e) => e.innerText)), ["Модон ор, 12-р сарын 20, 10:05-нд захиалсан", "Модон ор, 12-р сарын 20, 14:30-нд захиалсан", "Модон ор, 12-р сарын 22-нд захиалсан"]);
});

test("профайлаас «Миний захиалга» нээгдэнэ, жагсаалт давхардахгүй", async () => {
  await open(everything(), PHONE, "/profile");
  await page.text("Төлбөр, ирсэн бараа, хүргэлтээ эндээс харна.");
  await page.settled();
  const text = await body();
  assert.ok(!text.includes("Модон ор") && !text.includes("Ус буцалгагч"));
  assert.deepEqual(page.requests.filter((r) => r.path === "/me/orders"), []);
  await page.eval(() => [...document.querySelectorAll("main a")].find((e) => e.innerText.includes("Миний захиалга")).click());
  await page.waitFor("жагсаалт", () => location.pathname === "/t" && document.body.innerText.includes("Модон ор"));
});

test("захиалгагүй хүнд хоосон хуудас биш", async () => {
  await open(goodsServer([]), WIDE);
  await page.text("Одоогоор захиалга алга.");
  assert.deepEqual(await sections(), {});
});

test("дэлгэцэд код гарвал тест унана: хамгаалалт өөрөө ажиллаж байна", async () => {
  await open(goodsServer([]));
  await page.text("Одоогоор захиалга алга.");
  assert.deepEqual(page.codes, []);
  await page.eval(() => { const e = document.createElement("p"); e.innerText = "Код PH-ABC123"; e.setAttribute("aria-label", "PH-LABEL1"); document.body.append(e); document.title = "PH-TITLE1"; });
  await sleep(100);
  assert.deepEqual(page.codes.splice(0).map((row) => row.split(": ").slice(1).join(": ")).sort(), ["PH-LABEL1", "PH-TITLE1", "Код PH-ABC123"]);
});
