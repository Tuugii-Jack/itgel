/** Сагс → захиалга. Хэдэн удаа дарсан, сүлжээ хаана тасарсан ч нэг л захиалга үүснэ. Эхлээд `npm run build`. */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { after, afterEach, before, test } from "node:test";
import { launchChrome, sleep } from "../helpers/chrome.mjs";
import { copyBuild, startNext } from "../helpers/nextServer.mjs";
import { authServer, cartOf, CUP, me, myOrder, orderServer, products, shopApi, SHOPPER, store } from "./shop.mjs";

const PAY = "Захиалаад төлөх";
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

/** `cart` — сагсны мөрүүдийн нэмэлт утга: `{ qty: 2 }`. */
const open = async (server, { routes, cart, path = "/cart", ...options } = {}) => {
  const lines = JSON.parse(cartOf(products[0], products[1])["itgel.cart.v2"]).map((line, i) => ({ ...line, ...cart?.[i] }));
  page = await chrome.newPage({
    origin: web.origin, storage: { ...SHOPPER, "itgel.cart.v2": JSON.stringify(lines) },
    api: shopApi({ ...server?.routes, dynamic: server?.dynamic, ...routes }), ...options,
  });
  await page.goto(path);
};
const path = () => page.eval(() => location.pathname);
const posts = () => page.requests.filter((r) => r.method === "POST" && r.path === "/orders");
const arrive = (code) => page.waitFor(`/success/${code}`, (c) => location.pathname === `/success/${c}`, code);
const idle = () => page.waitFor("товч дахин дарж болох", (t) => [...document.querySelectorAll("button")].some((e) => e.innerText.trim() === t && !e.disabled && !e.getAttribute("aria-busy")), PAY);

test("төлөх товчийг хурдан 5 дарахад нэг захиалга үүснэ", async () => {
  const server = orderServer();
  server.delay = 400;
  await open(server);
  await page.text(PAY);
  page.slowPages = 800;
  await page.press(PAY, 5);
  await arrive("PH-NEW1");
  await sleep(300);
  assert.equal(server.orders.length, 1);
  assert.equal(posts().length, 1);
  assert.deepEqual(posts()[0].body.items.map((i) => [i.productId, i.qty, i.expectedPrice]), [[products[0].id, 1, 285000], [products[1].id, 1, 25000]]);
});

for (const [name, net] of [["захиалга үүссэн ч хариу нь замдаа тасарсан", "lost"], ["хүсэлт огт хүрээгүй", "offline"]]) {
  test(`${name}: дахин дарахад давхар захиалга үүсэхгүй`, async () => {
    const server = orderServer();
    server.net = net;
    await open(server);
    await page.press(PAY);
    await page.waitFor("алдаа", () => document.querySelector("[role=alert]")?.innerText.trim());
    await idle();
    assert.equal(await path(), "/cart");
    server.net = "ok";
    await page.press(PAY, 3);
    await arrive("PH-NEW1");
    assert.equal(server.orders.length, 1);
    const keys = posts().map((r) => r.key);
    assert.ok(keys[0] && keys.every((key) => key === keys[0]), "давтан хүсэлт ижил түлхүүртэй");
  });
}

test("хариу тасарсны дараа хуудсыг дахин ачаалж, төлбөрийн хэлбэр сольсон ч нэг захиалга хэвээр", async () => {
  const server = orderServer();
  server.net = "lost";
  await open(server);
  await page.press(PAY);
  await page.waitFor("алдаа", () => document.querySelector("[role=alert]")?.innerText.trim());
  server.net = "ok";
  await page.goto("/cart");
  await page.text(PAY);
  await page.eval(() => [...document.querySelectorAll("button")].find((e) => e.innerText.includes("Лизингээр авах")).click());
  await page.press(PAY);
  await arrive("PH-NEW1");
  assert.equal(server.orders.length, 1);
  assert.equal(server.orders[0].isLeasing, true);
});

test("төлбөрөөс буцаж ирээд 5 удаа дарахад өмнөх захиалга руугаа орно", async () => {
  const server = orderServer();
  await open(server);
  await page.press(PAY);
  await arrive("PH-NEW1");
  await page.goto("/cart");
  await page.text("«Хувцасны өлгүүр ба 1 бараа, 12-р сарын 20» захиалга төлбөрөө хүлээж байна");
  await page.press("Төлбөрөө үргэлжлүүлэх", 5);
  await arrive("PH-NEW1");
  assert.equal(server.orders.length, 1);
  assert.equal(posts().length, 1);
});

test("үнэ өөрчлөгдсөн бол захиалахгүй, шинэ үнийг харуулж дахин дарахыг хүлээнэ", async () => {
  const server = orderServer();
  let raised = false;
  await open(server, {
    routes: {
      "POST /orders": (body, request) => {
        if (body.items[1].expectedPrice === 25000) {
          raised = true;
          return { status: 409, body: { error: { code: "CONFLICT", message: "Барааны үнэ өөрчлөгдсөн байна.", details: { code: "PRICE_CHANGED", items: [{ productId: CUP, selections: {}, price: 30000 }] } } } };
        }
        return server.routes["POST /orders"](body, request);
      },
    },
  });
  await page.press(PAY);
  await page.text("Барааны үнэ өөрчлөгдсөн байна.");
  await page.text("25,000₮ → 30,000₮");
  await page.text("315,000₮");
  assert.equal(raised, true);
  assert.equal(server.orders.length, 0);
  await idle();
  await page.press(PAY);
  await arrive("PH-NEW1");
  assert.equal(server.orders[0].subtotal, 315000);
});

test("үлдэгдлээс их тоог мөрөн дээр нь хэлж, нэг даралтаар бууруулна", async () => {
  const server = orderServer();
  await open(server, { cart: [{}, { qty: 4 }], routes: { "POST /cart/quote": () => ({ body: { data: [{ productId: CUP, selections: {}, available: true, price: 25000, stock: 3 }] } }) } });
  await page.text("3 ширхэг үлдсэн");
  await page.press(PAY);
  await sleep(300);
  assert.deepEqual(posts(), [], "үлдэгдэл хүрэхгүй сагсыг сервер рүү явуулахгүй");
  await page.press("3 болгох");
  await page.text("360,000₮");
  await page.press(PAY);
  await arrive("PH-NEW1");
  assert.equal(server.orders[0].items[1].qty, 3);
});

test("бичсэн тэмдэглэл сүлжээ тасарсан, хуудас дахин ачаалсан ч алга болохгүй", async () => {
  const server = orderServer();
  server.net = "offline";
  await open(server);
  await page.waitFor("тэмдэглэл", () => !!document.querySelector("textarea"));
  await page.eval(() => document.querySelector("textarea").focus());
  await page.type("Орой 6-аас хойш");
  await page.press(PAY);
  await page.waitFor("алдаа", () => document.querySelector("[role=alert]")?.innerText.trim());
  assert.equal(await page.eval(() => document.querySelector("textarea").value), "Орой 6-аас хойш");
  await page.goto("/cart");
  await page.waitFor("тэмдэглэл хэвээр", () => document.querySelector("textarea")?.value === "Орой 6-аас хойш");
  server.net = "ok";
  await page.press(PAY);
  await arrive("PH-NEW1");
  assert.equal(posts().at(-1).body.note, "Орой 6-аас хойш");
});

test("хуучин /checkout хаяг сагс руу очно", async () => {
  await open(orderServer(), { path: "/checkout" });
  await page.text(PAY);
  assert.equal(await path(), "/cart");
});

