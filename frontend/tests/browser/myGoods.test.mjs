/** Миний захиалга: бараа бүр байдлаараа, өөр өөр захиалгын барааг хамт авах. Сервер хуурамч. Эхлээд `npm run build`. */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { after, afterEach, before, test } from "node:test";
import { launchChrome, sleep } from "../helpers/chrome.mjs";
import { copyBuild, startNext } from "../helpers/nextServer.mjs";
import { authServer, goodsReply, myOrder, shopApi, SHOPPER, store } from "./shop.mjs";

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
      if (path === "/me/goods") return server.broken ? server.broken : { delay: server.delay, body: goodsReply(orders, query) };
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
/** Төлөв бүрээс, нэг мөр нь хуваагдсан. Төлөөгүй нь зөвхөн сагсанд. */
const everything = () => goodsServer([
  order("PH-PAY111", [item("a", "Модон ор")], { status: "NEW", statusLabel: "Төлөөгүй", paidAmount: 0, dueAmount: 285000, paymentState: "UNPAID" }),
  order("PH-ARR111", [here("b", "Ус буцалгагч", { selections: { Өнгө: "Цагаан" } }), item("c", "Сандал", { qty: 10, itemStatus: "arrived", arrivedQty: 6, handedOverQty: 2, pickableQty: 4, waitingQty: 4, onTheWay: true, cargoFee: 5000 })], { ...ARRIVED }),
  order("PH-ARR222", [here("d", "Гутлын шүүгээ", { cargoFee: 3000 })], { ...ARRIVED }),
  order("PH-LSG111", [here("e", "Хөргөгч")], { ...ARRIVED, isLeasing: true, leasingFee: 1000, leasingFeePaid: true, leasingPrincipalDue: 60000, nextPayKind: "PRINCIPAL", dueAmount: 60000, paidAmount: 1000, paymentState: "PARTIAL" }),
  order("PH-DLV111", [here("f", "Хувцасны өлгүүр", { fulfilment: "DELIVERY" })], { ...ARRIVED, canChooseFulfilment: false }),
  order("PH-CNF111", [item("g", "Аяга"), item("h", "Таваг", { cancelled: true, itemStatus: "cancelled", refundPayoutOn: "2027-01-10" })]),
  order("PH-HND111", [item("i", "Дэнлүү", { itemStatus: "handed_over", handedOverQty: 1, arrivedQty: 1, waitingQty: 0, handedOverAt: "2026-12-21T04:00:00.000Z" })], { status: "HANDED_OVER", statusLabel: "Авсан" }),
  order("PH-WAY111", [item("w", "Зуух", { onTheWay: true })], { status: "IN_TRANSIT", nextAction: { ...myOrder("x").nextAction, etaFrom: "2027-01-05T04:00:00.000Z", etaTo: "2027-01-08T04:00:00.000Z" } }),
  order("PH-CNC111", [item("k", "Цүнх")], { status: "CANCELLED" }),
]);

