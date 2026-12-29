/**
 * Удаан сүлжээ: үйлдлээс ӨМНӨ эхэлсэн уншилтын хариу үйлдлийн дараа ирнэ. Хуудас бүр шинэ мэдээллээ харуулах ёстой.
 * Сервер хуурамч. Эхлээд `npm run build`.
 */
import assert from "node:assert/strict";
import { after, afterEach, before, test } from "node:test";
import { launchChrome, sleep } from "../helpers/chrome.mjs";
import { copyBuild, startNext } from "../helpers/nextServer.mjs";
import { ADMIN, adminServer } from "./admin.mjs";
import { leasingServer } from "./leasingMoney.mjs";
import { cartOf, collectApi, myOrder, products, shopApi, SHOPPER, store } from "./shop.mjs";
import { stockServer, ubDay } from "./stock.mjs";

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

const PHONE = { width: 390, height: 844 }, DESK = { width: 1280, height: 900 };
const LATE = 2_500;
/** `path`-ын `nth` дэх GET-ийн хариу 2.5 секунд хоцорно. Агуулга нь асуусан агшных: сервер дараа нь өөрчлөгдсөн ч хуучнаараа. */
const late = (api, path, nth = 1) => {
  let asked = 0;
  return (request) => {
    const answer = api(request);
    if (request.method !== "GET" || request.path !== path || ++asked !== nth) return answer;
    return { ...answer, body: structuredClone(answer.body), delay: LATE };
  };
};
const staff = async (api, path, size = DESK) => {
  page = await chrome.newPage({ origin: web.origin, api, ...ADMIN, ...size });
  await page.goto(`/workspace${path}`);
};
const body = () => page.eval(() => document.body.innerText.replace(/\s+/g, " "));
const count = (method, path) => page.requests.filter((r) => r.method === method && r.path === path).length;
const click = (selector) => page.waitFor(selector, (s) => { const e = document.querySelector(s); if (!e || e.disabled) return false; e.click(); return true; }, selector);
const tab = (nav, name) => page.waitFor(`таб «${name}»`, ([label, start]) => { const found = [...document.querySelectorAll(`nav[aria-label="${label}"] button`)].find((e) => e.innerText.replace(/\s+/g, " ").trim().startsWith(start)); found?.click(); return Boolean(found); }, [nav, name]);
const row = (code, button) => page.waitFor(`${code}: ${button}`, ([c, b]) => { const found = [...(([...document.querySelectorAll("tbody tr")].find((e) => e.innerText.includes(c)))?.querySelectorAll("button") ?? [])].find((e) => e.innerText.trim() === b && !e.disabled); found?.click(); return Boolean(found); }, [code, button]);