const UNPAID = { code: "PH-PAY111", status: "NEW", statusLabel: "Шинэ", paymentState: "UNPAID", paidAmount: 0, subtotal: 285000, dueAmount: 285000 };
const payServer = (order) => {
  const server = { order, invoices: 0, checks: 0 };
  server.dynamic = ({ method, path: at }) => {
    if (!at.startsWith(`/orders/${order.code}`)) return null;
    if (at.endsWith("/invoice") || (method === "POST" && at.includes("qpay") && !at.includes("verify"))) {
      server.invoices += 1;
      return { body: { data: { invoiceId: "INV", qrText: "qr", qrImage: null, shortUrl: null, urls: [{ name: "Хаан", description: "Хаан банк", logo: null, link: "app://khan" }], amount: server.order.dueAmount, createdAt: null } } };
    }
    if (at.includes("verify")) {
      server.checks += 1;
      return { body: { data: { paid: server.order.dueAmount === 0, paidAmount: server.order.paidAmount } } };
    }
    if (server.gone) return { status: 404, body: { error: { code: "NOT_FOUND", message: "Захиалга олдсонгүй." } } };
    return { body: { data: server.order } };
  };
  server.pay = () => { server.order = { ...server.order, status: "CONFIRMED", paymentState: "PAID", paidAmount: 285000, dueAmount: 0 }; };
  return server;
};

test("төлбөр орохыг хуудас өөрөө мэдэж, төлсөн барааг сагснаас хасна", async () => {
  const items = products.map((p) => ({ id: p.id, productId: p.productId, roundId: p.id, name: p.name, qty: 1, total: p.price, selections: {}, cancelled: false, itemStatus: "waiting" }));
  const server = payServer({ ...myOrder("PH-PAY111", 0), ...UNPAID, items });
  await open(server, { path: "/success/PH-PAY111" });
  await page.text("Төлбөр хүлээж байна");
  await page.text("Хаан банк");
  await page.eval(() => sessionStorage.setItem("itgel.checkout.draft", JSON.stringify({ customerId: "customer", note: "", payMethod: "qpay", step: "choose", pendingOrderCode: "PH-PAY111", pendingAlso: [] })));
  await sleep(300);
  assert.equal(server.invoices, 1, "нэг QR нэг л удаа үүснэ");
  // Төлөөгүй байхад шалгавал тодорхой хариу өгнө.
  await page.press("Төлбөр шалгах");
  await page.text("Төлбөр хараахан ирээгүй байна");
  // Банкны апп руу гараад төлж, буцаж ирэв: товч дарахгүй.
  server.pay();
  const before = page.requests.length;
  await page.eval(() => window.dispatchEvent(new Event("focus")));
  await page.text("Захиалга баталгаажлаа");
  await page.waitFor("сагс хоосрох", () => localStorage.getItem("itgel.cart.v2") === "[]");
  // Захиалга серверт аль хэдийн баталгаажсан: шалгасан, захиалгаа уншсан хоёроос өөр хүсэлт хэрэггүй.
  await sleep(500);
  assert.deepEqual(page.requests.slice(before).map((r) => `${r.method} ${r.path}`), ["POST /orders/PH-PAY111/qpay/verify", "GET /orders/PH-PAY111"]);
  assert.equal(server.invoices, 1);
});

/** Хуудасны 10 секунд тутмын шалгалтыг хүлээлгүй эхлүүлнэ. */
const recheck = () => page.eval(() => document.dispatchEvent(new Event("visibilitychange")));

test("QR үүсгэж байх хооронд төлбөрийн хэлбэр солигдсон бол захиалгаа шинэчилж, зөв QR гаргана", async () => {
  const order = { ...myOrder("PH-SWAP11", 0), status: "NEW", paymentState: "UNPAID", subtotal: 50000, paidAmount: 0, dueAmount: 50000, items: [{ id: "a", productId: "a", roundId: "a", name: "Ширээ", qty: 1, total: 50000, selections: {}, cancelled: false, itemStatus: "waiting" }] };
  const server = payServer(order);
  const normal = server.dynamic;
  let swapped = false;
  server.dynamic = (request) => {
    if (swapped || !request.path.endsWith("/invoice")) return normal(request);
    swapped = true;
    server.order = { ...order, isLeasing: true, payeeKind: "LEASING", leasingFee: 5000, leasingFeePaid: false, nextPayKind: "FEE", nextPayAmount: 5000, dueAmount: 55000 };
    return { status: 409, body: { error: { code: "CONFLICT", message: "Төлбөрийн хэлбэр энэ хооронд солигдсон.", details: { code: "PAY_METHOD_CHANGED" } } } };
  };
  await open(server, { path: "/success/PH-SWAP11", routes: { "GET /store": () => ({ body: { data: { ...store, leasingQpay: { ready: true } } } }) } });
  await page.text("Банкны апп-аараа уншуулна уу");
  assert.ok((await page.eval(() => document.body.innerText)).includes("5,000₮"));
  assert.equal(server.invoices, 1);
});

test("төлж байх зуур ажилтан мөр цуцалбал QR шинэ дүнтэй болно; захиалга уствал QR арилна", async () => {
  const order = { ...myOrder("PH-LESS11", 0), status: "NEW", paymentState: "UNPAID", subtotal: 62000, paidAmount: 0, dueAmount: 62000, items: [{ id: "a", productId: "a", roundId: "a", name: "Ширээ", qty: 1, total: 62000, selections: {}, cancelled: false, itemStatus: "waiting" }] };
  const server = payServer(order);
  await open(server, { path: "/success/PH-LESS11" });
  await page.text("Банкны апп-аараа уншуулна уу");
  assert.equal(server.invoices, 1);
  server.order = { ...order, subtotal: 50000, dueAmount: 50000 };
  await recheck();
  await page.waitFor("50,000₮ дүн", () => document.body.innerText.includes("50,000₮"));
  await sleep(500);
  assert.equal(server.invoices, 2);
  server.gone = true;
  await recheck();
  await page.text("хуучин QR-аар бүү төлөөрэй");
  assert.ok(!(await page.eval(() => document.body.innerText)).includes("Банкны апп-аараа"));
});

test("лизингийн ижил дүнтэй хоёр төлөлт: эхнийх орсны дараа төлсөн QR үлдэхгүй", async () => {
  const order = {
    ...myOrder("PH-LEAS11", 0), status: "CONFIRMED", paymentState: "PARTIAL", isLeasing: true, payeeKind: "LEASING", leasingFee: 60000, leasingFeePaid: true, nextPayKind: "PRINCIPAL", nextPayAmount: 200000,
    leasingPrincipalDue: 400000, subtotal: 400000, paidAmount: 60000, refundedAmount: 0, dueAmount: 400000, unpaidCargoFee: 0, items: [{ id: "a", productId: "a", roundId: "a", name: "Буйдан", qty: 1, total: 400000, selections: {}, cancelled: false, itemStatus: "waiting" }],
  };
  const server = payServer(order);
  await open(server, { path: "/t/PH-LEAS11", routes: { "GET /store": () => ({ body: { data: { ...store, leasingQpay: { ready: true } } } }) } });
  await page.press("QPay-ээр төлөх");
  await page.text("Банкны апп-аараа уншуулна уу");
  server.order = { ...order, leasingPrincipalDue: 200000, paidAmount: 260000, dueAmount: 200000 };
  await page.press("Төлбөр шалгах");
  await page.waitFor("төлсөн QR арилсан", () => !document.body.innerText.includes("Банкны апп-аараа") && document.body.innerText.includes("QPay-ээр төлөх"));
  assert.equal(server.invoices, 1);
});

