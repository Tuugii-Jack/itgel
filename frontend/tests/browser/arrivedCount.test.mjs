/** Ирсэн барааны улаан тоо: доод цэс, толгой, «Ирсэн» нүд. Сервер хуурамч. Эхлээд `npm run build`. */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { after, afterEach, before, test } from "node:test";
import { launchChrome, sleep } from "../helpers/chrome.mjs";
import { copyBuild, startNext } from "../helpers/nextServer.mjs";
import { goodsReply, me, myOrder, shopApi, SHOPPER } from "./shop.mjs";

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

const HEIGHT = { 390: 844, 768: 1024, 1024: 800, 1280: 900 };
/** `count` ирсэн, нэг замд, нэг авсан бараатай хүн. Тоог `/me`, жагсаалт хоёулаа `server.count`-оос бодно. */
function goodsServer(count) {
  const server = { count, delay: {} };
  const orders = () => {
    const item = (id, name, extra) => ({ id, productId: id, roundId: id, name, qty: 1, unitPrice: 1000, total: 1000, selections: {}, cancelled: false, itemStatus: "arrived", arrivedQty: 1, handedOverQty: 0, pickableQty: 1, waitingQty: 0, cargoFee: 0, fulfilment: null, onTheWay: false, ...extra });
    const here = Array.from({ length: server.count }, (_, i) => item(`h${i}`, `Ирсэн бараа ${i + 1}`));
    return [
      { ...myOrder("PH-HERE11", 1), status: "ARRIVED", statusLabel: "Ирсэн", canChooseFulfilment: true, items: [...here, item("t", "Дэнлүү", { itemStatus: "handed_over", handedOverQty: 1, pickableQty: 0 })] },
      { ...myOrder("PH-WAY111", 1), status: "IN_TRANSIT", items: [item("w", "Зуух", { itemStatus: "waiting", arrivedQty: 0, pickableQty: 0, waitingQty: 1, onTheWay: true })], nextAction: { ...myOrder("x").nextAction, etaFrom: "2027-01-05T04:00:00.000Z", etaTo: "2027-01-08T04:00:00.000Z" } },
    ];
  };
  server.api = shopApi({
    "GET /me/orders": () => ({ body: { data: orders(), meta: { totalSpent: 0, activeCount: 2 } } }),
    // Хоцорсон хариу ч асуусан мөчийн тоотой ирнэ.
    "GET /me": () => server.down ?? { delay: server.delay.me, body: { data: { ...me, arrivedCount: goodsReply(orders()).meta.counts.arrived } } },
    "GET /me/goods": (_, { query }) => ({ delay: server.delay.goods, body: goodsReply(orders(), query) }),
  });
  return server;
}
const open = async (server, { width = 390, path = "/", storage = SHOPPER } = {}) => {
  page = await chrome.newPage({ origin: web.origin, api: server.api, storage, width, height: HEIGHT[width] });
  await page.goto(path);
  // Цагийг урагшлуулж болно: минут хүлээхгүй.
  await page.eval(() => { const real = Date.now.bind(Date); window.__ahead = 0; Date.now = () => real() + window.__ahead; });
};
/** Харагдаж буй цэсний тэмдэг: тоо, дэлгэц уншигчийн үг, өнгө. Алга бол null. */
const badge = () => page.eval(() => {
  const link = [...document.querySelectorAll('header a[href="/t"], nav[aria-label="Үндсэн цэс"] a[href="/t"]')].find((e) => e.getClientRects().length), mark = link?.querySelector("[role=img]");
  return mark ? [mark.textContent, mark.getAttribute("aria-label"), getComputedStyle(mark).backgroundColor] : null;
});
const badgeIs = (text) => page.waitFor(`улаан тоо ${text}`, (wanted) => {
  const link = [...document.querySelectorAll('header a[href="/t"], nav[aria-label="Үндсэн цэс"] a[href="/t"]')].find((e) => e.getClientRects().length);
  return Boolean(link) && (link.querySelector("[role=img]")?.textContent ?? null) === wanted;
}, text);
const tile = () => page.eval(() => [...document.querySelectorAll('[aria-label="Төлөвөөр шүүх"] button')].find((e) => e.innerText.includes("Ирсэн"))?.innerText.split("\n")[0].trim());
const asked = (path = "/me") => page.requests.filter((r) => r.path === path && r.method === "GET").length;
const back = (ahead = 0) => page.eval((ms) => { window.__ahead += ms; document.dispatchEvent(new Event("visibilitychange")); }, ahead);
const MINUTE = 61_000;
const shot = async (name) => { if (process.env.SHOTS) writeFileSync(`${process.env.SHOTS}/${name}.png`, await page.screenshot()); };