test("захиалга: төлбөр бүртгэсний дараа QPay хэсэг хуучин нэхэмжлэлээ харуулахгүй", async () => {
  const server = adminServer(), QPAY = "/admin/orders/o1/qpay";
  // Дансаар бүрэн төлөгдмөгц сервер нээлттэй нэхэмжлэлийг хаадаг.
  const api = (request) => {
    const answer = server.api(request), order = server.orders.find((entry) => entry.id === "o1");
    return request.path === QPAY && order.dueAmount === 0 ? { body: { data: { ...answer.body.data, invoiceId: null, invoiceAt: null } } } : answer;
  };
  await staff(late(api, QPAY), "/shop?order=o1", PHONE);
  await page.text("Төлбөр бүртгэх");
  await page.press("Дансаар");
  await page.eval(() => {
    const field = [...document.querySelectorAll("label")].find((e) => e.innerText.startsWith("Банкны гүйлгээний дугаар")).querySelector("input");
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, "ХААН 1");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await page.press("Үргэлжлүүлэх");
  await page.press("Тийм, бүртгэх");
  await page.waitFor("бүрэн төлсөн", () => !document.body.innerText.includes("Төлбөр бүртгэх"));
  await page.text("нэхэмжлэл алга");
  await sleep(LATE);
  await page.settled();
  assert.ok((await body()).includes("нэхэмжлэл алга"), "хоцорсон хуучин хариу дарж бичихгүй");
});

test("шалгах төлбөр: эхнийхийг шийдээд шинэчлэгдэж байхад хоёр дахийг шийдвэл хоёулаа алга болно", async () => {
  const server = adminServer();
  await staff(late(server.api, "/admin/payment-alerts", 2), "/shop/payment-alerts");
  await page.text("265,000₮");
  for (const id of ["a2", "a1"]) {
    const card = id === "a2" ? "Төлбөр орсон, үлдэгдэл хүрэлцээгүй" : "Цуцлагдсан захиалгад орсон төлбөр";
    await page.waitFor(`${id} хаах`, (label) => { const found = [...document.querySelectorAll(`article[aria-label="${label}"] button`)].find((e) => e.innerText.trim() === "Хаах" && !e.disabled); found?.click(); return Boolean(found); }, card);
    await page.waitFor(`${id} тайлбар`, (label) => {
      const field = document.querySelector(`article[aria-label="${label}"] textarea, article[aria-label="${label}"] input`);
      if (!field) return false;
      Object.getOwnPropertyDescriptor(field.constructor.prototype, "value").set.call(field, "Шалгасан");
      field.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    }, card);
    await page.waitFor(`${id} батлах`, (label) => { const found = [...document.querySelectorAll(`article[aria-label="${label}"] button[data-yes]`)].find((e) => !e.disabled); found?.click(); return Boolean(found); }, card);
    await page.sends("POST", `/admin/payment-alerts/${id}/resolve`, 1);
  }
  await page.text("Шалгах төлбөр алга.");
  await page.settled();
  assert.ok((await body()).includes("Шалгах төлбөр алга."));
});

const CODE = "PH-PAY111", ORDER = `/orders/${CODE}`;
const UNPAID = { ...myOrder(CODE, 0), code: CODE, status: "NEW", statusLabel: "Төлөөгүй", paymentState: "UNPAID", paidAmount: 0, subtotal: 285000, dueAmount: 285000 };
const PAID = { ...UNPAID, status: "CONFIRMED", statusLabel: "Захиалсан", paymentState: "PAID", paidAmount: 285000, dueAmount: 0 };
/** Нэг захиалгын төлбөрийн сервер. `pay()` — банкны апп дээр төлсөн. */
const payServer = (code = CODE, start = UNPAID) => {
  const server = { order: { ...start, code } };
  server.pay = () => { server.order = { ...PAID, code }; };
  server.dynamic = ({ method, path }) => {
    if (!path.startsWith(`/orders/${code}`)) return null;
    if (path.includes("verify")) return { body: { data: { paid: server.order.dueAmount === 0, paidAmount: server.order.paidAmount, invoiceId: "INV" } } };
    if (method === "POST") return { body: { data: { invoiceId: "INV", qrText: "qr", qrImage: null, shortUrl: null, urls: [{ name: "Хаан", description: "Хаан банк", logo: null, link: "app://khan" }], amount: server.order.dueAmount, createdAt: null } } };
    return { body: { data: server.order } };
  };
  return server;
};
const customer = async (api, path) => {
  page = await chrome.newPage({ origin: web.origin, storage: { ...SHOPPER, ...cartOf(products[0]) }, api });
  await page.goto(path);
};
/** Автомат шалгалтыг хугацааг нь хүлээлгүй эхлүүлнэ. */
const recheck = () => page.eval(() => document.dispatchEvent(new Event("visibilitychange")));
const paidShown = () => page.waitFor("төлөгдсөн", () => ![...document.querySelectorAll("button")].some((e) => e.innerText.trim() === "Төлбөр шалгах") && !document.body.innerText.includes("Хаан банк"));

for (const [name, path] of [["төлбөрийн хуудас", `/success/${CODE}`], ["захиалга хянах хуудас", `/t/${CODE}`]]) {
  test(`«Төлбөр шалгах», ${name}: өмнөх автомат шалгалтын хариу хоцорсон ч төлөгдсөнийг шууд харуулна`, async () => {
    const server = payServer();
    await customer(late(shopApi({ dynamic: server.dynamic }), ORDER, 2), path);
    await page.text("Хаан банк");
    await page.settled();
    assert.equal(count("GET", ORDER), 1);
    await recheck();
    await page.sends("GET", ORDER, 2);
    server.pay();
    const from = Date.now();
    await page.press("Төлбөр шалгах");
    await paidShown();
    assert.ok(Date.now() - from < LATE - 500, "хоцорсон хариуг хүлээхгүй");
    await page.settled();
    await paidShown();
  });
}

/** Дэлгүүрийн данстай хоёр захиалга нэг QR-аар; лизингийн эзний бараатай нь тусдаа данс тул хоёр самбар. */
for (const [name, extra, panels] of [["нэг QR", {}, 1], ["хоёр данс", { payeeKind: "LEASING" }, 2]]) {
  test(`«Төлбөр шалгах», хоёр захиалга хамт, ${name}: нэгийнх нь хоцорсон хариу нөгөөг «төлөөгүй» болгож буцаахгүй`, async () => {
    const OTHER = "PH-PAY222", first = payServer(), second = payServer(OTHER, { ...UNPAID, ...extra });
    const shared = collectApi({ get orders() { return [first.order, second.order]; } });
    const api = shopApi({
      "GET /store": () => ({ body: { data: { ...store, leasingQpay: { enabled: true, ready: true } } } }),
      dynamic: (request) => {
        // Нэг QR төлөгдсөн эсэхийг банкны хуурамч сервер биш, захиалга нь мэднэ.
        if (/^\/me\/qpay\/.+\/verify$/.test(request.path)) return { body: { data: { paid: first.order.dueAmount === 0, paidAmount: first.order.paidAmount, open: first.order.dueAmount > 0 } } };
        return first.dynamic(request) ?? second.dynamic(request) ?? shared(request);
      },
    });
    await customer(late(api, `/orders/${OTHER}`, 2), `/success/${CODE}?also=${OTHER}`);
    await page.waitFor("самбар", (n) => [...document.querySelectorAll("button")].filter((e) => e.innerText.trim() === "Төлбөр шалгах").length === n, panels);
    await page.settled();
    await recheck();
    await page.sends("GET", `/orders/${OTHER}`, 2);
    first.pay();
    second.pay();
    await page.press("Төлбөр шалгах");
    await paidShown();
    await page.settled();
    await paidShown();
  });
}

test("олголт: жагсаалт ачаалж дуусахаас өмнө олгосон захиалга жагсаалтад үлдэхгүй", async () => {
  const server = stockServer();
  await staff(late(server.api, "/admin/orders"), "/shop/handover?code=PH-000ABC");
  await page.press("Хүлээлгэн өгөх, 4 ш");
  await page.text("4 ширхэг өгсөн");
  await page.waitFor("жагсаалт", () => Boolean(document.querySelector('a[href$="person=c2"]')));
  await page.settled();
  assert.ok(!(await body()).includes("Тавиур 000ABC"), "аль хэдийн олгосон");
});

test("хүргэлт: жагсаалт удаан ч «Хүргэсэн» нэг удаа, дараа нь түүхэнд ч шинэ тоотой", async () => {
  const server = stockServer();
  const delivered = () => server.deliveries.filter((entry) => entry.status === "DELIVERED").length;
  const was = delivered();
  server.trips.push({ id: "t1", deliveryId: "d0", batchId: "b1", givenAt: new Date().toISOString(), deliveredAt: null, returnedAt: null, chosenAt: server.deliveries[0].chosenAt, courierId: "k1", courierName: "Б. Жолооч", itemIds: ["d0-1"] });
  await staff(late(server.api, "/admin/deliveries/board"), "/shop/deliveries?stage=out");
  await page.waitFor("хүргэсэн", () => { const e = [...document.querySelectorAll('main article[aria-label$=", Тавиур 000DEL"] button')].find((b) => b.innerText.trim() === "Хүргэсэн" && !b.disabled); e?.click(); return Boolean(e); });
  await sleep(750);
  await page.press("Тийм, хүргэсэн");
  await page.sends("POST", "/admin/deliveries/delivered", 1);
  await page.text("Жолоочид байгаа хүргэлт алга.");
  await page.settled();
  assert.equal(delivered(), was + 1);
  await page.press("Түүх");
  await page.waitFor("сарын дүн", () => /Сард \d+ хүргэлт/.test(document.body.innerText));
  await page.settled();
  assert.match(await body(), new RegExp(`Сард \\d+ хүргэлт, ${was + 1} хүргэсэн`));
});

test("буцаалт: сарын хуанли хоцорсон ч шилжүүлсэн тэмдэг, үлдсэн хүний тоо хэвээр үлдэнэ", async () => {
  const server = stockServer(), month = ubDay().slice(0, 7);
  await staff(late(server.api, "/admin/returns/calendar"), `/shop/returns?month=${month}&days=${month}-20`, PHONE);
  await page.text("148,500₮");
  await click('li:nth-child(1) input[type="checkbox"]');
  await click('li:nth-child(2) input[type="checkbox"]');
  await page.press("Шилжүүлсэн гэж тэмдэглэх");
  await page.press("Тийм, шилжүүлсэн");
  await page.text("Орсон");
  await sleep(LATE);
  await page.settled();
  const text = await body();
  assert.ok(text.includes("Орсон") && text.includes("2 хүн үлдсэн"));
});

test("багц: захиалга хассаны дараах шинэчлэлт явж байхад шат ахиулбал шинэ шат нь гарна", async () => {
  const server = stockServer(), BATCH = "/admin/batches/b1";
  await staff(late(server.api, BATCH, 2), "/shop/batches?batch=b1&tab=orders");
  await row("Тавиур 001ABC", "Хасах");
  await page.press("Тийм, хасах");
  await page.sends("GET", BATCH, 2);
  await page.press("«Агуулахад» болгох");
  await page.press("Тийм, шилжүүлэх");
  await page.text("Шат буцаах");
  await page.settled();
  const text = await body();
  assert.ok(text.includes("Шат буцаах") && text.includes("Хассан захиалга"));
  assert.ok(!text.includes("«Агуулахад» болгох"));
});

test("багц: захиалгын жагсаалт ачаалж байхад шат ахиулсан ч жагсаалт гарч ирнэ", async () => {
  const server = stockServer(), BATCH = "/admin/batches/b1";
  await staff(late(server.api, BATCH, 2), "/shop/batches?batch=b1");
  await page.text("«Агуулахад» болгох");
  await tab("Ачааны ажлууд", "Захиалга");
  await page.sends("GET", BATCH, 2);
  await page.press("«Агуулахад» болгох");
  await page.press("Тийм, шилжүүлэх");
  await page.text("Шат буцаах");
  await page.text("Тавиур 001ABC");
});

const PENDING = "/leasing/finance/itgel/pending";
const qrInView = () => page.waitFor("QR нүдэнд", () => { const r = document.querySelector('main [aria-label="QPay QR код"]')?.getBoundingClientRect(); return Boolean(r) && r.top >= 0 && r.bottom <= innerHeight; });
for (const lost of [false, true]) {
  test(`Итгэлд төлөх, утас: хүлээгдэж байгаа жагсаалт хоцорсон${lost ? ", төлбөрийн хариу тасарсан" : ""} ч QR өөрөө нээгдэж, нүдэнд харагдана`, async () => {
    const server = leasingServer();
    server.lost = lost;
    await staff(late(server.api, PENDING), "/leasing/itgel", PHONE);
    await click('input[aria-label*="Тавиур 001ABC"][aria-label$="сонгох"]');
    const from = Date.now();
    await page.press("QPay-ээр төлөх");
    await qrInView();
    assert.ok(Date.now() - from < LATE - 300, "хоцорсон жагсаалтыг хүлээхгүй");
    await sleep(LATE);
    await page.settled();
    await qrInView();
    assert.equal(count("POST", "/leasing/finance/itgel/pay"), 1);
    assert.equal(server.pending.length, 1);
  });
}