test("төлсний дараах хуудас: бэлэн бараанд авах аргыг, захиалгын бараанд ирэхийг нь хэлнэ", async () => {
  const item = (id, ready) => ({ id, productId: id, roundId: id, name: `Бараа ${id}`, qty: 1, total: 285000, selections: {}, cancelled: false, arrivedQty: ready ? 1 : 0, itemStatus: ready ? "arrived" : "waiting" });
  const paid = { ...UNPAID, paymentState: "PAID", paidAmount: 285000, dueAmount: 0 };
  const seen = async (order) => {
    const server = payServer({ ...myOrder("PH-PAY111", 0), ...paid, ...order });
    await open(server, { path: "/success/PH-PAY111" });
    await page.text("Захиалга баталгаажлаа");
    const text = await page.eval(() => document.body.innerText);
    await page.close(); page = undefined;
    return text;
  };
  const ready = await seen({ status: "ARRIVED", items: [item("a", true)] });
  assert.match(ready, /Авах аргаа сонгоно/);
  assert.doesNotMatch(ready, /Ирмэгц мэдэгдэнэ|Ирсний дараа бодогдоно/);
  const later = await seen({ status: "CONFIRMED", items: [item("a", false)] });
  assert.match(later, /Ирмэгц мэдэгдэнэ/);
  assert.match(later, /Ирсний дараа бодогдоно/);
  const mixed = await seen({ status: "CONFIRMED", items: [item("a", true), item("b", false)] });
  assert.match(mixed, /Ирмэгц мэдэгдэнэ/);
});

