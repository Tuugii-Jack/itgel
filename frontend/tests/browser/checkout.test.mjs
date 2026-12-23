/** Сагс → захиалга. Хэдэн удаа дарсан, сүлжээ хаана тасарсан ч нэг л захиалга үүснэ. Эхлээд `npm run build`. */
import assert from "node:assert/strict";
import { after, afterEach, before, test } from "node:test";
import { launchChrome, sleep } from "../helpers/chrome.mjs";
import { copyBuild, startNext } from "../helpers/nextServer.mjs";
import { cartOf, CUP, myOrder, orderServer, products, shopApi, SHOPPER } from "./shop.mjs";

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

test("төлбөрөөс буцаж ирээд дахин дарахад өмнөх захиалга руугаа орно", async () => {
  const server = orderServer();
  await open(server);
  await page.press(PAY);
  await arrive("PH-NEW1");
  await page.goto("/cart");
  await page.text("PH-NEW1 захиалга төлбөрөө хүлээж байна");
  await page.press("Төлбөрөө үргэлжлүүлэх", 3);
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
    return { body: { data: server.order } };
  };
  server.pay = () => { server.order = { ...server.order, status: "CONFIRMED", paymentState: "PAID", paidAmount: 285000, dueAmount: 0 }; };
  return server;
};

test("төлбөр орохыг хуудас өөрөө мэдэж, сагсыг хоослоно", async () => {
  const server = payServer({ ...myOrder("PH-PAY111", 0), ...UNPAID });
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
  await page.eval(() => window.dispatchEvent(new Event("focus")));
  await page.text("Төлбөр орлоо, баярлалаа");
  await page.waitFor("сагс хоосрох", () => localStorage.getItem("itgel.cart.v2") === "[]");
  assert.equal(server.invoices, 1);
});

test("авах аргаа 5 удаа баталгаажуулахад нэг хүсэлт явна, алдаа гарвал сонголт хэвээр", async () => {
  const item = (id, name) => ({ id, productId: id, roundId: id, name, qty: 1, total: 1000, selections: {}, cancelled: false, itemStatus: "arrived", arrivedQty: 1, handedOverQty: 0, pickableQty: 1, waitingQty: 0, cargoFee: 0, fulfilment: null });
  const order = { ...myOrder("PH-ARR111", 3), status: "ARRIVED", statusLabel: "Ирсэн", canChooseFulfilment: true, items: [item("a", "Ширээ"), item("b", "Аяга")] };
  let broken = true;
  const server = { dynamic: ({ method, path: at }) => {
    if (at !== "/orders/PH-ARR111" && at !== "/orders/PH-ARR111/fulfilment") return null;
    if (method === "GET") return { body: { data: order } };
    if (broken) return { drop: true };
    order.canChooseFulfilment = false;
    order.items = order.items.map((row) => ({ ...row, fulfilment: "DELIVERY" }));
    return { delay: 300, body: { data: { code: order.code, dueAmount: 0, canChooseFulfilment: false } } };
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
  const sent = page.requests.filter((r) => r.path === "/orders/PH-ARR111/fulfilment");
  assert.equal(sent.length, 2, "тасарсан нэг, амжилттай нэг");
  assert.deepEqual(sent[1].body, { type: "DELIVERY", itemIds: ["a", "b"], district: "Хан-Уул", khoroo: "5-р хороо", address: "12-р байр, 40 тоот" });
});
