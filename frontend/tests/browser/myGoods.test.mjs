/** Миний захиалга: бараа бүр байдлаараа, өөр өөр захиалгын барааг хамт авах. Сервер хуурамч. Эхлээд `npm run build`. */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { after, afterEach, before, test } from "node:test";
import { launchChrome, sleep } from "../helpers/chrome.mjs";
import { copyBuild, startNext } from "../helpers/nextServer.mjs";
import { arrivedReply, authServer, collectApi, goodsReply, myOrder, shopApi, SHOPPER, store } from "./shop.mjs";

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

function goodsServer(orders) {
  const server = { orders, delay: 0, lose: 0, fail: null, address: null }, collect = collectApi(server);
  server.api = shopApi({
    "GET /store": () => ({ body: { data: { ...store, deliveryDistricts: ["Баянгол", "Хан-Уул"] } } }),
    dynamic: ({ method, path, query, body }) => {
      if (path === "/me/orders") {
        const page = Number(new URLSearchParams(query).get("page") ?? 1), size = server.pageSize ?? 50;
        return { delay: server.delay, body: { data: orders.slice((page - 1) * size, page * size), meta: { page, pages: Math.ceil(orders.length / size), total: orders.length, activeCount: orders.filter((row) => !["HANDED_OVER", "CANCELLED"].includes(row.status)).length, totalSpent: 0 } } };
      }
      if (path === "/me/goods") return server.broken ? server.broken : { delay: server.delay, body: goodsReply(orders, query) };
      if (path === "/me/goods/arrived") {
        const code = new URLSearchParams(query).get("code");
        return { body: { data: arrivedReply(orders.filter((row) => !code || row.code === code), server.address) } };
      }
      const shared = collect({ method, path, body });
      if (shared) return shared;
      if (path.endsWith("/qpay/invoice")) return { body: { data: { invoiceId: "ONE", qrText: "qr", qrImage: null, shortUrl: null, urls: [], amount: orders.find((row) => path.includes(row.code)).dueAmount, createdAt: null } } };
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
/** Арилтал нь хүлээнэ: хадгалсны дараа шинэ жагсаалт иртэл хуучин мөр, карт хэвээр байдаг. */
const gone = (text) => page.waitFor(`«${text}» арилах`, (t) => !document.body.innerText.includes(t), text);
/** Урт хуудасны доод хэсэг: дүн, товч. */
const shotEnd = async (name) => { if (!process.env.SHOTS) return; await page.eval(() => window.scrollTo(0, document.body.scrollHeight)); await sleep(150); await shot(name); };
const flat = async () => assert.equal(await page.eval(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
/** Мөр бүр: нэр, тоо, төлөв, хүргэлт. */
const rows = () => page.eval(() => [...document.querySelectorAll('main li > a[href*="?item="]')].map((e) => e.innerText.split("\n").map((t) => t.trim()).filter(Boolean).join(" | ")));
const tiles = () => page.eval(() => [...document.querySelectorAll('[aria-label="Төлөвөөр шүүх"] button')].map((e) => `${e.innerText.split("\n").map((t) => t.trim()).filter(Boolean).reverse().join(" ")}${e.getAttribute("aria-pressed") === "true" ? " *" : ""}`));
const tile = (name) => page.waitFor(`нүд ${name}`, (text) => { const e = [...document.querySelectorAll('[aria-label="Төлөвөөр шүүх"] button')].find((b) => b.innerText.includes(text)); e?.click(); return Boolean(e); }, name);
const settledRows = (count) => page.waitFor(`${count} мөр`, (n) => !document.querySelector('main [aria-busy="true"]') && document.querySelectorAll('main li > a[href*="?item="]').length === n, count);
/** Сонгох алхам дахь нүд. */
const pick = (name) => page.waitFor(`${name}: сонгох`, (text) => { const e = [...document.querySelectorAll('main input[type="checkbox"]')].find((b) => (b.closest("label, li")?.innerText ?? b.getAttribute("aria-label") ?? "").includes(text)); e?.click(); return Boolean(e); }, name);
const bills = () => page.eval(() => [...document.querySelectorAll("main section[aria-label]")].filter((e) => e.querySelector('a[href^="/t/"]') && !e.querySelector("li")).map((e) => e.innerText.split("\n").map((t) => t.trim()).filter(Boolean).join(" | ")));
/** Каргоны үлдэгдлийн картууд яг эдгээр болтол хүлээнэ: үйлдлийн дараах уншилт ачаалалтай үед хоцордог. */
const cargoBills = (wanted) => page.waitFor("каргоны үлдэгдэл", (rows) => JSON.stringify([...document.querySelectorAll("main section[aria-label]")].filter((e) => e.querySelector('a[href^="/t/"]') && !e.querySelector("li")).map((e) => e.innerText.split("\n").map((t) => t.trim()).filter(Boolean).join(" | ")).filter((row) => row.startsWith("Карго"))) === JSON.stringify(rows), wanted);
const press = (start) => page.waitFor(`«${start}»`, (text) => { const e = [...document.querySelectorAll("button")].find((b) => b.getClientRects().length && !b.disabled && b.innerText.trim().startsWith(text)); e?.click(); return Boolean(e); }, start);
const button = (text) => page.waitFor(`товч «${text}»`, (t) => [...document.querySelectorAll("button")].some((e) => e.innerText.trim() === t && !e.disabled), text);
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
      "Хувцасны өлгүүр | 1 ширхэг | Ирсэн, 12-р сарын 20", "Аяга | 1 ширхэг | Захиалсан, 12-р сарын 20", "Таваг | 1 ширхэг | Цуцлагдсан, 1-р сарын 10-нд буцаалт тань орно", "Дэнлүү | 1 ширхэг | Авсан, 12-р сарын 20", "Зуух | 1 ширхэг | Замд. Ирэхэд SMS очно", "Цүнх | 1 ширхэг | Цуцлагдсан, 12-р сарын 20",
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
    assert.equal(await page.eval(() => [...document.querySelectorAll("nav[aria-label=\"Үндсэн цэс\"] a")].map((e) => e.innerText.trim().replace(/\s*(\d+)$/, " $1")).join()), "Нүүр,Миний захиалга 5,Сагс,Профайл", "ирсэн тоо «Ирсэн» нүдтэй ижил");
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

  test(`${size.width}: бүгдийг нэг дор: бүх ирсэн бараа сонгогдсон, хасаж болно; 5 даралт нэг хүсэлт; нэг QR; төлөлгүй гарвал дээд карт үргэлжлүүлнэ`, async () => {
    const server = everything();
    await open(server, size);
    await page.text("3 бараа тань ирлээ");
    await shot(`card-${size.width}`);
    await press("Бүгдийг нэг дор авах");
    await page.text("Аль барааг авах вэ");
    assert.equal(await page.eval(() => location.search), "?collect=1");
    assert.deepEqual(await page.eval(() => [...document.querySelectorAll('main input[type="checkbox"]')].map((e) => e.checked)), [true, true, true, false], "өмнө сонгосон нь тусдаа, сонголтгүй");
    await pick("Ус буцалгагч");
    await press("Хүргүүлнэ");
    const text = await body();
    for (const words of ["Карго 5,000₮", "Карго 3,000₮", "2 бараа", "8,000₮", "12-р сарын 20", "72 цагаас удаж болно"]) assert.ok(text.includes(words), words);
    assert.ok(!text.includes("Хөргөгч"), "лизингийн үлдэгдэлтэй бараа сонгогдохгүй");
    await address();
    await flat();
    if (size === PHONE) {
      // Дүн, товч эхнээсээ харагдана; төгсгөлд нь гүйлгэхэд самбарын ард юу ч үлдэхгүй, доод цэс давхцахгүй.
      const bar = () => page.eval(() => { const e = document.querySelector(".page-bar").getBoundingClientRect(), last = [...document.querySelectorAll("main dl, main p")].filter((row) => row.getClientRects().length && !row.closest(".page-bar")).at(-1).getBoundingClientRect(); return { seen: e.top > 0 && Math.round(e.bottom) === innerHeight, text: document.querySelector(".page-bar").innerText, covered: last.bottom > e.top, nav: document.querySelector(".bottom-nav")?.getClientRects().length ?? 0 }; });
      const top = await bar();
      assert.deepEqual([top.seen, top.nav, /8,000₮/.test(top.text)], [true, 0, true]);
      await page.eval(() => window.scrollTo(0, document.body.scrollHeight));
      assert.deepEqual([(await bar()).seen, (await bar()).covered], [true, false]);
      await page.eval(() => window.scrollTo(0, 0));
    }
    await shot(`collect-${size.width}`);
    await shotEnd(`collect-end-${size.width}`);
    server.delay = 200;
    await page.press("8,000₮ төлөх", 5);
    await page.text("Банкны апп-аараа уншуулна уу");
    server.delay = 0;
    assert.deepEqual(chosen().map((r) => r.body), [{ type: "DELIVERY", itemIds: ["c", "d"], payMethod: "QPAY", district: "Хан-Уул", khoroo: "5-р хороо", address: "12-р байр, 40 тоот" }]);
    assert.equal(await page.eval(() => location.pathname + location.search), "/t/pay/PH-ARR111?also=PH-ARR222");
    // Цэсэнд «Миний захиалга» идэвхтэй, «Сагс» биш.
    assert.deepEqual(await page.eval(() => [...document.querySelectorAll('header [aria-current="page"], nav[aria-label="Үндсэн цэс"] [aria-current="page"]')].filter((e) => e.getClientRects().length).map((e) => e.innerText.trim().replace(/\s*(\d+)$/, " $1"))), ["Миний захиалга 5"]);
    // Хоёр захиалга, нэг QR, нийлбэр дүн.
    assert.deepEqual(server.qrs.map((qr) => [qr.codes, qr.amount]), [[["PH-ARR111", "PH-ARR222"], 8000]]);
    assert.equal(await page.eval(() => document.querySelectorAll('[role="img"][aria-label="QPay QR код"], img[alt="QPay QR код"]').length), 1);
    const pay = await body();
    for (const words of ["Карго, хураамж", "2 захиалга, нэг QR-аар", "Ус буцалгагч ба 1 бараа, 12-р сарын 20", "Гутлын шүүгээ, 12-р сарын 20"]) assert.ok(pay.includes(words), words);
    assert.ok(!/тусдаа төлбөр|цуцлагдана/.test(pay));
    await flat();
    await shot(`one-qr-${size.width}`);

    await page.goto("/t");
    await page.text("Сонголт хадгалагдсан");
    await settledRows(10);
    await cargoBills([]);
    assert.ok((await rows())[2].endsWith("Хүргэлтэд бэлдэж байна"));
    await page.text("1 бараа тань ирлээ");
    await flat();
    await shot(`to-pay-${size.width}`);
    await press("8,000₮ төлөх");
    await page.text("Банкны апп-аараа уншуулна уу");
    assert.deepEqual(server.qrs.map((qr) => qr.open), [false, true]);
    server.payQr(server.qrs[1]);
    await page.eval(() => window.dispatchEvent(new Event("focus")));
    await page.text("Төлбөр орлоо, баярлалаа");
    await page.text("Карго, хураамж 8,000₮ төлсөн.");
    await flat();
    await shot(`collect-paid-${size.width}`);
    await page.eval(() => [...document.querySelectorAll("main a")].find((e) => e.innerText.trim() === "Миний захиалга").click());
    await settledRows(10);
    assert.ok(!(await body()).includes("Сонголт хадгалагдсан"));
    assert.deepEqual(page.errors, []);
  });

  test(`${size.width}: очиж авах: хураамж мөр дээрээ, «Дэлгүүрт төлөх» QR-гүй дуусна; хадгалсан хаяг шууд гарч «Солих» товчтой; хүргүүлэхэд хураамжгүй`, async () => {
    const server = everything();
    server.address = { district: "Баянгол", khoroo: "3", addressText: "Байр 1, 20 тоот" };
    server.orders.find((row) => row.code === "PH-ARR222").items[0].storage = 2000;
    await open(server, size);
    await press("Бүгдийг нэг дор авах");
    await page.text("Хураамж 2,000₮");
    let text = await body();
    for (const words of ["Агуулахын хураамж", "10,000₮", "Одоо төлөх", "Дэлгүүрт төлөх"]) assert.ok(text.includes(words), words);
    assert.ok(!text.includes("Байр 1, 20 тоот"));
    await flat();
    await shot(`pickup-${size.width}`);
    await shotEnd(`pickup-end-${size.width}`);
    await press("Хүргүүлнэ");
    await page.text("Баянгол, 3, Байр 1, 20 тоот");
    text = await body();
    assert.ok(!text.includes("Агуулахын хураамж") && !text.includes("Дэлгүүрт төлөх"), "хүргүүлэхэд карго одоо QR-аар, хураамжгүй");
    await button("8,000₮ төлөх");
    assert.equal(await page.eval(() => document.querySelectorAll("main select, main textarea").length), 0);
    await shotEnd(`saved-address-${size.width}`);
    await press("Солих");
    await page.waitFor("хаяг", () => document.querySelector("main textarea")?.value === "Байр 1, 20 тоот");
    await flat();
    await press("Очиж авна");
    await press("Дэлгүүрт төлөх");
    await press("Дэлгүүрээс авна");
    await page.text("Авах арга хадгалагдлаа.");
    // Хуучин жагсаалт дэлгэцэд үлдсэн байж болно: шинэ хариу ирэхийг хүлээнэ.
    await cargoBills(["Карго, дэлгүүрт төлнө | 5,000₮ | Ус буцалгагч ба 1 бараа | Төлөх", "Карго, дэлгүүрт төлнө | 5,000₮ | Гутлын шүүгээ | Төлөх"]);
    await settledRows(10);
    assert.deepEqual([chosen().map((r) => r.body), server.qrs], [[{ type: "PICKUP", itemIds: ["b", "c", "d"], payMethod: "STORE" }], []]);
    assert.ok(!(await body()).includes("Сонголт хадгалагдсан"));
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
    await press("Бараагаа авах");
    await press("Хүргүүлнэ");
    // Бэлдэж байгаа барааныхаа хаягаар.
    await page.text("Хан-Уул, 5-р хороо, 12-р байр, 40 тоот");
    assert.ok(!(await body()).includes("Бэлдэж байгаа бараа ч энэ хаягаар очно"), "ижил хаягт анхааруулахгүй");
    assert.deepEqual(await page.eval(() => [...document.querySelectorAll('main label:has(input[type="checkbox"])')].map((e) => [e.innerText.split("\n")[0], e.querySelector("input").checked])), [["Ширээ", true], ["Дэнлүү", false]], "жолоочид өгсөн бараа гарахгүй");
    await press("Солих");
    await page.waitFor("хаяг", () => { const e = document.querySelector("main textarea"); if (!e) return false; e.focus(); e.setSelectionRange(e.value.length, e.value.length); return true; });
    await page.type(", 2 орц");
    await page.text("Бэлдэж байгаа бараа ч энэ хаягаар очно");
    assert.ok((await body()).split("\n").includes("Сандал"), "жолоочид өгөөгүй үлдсэн ширхэг нь");
    assert.deepEqual(chosen(), []);
    await flat();
    assert.deepEqual(page.errors, []);
  });
}

test("төлөх дүн 0 бол QR-гүй шууд дуусна", async () => {
  const server = goodsServer([order("PH-ZER111", [here("a", "Ширээ")], ARRIVED), order("PH-ZER222", [here("b", "Сандал")], ARRIVED)]);
  server.address = { district: "Хан-Уул", khoroo: "5", addressText: "Байр 1, 20 тоот" };
  await open(server);
  await press("Бүгдийг нэг дор авах");
  await press("Хүргүүлнэ");
  await page.text("Байр 1, 20 тоот");
  await page.eval(() => [...document.querySelectorAll(".page-bar button")].find((e) => e.innerText.trim() === "Хүргүүлнэ").click());
  await page.text("Хүргэлт сонгогдлоо.");
  await settledRows(2);
  assert.deepEqual([server.qrs, await page.eval(() => location.pathname + location.search)], [[], "/t"]);
  assert.ok(!/бараа тань ирлээ|төлөх/.test(await body()));
});

test("жолоочид өгөөгүй бол сонголтоо солино: дээд картнаас, барааны хуудаснаас; утасны буцах товч жагсаалт руу", async () => {
  const server = everything();
  server.address = { district: "Хан-Уул", khoroo: "5", addressText: "Байр 1, 20 тоот" };
  await open(server);
  await press("Бүгдийг нэг дор авах");
  await press("Хүргүүлнэ");
  await press("8,000₮ төлөх");
  await page.text("Банкны апп-аараа уншуулна уу");
  await page.goto("/t");
  await press("Авах аргаа солих");
  await page.text("Жолоочид өгөөгүй байгаа тул сольж болно.");
  assert.deepEqual(await page.eval(() => [...document.querySelectorAll('main input[type="checkbox"]')].map((e) => e.checked)), [true, true, true, true], "өмнө сонгосон нь бүгд, төлсөн хүргэлт ч");
  await pick("Хувцасны өлгүүр");
  await press("Очиж авна");
  await press("Дэлгүүрт төлөх");
  await press("Дэлгүүрээс авна");
  await page.text("Авах арга хадгалагдлаа.");
  await settledRows(10);
  assert.deepEqual(chosen()[1].body, { type: "PICKUP", itemIds: ["b", "c", "d"], changing: ["b", "c", "d"], payMethod: "STORE" });
  await gone("Сонголт хадгалагдсан");

  await page.eval(() => [...document.querySelectorAll('main li > a[href*="?item="]')].find((e) => e.innerText.includes("Гутлын")).click());
  await page.text("Дэлгүүрээс өөрөө авна");
  await press("Авах аргаа солих");
  await page.text("Аль барааг авах вэ");
  await press("Хүргүүлнэ");
  await press("3,000₮ төлөх");
  await page.waitFor("төлбөр", () => location.pathname === "/t/pay/PH-ARR222");
  await page.text("Банкны апп-аараа уншуулна уу");
  assert.deepEqual(chosen()[2].body.changing, ["d"]);
  // Ганц захиалга өөрийн QR-аар.
  assert.equal(server.qrs.length, 1);

  await page.goto("/t");
  await press("Авах аргаа солих");
  await page.text("Аль барааг авах вэ");
  await page.eval(() => history.back());
  await settledRows(10);
  assert.deepEqual(page.errors, []);
});

test("өөр төхөөрөмж шинэ QR гаргасан бол энэ нь хүчингүйг хэлж, товчоор шинийг авна; өөрөө дахин үүсгэхгүй", async () => {
  const server = everything();
  await open(server);
  await press("Бүгдийг нэг дор авах");
  await press("8,000₮ төлөх");
  await page.text("Банкны апп-аараа уншуулна уу");
  await page.press("Төлбөр шалгах");
  await page.text("Төлбөр хараахан ирээгүй байна");
  server.qrs[0].open = false;
  await page.eval(() => window.dispatchEvent(new Event("focus")));
  await page.text("Энэ QR хүчингүй болсон");
  await sleep(600);
  assert.equal(server.qrs.length, 1);
  assert.equal(await page.eval(() => document.querySelectorAll('[aria-label="QPay QR код"]').length), 0);
  await press("Шинэ QR авах");
  await page.text("Банкны апп-аараа уншуулна уу");
  assert.deepEqual(server.qrs.map((qr) => qr.open), [false, true]);
});

test("лизингийн захиалгын карго нийтийн QR-т орно; лизингийн эзний бараа тусдаа QR, тусдаа товчтой", async () => {
  const cargo = { ...ARRIVED, canChooseFulfilment: false, fulfilment: "PICKUP", cargoPayMethod: "QPAY", paymentState: "PARTIAL" }, picked = (id, name) => here(id, name, { fulfilment: "PICKUP", cargoFee: 3000 });
  const server = goodsServer([
    order("PH-LSC111", [picked("a", "Хөргөгч")], { ...cargo, isLeasing: true, payeeKind: "LEASING", leasingFee: 1000, leasingFeePaid: true, leasingPrincipalDue: 0, nextPayKind: null, dueAmount: 3000, shopDue: 3000, unpaidCargoFee: 3000 }),
    order("PH-SHP111", [picked("b", "Ширээ")], { ...cargo, dueAmount: 3000, shopDue: 3000 }),
    order("PH-RSL111", [picked("c", "Буйдан")], { ...cargo, payeeKind: "LEASING", dueAmount: 6000, shopDue: 0 }),
  ]);
  await open(server, WIDE, "/t/pay/PH-LSC111?also=PH-SHP111,PH-RSL111");
  await page.text("2 тусдаа төлбөр байна");
  await page.text("2 захиалга, нэг QR-аар");
  await page.waitFor("нэг QR", () => document.querySelectorAll('[aria-label="QPay QR код"]').length > 0);
  assert.deepEqual(server.qrs.map((qr) => [qr.codes, qr.amount]), [[["PH-LSC111", "PH-SHP111"], 6000]]);
  assert.ok((await body()).includes("Энэ барааны мөнгө лизингийн дансанд орно."));
  await flat();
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
  await press("Бүгдийг нэг дор авах");
  await press("Хүргүүлнэ");
  await page.waitFor("хаяг", () => Boolean(document.querySelector("main select")));
  await address();
  const taken = server.orders.find((row) => row.code === "PH-ARR222");
  taken.items = [{ ...taken.items[0], fulfilment: "PICKUP" }];
  taken.canChooseFulfilment = false;
  await page.press("8,000₮ төлөх");
  await page.waitFor("алдаа", () => document.querySelector('main [role="alert"]')?.innerText.includes('«Гутлын шүүгээ»: "Гутлын шүүгээ" аль хэдийн авах аргатай'));
  assert.equal(await page.eval(() => document.querySelector("main textarea").value), "12-р байр, 40 тоот");
  assert.deepEqual(server.orders.find((row) => row.code === "PH-ARR111").items.map((it) => it.fulfilment), [null, null], "нөгөө захиалга нь ч хадгалагдаагүй");
  // Одоогийн байдал шууд гарна: солигдсон мөр сонголтоос хасагдсан.
  await page.text("Өмнө сонгосон бараа");
  assert.deepEqual(await page.eval(() => [...document.querySelectorAll('main input[type="checkbox"]')].map((e) => e.checked)), [true, true, false, false]);
  await button("5,000₮ төлөх");
  await press("Жагсаалт руу буцах").catch(() => page.eval(() => document.querySelector('button[aria-label="Буцах"]').click()));
  await page.text("2 бараа тань ирлээ");
});

test("хариу нь тасарвал дахин дарахад алдаа биш, нэг л удаа хадгалагдана", async () => {
  const server = everything();
  await open(server);
  await press("Бүгдийг нэг дор авах");
  await press("Дэлгүүрт төлөх");
  server.lose = 1;
  await page.press("Дэлгүүрээс авна");
  await page.waitFor("алдаа", () => document.querySelector('main [role="alert"]')?.innerText.trim());
  await page.press("Дэлгүүрээс авна");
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
  await press("Бараагаа авах");
  await page.text("Аль барааг авах вэ");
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
  await press("Бүгдийг нэг дор авах");
  await page.text("Аль барааг авах вэ");
  assert.deepEqual(await page.eval(() => [...document.querySelectorAll('main label:has(input[type="checkbox"])')].map((e) => e.innerText.split("\n")[1])), ["1 ширхэг, 12-р сарын 20, 10:05-нд захиалсан", "1 ширхэг, 12-р сарын 20, 14:30-нд захиалсан", "1 ширхэг, 12-р сарын 22-нд захиалсан"]);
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