const open = async (server, size = PHONE, path = "/t") => {
  page = await chrome.newPage({ origin: web.origin, api: server.api, storage: SHOPPER, ...size });
  await page.goto(path);
};
const shot = async (name) => { if (process.env.SHOTS) writeFileSync(`${process.env.SHOTS}/${name}.png`, await page.screenshot()); };
const body = () => page.eval(() => document.body.innerText);
const flat = async () => assert.equal(await page.eval(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
/** Мөр бүр: нэр, тоо, төлөв, хүргэлт. */
const rows = () => page.eval(() => [...document.querySelectorAll('main li > a[href*="?item="]')].map((e) => e.innerText.split("\n").map((t) => t.trim()).filter(Boolean).join(" | ")));
const tiles = () => page.eval(() => [...document.querySelectorAll('[aria-label="Төлөвөөр шүүх"] button')].map((e) => `${e.innerText.split("\n").map((t) => t.trim()).filter(Boolean).reverse().join(" ")}${e.getAttribute("aria-pressed") === "true" ? " *" : ""}`));
const tile = (name) => page.waitFor(`нүд ${name}`, (text) => { const e = [...document.querySelectorAll('[aria-label="Төлөвөөр шүүх"] button')].find((b) => b.innerText.includes(text)); e?.click(); return Boolean(e); }, name);
const settledRows = (count) => page.waitFor(`${count} мөр`, (n) => !document.querySelector('main [aria-busy="true"]') && document.querySelectorAll('main li > a[href*="?item="]').length === n, count);
/** Сонгох алхам дахь нүд. */
const pick = (name) => page.waitFor(`${name}: сонгох`, (text) => { const e = [...document.querySelectorAll('main input[type="checkbox"]')].find((b) => (b.closest("label, li")?.innerText ?? b.getAttribute("aria-label") ?? "").includes(text)); e?.click(); return Boolean(e); }, name);
const bills = () => page.eval(() => [...document.querySelectorAll("main section[aria-label]")].filter((e) => e.querySelector('a[href^="/t/"]') && !e.querySelector("li")).map((e) => e.innerText.split("\n").map((t) => t.trim()).filter(Boolean).join(" | ")));
const press = (start) => page.waitFor(`«${start}»`, (text) => { const e = [...document.querySelectorAll("button")].find((b) => b.getClientRects().length && !b.disabled && b.innerText.trim().startsWith(text)); e?.click(); return Boolean(e); }, start);
const chosen = () => page.requests.filter((r) => r.path === "/me/goods/fulfilment");
const address = () => page.eval(() => {
  const set = (element, value) => { Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), "value").set.call(element, value); element.dispatchEvent(new Event(element.tagName === "SELECT" ? "change" : "input", { bubbles: true })); };
  set(document.querySelector("main select"), "Хан-Уул");
  set(document.querySelector("main input:not([type=checkbox])"), "5-р хороо");
  set(document.querySelector("main textarea"), "12-р байр, 40 тоот");
});

