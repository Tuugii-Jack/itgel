/** Сагс → захиалга. Хэдэн удаа дарсан, сүлжээ хаана тасарсан ч нэг л захиалга үүснэ. Эхлээд `npm run build`. */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { after, afterEach, before, test } from "node:test";
import { launchChrome, sleep } from "../helpers/chrome.mjs";
import { copyBuild, startNext } from "../helpers/nextServer.mjs";
import { authServer, cartOf, CUP, me, myOrder, orderServer, products, shopApi, SHOPPER, store } from "./shop.mjs";

const PAY = "QPay-ээр төлөх";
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
    await page.text(net === "lost" ? "Захиалга тань үүссэн байна." : "холбогдож чадсангүй");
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
  await page.text("Захиалга тань үүссэн байна.");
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
  await page.text("Төлбөр төлөгдөөгүй байна");
  await page.text("Төлмөгц энэ бараа «Миний захиалга» руу орно.");
  await page.press(PAY, 5);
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

const UNPAID = { code: "PH-PAY111", status: "NEW", statusLabel: "Төлөөгүй", paymentState: "UNPAID", paidAmount: 0, subtotal: 285000, dueAmount: 285000 };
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
      return { body: { data: { paid: server.order.dueAmount === 0, paidAmount: server.order.paidAmount, invoiceId: "INV" } } };
    }
    if (server.gone) return { status: 404, body: { error: { code: "NOT_FOUND", message: "Захиалга олдсонгүй." } } };
    return { body: { data: server.order } };
  };
  server.pay = () => { server.order = { ...server.order, status: "CONFIRMED", paymentState: "PAID", paidAmount: 285000, dueAmount: 0 }; };
  return server;
};

