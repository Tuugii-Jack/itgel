/** Нэвтэрсэн хүн сүлжээ тасрах, хуудас дахин ачаалахад нэвтрэх маягт руу буцахгүй. Эхлээд `npm run build`. */
import assert from "node:assert/strict";
import { after, afterEach, before, test } from "node:test";
import { launchChrome, sleep } from "../helpers/chrome.mjs";
import { copyBuild, startNext } from "../helpers/nextServer.mjs";
import { authServer, cartOf, myOrder, products, shopApi, SHOPPER } from "./shop.mjs";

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

const open = async (server, path, options = {}) => {
  page = await chrome.newPage({ origin: web.origin, api: shopApi({ "GET /me/orders": () => ({ body: { data: [], meta: { totals: {} } } }), ...server.routes }), external: server.external, ...options });
  await page.goto(path);
};
const body = () => page.eval(() => document.body.innerText);
const phoneFields = () => page.eval(() => document.querySelectorAll("input[type=tel]").length);
const focusOn = (selector) => page.waitFor(selector, (s) => { const found = document.querySelector(s); found?.focus(); return Boolean(found); }, selector);
const enterPhone = async (button, phone = "99112233") => { await focusOn("input[type=tel]"); await page.type(phone); await page.press(button, 5); };
const NAME = "Таныг хэн гэдэг вэ", FAILED = "Мэдээллээ ачаалж чадсангүй";
/** Өмнөх хүний энэ хөтөч дээр үлдээсэн тэмдэглэл. */
const stranger = { "itgel.admin.session": `${Date.now() + 9e6}.old` };

for (const mode of ["verify", "code"]) {
  for (const [path, storage] of [["/profile", {}], ["/cart", cartOf(products[0])]]) {
    test(`${mode}: ${path} дээр нэрээ бичээгүй хуудас дахин ачаалбал нэрээс үргэлжилнэ, дахин 150₮ төлөхгүй`, async () => {
      const server = authServer({ mode, name: null });
      await open(server, path, { storage: { ...storage, ...stranger } });
      if (mode === "verify") {
        await page.text("150₮");
        await enterPhone("Үргэлжлүүлэх");
        await page.text("Мессежээ илгээнэ үү");
        server.receive();
      } else {
        await enterPhone("Код авах");
        await page.text("SMS явууллаа");
        await focusOn("input[maxlength='6']");
        await page.type("123456");
      }
      await page.text(NAME);
      assert.ok(await page.eval(() => localStorage.getItem("itgel.customer.session")), "сервер нэвтрүүлмэгц тэмдэг тавигдана");
      assert.equal(await page.eval(() => localStorage.getItem("itgel.admin.session")), null, "хүчингүй болсон админы тэмдэг үлдэхгүй");

      await page.goto(path);
      await page.text(NAME);
      assert.equal(await phoneFields(), 0, "дугаар дахин асуухгүй");
      await focusOn("#auth-name");
      await page.type("Болор");
      await page.press("Үргэлжлүүлэх", 5);
      await page.text(path === "/cart" ? "Баталгаажсан" : "Сайн уу, Болор");
      assert.equal(server.starts.length + server.codes, 1, "нэг л удаа нэвтэрсэн");
      assert.equal(page.requests.filter((r) => r.method === "PATCH" && r.path === "/me").length, 1);
    });
  }
}

test("нэг хөтчид ажилтан, хэрэглэгч зэрэг: дэлгүүрт нэвтэрч, гарахад ажилтны нэвтрэлт үлдэнэ", async () => {
  const server = authServer();
  server.staff = true;
  const outs = [];
  server.routes["POST /auth/logout"] = (sent) => { outs.push(sent); server.signedIn = false; return { body: { data: { ok: true } } }; };
  const mark = `${Date.now() + 9e6}.staff`;
  await open(server, "/profile", { storage: { "itgel.admin.session": mark }, cookies: { itgel_admin_session: "1" } });
  await enterPhone("Үргэлжлүүлэх");
  await page.text("Мессежээ илгээнэ үү");
  server.receive();
  await page.text("Сайн уу, Болор");
  const admin = () => page.eval(() => [localStorage.getItem("itgel.admin.session"), document.cookie.includes("itgel_admin_session=1")]);
  assert.deepEqual(await admin(), [mark, true], "нэвтэрсний дараа");
  await page.press("Гарах");
  await page.waitFor("гарсан", () => !localStorage.getItem("itgel.customer.session"));
  assert.deepEqual(outs, [{ scope: "customer" }]);
  assert.deepEqual(await admin(), [mark, true], "гарсны дараа");
});

test("нэр асуух алхмаас өөр дугаараар нэвтрэх рүү буцаж болно", async () => {
  const server = authServer({ name: null });
  server.signedIn = true;
  server.routes["POST /auth/logout"] = () => { server.signedIn = false; return { body: { data: { ok: true } } }; };
  await open(server, "/profile", { storage: SHOPPER });
  await page.text(NAME);
  await page.press("Өөр дугаараар нэвтрэх");
  await page.text("Утсаараа нэвтрэх");
  assert.equal(await page.eval(() => localStorage.getItem("itgel.customer.session")), null);
});