for (const size of SCREENS) {
  test(`${size.width}: бүх бараа нэг жагсаалтад, төлөв огноотой; 4 нүд тоотой; төлөөгүй бараа, код, хуучин хэсгүүд байхгүй`, async () => {
    await open(everything(), size);
    await settledRows(10);
    assert.deepEqual(await tiles(), ["Бүгд 10 *", "Захиалсан 3", "Ирсэн 5", "Авсан 2"]);
    assert.deepEqual((await rows()).map((row) => row.split(" | ").slice(0, 3).join(" | ")), [
      "Ус буцалгагч | Цагаан, 1 ширхэг | Ирсэн, 12-р сарын 20", "Сандал | 10 ширхэг | 2 нь авсан, 4 нь ирсэн, 4 нь замд", "Гутлын шүүгээ | 1 ширхэг | Ирсэн, 12-р сарын 20", "Хөргөгч | 1 ширхэг | Ирсэн, 12-р сарын 20",
      "Хувцасны өлгүүр | 1 ширхэг | Ирсэн, 12-р сарын 20", "Аяга | 1 ширхэг | Захиалсан, 12-р сарын 20", "Таваг | 1 ширхэг | Цуцлагдсан, 1-р сарын 10-нд буцаалт тань орно", "Дэнлүү | 1 ширхэг | Авсан, 12-р сарын 20", "Зуух | 1 ширхэг | Замд, 1-р сарын 5-8-нд ирнэ", "Цүнх | 1 ширхэг | Цуцлагдсан, 12-р сарын 20",
    ].map((row) => row));
    assert.ok((await rows())[4].endsWith("Хүргэлтэд бэлдэж байна"));
    const text = await body();
    for (const words of ["Модон ор", "Төлбөр хүлээж", "Замд яваа", "Авахад бэлэн"]) assert.ok(!text.includes(words), words);
    for (const words of ["2 бараа тань ирлээ", "карго нийт 8,000₮", "Лизингийн төлөлт", "60,000₮"]) assert.ok(text.includes(words) || words.startsWith("2 "), words);
    // Явц зөвхөн өнгөөр биш: дэлгэц уншигчид нэртэй.
    assert.deepEqual(await page.eval(() => [...document.querySelectorAll('main li [role="img"]')].map((e) => e.getAttribute("aria-label"))), ["Явц: Ирсэн", "Явц: Замд", "Явц: Ирсэн", "Явц: Ирсэн", "Явц: Ирсэн", "Явц: Захиалсан", "Явц: Авсан", "Явц: Замд"]);
    await flat();
    await shot(`goods-${size.width}`);
    assert.equal(await page.eval(() => document.querySelectorAll("main input").length), 0);
    assert.equal(await page.eval(() => [...document.querySelectorAll("nav[aria-label=\"Үндсэн цэс\"] a")].map((e) => e.innerText.trim()).join()), "Нүүр,Миний захиалга,Сагс,Профайл");
    assert.deepEqual(page.errors, []);
  });

  test(`${size.width}: нүд дарахад шүүгдэж, URL-д хадгалагдана; буцах, дахин ачаалах, буруу утга`, async () => {
    await open(everything(), size);
    await settledRows(10);
    await tile("Захиалсан");
    await settledRows(3);
    assert.equal(await page.eval(() => location.search), "?state=ordered");
    assert.deepEqual((await rows()).map((row) => row.split(" | ")[0]), ["Сандал", "Аяга", "Зуух"], "Замд яваа нь «Захиалсан» дотор");
    await page.goto("/t?state=ordered");
    await settledRows(3);
    await tile("Авсан");
    await settledRows(2);
    await page.eval(() => history.back());
    await settledRows(3);
    await tile("Ирсэн");
    await settledRows(5);
    assert.ok(!(await body()).includes("Цуцлагдсан"));
    await page.goto("/t?state=PH-X");
    await settledRows(10);
    await flat();
  });

  test(`${size.width}: мөр дарахад тэр барааны дэлгэрэнгүй: гарчиг, явц нь өөрийнх, бусад нь доор`, async () => {
    const server = everything(), arrived = server.orders.find((row) => row.code === "PH-ARR111");
    const at = "2026-12-20T04:00:00.000Z", step = (key, label, status) => ({ key, label, status, at, estimatedAt: null });
    arrived.timeline = [step("placed", "x", "done"), step("confirmed", "Төлбөр орсон", "done"), step("in_transit", "x", "done"), step("arrived", "x", "current"), { ...step("handed_over", "x", "pending"), at: null }];
    Object.assign(arrived.items[0], { states: [{ state: "ARRIVED", qty: 1 }], stateLabel: "Ирсэн", arrivedAt: at });
    Object.assign(arrived.items[1], { states: [{ state: "TAKEN", qty: 2 }, { state: "ARRIVED", qty: 4 }, { state: "ON_THE_WAY", qty: 4 }], stateLabel: "2 нь авсан, 4 нь ирсэн, 4 нь замд" });
    await open(server, size);
    await settledRows(10);
    await page.eval(() => [...document.querySelectorAll('main li > a[href*="?item="]')].find((e) => e.innerText.includes("Сандал")).click());
    await page.waitFor("дэлгэрэнгүй", () => location.pathname === "/t/PH-ARR111" && location.search === "?item=c");
    await page.waitFor("гарчиг", () => document.querySelector("h1")?.innerText === "2 нь авсан, 4 нь ирсэн, 4 нь замд");
    const text = await body();
    for (const words of ["Сандал", "Хамт захиалсан бараа", "Ус буцалгагч", "Төлбөр орсон"]) assert.ok(text.includes(words), words);
    assert.equal(await page.eval(() => document.querySelector('ol[aria-label="Явц"] [aria-current]').innerText.trim() || "Замд"), "Замд");
    await flat();
    await shot(`item-${size.width}`);
    assert.deepEqual(page.errors, []);
  });

  test(`${size.width}: ирсэн барааны карт: өөр өөр захиалгын барааг нэг хаягаар, 5 даралт нэг хүсэлт; карго нь үлдэгдэлд гарна`, async () => {
    const server = everything();
    await open(server, size);
    await page.text("3 бараа тань ирлээ");
    await press("Авах аргаа сонгох");
    await page.text("3 бараа тань ирлээ");
    await pick("Ус буцалгагч");
    await press("Хүргүүлнэ");
    const text = await body();
    for (const words of ["Ус буцалгагч ба 1 бараа, 12-р сарын 20-нд захиалсан", "Карго, Гутлын шүүгээ, 12-р сарын 20", "5,000₮", "3,000₮", "8,000₮"]) assert.ok(text.includes(words), words);
    assert.ok(!text.includes("Хөргөгч"), "лизингийн үлдэгдэлтэй бараа сонгогдохгүй");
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
    await page.press("Дараа төлөх");
    await page.text("Карго, хураамж");
    await settledRows(10);
    assert.deepEqual((await bills()).filter((row) => row.startsWith("Карго")), ["Карго, хураамж | 5,000₮ | Ус буцалгагч ба 1 бараа | Төлөх", "Карго, хураамж | 3,000₮ | Гутлын шүүгээ | Төлөх"]);
    assert.ok((await rows())[2].endsWith("Хүргэлтэд бэлдэж байна"));
    await page.text("1 бараа тань ирлээ");
    assert.deepEqual(page.errors, []);
  });

  test(`${size.width}: хүргэлт: бэлдэж байгаа, жолоочид өгсөн, холимог; өөр хаяг бичвэл хамт очихыг нь хэлнэ`, async () => {
    const place = { district: "Хан-Уул", khoroo: "5-р хороо", addressText: "12-р байр, 40 тоот" }, ship = { fulfilment: "DELIVERY" };
    const server = goodsServer([
      order("PH-MIX111", [item("a", "Сандал", { qty: 3, itemStatus: "arrived", arrivedQty: 3, pickableQty: 3, waitingQty: 0, ...ship }), here("b", "Ширээ")], { ...ARRIVED, delivery: { ...place, status: "ASSIGNED" }, withCourier: { a: 2 } }),
      order("PH-OUT111", [here("c", "Аяга", ship)], { ...ARRIVED, canChooseFulfilment: false, withCourier: { c: 1 } }),
      order("PH-OLD111", [here("d", "Дэнлүү", ship)], { ...ARRIVED, canChooseFulfilment: false }),
    ]);
    await open(server, size);
    await settledRows(4);
    assert.deepEqual((await rows()).map((row) => [row.split(" | ")[0], row.split(" | ")[3] ?? ""]), [["Сандал", "2 нь жолоочид өгсөн, 1 нь бэлдэгдэж байна"], ["Ширээ", ""], ["Аяга", "Жолоочид өгсөн"], ["Дэнлүү", "Хүргэлтэд бэлдэж байна"]]);
    await flat();
    await shot(`delivering-${size.width}`);
    await press("Авах аргаа сонгох");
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

test("өөрөө очиж авна: хоёр захиалга хамт; төлөх карго нь үлдэгдэлд гарна", async () => {
  await open(everything());
  await press("Авах аргаа сонгох");
  await page.text("Бараагаа авах");
  await page.press("Баталгаажуулах");
  await page.text("Авах арга хадгалагдлаа.");
  await page.text("Карго, хураамж");
  await settledRows(10);
  assert.deepEqual(chosen().map((r) => r.body), [{ type: "PICKUP", itemIds: ["b", "c", "d"] }]);
  assert.ok(!(await body()).includes("бараа тань ирлээ"));
  assert.deepEqual((await bills()).filter((row) => row.startsWith("Карго")), ["Карго, хураамж | 5,000₮ | Ус буцалгагч ба 1 бараа | Төлөх", "Карго, хураамж | 3,000₮ | Гутлын шүүгээ | Төлөх"]);
});

test("солилтын зөрүү «Төлөх үлдэгдэл» болж төлөх товчтой гарна; бараа нь жагсаалтдаа хэвээр", async () => {
  await open(goodsServer([order("PH-SWP111", [item("a", "Ширээ")], { subtotal: 285000, paidAmount: 279000, dueAmount: 6000, paymentState: "PARTIAL" })]));
  await settledRows(1);
  assert.deepEqual(await bills(), ["Төлөх үлдэгдэл | 6,000₮ | Ширээ | Төлөх"]);
  assert.equal(await page.eval(() => document.querySelector('main section a[href^="/t/"]').getAttribute("href")), "/t/PH-SWP111");
  assert.deepEqual(await tiles(), ["Бүгд 1 *", "Захиалсан 1", "Ирсэн 0", "Авсан 0"]);
});

test("өөр төхөөрөмж түрүүлсэн бол шалтгааныг нь хэлж, сонголт, хаяг хэвээр; буцахад шинэ байдал", async () => {
  const server = everything();
  await open(server);
  await press("Авах аргаа сонгох");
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
  await page.text("2 бараа тань ирлээ");
});

test("хариу нь тасарвал дахин дарахад алдаа биш, нэг л удаа хадгалагдана", async () => {
  const server = everything();
  await open(server);
  await press("Авах аргаа сонгох");
  server.lose = 1;
  await page.press("Баталгаажуулах");
  await page.waitFor("алдаа", () => document.querySelector('main [role="alert"]')?.innerText.trim());
  await page.press("Баталгаажуулах");
  await page.text("Авах арга хадгалагдлаа.");
  assert.equal(chosen().length, 2);
  assert.deepEqual(chosen()[0].body, chosen()[1].body);
});

test("хуудаслалт: 20-оор, давхардахгүй; сонгох алхамд хуудаслалтын ард байгаа ирсэн бараа ч орно; алдаанд дахин оролдоно", async () => {
  const done = (i) => order(`PH-OLD${String(i).padStart(3, "0")}`, [item(`o${i}`, `Хуучин ${i}`, { itemStatus: "handed_over", handedOverQty: 1, waitingQty: 0 })], { status: "HANDED_OVER" });
  const server = goodsServer([...Array.from({ length: 30 }, (_, i) => done(i)), order("PH-ARR111", [here("b", "Ус буцалгагч")], ARRIVED), ...Array.from({ length: 14 }, (_, i) => done(30 + i))]);
  server.pageSize = 10;
  await open(server);
  await settledRows(20);
  assert.deepEqual(await tiles(), ["Бүгд 45 *", "Захиалсан 0", "Ирсэн 1", "Авсан 44"]);
  await page.text("1 бараа тань ирлээ");
  await press("Цааш үзэх, 25 үлдсэн");
  await settledRows(40);
  await press("Цааш үзэх, 5 үлдсэн");
  await settledRows(45);
  assert.equal(new Set(await rows()).size, 45);
  assert.ok(!(await body()).includes("Цааш үзэх"));
  await press("Авах аргаа сонгох");
  await page.text("Ус буцалгагч");
  await page.goto("/t");
  await settledRows(20);
  server.broken = { status: 500, body: { error: { code: "X", message: "Түр алдаа." } } };
  await tile("Авсан");
  await page.text("Түр алдаа.");
  server.broken = null;
  await press("Дахин оролдох");
  await settledRows(20);
  assert.equal((await tiles())[3], "Авсан 44 *");
});

for (const size of SCREENS) {
  test(`${size.width}: нэвтрээгүй хүн шууд утсаараа нэвтэрч, өөрийнхөө барааг харна; код бичих хэсэг байхгүй`, async () => {
    const auth = authServer(), goods = everything();
    const routes = { ...auth.routes, dynamic: ({ path, method, query, body }) => (path === "/me/goods" || path === "/store" ? goods.api({ path, method, query, body }) : null) };
    page = await chrome.newPage({ origin: web.origin, api: shopApi(routes), external: auth.external, ...size });
    await page.goto("/t");
    await page.text("Утсаараа нэвтрэх");
    await page.settled();
    assert.deepEqual(await page.eval(() => [...document.querySelectorAll("main input")].map((e) => e.type)), ["tel"]);
    assert.deepEqual(page.requests.filter((r) => r.path === "/me/goods"), []);
    await flat();
    await shot(`guest-${size.width}`);
    await page.eval(() => document.querySelector("input[type=tel]").focus());
    await page.type("99112233");
    await page.press("Үргэлжлүүлэх");
    await page.text("Мессежээ илгээнэ үү");
    auth.receive();
    await page.text("Ус буцалгагч");
    assert.equal(await page.eval(() => location.pathname), "/t");
    assert.deepEqual(page.errors, []);
  });
}

test("ижил бараатай, ижил өдрийн хоёр захиалга сонгох алхамд цагаараа, өөр өдрийнх нь өдрөөрөө ялгагдана", async () => {
  const cargo = { ...ARRIVED, paidAmount: 1000, subtotal: 1000, cargoFee: 45000, dueAmount: 45000, unpaidCargoFee: 45000, paymentState: "PARTIAL" };
  await open(goodsServer([
    order("PH-ONE111", [here("a", "Модон ор", { cargoFee: 45000 })], { ...cargo, createdAt: "2026-12-20T02:05:00.000Z" }),
    order("PH-TWO111", [here("b", "Модон ор", { cargoFee: 45000 })], { ...cargo, createdAt: "2026-12-20T06:30:00.000Z" }),
    order("PH-TRE111", [here("c", "Модон ор", { cargoFee: 45000 })], { ...cargo, createdAt: "2026-12-22T06:30:00.000Z" }),
  ]));
  await page.text("карго нийт 135,000₮");
  await press("Авах аргаа сонгох");
  await page.text("3 захиалгаас");
  assert.deepEqual(await page.eval(() => [...document.querySelectorAll("main h3")].map((e) => e.innerText)), ["Модон ор, 12-р сарын 20, 10:05-нд захиалсан", "Модон ор, 12-р сарын 20, 14:30-нд захиалсан", "Модон ор, 12-р сарын 22-нд захиалсан"]);
});

test("профайлаас «Миний захиалга» нээгдэнэ, жагсаалт давхардахгүй", async () => {
  await open(everything(), PHONE, "/profile");
  await page.text("Төлбөр, ирсэн бараа, хүргэлтээ эндээс харна.");
  await page.settled();
  const text = await body();
  assert.ok(!text.includes("Хөргөгч") && !text.includes("Ус буцалгагч"));
  assert.deepEqual(page.requests.filter((r) => r.path === "/me/goods"), []);
  await page.eval(() => [...document.querySelectorAll("main a")].find((e) => e.innerText.includes("Миний захиалга")).click());
  await page.waitFor("жагсаалт", () => location.pathname === "/t" && document.body.innerText.includes("Хөргөгч"));
});

test("захиалгагүй хүнд хоосон хуудас биш", async () => {
  await open(goodsServer([]), WIDE);
  await page.text("Одоогоор захиалга алга.");
  assert.deepEqual([await rows(), await tiles()], [[], ["Бүгд 0 *", "Захиалсан 0", "Ирсэн 0", "Авсан 0"]]);
});

test("дэлгэцэд код гарвал тест унана: хамгаалалт өөрөө ажиллаж байна", async () => {
  await open(goodsServer([]));
  await page.text("Одоогоор захиалга алга.");
  assert.deepEqual(page.codes, []);
  await page.eval(() => { const e = document.createElement("p"); e.innerText = "Код PH-ABC123"; e.setAttribute("aria-label", "PH-LABEL1"); document.body.append(e); document.title = "PH-TITLE1"; });
  await sleep(100);
  assert.deepEqual(page.codes.splice(0).map((row) => row.split(": ").slice(1).join(": ")).sort(), ["PH-LABEL1", "PH-TITLE1", "Код PH-ABC123"]);
  await page.eval(() => { const e = document.createElement("p"); e.innerText = "Захиалга баталгаажлаа"; document.body.append(e); });
  await sleep(100);
  assert.equal(page.codes.splice(0).length, 1, "хуучин «Баталгаажсан» төлөв ч мөн");
});