test("төлбөр орохыг хуудас өөрөө мэднэ: «Төлбөр орлоо, баярлалаа»", async () => {
  const items = products.map((p) => ({ id: p.id, productId: p.productId, roundId: p.id, name: p.name, qty: 1, total: p.price, selections: {}, cancelled: false, itemStatus: "waiting" }));
  const server = payServer({ ...myOrder("PH-PAY111", 0), ...UNPAID, items });
  await open(server, { path: "/success/PH-PAY111" });
  await page.text("Төлбөр хүлээж байна");
  await page.text("Хаан банк");
  await sleep(300);
  assert.equal(server.invoices, 1, "нэг QR нэг л удаа үүснэ");
  // Төлөөгүй байхад шалгавал тодорхой хариу өгнө.
  await page.press("Төлбөр шалгах");
  await page.text("Төлбөр хараахан ирээгүй байна");
  // Банкны апп руу гараад төлж, буцаж ирэв: товч дарахгүй.
  server.pay();
  const before = page.requests.length;
  await page.eval(() => window.dispatchEvent(new Event("focus")));
  await page.text("Төлбөр орлоо, баярлалаа");
  // Захиалга серверт аль хэдийн бүртгэгдсэн: шалгасан, захиалгаа уншсан хоёроос өөр хүсэлт хэрэггүй.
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
    await page.text("Төлбөр орлоо, баярлалаа");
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
    const order = { ...myOrder("PH-PAID11", 1), subtotal: 200000, paidAmount: 200000, items: [item("a", "Модон ор"), item("b", "Аяга", { arrivedQty: 1, itemStatus: "arrived" }), item("c", "Зуух", { onTheWay: true })] };
    Object.assign(order.nextAction, { etaFrom: "2027-01-10T04:00:00.000Z", etaTo: "2027-01-14T04:00:00.000Z" });
    await open({ dynamic: ({ path: at }) => (at === "/orders/PH-PAID11" ? { body: { data: order } } : null) }, { path: "/success/PH-PAID11", ...size });
    await page.text("Төлбөр орлоо, баярлалаа");
    const text = await page.eval(() => document.querySelector("main").innerText);
    for (const words of ["200,000₮ төлсөн.", "Бараагаа авахдаа утасны дугаар, нэрээ хэлнэ.", "Модон ор", "1-р сарын 10-14-нд ирнэ.", "Аяга", "Бэлэн байна.", "Зуух", "Замд. Ирэхэд SMS очно."]) assert.ok(text.includes(words), words);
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

test("лизингээр захиалсны дараа шинэ сагсанд лизинг, тэмдэглэл сонгоотой үлдэхгүй", async () => {
  const server = orderServer();
  await open(server);
  await page.waitFor("тэмдэглэл", () => !!document.querySelector("textarea"));
  await page.eval(() => document.querySelector("textarea").focus());
  await page.type("Орой 6-аас хойш");
  await page.eval(() => [...document.querySelectorAll("button")].find((e) => e.innerText.includes("Лизингээр авах")).click());
  await page.text("Барааны үнэ, дараа хувааж төлнө");
  await page.press(PAY);
  await arrive("PH-NEW1");
  assert.deepEqual([server.orders[0].isLeasing, posts()[0].body.note], [true, "Орой 6-аас хойш"]);
  server.pay("PH-NEW1");
  await setCart(cartRows(0, 1));
  await page.goto("/cart");
  await page.text("Төлбөр: QPay");
  assert.equal(await page.eval(() => document.querySelector("textarea").value), "");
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
    return { delay: 300, body: { data: { orders: [{ code: order.code, toPay: 0, account: "SHOP", canChooseFulfilment: false }] } } };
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
  const submit = (times = 1) => page.eval((n) => { const e = [...document.querySelectorAll(".page-bar button")].find((b) => b.innerText.trim() === "Хүргүүлнэ"); for (let i = 0; i < n; i += 1) e.click(); }, times);
  await submit();
  await page.waitFor("алдаа", () => document.querySelector("[role=alert]")?.innerText.trim());
  assert.equal(await page.eval(() => document.querySelector("textarea").value), "12-р байр, 40 тоот");
  broken = false;
  await page.waitFor("товч дахин идэвхтэй", () => [...document.querySelectorAll(".page-bar button")].some((b) => b.innerText.trim() === "Хүргүүлнэ" && !b.disabled && !b.getAttribute("aria-busy")));
  await submit(5);
  await page.text("Хүргэлтээр очно");
  const sent = page.requests.filter((r) => r.path === "/me/goods/fulfilment");
  assert.equal(sent.length, 2, "тасарсан нэг, амжилттай нэг");
  assert.deepEqual(sent[1].body, { type: "DELIVERY", itemIds: ["a", "b"], payMethod: "QPAY", district: "Хан-Уул", khoroo: "5-р хороо", address: "12-р байр, 40 тоот" });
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
    const order = { ...myOrder("PH-MOV111", 3), status: "ARRIVED", statusLabel: "Ирсэн", canChooseFulfilment: true, fulfilment: "DELIVERY", items: [item("a", "Ширээ", "DELIVERY"), item("b", "Аяга", "DELIVERY"), item("c", "Сандал", null)], withCourier: { a: 1 },
      delivery: { ...place, status: "ASSIGNED", scheduledDay: at, courierName: "Б. Болд" }, deliveries: [
        { id: "t1", stage: "given", chosenAt: at, givenAt: at, deliveredAt: null, courierName: "Б. Болд", ...place, items: [{ name: "Ширээ", qty: 1 }] },
        { id: "d1", stage: "chosen", chosenAt: at, givenAt: null, deliveredAt: null, courierName: null, ...place, items: [{ name: "Аяга", qty: 1 }] },
      ] };
    const account = { ...me, address: place };
    const server = { dynamic: ({ path: at }) => (at === "/orders/PH-MOV111" ? { body: { data: order } } : at === "/me" ? { body: { data: account } } : null) };
    const WARN = "Бэлдэж байгаа бараа ч энэ хаягаар очно", text = () => page.eval(() => document.body.innerText);
    await open(server, { path: "/t/PH-MOV111?choose=1", ...size });
    await page.waitFor("хүргүүлэх", () => { const e = [...document.querySelectorAll("button")].find((b) => b.innerText.startsWith("Хүргүүлнэ")); e?.click(); return Boolean(e); });
    await page.text("Хан-Уул, 5-р хороо, 12-р байр, 40 тоот");
    assert.ok(!(await text()).includes(WARN), "ижил хаяг");
    await page.press("Солих");
    await page.waitFor("хаяг", () => document.querySelector("textarea")?.value === "12-р байр, 40 тоот");
    await page.eval(() => { const e = document.querySelector("textarea"); e.focus(); e.setSelectionRange(e.value.length, e.value.length); });
    await page.type(", 2 орц");
    await page.text(WARN);
    const warned = await page.eval((title) => [...document.querySelectorAll("div")].findLast((e) => e.innerText?.startsWith(title) && e.innerText !== title).innerText.split("\n").at(-1), WARN);
    assert.equal(warned, "Аяга", "жолоочид гарсан бараа хуучин хаягаараа явна");
    await page.eval(() => [...document.querySelectorAll("button")].find((e) => e.innerText.trim() === "Солих" || e.innerText.trim() === "Хүргүүлнэ").scrollIntoView({ block: "center" }));
    await shot(`moved-${size.width}`);
    assert.equal(page.requests.filter((r) => r.method === "POST").length, 0);
  });
}

const lines = () => page.eval(() => JSON.parse(localStorage.getItem("itgel.cart.v2")).map((line) => [line.name, line.qty]));
const button = (text) => page.waitFor(`товч «${text}»`, (t) => [...document.querySelectorAll("button")].some((e) => e.innerText.trim() === t && !e.disabled && !e.getAttribute("aria-busy")), text);
const setCart = (rows) => page.eval((next) => localStorage.setItem("itgel.cart.v2", JSON.stringify(next)), rows);
const cartRows = (...qty) => JSON.parse(cartOf(...products)["itgel.cart.v2"]).map((line, i) => ({ ...line, qty: qty[i] ?? 0 })).filter((line) => line.qty > 0);
/** Сагсаараа захиалга үүсгээд, төлбөр төлөлгүй буцаж ирнэ. `rows` — буцаж ирэхээс өмнө сагсанд шинээр нэмсэн. */
const orderAndReturn = async (server, rows, options) => {
  await open(server, options);
  await page.press(PAY);
  await arrive("PH-NEW1");
  if (rows) await setCart(rows);
  await page.goto("/cart");
  await page.text("Төлбөр төлөгдөөгүй байна");
};
const unpaidBox = () => page.eval(() => document.querySelector('section[aria-label="Төлөөгүй бараа"]')?.innerText ?? "");
/** Доод самбарт харагдаж байгаа төлөх дүн. */
const total = (text) => page.waitFor(`төлөх дүн ${text}`, (t) => [...document.querySelectorAll(".page-bar dd")].at(-1)?.innerText === t, text);
const trash = (name) => page.waitFor(`${name} хасах`, (n) => { const e = document.querySelector(`button[aria-label="${n} хасах"]`); e?.click(); return Boolean(e); }, name);

test("захиалга үүсмэгц бараа нь хөтчийн сагснаас төлөөгүй захиалга болж шилжинэ: нэг бараа хоёр мөр болохгүй", async () => {
  const server = orderServer();
  await orderAndReturn(server);
  assert.deepEqual(await lines(), []);
  const box = await unpaidBox();
  for (const words of ["Хувцасны өлгүүр", "Аяга", "285,000₮", "25,000₮"]) assert.equal(box.split(words).length, 2, words);
  assert.doesNotMatch(await page.eval(() => document.querySelector("main").innerText), /Өөрчилсөн сагс|Өмнөх захиалга|Баталгаажсан/);
  await total("310,000₮");
  // Цэсний тоонд төлөөгүй бараа орно.
  await page.waitFor("сагсны тоо", () => [...document.querySelectorAll('a[href="/cart"]')].some((e) => /2/.test(e.innerText)));
});

test("өөр төхөөрөмж дээр: хөтчийн сагс хоосон ч төлөөгүй бараа гарч, шууд төлж болно", async () => {
  const server = orderServer();
  server.orders.push({ ...myOrder("PH-DEV111", 0), ...UNPAID, code: "PH-DEV111", items: [{ id: "x", productId: "x", roundId: "x", name: "Модон ор", qty: 2, total: 285000, selections: { Өнгө: "Хар" }, cancelled: false, itemStatus: "waiting" }] });
  await open(server, { storage: { ...SHOPPER } });
  await page.text("Модон ор");
  assert.match(await unpaidBox(), /Хар/);
  assert.equal(await page.eval(() => document.querySelector('[aria-label="Модон ор, тоо ширхэг"] [aria-live]').innerText), "2");
  assert.equal(await page.eval(() => document.querySelectorAll("textarea").length), 0, "үүссэн захиалгад тэмдэглэл нэмэгдэхгүй");
  await page.press(PAY, 5);
  await arrive("PH-DEV111");
  assert.deepEqual(posts(), []);
});

test("нэвтрээгүй, хоосон сагс: нэвтэрвэл төлөөгүй бараа гарахыг хэлнэ", async () => {
  const auth = authServer();
  page = await chrome.newPage({ origin: web.origin, api: shopApi(auth.routes), external: auth.external });
  await page.goto("/cart");
  await page.text("төлөөгүй бараа нэвтэрмэгц энд гарна");
  await page.press("Нэвтрэх");
  await page.text("Утасны дугаар");
});

test("шинэ бараа, төлөөгүй захиалга хоёр хамт: нэг товчоор бүгдийг төлнө", async () => {
  const server = orderServer();
  await orderAndReturn(server, cartRows(0, 2));
  await total("360,000₮");
  await page.press(PAY, 5);
  await arrive("PH-NEW2");
  assert.equal(await page.eval(() => location.search), "?also=PH-NEW1");
  assert.deepEqual([server.orders.length, server.orders[1].items.map((row) => row.qty), await lines()], [2, [2], []]);
  // Хоёул дэлгүүрийн данстай: нэг QR, нийт дүнгээр.
  await page.text("2 захиалга, нэг QR-аар");
  await page.text("Банкны апп-аараа уншуулна уу");
  assert.deepEqual(server.qrs.map((qr) => [qr.codes, qr.amount]), [[["PH-NEW2", "PH-NEW1"], 360000]]);
  assert.ok(!(await page.eval(() => document.body.innerText)).includes("тусдаа төлбөр"));
  server.payQr(server.qrs[0]);
  await page.eval(() => window.dispatchEvent(new Event("focus")));
  await page.text("Төлбөр орлоо, баярлалаа");
  assert.deepEqual(server.orders.map((row) => row.dueAmount), [0, 0]);
});

test("цуцлагдсан, хугацаа нь дуусч устсан захиалга сагснаас алга болно; шинэ бараа хэвээр", async () => {
  const server = orderServer();
  await orderAndReturn(server, cartRows(0, 1));
  await total("335,000₮");
  server.cancel("PH-NEW1");
  // Нээлттэй байхад нь цуцлагдсан: харсан дүнгээс өөр дүн төлүүлэхгүй.
  await page.press(PAY);
  await page.text("Сагс өөрчлөгдсөн байна. Бараа, дүнгээ шалгаад дахин дарна уу.");
  assert.equal(await path(), "/cart");
  assert.equal(server.orders.length, 2, "шинэ бараа нь захиалга болсон");
  await total("25,000₮");
  await sleep(700);
  await page.press(PAY, 5);
  await arrive("PH-NEW2");
  assert.equal(server.orders.length, 2);
});

test("админы шивсэн захиалгыг бүхэлд нь хасах: асууж байж цуцална; болих, давхар дарах", async () => {
  const server = orderServer();
  await orderAndReturn(server);
  server.orders[0].typed = true;
  await page.goto("/cart");
  await trash("Хувцасны өлгүүр ба 1 бараа");
  await page.text("Энэ 2 барааг хамт хасах уу?");
  await page.press("Үгүй");
  assert.deepEqual(server.taken, []);
  await trash("Хувцасны өлгүүр ба 1 бараа");
  await page.press("Тийм, хасах", 5);
  await page.text("Сагс хоосон байна");
  assert.deepEqual(server.taken, ["PH-NEW1"]);
});

test("хасах гэж байтал төлбөр нь орчихсон бол хасахгүй, тайлбарлана", async () => {
  const server = orderServer();
  await orderAndReturn(server, cartRows(0, 1));
  server.refuse = { message: "Төлбөр тань орсон байна. Бараа «Миний захиалга» руу орлоо.", effect: () => server.pay("PH-NEW1") };
  await trash("Хувцасны өлгүүр");
  await page.text("Төлбөр тань орсон байна.");
  await page.waitFor("төлөгдсөн бараа сагсанд үлдэхгүй", () => !document.querySelector('section[aria-label="Төлөөгүй бараа"]'));
  await total("25,000₮");
});

for (const size of [{ width: 390, height: 844 }, { width: 1280, height: 900 }]) {
  test(`${size.width}: төлөөгүй захиалгын нэг барааг хасахад үлдсэн нь энгийн мөр болно; тоо −/+; нэг товчоор дахин захиална`, async () => {
    const server = orderServer();
    await orderAndReturn(server, null, size);
    await total("310,000₮");
    if (process.env.SHOTS) writeFileSync(`${process.env.SHOTS}/unpaid-${size.width}.png`, await page.screenshot());
    server.delay = 200;
    await page.eval(() => { const e = document.querySelector('button[aria-label="Аяга хасах"]'); for (let i = 0; i < 5; i += 1) e.click(); });
    await total("285,000₮");
    server.delay = 0;
    assert.equal(page.requests.filter((r) => r.method === "PATCH").length, 1, "5 даралт нэг хүсэлт");
    assert.deepEqual([server.orders[0].status, await unpaidBox(), await lines(), server.lines.map((line) => [line.name, line.qty])], ["CANCELLED", "", [], [["Хувцасны өлгүүр", 1]]]);
    // Нэмсэн нь хөтчид, хассан нь серверт: хоёр газрын ширхэг нэг мөрөнд.
    const step = (name) => page.eval((label) => [...document.querySelectorAll(`[aria-label="Хувцасны өлгүүр, тоо ширхэг"] button[aria-label="${label}"]`)].find((e) => e.getClientRects().length).click(), name);
    await step("Нэмэх");
    await step("Нэмэх");
    await total("855,000₮");
    assert.deepEqual([await lines(), server.lines.map((line) => line.qty)], [[["Хувцасны өлгүүр", 2]], [1]]);
    await step("Хасах");
    await total("570,000₮");
    await page.waitFor("цэсний тоо", () => [...document.querySelectorAll('a[href="/cart"]')].some((e) => /2/.test(e.innerText)));
    assert.equal(await page.eval(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
    if (process.env.SHOTS) writeFileSync(`${process.env.SHOTS}/returned-${size.width}.png`, await page.screenshot());
    await sleep(700);
    await page.press(PAY, 5);
    await arrive("PH-NEW2");
    assert.deepEqual([server.orders[1].items.map((row) => row.qty), server.lines, await lines()], [[2], [], []]);
    assert.deepEqual(page.errors, []);
  });

  test(`${size.width}: автоматаар цуцлагдсан захиалгын бараа сагсандаа үлдэнэ; хаагдсан нь тайлбартай, дүнд орохгүй, саад болохгүй, хасвал буцаж ирэхгүй`, async () => {
    const server = orderServer();
    await orderAndReturn(server, null, size);
    server.expire("PH-NEW1");
    Object.assign(server.lines[0], { available: false });
    Object.assign(server.lines[1], { price: 30000, priceWas: 25000 });
    await page.goto("/cart");
    await total("30,000₮");
    await page.text("Энэ барааны захиалга хаагдсан. Сагснаас хасна уу.");
    await page.text("Үнэ өөрчлөгдсөн: 25,000₮ → 30,000₮");
    assert.equal(await unpaidBox(), "");
    if (process.env.SHOTS) writeFileSync(`${process.env.SHOTS}/expired-${size.width}.png`, await page.screenshot());
    await sleep(700);
    await page.press(PAY);
    await arrive("PH-NEW2");
    assert.deepEqual([server.orders[1].items.map((row) => row.name), server.lines.map((line) => line.name)], [["Аяга"], ["Хувцасны өлгүүр"]]);
    await page.goto("/cart");
    await trash("Хувцасны өлгүүр");
    await page.waitFor("хасагдсан", () => !document.body.innerText.includes("захиалга хаагдсан"));
    await page.goto("/cart");
    await page.text("Төлбөр төлөгдөөгүй байна");
    assert.ok(!(await page.eval(() => document.body.innerText)).includes("Хувцасны өлгүүр"));
    assert.deepEqual(page.errors, []);
  });
}

test("өөрчлөх хүсэлтийн хариу нь тасарсан ч бараа алга болохгүй, давхардахгүй; өөр төхөөрөмж түрүүлсэн бол хэлнэ", async () => {
  const server = orderServer();
  await orderAndReturn(server, cartRows(0, 1));
  await total("335,000₮");
  server.loseChange = true;
  await trash("Хувцасны өлгүүр");
  await page.waitFor("төлөөгүй хэсэг алга", () => !document.querySelector('section[aria-label="Төлөөгүй бараа"]'));
  // Хөтчид 1, захиалгаас буцсан 1: нэг мөр.
  await total("50,000₮");
  assert.deepEqual([await lines(), server.lines.map((line) => [line.name, line.qty])], [[["Аяга", 1]], [["Аяга", 1]]]);
  server.loseChange = false;
  // Өөр төхөөрөмж тэр мөрийг захиалчихсан.
  server.lines = [];
  await button(PAY);
  await sleep(700);
  await page.press(PAY);
  await page.text("Сагс тань өөр төхөөрөмж дээр өөрчлөгдсөн байна.");
  await total("25,000₮");
  assert.equal(server.orders.length, 1);
});

test("хэсэгчлэн төлсөн захиалга: орсон, үлдсэн дүн; хасах товчгүй. Хугацаа дууссан нь төлөгдөхгүй, хасагдана", async () => {
  const goods = (name) => [{ id: name, productId: name, roundId: name, name, qty: 1, total: 285000, selections: {}, cancelled: false, itemStatus: "waiting" }];
  const server = orderServer(), closed = "Захиалга авах хугацаа дууссан тул төлөх боломжгүй. Сагснаас хасна уу.";
  server.orders.push({ ...myOrder("PH-PART11", 0), ...UNPAID, code: "PH-PART11", paidAmount: 100000, dueAmount: 185000, items: goods("Ширээ") }, { ...myOrder("PH-SHUT11", 0), ...UNPAID, code: "PH-SHUT11", blocked: closed, items: goods("Сандал") });
  for (const width of [390, 1280]) {
    await open(server, { storage: { ...SHOPPER }, width, height: 900 });
    await page.text("Орсон 100,000₮, үлдсэн 185,000₮");
    await page.text(closed);
    assert.equal(await page.eval(() => document.querySelector('button[aria-label="Ширээ хасах"]')), null);
    assert.equal(await page.eval(() => document.querySelectorAll('button[aria-label="Сандал хасах"]').length), 1);
    await total("185,000₮");
    assert.equal(await page.eval(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
    if (process.env.SHOTS) writeFileSync(`${process.env.SHOTS}/cart-${width}.png`, await page.screenshot());
    if (width === 1280) break;
    await page.close(); page = undefined;
  }
  await page.press(PAY);
  await arrive("PH-PART11");
  assert.equal(await page.eval(() => location.search), "", "хугацаа дууссан захиалга төлбөрт орохгүй");
  server.orders.splice(0, 1);
  await page.goto("/cart");
  await page.text(closed);
  await sleep(700);
  assert.equal(await page.eval((name) => [...document.querySelectorAll("button")].find((e) => e.innerText.trim() === name).disabled, PAY), true);
});

test("хариу нь тасарсан захиалгыг шууд олж сагсанд нь харуулна; дахин дарахад шинэ захиалга үүсэхгүй", async () => {
  const server = orderServer();
  server.net = "lost";
  await open(server);
  await page.press(PAY);
  await page.text("Захиалга тань үүссэн байна.");
  await page.text("Төлбөр төлөгдөөгүй байна");
  assert.deepEqual(await lines(), []);
  await button(PAY);
  await page.press(PAY, 5);
  await arrive("PH-NEW1");
  assert.equal(server.orders.length, 1);
});

test("хариу нь тасарсны дараа сагсаа өөрчилсөн: хуучин захиалга нь гарч, үлдсэн нь сагсанд; өөрөө дахин дарна", async () => {
  const server = orderServer();
  server.net = "lost";
  // Сагсны жагсаалт ч ирэхгүй: сүлжээ бүхэлдээ тасарсан.
  let down = true;
  await open(server, { routes: { "GET /me/cart": (_, request) => (down ? { drop: true } : server.routes["GET /me/cart"](_, request)) } });
  await page.waitFor("бараа", () => document.body.innerText.includes("Хувцасны өлгүүр"));
  down = false;
  await page.goto("/cart");
  await button(PAY);
  down = true;
  await page.press(PAY);
  await page.text("холбогдож чадсангүй");
  await setCart(cartRows(1, 3));
  server.net = "ok";
  down = false;
  await page.goto("/cart");
  await page.text("Төлбөр төлөгдөөгүй байна");
  assert.deepEqual(await lines(), [["Аяга", 2]]);
  await total("360,000₮");
  assert.equal(server.orders.length, 1, "хүн өөрөө дарах хүртэл захиалга нэмэгдэхгүй");
  assert.doesNotMatch(await page.eval(() => document.body.innerText), /idempotency|key|ашиглагдсан/i);
  await page.press(PAY, 5);
  await arrive("PH-NEW2");
  assert.equal(server.orders.length, 2);
});

test("өмнөх хувилбарт захиалсан, хөтчийн сагсанд үлдсэн бараа төлөөгүй захиалгатайгаа давхардахгүй", async () => {
  const server = orderServer();
  server.orders.push({ ...myOrder("PH-OLD111", 0), ...UNPAID, code: "PH-OLD111", subtotal: 310000, dueAmount: 310000, items: products.map((p, i) => ({ id: `o${i}`, productId: p.id, roundId: p.id, name: p.name, qty: 1, total: p.price, selections: {}, cancelled: false, itemStatus: "waiting" })) });
  page = await chrome.newPage({ origin: web.origin, storage: { ...SHOPPER, "itgel.cart.v2": JSON.stringify(cartRows(1, 2)) }, api: shopApi({ ...server.routes, dynamic: server.dynamic }) });
  await page.beforeLoad(`sessionStorage.setItem("itgel.checkout.draft", sessionStorage.getItem("itgel.checkout.draft") ?? ${JSON.stringify(JSON.stringify({ customerId: "customer", note: "", payMethod: "qpay", step: "choose", pendingOrderCode: "PH-OLD111", pendingAlso: [] }))})`);
  await page.goto("/cart");
  await page.text("Төлбөр төлөгдөөгүй байна");
  await page.waitFor("давхардсан мөр хасагдсан", () => JSON.parse(localStorage.getItem("itgel.cart.v2")).map((line) => line.qty).join() === "1");
  assert.deepEqual(await lines(), [["Аяга", 1]]);
  await total("335,000₮");
});

/** Энэ нэртэй товчны төв. */
const spotOf = (name) => page.eval((text) => { const r = [...document.querySelectorAll("button")].filter((e) => e.getClientRects().length && e.innerText.trim() === text).at(-1).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, name);

for (const gap of [0, 150, 350]) {
  test(`дүн нь солигдсон хоромд давхар товшиход хараагүй дүнгээ төлөхгүй (${gap}мс)`, async () => {
    const server = orderServer();
    await orderAndReturn(server, cartRows(0, 1));
    await total("335,000₮");
    await button(PAY);
    server.cancel("PH-NEW1");
    const finger = await spotOf(PAY);
    await page.tap(finger);
    await page.text("Сагс өөрчлөгдсөн байна.");
    await sleep(gap);
    await page.tap(finger);
    await sleep(200);
    assert.equal(await path(), "/cart");
    await sleep(800);
    await page.press(PAY);
    await arrive("PH-NEW2");
  });
}

test("үлдсэн бэлэн бараа нь өөрийнх нь төлөөгүй захиалгад нөөцлөгдсөн бол тайлбарлана", async () => {
  const server = orderServer(), create = server.routes["POST /orders"];
  let holds = false;
  const routes = {
    "POST /cart/quote": () => ({ body: { data: holds ? [{ productId: CUP, selections: {}, available: false, price: null, stock: null }] : [] } }),
    "POST /orders": (body, request) => (holds ? { status: 409, body: { error: { code: "CONFLICT", message: "\"Аяга\" таны төлөөгүй «Хувцасны өлгүүр ба 1 бараа» захиалгад нөөцлөгдсөн байна.", details: { code: "HELD_BY_OWN_ORDER", orderCode: "PH-NEW1" } } } } : create(body, request)),
  };
  await open(server, { routes });
  await page.press(PAY);
  await arrive("PH-NEW1");
  holds = true;
  await setCart(cartRows(0, 1));
  await page.goto("/cart");
  await page.text("Үлдсэн нь доорх төлөөгүй бараанд тань нөөцлөгдсөн. Энэ мөрийг хасна уу.");
  await button(PAY);
  await page.press(PAY, 5);
  await page.waitFor("тайлбар", () => document.querySelector("[role=alert]")?.innerText.includes("захиалгад нөөцлөгдсөн байна. Энэ мөрийг хасаад төлнө үү."));
  assert.equal(server.orders.length, 1);
  await trash("Аяга");
  await button(PAY);
  await sleep(700);
  await page.press(PAY);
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

test("бүтэн төлсөн захиалга бүх хэсэгт «Захиалсан»; «Баталгаажсан» гэсэн үг хаана ч алга", async () => {
  const step = (key, status, at, label = key) => ({ key, label, status, at, estimatedAt: null });
  const states = [{ state: "ORDERED", qty: 3 }];
  const order = {
    ...myOrder("PH-PAID11", 1), itemCount: 3, items: [{ id: "a", productId: "a", roundId: "a", name: "Ширээ", qty: 3, total: 285000, selections: {}, cancelled: false, itemStatus: "waiting", states, stateLabel: "Захиалсан" }],
    timeline: [step("placed", "done", "2026-12-20T04:00:00.000Z"), step("confirmed", "current", "2026-12-20T04:00:00.000Z", "Төлбөр орсон"), step("in_transit", "pending", null), step("arrived", "pending", null)],
  };
  await open({ dynamic: ({ path: at }) => (at === "/orders/PH-PAID11" ? { body: { data: order } } : null), routes: { "GET /me/orders": () => ({ body: { data: [order], meta: { totalSpent: 0, activeCount: 1 } } }) } }, { path: "/t/PH-PAID11" });
  await page.waitFor("гарчиг", () => document.querySelector("h1")?.innerText === "Захиалсан");
  const text = await page.eval(() => document.querySelector("main").innerText);
  assert.match(text, /Төлбөр орсон/);
  assert.doesNotMatch(text, /[Бб]аталгааж|Төлөх/);
  await page.goto("/t");
  await page.text("Ширээ");
  assert.doesNotMatch(await page.eval(() => document.querySelector("main").innerText), /[Бб]аталгааж|Төлөх|Төлбөр хүлээж/);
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
    const COUNTER = "Бараагаа авахдаа карт, бэлнээр төлнө.";
    await page.text(COUNTER);
    await page.eval(() => [...document.querySelectorAll("button")].find((e) => e.innerText.trim() === "10,000₮ төлөх").scrollIntoView({ block: "center" }));
    if (process.env.SHOTS) (await import("node:fs")).writeFileSync(`${process.env.SHOTS}/pickup-text-${size.width}.png`, await page.screenshot());
    await page.waitFor("хүргүүлэх", () => { const e = [...document.querySelectorAll("button")].find((b) => b.innerText.startsWith("Хүргүүлнэ")); e?.click(); return Boolean(e); });
    await page.waitFor("хүргэлтэд хэлэхгүй", (text) => !document.body.innerText.includes(text), COUNTER);
    assert.equal(await page.eval(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
    // Очиж авахаар сонгосны дараах захиалгын хуудас.
    Object.assign(order, { canChooseFulfilment: false, fulfilment: "PICKUP", dueAmount: 10000, unpaidCargoFee: 10000, paymentState: "PARTIAL", items: [{ ...item, fulfilment: "PICKUP" }] });
    await page.goto("/t/PH-CRG111");
    await page.text("эсвэл дэлгүүрт карт, бэлнээр төлж болно");
    if (process.env.SHOTS) (await import("node:fs")).writeFileSync(`${process.env.SHOTS}/pickup-due-${size.width}.png`, await page.screenshot());
  });
}

test("төлсний дараа хуудсаа дахин ачаалахад шинэ QR биш, төлөгдсөн захиалга харагдана", async () => {
  const order = { ...myOrder("PH-LATE11", 0), status: "NEW", paymentState: "UNPAID", subtotal: 50000, paidAmount: 0, dueAmount: 50000, items: [{ id: "a", productId: "a", roundId: "a", name: "Ширээ", qty: 1, total: 50000, selections: {}, cancelled: false, itemStatus: "waiting" }] };
  await open({ dynamic: ({ method, path: at }) => {
    if (at === "/orders/PH-LATE11") return { body: { data: order } };
    if (method === "POST" && at.endsWith("/qpay/invoice")) {
      Object.assign(order, { status: "CONFIRMED", statusLabel: "Захиалсан", paymentState: "PAID", paidAmount: 50000, dueAmount: 0 });
      return { status: 409, body: { error: { code: "CONFLICT", message: "Таны төлбөр орсон байна.", details: { code: "QPAY_PAYMENT_RECORDED" } } } };
    }
    return null;
  } }, { path: "/success/PH-LATE11" });
  // Ачаалж дуусаагүй хуудсанд ч «төлөх хэсэг алга» тул эцсийн дэлгэц гарахыг хүлээнэ.
  await page.text("Төлбөр орлоо, баярлалаа");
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