for (const size of [{ width: 390, height: 844 }, { width: 1280, height: 900 }]) {
  test(`${size.width}: төлсний дараах хуудас: дүн, бараа бүр байдал, өдөртэйгээ, утас нэрээ хэлнэ; код, хуулах товч, QR байхгүй`, async () => {
    const item = (id, name, extra) => ({ id, productId: id, roundId: id, name, qty: 1, total: 100000, selections: {}, cancelled: false, arrivedQty: 0, itemStatus: "waiting", ...extra });
    const order = { ...myOrder("PH-PAID11", 1), subtotal: 200000, paidAmount: 200000, items: [item("a", "Модон ор"), item("b", "Аяга", { arrivedQty: 1, itemStatus: "arrived" })] };
    Object.assign(order.nextAction, { etaFrom: "2027-01-10T04:00:00.000Z", etaTo: "2027-01-14T04:00:00.000Z" });
    await open({ dynamic: ({ path: at }) => (at === "/orders/PH-PAID11" ? { body: { data: order } } : null) }, { path: "/success/PH-PAID11", ...size });
    await page.text("Захиалга баталгаажлаа");
    const text = await page.eval(() => document.querySelector("main").innerText);
    for (const words of ["200,000₮ төлсөн.", "Бараагаа авахдаа утасны дугаар, нэрээ хэлнэ.", "Модон ор", "1-р сарын 10-14-нд ирнэ.", "Аяга", "Бэлэн байна."]) assert.ok(text.includes(words), words);
    assert.deepEqual(await page.eval(() => [document.querySelectorAll("main [role=img], main svg[shape-rendering]").length, [...document.querySelectorAll("main button")].map((e) => e.innerText)]), [0, []], "QR, хуулах товч байхгүй");
    assert.equal(await page.eval(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
    if (process.env.SHOTS) (await import("node:fs")).writeFileSync(`${process.env.SHOTS}/paid-${size.width}.png`, await page.screenshot());
    await page.press("Миний захиалга");
    await page.waitFor("миний бараа", () => location.pathname === "/t");
  });
}

test("захиалгын хуудас: гарчигт бараа, өдөр; авах QR кодгүй; бусад захиалга бараа, өдрөөрөө", async () => {
  const item = (id, name) => ({ id, productId: id, roundId: id, name, qty: 1, total: 1000, selections: {}, cancelled: false, itemStatus: "arrived", arrivedQty: 1, pickableQty: 1, waitingQty: 0, cargoFee: 0, fulfilment: "PICKUP" });
  const order = { ...myOrder("PH-QRR111", 3), status: "ARRIVED", fulfilment: "PICKUP", items: [item("a", "Модон ор"), item("b", "Ширээ")] };
  order.nextAction = { ...order.nextAction, pickupQr: "itgel:pickup:PH-QRR111" };
  const others = [order, { ...myOrder("PH-OTH111", 1), items: [item("c", "Аяга")], createdAt: "2026-12-22T04:00:00.000Z" }, { ...myOrder("PH-OTH222", 1), items: [item("d", "Аяга")], createdAt: "2026-12-23T04:00:00.000Z" }];
  await open({ dynamic: ({ path: at }) => (at === "/orders/PH-QRR111" ? { body: { data: order } } : null), routes: { "GET /me/orders": () => ({ body: { data: others, meta: { totalSpent: 0, activeCount: 3 } } }) } }, { path: "/t/PH-QRR111" });
  await page.text("Бараа авах QR");
  await page.text("Бусад захиалга");
  const text = await page.eval(() => document.querySelector("main").innerText);
  for (const words of ["Модон ор ба 1 бараа", "12-р сарын 20-нд захиалсан", "Утасны дугаар, нэрээ хэлнэ.", "Аяга, 12-р сарын 22", "Аяга, 12-р сарын 23"]) assert.ok(text.includes(words), words);
  if (process.env.SHOTS) (await import("node:fs")).writeFileSync(`${process.env.SHOTS}/order-390.png`, await page.screenshot());
});

test("хуучин холбоос: нэвтрээгүй хүнд код харуулахгүйгээр нэвтрүүлнэ", async () => {
  const auth = authServer();
  page = await chrome.newPage({ origin: web.origin, api: shopApi(auth.routes), external: auth.external });
  await page.goto("/t/PH-OLD111");
  await page.text("Энэ захиалгыг зөвхөн захиалсан хүн харна.");
  await page.text("Утсаараа нэвтрэх");
});

test("лизингээр төлсний дараа шинэ сагсанд лизинг, тэмдэглэл сонгоотой үлдэхгүй", async () => {
  const server = payServer({ ...myOrder("PH-PAY111", 0), ...UNPAID, isLeasing: true, leasingFee: 28500, items: [{ id: "a", productId: "a", roundId: "a", name: "Хувцасны өлгүүр", qty: 1, total: 285000, selections: {}, cancelled: false, itemStatus: "waiting" }] });
  await open(server, { path: "/success/PH-PAY111", routes: { "GET /store": () => ({ body: { data: { ...store, leasingQpay: { enabled: true, ready: true } } } }) } });
  await page.text("Төлбөр хүлээж байна");
  await page.eval(() => sessionStorage.setItem("itgel.checkout.draft", JSON.stringify({ customerId: "customer", note: "Орой 6-аас хойш", payMethod: "leasing", step: "choose", pendingOrderCode: "PH-PAY111", pendingAlso: [] })));
  server.pay();
  Object.assign(server.order, { paidAmount: 28500, dueAmount: 285000, leasingFeePaid: true });
  await page.eval(() => window.dispatchEvent(new Event("focus")));
  await page.waitFor("төлбөр орсон", () => /Шимтгэл орлоо/.test(document.body.innerText));
  await page.goto("/cart");
  await page.text("Төлбөр: QPay");
  assert.ok(!(await page.eval(() => document.body.innerText)).includes("Төлбөр: Лизинг"));
  assert.ok(!(await page.eval(() => [...document.querySelectorAll("textarea")].map((e) => e.value).join())).includes("Орой"));
});

test("авах аргаа 5 удаа баталгаажуулахад нэг хүсэлт явна, алдаа гарвал сонголт хэвээр", async () => {
  const item = (id, name) => ({ id, productId: id, roundId: id, name, qty: 1, total: 1000, selections: {}, cancelled: false, itemStatus: "arrived", arrivedQty: 1, handedOverQty: 0, pickableQty: 1, waitingQty: 0, cargoFee: 0, fulfilment: null });
  const order = { ...myOrder("PH-ARR111", 3), status: "ARRIVED", statusLabel: "Ирсэн", canChooseFulfilment: true, items: [item("a", "Ширээ"), item("b", "Аяга")] };
  let broken = true;
  const server = { dynamic: ({ method, path: at }) => {
    if (at !== "/orders/PH-ARR111" && at !== "/me/goods/fulfilment") return null;
    if (method === "GET") return { body: { data: order } };
    if (broken) return { drop: true };
    order.canChooseFulfilment = false;
    order.items = order.items.map((row) => ({ ...row, fulfilment: "DELIVERY" }));
    return { delay: 300, body: { data: { orders: [{ code: order.code, dueAmount: 0, canChooseFulfilment: false }] } } };
  } };
  await open(server, { path: "/t/PH-ARR111?choose=1" });
  await page.text("2 бараа тань ирлээ");
  await page.eval(() => [...document.querySelectorAll("button")].find((e) => e.innerText.startsWith("Хүргүүлнэ")).click());
  await page.waitFor("хаяг", () => !!document.querySelector("select"));
  await page.eval(() => {
    const set = (element, value) => {
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), "value").set.call(element, value);
      element.dispatchEvent(new Event(element.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
    };
    set(document.querySelector("select"), "Хан-Уул");
    set(document.querySelector("main input:not([type=checkbox])"), "5-р хороо");
    set(document.querySelector("textarea"), "12-р байр, 40 тоот");
  });
  await page.press("Баталгаажуулах");
  await page.waitFor("алдаа", () => document.querySelector("[role=alert]")?.innerText.trim());
  assert.equal(await page.eval(() => document.querySelector("textarea").value), "12-р байр, 40 тоот");
  broken = false;
  await page.press("Баталгаажуулах", 5);
  await page.text("Хүргэлтээр очно");
  const sent = page.requests.filter((r) => r.path === "/me/goods/fulfilment");
  assert.equal(sent.length, 2, "тасарсан нэг, амжилттай нэг");
  assert.deepEqual(sent[1].body, { type: "DELIVERY", itemIds: ["a", "b"], district: "Хан-Уул", khoroo: "5-р хороо", address: "12-р байр, 40 тоот" });
});

const TERMS = "Каргогоо төлсний дараа 24–72 цагт хүргэнэ. Яг хэдэн цагт очихыг урьдчилж хэлэх боломжгүй. Ачаалал ихтэй үед 72 цагаас удаж болно.";
const BUSY = "Одоо хүргэлтийн ачаалал ихтэй байна.";
const shot = async (name) => { if (process.env.SHOTS) writeFileSync(`${process.env.SHOTS}/${name}.png`, await page.screenshot()); };
for (const size of [{ width: 390, height: 844 }, { width: 1280, height: 900 }]) {
  test(`хүргэлтийн нөхцөл сонгохоос өмнө ба дараа, явц гурван алхмаар, ачааллын анхааруулга: ${size.width}`, async () => {
    const item = (id, name) => ({ id, productId: id, roundId: id, name, qty: 1, total: 1000, selections: {}, cancelled: false, itemStatus: "arrived", arrivedQty: 1, handedOverQty: 0, pickableQty: 1, waitingQty: 0, cargoFee: 0, fulfilment: null });
    const order = { ...myOrder("PH-DLV111", 3), status: "ARRIVED", statusLabel: "Ирсэн", canChooseFulfilment: true, items: [item("a", "Ширээ"), item("b", "Аяга")] };
    const shop = { ...store, deliveryBusy: true };
    const server = { dynamic: ({ path: at }) => (at === "/orders/PH-DLV111" ? { body: { data: order } } : at === "/store" ? { body: { data: shop } } : null) };
    const text = () => page.eval(() => document.body.innerText);
    const flat = async () => assert.equal(await page.eval(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
    await open(server, { path: "/t/PH-DLV111?choose=1", ...size });
    await page.text("2 бараа тань ирлээ");
    await page.text(TERMS);
    await page.text(BUSY);
    await flat();
    await shot(`terms-${size.width}`);
    shop.deliveryBusy = false;
    await page.goto("/t/PH-DLV111?choose=1");
    await page.text(TERMS);
    assert.ok(!(await text()).includes(BUSY));
    // Нэг нь жолоочид гарсан, дараа сонгосон нь тусдаа. Хаана ч өдөр, цаг амлахгүй.
    const place = { district: "Хан-Уул", khoroo: "5-р хороо", addressText: "12-р байр" }, at = "2026-12-26T04:00:00.000Z";
    Object.assign(order, { canChooseFulfilment: false, fulfilment: "DELIVERY", delivery: { ...place, status: "ASSIGNED", scheduledDay: at, courierName: "Б. Болд" }, items: order.items.map((row) => ({ ...row, fulfilment: "DELIVERY" })), deliveries: [
      { id: "t1", stage: "given", chosenAt: at, givenAt: at, deliveredAt: null, courierName: "Б. Болд", ...place, items: [{ name: "Ширээ", qty: 1 }] },
      { id: "d1", stage: "chosen", chosenAt: at, givenAt: null, deliveredAt: null, courierName: null, ...place, items: [{ name: "Аяга", qty: 2 }] },
    ] });
    shop.deliveryBusy = true;
    await page.goto("/t/PH-DLV111");
    await page.text(TERMS);
    await page.text(BUSY);
    const steps = () => page.eval(() => [...document.querySelectorAll('ol[aria-label="Хүргэлтийн явц"]')].map((list) => [...list.children].map((e) => e.innerText.trim()).join("|") + " > " + list.querySelector('[aria-current="step"]').innerText.trim()));
    assert.deepEqual(await steps(), ["Жолоочид өгсөн", "Хүргэлт сонгосон"].map((now) => `Хүргэлт сонгосон|Жолоочид өгсөн|Таны гарт очсон > ${now}`));
    await page.text("Жолооч: Б. Болд");
    await page.text("Аяга, 2 ширхэг");
    await flat();
    await shot(`progress-${size.width}`);
    // Гарт очсон бол хугацааны бичвэр, анхааруулга хэрэггүй. Алхмын бүртгэлгүй өмнөх хүргэлт ч зөв.
    Object.assign(order, { deliveries: [], delivery: { ...order.delivery, status: "DELIVERED" } });
    await page.goto("/t/PH-DLV111");
    await page.waitFor("явц", () => Boolean(document.querySelector('ol[aria-label="Хүргэлтийн явц"]')));
    assert.deepEqual((await steps()).map((row) => row.split(" > ")[1]), ["Таны гарт очсон"]);
    assert.ok(!(await text()).includes(TERMS) && !(await text()).includes(BUSY));
    assert.deepEqual(page.errors, []);
  });
}

for (const size of [{ width: 390, height: 844 }, { width: 1280, height: 900 }]) {
  test(`өөр хаяг бичвэл бэлдэж байгаа бараа ч тийш очихыг баталгаажуулахаас өмнө хэлнэ: ${size.width}`, async () => {
    const item = (id, name, fulfilment) => ({ id, productId: id, roundId: id, name, qty: 1, total: 1000, selections: {}, cancelled: false, itemStatus: "arrived", arrivedQty: 1, handedOverQty: 0, pickableQty: 1, waitingQty: 0, cargoFee: 0, fulfilment });
    const place = { district: "Хан-Уул", khoroo: "5-р хороо", addressText: "12-р байр, 40 тоот" }, at = "2026-12-26T04:00:00.000Z";
    const order = { ...myOrder("PH-MOV111", 3), status: "ARRIVED", statusLabel: "Ирсэн", canChooseFulfilment: true, fulfilment: "DELIVERY", items: [item("a", "Ширээ", "DELIVERY"), item("b", "Аяга", "DELIVERY"), item("c", "Сандал", null)],
      delivery: { ...place, status: "ASSIGNED", scheduledDay: at, courierName: "Б. Болд" }, deliveries: [
        { id: "t1", stage: "given", chosenAt: at, givenAt: at, deliveredAt: null, courierName: "Б. Болд", ...place, items: [{ name: "Ширээ", qty: 1 }] },
        { id: "d1", stage: "chosen", chosenAt: at, givenAt: null, deliveredAt: null, courierName: null, ...place, items: [{ name: "Аяга", qty: 1 }] },
      ] };
    const account = { ...me, address: place };
    const server = { dynamic: ({ path: at }) => (at === "/orders/PH-MOV111" ? { body: { data: order } } : at === "/me" ? { body: { data: account } } : null) };
    const WARN = "Бэлдэж байгаа бараа ч энэ хаягаар очно", text = () => page.eval(() => document.body.innerText);
    await open(server, { path: "/t/PH-MOV111?choose=1", ...size });
    await page.waitFor("хүргүүлэх", () => { const e = [...document.querySelectorAll("button")].find((b) => b.innerText.startsWith("Хүргүүлнэ")); e?.click(); return Boolean(e); });
    await page.waitFor("хаяг", () => document.querySelector("textarea")?.value === "12-р байр, 40 тоот");
    assert.ok(!(await text()).includes(WARN), "ижил хаяг");
    await page.eval(() => { const e = document.querySelector("textarea"); e.focus(); e.setSelectionRange(e.value.length, e.value.length); });
    await page.type(", 2 орц");
    await page.text(WARN);
    const warned = await page.eval((title) => [...document.querySelectorAll("div")].findLast((e) => e.innerText?.startsWith(title) && e.innerText !== title).innerText.split("\n").at(-1), WARN);
    assert.equal(warned, "Аяга", "жолоочид гарсан бараа хуучин хаягаараа явна");
    await page.eval(() => [...document.querySelectorAll("button")].find((e) => e.innerText.trim() === "Баталгаажуулах").scrollIntoView({ block: "center" }));
    await shot(`moved-${size.width}`);
    assert.equal(page.requests.filter((r) => r.method === "POST").length, 0);
  });
}

const lines = () => page.eval(() => JSON.parse(localStorage.getItem("itgel.cart.v2")).map((line) => [line.name, line.qty]));
const button = (text) => page.waitFor(`товч «${text}»`, (t) => [...document.querySelectorAll("button")].some((e) => e.innerText.trim() === t && !e.disabled && !e.getAttribute("aria-busy")), text);
const setCart = (rows) => page.eval((next) => localStorage.setItem("itgel.cart.v2", JSON.stringify(next)), rows);
const cartRows = (...qty) => JSON.parse(cartOf(...products)["itgel.cart.v2"]).map((line, i) => ({ ...line, qty: qty[i] ?? 0 })).filter((line) => line.qty > 0);
const NEW_CART = "Өөрчилсөн сагсаараа захиалах";
/** Сагсаараа захиалга үүсгээд, төлбөр төлөлгүй буцаж ирнэ. `rows` — буцаж ирэхэд байх сагс. */
const orderAndReturn = async (server, rows, options) => {
  await open(server, options);
  await page.press(PAY);
  await arrive("PH-NEW1");
  if (rows) await setCart(rows);
  await page.goto("/cart");
};

test("цуцлагдсан захиалга мартагдаж, 5 даралтаар нэг шинэ захиалга үүснэ", async () => {
  const server = orderServer();
  await orderAndReturn(server);
  await page.text("«Хувцасны өлгүүр ба 1 бараа, 12-р сарын 20» захиалга");
  server.cancel("PH-NEW1");
  // Цуцлагдсан захиалгаа нээсэн ч сагс хоосрохгүй.
  for (const at of ["/success/PH-NEW1", "/t/PH-NEW1"]) {
    await page.goto(at);
    await page.text("Захиалга цуцлагдсан");
    assert.equal((await lines()).length, 2, at);
  }
  await page.goto("/cart");
  await button(PAY);
  assert.equal(await page.eval(() => document.body.innerText.includes("төлбөрөө хүлээж байна")), false);
  await page.press(PAY, 5);
  await arrive("PH-NEW2");
  assert.equal(server.orders.length, 2);
  assert.notEqual(posts()[0].key, posts()[1].key, "шинэ захиалга шинэ түлхүүртэй");
});

test("хугацаа нь дуусч устсан захиалга ч мартагдаж, сагс хэвээр шинээр захиална", async () => {
  const server = orderServer();
  await orderAndReturn(server, cartRows(2, 1));
  await button(NEW_CART);
  server.remove("PH-NEW1");
  await page.goto("/cart");
  await button(PAY);
  assert.deepEqual(await lines(), [["Хувцасны өлгүүр", 2], ["Аяга", 1]]);
  await page.press(PAY, 5);
  await arrive("PH-NEW2");
  assert.equal(server.orders.length, 2);
});

test("сагс нээлттэй байхад захиалга цуцлагдвал мэдэгдээд, дараагийн даралтаар шинээр захиална", async () => {
  const server = orderServer();
  await orderAndReturn(server);
  await button("Төлбөрөө үргэлжлүүлэх");
  server.cancel("PH-NEW1");
  await page.press("Төлбөрөө үргэлжлүүлэх");
  await page.text("«Хувцасны өлгүүр ба 1 бараа, 12-р сарын 20» захиалга цуцлагдсан байна");
  assert.equal(server.orders.length, 1, "хүн өөрөө дахин дарж шийднэ");
  server.net = "lost";
  await page.press(PAY);
  await page.text("холбогдож чадсангүй");
  server.net = "ok";
  await button(PAY);
  await page.press(PAY, 5);
  await arrive("PH-NEW2");
  assert.equal(server.orders.length, 2);
});

test("өөр газар төлөгдсөн захиалгын бараа л сагснаас хасагдана", async () => {
  const server = orderServer();
  await orderAndReturn(server, cartRows(1, 3));
  await page.text("«Хувцасны өлгүүр ба 1 бараа, 12-р сарын 20» захиалга төлөгдөөгүй байна");
  server.pay("PH-NEW1");
  await page.goto("/cart");
  await button(PAY);
  assert.deepEqual(await lines(), [["Аяга", 2]]);
  await page.press(PAY, 5);
  await arrive("PH-NEW2");
  assert.deepEqual(server.orders[1].items.map((row) => row.qty), [2]);
  assert.equal(server.orders.length, 2);
});

test("өмнөх захиалга өөр газар төлөгдсөн ч дэлгэц дээр бичсэн тэмдэглэл шинэ захиалгадаа явна", async () => {
  const server = orderServer();
  await orderAndReturn(server, cartRows(1, 3));
  await page.text("«Хувцасны өлгүүр ба 1 бараа, 12-р сарын 20» захиалга төлөгдөөгүй байна");
  await page.eval(() => document.querySelector("textarea").focus());
  await page.type("Орой залгана уу");
  server.pay("PH-NEW1");
  await page.press(NEW_CART);
  await page.text("төлөгдсөн байна. Барааг нь сагснаас хаслаа");
  assert.equal(await page.eval(() => document.querySelector("textarea").value), "Орой залгана уу");
  await page.press(PAY);
  await arrive("PH-NEW2");
  assert.equal(posts().at(-1).body.note, "Орой залгана уу");
});

test("төлбөр ороход зөвхөн тэр захиалгын мөр, тоо хасагдаж, дараа нэмсэн нь үлдэнэ", async () => {
  const server = orderServer();
  await orderAndReturn(server, cartRows(2, 1));
  await button(NEW_CART);
  await page.goto("/success/PH-NEW1");
  await page.text("Төлбөр хүлээж байна");
  server.pay("PH-NEW1");
  await page.eval(() => window.dispatchEvent(new Event("focus")));
  await page.text("Захиалга баталгаажлаа");
  await page.waitFor("сагс шинэчлэгдэх", () => JSON.parse(localStorage.getItem("itgel.cart.v2")).length === 1);
  assert.deepEqual(await lines(), [["Хувцасны өлгүүр", 1]]);
  await sleep(300);
  await page.goto("/t/PH-NEW1");
  await page.text("Захиалсан бараа");
  await page.goto("/success/PH-NEW1");
  await page.text("Захиалга баталгаажлаа");
  assert.deepEqual(await lines(), [["Хувцасны өлгүүр", 1]], "нэг захиалгыг хоёр удаа хасахгүй");
});

test("сагс өөрчлөгдсөн бол хоёр сонголт гарч, шинээр захиалахад нэг л захиалга нэмэгдэнэ", async () => {
  const server = orderServer();
  await orderAndReturn(server, cartRows(2, 1));
  await button(NEW_CART);
  await button("Өмнөх захиалгаа төлөх, 310,000₮");
  await page.text("Төлөхгүй бол захиалснаас хойш 12 цагийн дараа өөрөө цуцлагдана");
  // Өндөр болсон самбар лизингийн сонголтыг халхлахгүй: доош гүйлгэхэд бүтнээрээ харагдана.
  await page.waitFor("лизингийн сонголт самбарын дээр", () => {
    window.scrollTo(0, document.body.scrollHeight);
    const choice = [...document.querySelectorAll("button")].find((e) => e.innerText.includes("Лизингээр авах")).getBoundingClientRect();
    return choice.bottom <= document.querySelector(".page-bar").getBoundingClientRect().top;
  });
  server.net = "lost";
  await page.press(NEW_CART, 5);
  await page.text("холбогдож чадсангүй");
  server.net = "ok";
  await button(NEW_CART);
  await page.press(NEW_CART, 5);
  await arrive("PH-NEW2");
  assert.equal(server.orders.length, 2);
  const keys = posts().map((r) => r.key);
  assert.notEqual(keys[0], keys[1], "шинэ захиалга шинэ түлхүүртэй");
  assert.equal(new Set(keys.slice(1)).size, 1, "давталт ижил түлхүүртэй");
  assert.equal(server.orders[0].status, "NEW", "өмнөхийг бид цуцлахгүй");
  assert.deepEqual(page.requests.filter((r) => /cancel/.test(r.path) || r.method === "DELETE"), []);
});

test("сагс өөрчлөгдсөн ч өмнөх захиалгаа төлж болно", async () => {
  const server = orderServer();
  await orderAndReturn(server, cartRows(2, 1));
  await button(NEW_CART);
  await page.press("Өмнөх захиалгаа төлөх, 310,000₮", 5);
  await arrive("PH-NEW1");
  await page.text("310,000₮");
  assert.equal(server.orders.length, 1);
  // Тоогоо буцааж ижил болговол сонголт алга болно.
  await page.goto("/cart");
  await button(NEW_CART);
  await page.eval(() => [...document.querySelectorAll('[aria-label="Хасах"]')].find((e) => e.getClientRects().length && !e.disabled).click());
  await button("Төлбөрөө үргэлжлүүлэх");
});

test("хариу нь тасарсан захиалгыг олж, техникийн бичвэргүйгээр хоёр сонголт гаргана", async () => {
  const server = orderServer();
  server.net = "lost";
  await open(server);
  await page.press(PAY);
  await page.text("холбогдож чадсангүй");
  await setCart(cartRows(1, 2));
  await page.goto("/cart");
  server.net = "ok";
  await button(PAY);
  await page.press(PAY, 5);
  await button(NEW_CART);
  await button("Өмнөх захиалгаа төлөх, 310,000₮");
  assert.equal(server.orders.length, 1, "хүн сонгох хүртэл захиалга нэмэгдэхгүй");
  assert.doesNotMatch(await page.eval(() => document.body.innerText), /idempotency|key|ашиглагдсан/i);
  server.net = "lost";
  await page.press(NEW_CART, 5);
  await page.text("холбогдож чадсангүй");
  server.net = "ok";
  await button(NEW_CART);
  await page.press(NEW_CART, 5);
  await arrive("PH-NEW2");
  assert.equal(server.orders.length, 2);
});

/** Энэ нэртэй товчны төв. Дараа нь тэнд өөр товч гарч ирж болно. */
const spotOf = (name) => page.eval((text) => { const r = [...document.querySelectorAll("button")].filter((e) => e.getClientRects().length && e.innerText.trim() === text).at(-1).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, name);
const appears = (name) => page.waitFor(`«${name}» гарсан`, (text) => [...document.querySelectorAll("button")].some((e) => e.innerText.trim() === text), name);

for (const gap of [0, 150, 350]) {
  test(`давхар товшилт байранд нь дөнгөж гарч ирсэн өөр товчийг дарахгүй (${gap}мс)`, async () => {
    const server = orderServer();
    server.net = "lost";
    await open(server);
    await page.press(PAY);
    await page.text("холбогдож чадсангүй");
    await setCart(cartRows(1, 2));
    await page.goto("/cart");
    server.net = "ok";
    await button(PAY);
    await sleep(200);
    const finger = await spotOf(PAY), old = "Өмнөх захиалгаа төлөх, 310,000₮";
    await page.tap(finger);
    await appears(old);
    await sleep(gap);
    await page.tap(finger);
    await sleep(900);
    assert.equal(await path(), "/cart", "хуучин захиалгын төлбөр рүү санамсаргүй орохгүй");
    assert.equal(server.orders.length, 1);
    // Уншаад сонгосон хүнд хоёр товч хоёулаа ажиллана.
    await page.tap(await spotOf(old));
    await arrive("PH-NEW1");
  });
}

test("төлөх гэж байсан захиалга цуцлагдсан бол давхар товшилт шинэ захиалга үүсгэхгүй", async () => {
  const server = orderServer();
  await orderAndReturn(server, cartRows(1, 1));
  await button("Төлбөрөө үргэлжлүүлэх");
  await sleep(200);
  server.cancel("PH-NEW1");
  const finger = await spotOf("Төлбөрөө үргэлжлүүлэх");
  await page.tap(finger);
  await appears(PAY);
  await page.tap(finger);
  await sleep(900);
  assert.equal(server.orders.length, 1);
  assert.equal(await path(), "/cart");
  await page.press(PAY);
  await arrive("PH-NEW2");
});

test("бараа нь өөрийнх нь захиалгад нөөцлөгдсөн бол тайлбарлаж, тэр захиалга руу оруулна", async () => {
  const server = orderServer();
  const create = server.routes["POST /orders"];
  let holds = false;
  const routes = {
    "POST /cart/quote": () => ({ body: { data: holds ? [{ productId: CUP, selections: {}, available: false, price: null, stock: null }] : [] } }),
    "POST /orders": (body, request) => (holds ? { status: 409, body: { error: { code: "CONFLICT", message: "\"Аяга\" таны төлөөгүй «Хувцасны өлгүүр ба 1 бараа» захиалгад нөөцлөгдсөн байна. Тэр захиалгаа төлнө үү.", details: { code: "HELD_BY_OWN_ORDER", orderCode: "PH-NEW1" } } } } : create(body, request)),
  };
  await open(server, { routes });
  await page.press(PAY);
  await arrive("PH-NEW1");
  holds = true;
  // Ижил сагс: нөөцлөгдсөн бараа нь саад болохгүй, төлбөрөө үргэлжлүүлнэ.
  await page.goto("/cart");
  await button("Төлбөрөө үргэлжлүүлэх");
  await page.press("Төлбөрөө үргэлжлүүлэх", 5);
  await arrive("PH-NEW1");
  await setCart(cartRows(2, 1));
  await page.goto("/cart");
  await page.text("«Хувцасны өлгүүр ба 1 бараа, 12-р сарын 20» захиалгад тань нөөцлөгдсөн");
  await button(NEW_CART);
  await page.press(NEW_CART, 5);
  await page.waitFor("тайлбар", () => document.querySelector("[role=alert]")?.innerText.includes("«Хувцасны өлгүүр ба 1 бараа» захиалгад нөөцлөгдсөн байна. Тэр захиалгаа төлнө үү. Үлдсэн бараагаа тусад нь захиална уу."));
  assert.equal(server.orders.length, 1);
  await page.eval(() => document.querySelector("[role=alert] a").click());
  await arrive("PH-NEW1");
});

test("доод самбар сонгосон төлбөрийн хэлбэрийг хэлж, дарахад тэр хэсэг рүү гүйлгэнэ", async () => {
  await open(orderServer(), { height: 640 });
  await button(PAY);
  const seen = () => page.eval(() => { const r = [...document.querySelectorAll("h2")].find((e) => e.innerText === "Төлбөрийн хэлбэр").getBoundingClientRect(); return r.top >= 0 && r.bottom < innerHeight - 100; });
  assert.equal(await seen(), false, "эхэндээ харагдахгүй байгаа");
  await page.eval(() => window.scrollTo(0, 0));
  await page.eval(() => [...document.querySelectorAll(".page-bar button")].find((e) => /^Төлбөр: QPay/.test(e.innerText)).click());
  await page.waitFor("төлбөрийн хэлбэр дэлгэц дээр", () => { const r = [...document.querySelectorAll("h2")].find((e) => e.innerText === "Төлбөрийн хэлбэр").getBoundingClientRect(); return r.top >= 0 && r.bottom < innerHeight - 100; });
  await page.eval(() => [...document.querySelectorAll("button")].find((e) => e.innerText.includes("Лизингээр авах")).click());
  await page.waitFor("лизинг", () => [...document.querySelectorAll(".page-bar button")].some((e) => /^Төлбөр: Лизинг/.test(e.innerText)));
});

const BANKS = ["Хаан банк", "Голомт банк", "Худалдаа хөгжлийн банк", "Төрийн банк", "Хас банк", "Капитрон банк", "Богд банк", "Ариг банк", "Мост мони", "Чингис хаан банк", "Үндэсний хөрөнгө оруулалтын банк", "М банк"];
const slowly = (answer, ms) => async (...args) => ({ ...(await answer(...args)), delay: ms });

for (const [name, size] of [["утсан", { width: 390, height: 844 }], ["компьютер", { width: 1280, height: 900 }], ["том таблет", { width: 1280, height: 900, touch: true }], ["босоо таблет", { width: 820, height: 1180, touch: true }]]) {
  test(`төлбөрийн хуудас ${name} дээр ачаалах үедээ үсрэхгүй`, async () => {
    const order = { ...myOrder("PH-PAY111", 0), ...UNPAID, items: [{ id: "a", productId: "a", roundId: "a", name: "Хувцасны өлгүүр тавиур", qty: 1, total: 285000, selections: { Өнгө: "Хар" }, cancelled: false, itemStatus: "waiting" }] };
    const dynamic = ({ path: at }) => {
      if (at === "/orders/PH-PAY111") return { delay: 700, body: { data: order } };
      if (at.startsWith("/orders/PH-PAY111")) return { delay: 1_300, body: { data: { invoiceId: "INV", qrText: "qr", qrImage: null, shortUrl: "https://qpay.mn/s", urls: BANKS.map((bank) => ({ name: bank, description: bank, logo: null, link: `app://${bank}` })), amount: 285000, createdAt: null } } };
      return null;
    };
    const base = shopApi();
    page = await chrome.newPage({ origin: web.origin, storage: SHOPPER, ...size, api: (request) => dynamic(request) ?? slowly(base, { "/me": 500, "/store": 900 }[request.path] ?? 200)(request) });
    page.slowScripts = 250;
    await page.goto("/success/PH-PAY111");
    await page.text("Төлбөр шалгах");
    await page.waitFor("нэхэмжлэл", () => !document.querySelector("[data-qr-waiting]") && document.body.innerText.includes("Банкны апп-аараа"));
    await sleep(500);
    const cls = await page.eval(() => new Promise((done) => {
      let sum = 0;
      new PerformanceObserver((list) => { for (const entry of list.getEntries()) if (!entry.hadRecentInput) sum += entry.value; }).observe({ type: "layout-shift", buffered: true });
      setTimeout(() => done(sum), 100);
    }));
    assert.ok(cls < 0.05, `CLS ${cls.toFixed(3)}`);
  });
}

test("бүтэн төлсөн, ажилтан баталгаажуулаагүй захиалга бүх хэсэгт нэг мөр харагдана", async () => {
  const progress = ["Захиалсан", "Баталгаажсан", "Замд", "Ирсэн", "Олгосон"].map((label, i) => ({ key: ["placed", "confirmed", "transit", "arrived", "handed"][i], label, reached: i <= 1, current: i === 1 }));
  const step = (key, status, at) => ({ key, label: key, status, at, estimatedAt: null });
  const base = myOrder("PH-PAID11", 1);
  const order = {
    ...base, status: "NEW", statusLabel: "Төлсөн", itemCount: 3, items: [{ id: "a", productId: "a", roundId: "a", name: "Ширээ", qty: 3, total: 285000, selections: {}, cancelled: false, itemStatus: "waiting" }], nextAction: { ...base.nextAction, progress },
    timeline: [step("placed", "done", "2026-12-20T04:00:00.000Z"), step("confirmed", "current", null), step("in_transit", "pending", null), step("arrived", "pending", null)],
  };
  await open({ dynamic: ({ path: at }) => (at === "/orders/PH-PAID11" ? { body: { data: order } } : null), routes: { "GET /me/orders": () => ({ body: { data: [order], meta: { totalSpent: 0, activeCount: 1 } } }) } }, { path: "/t/PH-PAID11" });
  await page.waitFor("гарчиг", () => document.querySelector("h1")?.innerText === "Төлбөр баталгаажсан");
  const text = await page.eval(() => document.querySelector("main").innerText);
  assert.doesNotMatch(text, /баталгаажина|Төлөх/);
  assert.equal(await page.eval(() => document.querySelector('ol[aria-label="Явц"] [aria-current]').innerText.trim() || "Баталгаажсан"), "Баталгаажсан");
  await page.goto("/t");
  await page.waitFor("захиалсан", () => document.querySelector('section[aria-label="Захиалсан"]')?.innerText.includes("Ширээ"));
  assert.doesNotMatch(await page.eval(() => document.querySelector("main").innerText), /Төлөх|Төлбөр хүлээж/);
});

test("захиалгын бүх хуудас, жагсаалтад барааны зураг гарна", async () => {
  const image = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='9' height='9'/%3E";
  const item = (id, more) => ({ id, productId: id, roundId: id, name: `Бараа ${id}`, image, qty: 1, total: 1000, selections: {}, cancelled: false, itemStatus: "waiting", cargoFee: 0, fulfilment: null, ...more });
  const here = { itemStatus: "arrived", arrivedQty: 1, pickableQty: 1, waitingQty: 0 };
  const pay = { ...myOrder("PH-PAY111", 0), ...UNPAID, items: [item("a")] };
  const done = { ...myOrder("PH-PAID11", 1), items: [item("a"), item("b", { image: null })] };
  const arrived = { ...myOrder("PH-ARR111", 3), status: "ARRIVED", canChooseFulfilment: true, items: [item("a", here)] };
  const all = [pay, done, arrived];
  const server = { dynamic: ({ path: at }) => {
    const order = all.find((row) => at === `/orders/${row.code}`);
    if (order) return { body: { data: order } };
    return at.startsWith("/orders/") ? { body: { data: { invoiceId: "I", qrText: "qr", qrImage: null, shortUrl: null, urls: [], amount: 1000, createdAt: null } } } : null;
  } };
  await open(server, { routes: { "GET /me/orders": () => ({ body: { data: all, meta: { totalSpent: 0, activeCount: 3 } } }) } });
  for (const [at, wanted] of [["/success/PH-PAY111", 1], ["/success/PH-PAID11", 1], ["/t/PH-PAID11", 1], ["/t/PH-ARR111?choose=1", 1], ["/t", 3]]) {
    await page.goto(at);
    await page.waitFor(`${at}: ${wanted} зураг`, (src, n) => [...document.querySelectorAll("main img")].filter((e) => e.getAttribute("src") === src && e.getClientRects().length).length === n, image, wanted);
  }
});

test("өөрөө авахаар сонгосон хүн каргогоо захиалгын хуудаснаасаа QPay-ээр төлнө; товч дартал нэхэмжлэл үүсэхгүй", async () => {
  const item = { id: "a", productId: "a", roundId: "a", name: "Ширээ", qty: 1, total: 100000, selections: {}, cancelled: false, itemStatus: "arrived", arrivedQty: 1, pickableQty: 1, waitingQty: 0, cargoFee: 10000, fulfilment: "PICKUP" };
  const order = { ...myOrder("PH-PICK11", 3), status: "ARRIVED", paymentState: "PARTIAL", subtotal: 100000, paidAmount: 100000, refundedAmount: 0, dueAmount: 10000, cargoFee: 10000, unpaidCargoFee: 10000, fulfilment: "PICKUP", canChooseFulfilment: false, items: [item] };
  await open({ dynamic: ({ path: at }) => (at === "/orders/PH-PICK11" ? { body: { data: order } } : at.startsWith("/orders/") ? { body: { data: { invoiceId: "I", qrText: "qr", qrImage: null, shortUrl: null, urls: [], amount: 10000, createdAt: null } } } : null) }, { path: "/t/PH-PICK11" });
  await page.text("Үлдэгдэл 10,000₮");
  await page.text("Карго, хураамжаа QPay-ээр төлнө, эсвэл дэлгүүрт карт, бэлнээр төлж болно.");
  await sleep(400);
  assert.deepEqual(page.requests.filter((r) => r.path.includes("qpay")), []);
  await page.press("QPay-ээр төлөх", 5);
  await page.text("Банкны апп-аараа уншуулна уу");
  assert.equal(page.requests.filter((r) => r.method === "POST" && r.path === "/orders/PH-PICK11/qpay/invoice").length, 1);
});

for (const size of [{ width: 390, height: 844 }, { width: 1280, height: 900 }]) {
  test(`${size.width}: өөрөө очиж авахад дэлгүүрт карт, бэлнээр төлж болохыг хэлнэ; хүргүүлэхэд хэлэхгүй`, async () => {
    const item = { id: "a", productId: "a", roundId: "a", name: "Ширээ", qty: 1, total: 100000, selections: {}, cancelled: false, itemStatus: "arrived", arrivedQty: 1, pickableQty: 1, waitingQty: 0, cargoFee: 10000, fulfilment: null };
    const order = { ...myOrder("PH-CRG111", 3), status: "ARRIVED", subtotal: 100000, paidAmount: 100000, dueAmount: 0, cargoFee: 10000, canChooseFulfilment: true, items: [item] };
    await open({ dynamic: ({ path: at }) => (at === "/orders/PH-CRG111" ? { body: { data: order } } : null) }, { path: "/t/PH-CRG111?choose=1", ...size });
    const COUNTER = "эсвэл дэлгүүрт карт, бэлнээр төлж болно";
    await page.text(COUNTER);
    await page.eval(() => [...document.querySelectorAll("button")].find((e) => e.innerText.trim() === "Баталгаажуулах").scrollIntoView({ block: "center" }));
    if (process.env.SHOTS) (await import("node:fs")).writeFileSync(`${process.env.SHOTS}/pickup-text-${size.width}.png`, await page.screenshot());
    await page.waitFor("хүргүүлэх", () => { const e = [...document.querySelectorAll("button")].find((b) => b.innerText.startsWith("Хүргүүлнэ")); e?.click(); return Boolean(e); });
    await page.waitFor("хүргэлтэд хэлэхгүй", (text) => !document.body.innerText.includes(text), COUNTER);
    assert.equal(await page.eval(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
    // Очиж авахаар сонгосны дараах захиалгын хуудас.
    Object.assign(order, { canChooseFulfilment: false, fulfilment: "PICKUP", dueAmount: 10000, unpaidCargoFee: 10000, paymentState: "PARTIAL", items: [{ ...item, fulfilment: "PICKUP" }] });
    await page.goto("/t/PH-CRG111");
    await page.text(COUNTER);
    if (process.env.SHOTS) (await import("node:fs")).writeFileSync(`${process.env.SHOTS}/pickup-due-${size.width}.png`, await page.screenshot());
  });
}

test("төлсний дараа хуудсаа дахин ачаалахад шинэ QR биш, төлөгдсөн захиалга харагдана", async () => {
  const order = { ...myOrder("PH-LATE11", 0), status: "NEW", paymentState: "UNPAID", subtotal: 50000, paidAmount: 0, dueAmount: 50000, items: [{ id: "a", productId: "a", roundId: "a", name: "Ширээ", qty: 1, total: 50000, selections: {}, cancelled: false, itemStatus: "waiting" }] };
  await open({ dynamic: ({ method, path: at }) => {
    if (at === "/orders/PH-LATE11") return { body: { data: order } };
    if (method === "POST" && at.endsWith("/qpay/invoice")) {
      Object.assign(order, { status: "CONFIRMED", statusLabel: "Баталгаажсан", paymentState: "PAID", paidAmount: 50000, dueAmount: 0 });
      return { status: 409, body: { error: { code: "CONFLICT", message: "Таны төлбөр орсон байна.", details: { code: "QPAY_PAYMENT_RECORDED" } } } };
    }
    return null;
  } }, { path: "/success/PH-LATE11" });
  // Ачаалж дуусаагүй хуудсанд ч «төлөх хэсэг алга» тул эцсийн дэлгэц гарахыг хүлээнэ.
  await page.text("Захиалга баталгаажлаа");
  assert.equal(await page.eval(() => /Банкны апп-аараа|Дахин оролдох/.test(document.body.innerText)), false, "төлөх хэсэг алга");
  await sleep(500);
  const asked = page.requests.filter((r) => r.path.startsWith("/orders/PH-LATE11"));
  assert.equal(asked.filter((r) => r.path.endsWith("/qpay/invoice")).length, 1);
  assert.ok(asked.filter((r) => r.path === "/orders/PH-LATE11").length >= 2, "захиалга дахин уншигдсан");
});

test("ажилтан захиалгыг засахад QR нь шинэ дүнгээр гарна: QR үүсэх зуур ч, нээлттэй байхад ч", async () => {
  const order = { ...myOrder("PH-EDIT11", 0), status: "NEW", paymentState: "UNPAID", subtotal: 50000, paidAmount: 0, dueAmount: 50000, items: [{ id: "a", productId: "a", roundId: "a", name: "Ширээ", qty: 1, total: 50000, selections: {}, cancelled: false, itemStatus: "waiting", arrivedQty: 0, pickableQty: 0, waitingQty: 1 }] };
  const change = (dueAmount) => Object.assign(order, { subtotal: dueAmount, dueAmount });
  let made = 0, open1 = null;
  await open({ dynamic: ({ method, path: at }) => {
    if (at === "/orders/PH-EDIT11") return { body: { data: { ...order } } };
    if (method === "POST" && at.endsWith("/qpay/invoice")) {
      made += 1;
      if (made === 1) { change(70000); return { status: 409, body: { error: { code: "CONFLICT", message: "Захиалгын дүн энэ хооронд өөрчлөгдсөн.", details: { code: "ORDER_CHANGED" } } } }; }
      open1 = `INV-${made}`;
      return { status: 201, body: { data: { invoiceId: open1, qrText: "qr", qrImage: null, shortUrl: null, urls: [], amount: order.dueAmount, createdAt: null } } };
    }
    if (at.endsWith("/qpay/verify")) return { body: { data: { paid: false, paidAmount: 0, invoiceId: open1 } } };
    return null;
  } }, { path: "/success/PH-EDIT11" });
  await page.waitFor("70,000-ийн QR", () => document.body.innerText.includes("70,000") && document.body.innerText.includes("Банкны апп-аараа"));
  assert.equal(made, 2);
  // QR нээлттэй байхад засагдсан: банкны аппаас буцаж ирэхэд шинэ дүн, шинэ QR.
  change(90000);
  open1 = null;
  await page.eval(() => window.dispatchEvent(new Event("focus")));
  await page.waitFor("90,000-ийн QR", () => document.body.innerText.includes("90,000") && document.body.innerText.includes("Банкны апп-аараа"));
  assert.equal(made, 3);
});