const down = { status: 503, body: { error: { code: "UNAVAILABLE", message: "Сервер түр ажиллахгүй байна." } } };
const refused = { status: 403, body: "" };
const ORDER = { ...myOrder("PH-AAA111", 2) };
for (const [path, storage, ready] of [
  ["/profile", SHOPPER, "Сайн уу, Болор"],
  ["/cart", { ...SHOPPER, ...cartOf(products[0]) }, "Баталгаажсан"],
  ["/t/PH-AAA111", SHOPPER, "Захиалсан бараа"],
  ["/success/PH-AAA111", SHOPPER, "Захиалга баталгаажлаа"],
]) {
  test(`${path}: /me унахад нэвтрэх маягт биш тайлбар гарч, сэргэхэд өөрөө ачаална; 401 үед л маягт гарна`, async () => {
    const server = authServer();
    server.signedIn = true;
    server.routes.dynamic = ({ path: at }) => (at === "/orders/PH-AAA111" ? { body: { data: ORDER } } : null);
    server.me = { drop: true };
    await open(server, path, { storage });
    await page.text(FAILED);
    assert.equal(await phoneFields(), 0);
    assert.ok(!(await body()).includes("Утсаараа нэвтрэх"));

    server.me = path === "/cart" ? refused : down;
    await page.press("Дахин оролдох", 5);
    await sleep(700);
    assert.ok((await body()).includes(FAILED), "5xx, галт хананы 403 ч гарсан гэсэн үг биш");
    assert.equal(await phoneFields(), 0);

    server.me = null;
    await page.eval(() => window.dispatchEvent(new Event("online")));
    await page.text(ready);
    assert.ok(!(await body()).includes(FAILED));

    server.signedIn = false;
    await page.goto(path);
    await page.text("Утсаараа нэвтрэх");
    assert.equal(await phoneFields(), 1);
  });
}

test("нэвтэрмэгц /me унавал мөн маягт руу буцахгүй, товч дарахгүй ч сэргэнэ", async () => {
  const server = authServer();
  await open(server, "/profile");
  await page.text("150₮");
  await enterPhone("Үргэлжлүүлэх");
  await page.text("Мессежээ илгээнэ үү");
  server.me = { drop: true };
  server.receive();
  await page.text(FAILED);
  assert.equal(await phoneFields(), 0);
  server.me = null;
  await page.text("Сайн уу, Болор");
  assert.equal(server.starts.length, 1);
});

test("профайлд байхад /me унавал хуудас хэвээр үлдэнэ", async () => {
  const server = authServer();
  server.signedIn = true;
  await open(server, "/profile?section=info", { storage: SHOPPER });
  await page.waitFor("нэрийн талбар", () => { const found = [...document.querySelectorAll("input")].find((e) => e.value === "Болор"); found?.focus(); return Boolean(found); });
  server.me = { drop: true };
  await page.press("Хадгалах");
  await page.waitFor("хадгалсан хүсэлт", () => document.body.innerText.includes("Хадгаллаа"));
  await sleep(900);
  assert.ok(!(await body()).includes("Утсаараа нэвтрэх"));
  assert.ok(!(await body()).includes(FAILED), "мэдээлэл нь дэлгэц дээр байгаа");
});

for (const [name, path, storage, start, resend] of [
  ["хэрэглэгч", "/profile", {}, "Код авах", "/auth/otp"],
  ["утас солих", "/profile?section=info", SHOPPER, "Код илгээх", "/me/phone/resend"],
  ["ажилтан", "/workspace/login", {}, "Код авах", "/auth/staff/otp"],
]) {
  test(`${name}: код дахин авч чадаагүй бол бичсэн код, товч хэвээр; авсан бол серверийн хугацаагаар хүлээнэ`, async () => {
    const server = authServer({ mode: name === "ажилтан" ? "verify" : "code" });
    server.signedIn = path.includes("info");
    server.resendAfterSec = 1;
    await open(server, path, { storage });
    await enterPhone(start);
    await page.text("SMS явууллаа");
    await focusOn("input[maxlength='6']");
    await page.type("1234");
    server.noCodes = true;
    server.resendAfterSec = 90;
    await page.press("Код дахин авах");
    await page.text("Код илгээж чадсангүй");
    const code = () => page.eval(() => document.querySelector("input[maxlength='6']").value);
    assert.equal(await code(), "1234", "өмнөх код хүчинтэй хэвээр: бичсэнийг арилгахгүй");
    assert.ok(!/Код дахин авах, \d+ сек/.test(await body()), "яваагүй кодыг 60 секунд хүлээлгэхгүй");

    server.noCodes = false;
    await page.waitFor("товч чөлөөлөгдөх", () => { const again = [...document.querySelectorAll("button")].find((e) => e.innerText.trim() === "Код дахин авах"); return again && again.getAttribute("aria-disabled") !== "true" && !again.querySelector("svg"); });
    await page.press("Код дахин авах", 5);
    await page.waitFor("серверийн хугацаа", () => /Код дахин авах, (90|89) сек/.test(document.body.innerText));
    assert.equal(await code(), "");
    assert.ok(!(await body()).includes("Код илгээж чадсангүй"));
    assert.equal(page.requests.filter((r) => r.path === resend).length, resend === "/me/phone/resend" ? 2 : 3);
  });
}

test("гарчигт фокусын хүрээ гарахгүй, товчинд гарна", async () => {
  const server = authServer({ life: 1_500 });
  await open(server, "/profile");
  await page.text("150₮");
  await focusOn("input[type=tel]");
  await page.type("99112233");
  await page.key("Enter");
  await page.text("Мессежээ илгээнэ үү");
  server.status = "EXPIRED";
  await page.key("Tab");
  await page.text("Хугацаа дууслаа");
  const outline = () => page.eval(() => { const at = document.activeElement; return { at: at.tagName, shown: at.matches(":focus-visible") && getComputedStyle(at).outlineStyle !== "none" }; });
  assert.deepEqual(await outline(), { at: "H1", shown: false });
  await page.eval(() => [...document.querySelectorAll("button")].find((e) => e.innerText.includes("Шинэ мессеж авах")).focus());
  assert.deepEqual(await outline(), { at: "BUTTON", shown: true });
});