for (const width of [390, 768, 1024, 1280]) {
  test(`${width}: цэс, «Ирсэн» нүд нэг тоотой, улаан; замд яваа бараанд ирэх өдөр байхгүй`, async () => {
    await open(goodsServer(3), { width });
    await badgeIs("3");
    const [text, label, color] = await badge();
    assert.deepEqual([text, label], ["3", "3 бараа ирсэн"]);
    assert.match(color, /^rgb\(1[4-9]\d|^rgb\(2\d\d/, `улаан өнгө биш: ${color}`);
    // Нарийн толгойд үг нь харагдахгүй ч холбоосын нэр хэвээр.
    const link = await page.eval(() => { const e = [...document.querySelectorAll('header a[href="/t"], nav[aria-label="Үндсэн цэс"] a[href="/t"]')].find((a) => a.getClientRects().length), r = e.getBoundingClientRect(); return { name: e.textContent.includes("Миний захиалга"), high: r.height >= 44, wide: r.width >= 44, places: [...document.querySelectorAll('header a[href="/t"], nav[aria-label="Үндсэн цэс"] a[href="/t"]')].filter((a) => a.getClientRects().length).length }; });
    assert.deepEqual(link, { name: true, high: true, wide: true, places: 1 });
    assert.equal(await page.eval(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
    await shot(`arrived-home-${width}`);
    await page.goto("/t");
    await page.text("Зуух");
    assert.equal(await tile(), "3");
    await badgeIs("3");
    const words = await page.eval(() => document.querySelector("main").innerText);
    assert.ok(words.includes("Замд. Ирэхэд SMS очно"), words);
    assert.ok(!/1-р сарын [5-8]/.test(words), words);
    await shot(`arrived-goods-${width}`);
    assert.deepEqual(page.errors, []);
  });
}

test("0 бол тэмдэг гарахгүй, 99-өөс их бол «99+», бүтэн тоог нь дэлгэц уншигчид хэлнэ", async () => {
  await open(goodsServer(0));
  await page.waitFor("нэвтэрсэн", () => document.querySelector('nav[aria-label="Үндсэн цэс"]'));
  await sleep(400);
  assert.equal(await badge(), null);
  await page.close();
  await open(goodsServer(120), { path: "/t" });
  await badgeIs("99+");
  assert.equal((await badge())[1], "120 бараа ирсэн");
  await page.waitFor("нүдний тоо", () => [...document.querySelectorAll('[aria-label="Төлөвөөр шүүх"] button')].some((e) => e.innerText.startsWith("99+")));
});

test("таб руу буцахад минутад нэг л удаа асууна; зочинд хүсэлт явахгүй", async () => {
  const server = goodsServer(2);
  await open(server);
  await badgeIs("2");
  assert.equal(asked(), 1);
  server.count = 4;
  await back();
  await back();
  await sleep(250);
  assert.equal(asked(), 1, "минут болоогүй");
  await back(MINUTE);
  await badgeIs("4");
  await back();
  await back();
  await sleep(250);
  assert.equal(asked(), 2);
  // Унасан ч тоо, хүн нь хэвээр.
  server.down = { status: 503, body: { error: { code: "DOWN", message: "Түр саатал" } } };
  await back(MINUTE);
  await page.waitFor("асуусан", () => true);
  await sleep(250);
  assert.deepEqual([asked(), (await badge())[0]], [3, "4"]);
  await page.close();
  await open(server, { storage: {} });
  await back(MINUTE);
  await sleep(250);
  assert.equal(asked(), 0);
});

test("бараагаа авсны дараа: таб хаагаагүй, хуудас солиход тоо арилна; ирсэн бараагүй хүнд нэмэлт хүсэлт явахгүй", async () => {
  const server = goodsServer(1);
  await open(server);
  await badgeIs("1");
  server.count = 0;
  const visit = (label) => page.waitFor(label, (text) => { const e = [...document.querySelectorAll('nav[aria-label="Үндсэн цэс"] a')].find((a) => a.innerText.includes(text)); e?.click(); return Boolean(e); }, label);
  await visit("Профайл");
  await page.waitFor("профайл", () => location.pathname.startsWith("/profile"));
  await sleep(250);
  assert.equal(asked(), 1, "минут болоогүй");
  await page.eval((ms) => { window.__ahead += ms; }, MINUTE);
  await visit("Нүүр");
  await badgeIs(null);
  assert.equal(asked(), 2);
  await page.eval((ms) => { window.__ahead += ms; }, MINUTE);
  await visit("Профайл");
  await page.waitFor("профайл", () => location.pathname.startsWith("/profile"));
  await sleep(250);
  assert.equal(asked(), 2);
});

test("цэс, жагсаалт хоёр зөрөхгүй: аль нэг нь шинэчлэгдвэл нөгөө нь дагана, хоцорсон хариу шинийг дарахгүй", async () => {
  const server = goodsServer(1);
  await open(server, { path: "/t" });
  await badgeIs("1");
  await page.text("Зуух");
  // Жагсаалт буцаж ороход үргэлж шинэчлэгддэг: цэсний тоо дагана.
  server.count = 2;
  await back();
  await badgeIs("2");
  assert.deepEqual([await tile(), asked()], ["2", 1]);
  // `/me` удаан, жагсаалт түргэн: удаан хариу нь хуучин тоотой ирнэ.
  server.delay.me = 900;
  await back(MINUTE);
  await sleep(150);
  server.count = 5;
  server.delay.me = 0;
  await back();
  await badgeIs("5");
  await sleep(1_100);
  assert.deepEqual([(await badge())[0], await tile()], ["5", "5"]);
  // Жагсаалт удаан, `/me` түргэн: цэсний тоо шинэчлэгдмэгц жагсаалт дахин асууна.
  server.delay.goods = 700;
  server.count = 6;
  await back(MINUTE);
  await badgeIs("6");
  await page.waitFor("нүд 6", () => [...document.querySelectorAll('[aria-label="Төлөвөөр шүүх"] button')].some((e) => e.innerText.startsWith("6")) && document.querySelectorAll('main li > a[href*="?item="]').length === 8);
});
