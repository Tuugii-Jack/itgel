/** Дарсны дараах хариу жинхэнэ хөтөч дээр. Эхлээд `npm run build`. */
import assert from "node:assert/strict";
import { after, afterEach, before, test } from "node:test";
import { launchChrome, sleep } from "../helpers/chrome.mjs";
import { copyBuild, startNext } from "../helpers/nextServer.mjs";
import { ADMIN, adminOrder, cartOf, CUP, myOrder, products, shopApi, SHOPPER } from "./shop.mjs";

let build, web, chrome, page;
before(async () => {
  build = copyBuild();
  // Сервер API-гүй: бүх өгөгдлийг хөтөч дээр хуурамч дэлгүүр өгнө.
  [web, chrome] = await Promise.all([startNext({ cwd: build.dir, env: { CATALOG_API_URL: "http://127.0.0.1:9/api" } }), launchChrome()]);
});
after(async () => {
  web?.stop();
  await chrome?.close();
  build?.remove();
});
afterEach(async () => { await page?.close(); page = undefined; });

const open = async (path, { routes, ...options } = {}) => {
  page = await chrome.newPage({ origin: web.origin, api: shopApi(routes), ...options });
  await page.goto(path);
};
/** Дарсан товч: бичвэр нь, хүлээж байгаа эсэх, бүдгэрсэн эсэх. */
const button = (text) => page.eval((t) => {
  const found = [...document.querySelectorAll("button")].find((e) => e.getClientRects().length && e.innerText.trim() === t);
  return found && { busy: found.getAttribute("aria-busy") === "true", opacity: Number(getComputedStyle(found).opacity) };
}, text);
const path = () => page.eval(() => location.pathname);
const toasts = () => page.eval(() => [...document.querySelectorAll(".toasts > div")].map((e) => e.innerText.trim()));
const writes = () => page.requests.filter((r) => r.method !== "GET" && r.path !== "/cart/quote").map((r) => `${r.method} ${r.path}`);
const asking = () => page.eval(() => Boolean(document.querySelector("[role=alertdialog]")));

/** Хуудас солигдтол товч хүлээсэн хэвээр байх ёстой. */
async function waitsUntil(target, waiting) {
  await page.waitFor(`«${waiting}»`, (t) => [...document.querySelectorAll("button")].some((e) => e.innerText.trim() === t), waiting);
  const seen = [];
  while ((await path()) !== target && seen.length < 60) {
    const state = await button(waiting);
    if ((await path()) !== target) seen.push(state ? `${state.busy} ${state.opacity}` : "алга");
    await sleep(50);
  }
  assert.equal(await path(), target);
  assert.ok(seen.length > 12, `хуудас хэт хурдан солигдсон тул шалгаж чадсангүй (${seen.length})`);
  assert.deepEqual([...new Set(seen)], ["true 1"]);
}

test("захиалга үүссэн ч төлбөрийн хуудас нээгдтэл дарсан товч хүлээнэ", async () => {
  await open("/cart", {
    storage: { ...SHOPPER, ...cartOf(products[1]) },
    routes: { "POST /orders": () => ({ delay: 300, body: { data: { code: "PH-NEW111", splitOrders: [] } } }) },
  });
  await page.text("Захиалаад төлөх");
  page.slowPages = 1_500;
  await page.press("Захиалаад төлөх", 5);
  await waitsUntil("/success/PH-NEW111", "Захиалга үүсгэж байна…");
  assert.deepEqual(writes(), ["POST /orders"]);
});

test("захиалга үүсээгүй бол товч идэвхжиж, алдаа нэг л удаа харагдана", async () => {
  await open("/cart", {
    storage: { ...SHOPPER, ...cartOf(products[1]) },
    routes: { "POST /orders": () => ({ status: 409, body: { error: { code: "CONFLICT", message: "Аяга дууссан байна." } } }) },
  });
  await page.press("Захиалаад төлөх");
  await page.text("Аяга дууссан байна.");
  await page.waitFor("товч буцаж идэвхжих", () => [...document.querySelectorAll("button")].some((e) => e.innerText.trim() === "Захиалаад төлөх" && !e.disabled && !e.getAttribute("aria-busy")));
  assert.equal(await page.eval(() => document.body.innerText.split("Аяга дууссан байна.").length - 1), 1);
  await page.press("Захиалаад төлөх");
  await page.sends("POST", "/orders", 2);
  await page.settled();
  assert.equal(writes().length, 2);
});

test("JS ачаалахаас өмнө бичсэн захиалгын код алга болохгүй", async () => {
  page = await chrome.newPage({ origin: web.origin, api: shopApi(), storage: SHOPPER });
  page.slowScripts = 900;
  await page.goto("/t");
  await page.waitFor("талбар", () => !!document.querySelector("input"));
  await page.eval(() => document.querySelector("input").select());
  await page.type("PH-AAA111");
  await page.text("Миний захиалга");
  await sleep(300);
  assert.equal(await page.eval(() => document.querySelector("input").value), "PH-AAA111");
});

test("захиалгын код үсэг үсгээр зөв бичигдэж, Enter хайна", async () => {
  await open("/t", { storage: SHOPPER, routes: { "GET /orders/PH-AAA111": () => ({ body: { data: myOrder("PH-AAA111") } }) } });
  await page.text("Миний захиалга");
  await page.eval(() => { const field = document.querySelector("input"); field.setSelectionRange(0, 0); field.focus(); });
  await sleep(60);
  for (const letter of "aaa111") await page.type(letter);
  assert.equal(await page.eval(() => document.querySelector("input").value), "PH-AAA111");
  await page.key("Enter");
  await page.waitFor("захиалга", () => location.pathname === "/t/PH-AAA111");
});

test("захиалга хайх товч захиалга нээгдтэл хүлээнэ", async () => {
  await open("/t", { storage: SHOPPER, routes: { "GET /orders/PH-AAA111": () => ({ body: { data: myOrder("PH-AAA111") } }) } });
  await page.waitFor("талбар", () => !!document.querySelector("input"));
  await page.eval(() => document.querySelector("input").focus());
  // «PH-» бэлэн байгаа талбарт SMS-ээс бүтэн кодоо хуулж тавина.
  await page.type("PH-AAA111");
  page.slowPages = 1_500;
  await page.press("Хайх");
  await waitsUntil("/t/PH-AAA111", "Хайж байна…");
});

test("мэдэгдэл доод самбарын дээр гарч, товчийг нь халхлахгүй", async () => {
  await open(`/p/${CUP}`);
  await page.press("Сагсанд хийх");
  await page.waitFor("мэдэгдэл", () => !!document.querySelector(".toasts > div"));
  await sleep(250);
  assert.deepEqual(await covered("Сагсанд хийх"), []);

  await page.close();
  await open("/profile?section=notify", { storage: SHOPPER, routes: NOT_SAVED });
  await failToSave();
  assert.deepEqual(await covered("Нүүр"), []);
});

/** Мэдэгдлийн тохиргоо хадгалагдсангүй: алдааны мэдэгдэл гарна. */
const NOT_SAVED = { "PATCH /me": () => ({ status: 500, body: { error: { code: "INTERNAL", message: "Алдаа" } } }) };
const failToSave = async () => {
  await page.waitFor("унтраалга", () => { const found = document.querySelector("[role=switch]"); found?.click(); return Boolean(found); });
  await page.waitFor("алдааны мэдэгдэл", () => !!document.querySelector(".toasts > div"));
  await sleep(250);
};

/** Мэдэгдэлтэй давхцаж буй товч. */
const covered = (name) => page.eval((n) => {
  const toast = [...document.querySelectorAll(".toasts > div")].map((e) => e.getBoundingClientRect());
  return [...document.querySelectorAll("button, a")].filter((e) => e.getClientRects().length && e.innerText.trim() === n).map((e) => e.getBoundingClientRect())
    .filter((r) => toast.some((t) => t.top < r.bottom && t.bottom > r.top && t.left < r.right && t.right > r.left)).map((r) => `${n} y=${Math.round(r.top)}`);
}, name);

test("алдааны мэдэгдэл өөр хуудас руу дагаж явахгүй", async () => {
  await open("/profile?section=notify", { storage: SHOPPER, routes: NOT_SAVED });
  await failToSave();
  await page.press("Нүүр");
  await page.waitFor("нүүр", () => location.pathname === "/");
  await sleep(200);
  assert.deepEqual(await toasts(), []);
});

test("үйлдэл явж байхад асуулт хаагдахгүй", async () => {
  await open(`/workspace/shop?order=${adminOrder.id}&view=payment`, {
    ...ADMIN, width: 1280, height: 900,
    routes: { "DELETE /admin/orders/order1/qpay/invoice": () => ({ delay: 1_200, body: { data: { ok: true } } }) },
  });
  await page.waitFor("нэхэмжлэлийн хэсэг", () => { const found = document.querySelector("details summary"); found?.click(); return Boolean(found); });
  await page.press("Нэхэмжлэл цуцлах");
  await page.press("Тийм, цуцлах");
  await page.text("Цуцалж байна…");
  assert.equal(await page.eval(() => [...document.querySelectorAll("[role=alertdialog] button")].find((e) => e.innerText.trim() === "Үгүй").disabled), true);
  await page.key("Escape");
  await page.eval(() => [...document.querySelectorAll("[role=alertdialog] button")].find((e) => e.innerText.trim() === "Үгүй").click());
  await sleep(150);
  assert.equal(await asking(), true, "цуцлалт явж байхад асуулт хаагдсан");
  await page.waitFor("асуулт хаагдах", () => !document.querySelector("[role=alertdialog]"));
  assert.deepEqual(writes(), ["DELETE /admin/orders/order1/qpay/invoice"]);
});

test("хадгалах алдаа доод самбарын ард нуугдахгүй", async () => {
  await open("/workspace/shop/settings", {
    ...ADMIN, routes: { "PATCH /admin/settings": () => ({ status: 400, body: { error: { code: "BAD_REQUEST", message: "Утасны дугаар буруу." } } }) },
  });
  await page.waitFor("тохиргоо", () => [...document.querySelectorAll("main input")].some((e) => e.value === "70000000"));
  await page.eval(() => [...document.querySelectorAll("main input")].find((e) => e.value === "70000000").focus());
  await page.type("1");
  await page.press("Хадгалах");
  await page.text("Утасны дугаар буруу.");
  await sleep(200);
  assert.equal(await visible("Утасны дугаар буруу."), true);
  assert.deepEqual(await toasts(), []);
});

/** Энэ бичвэр одоо дэлгэц дээр, юунд ч халхлагдаагүй харагдаж байгаа эсэх. */
const visible = (text) => page.eval((t) => [...document.querySelectorAll("[role=alert]")].filter((e) => e.innerText.includes(t)).some((e) => {
  const r = e.getBoundingClientRect();
  return r.top >= 0 && r.bottom <= innerHeight && e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
}), text);

test("явцын зурвас нарийн баганад шатны нэрийг давхцуулахгүй", async () => {
  await open("/t/PH-AAA111", { width: 420, height: 900, storage: SHOPPER, routes: { "GET /orders/PH-AAA111": () => ({ body: { data: myOrder("PH-AAA111", 2) } }) } });
  await page.waitFor("явц", () => !!document.querySelector('ol[aria-label="Явц"]'));
  const overlaps = await page.eval(() => [...document.querySelectorAll('ol[aria-label="Явц"]')].flatMap((strip) => {
    const names = [...strip.querySelectorAll("li > span:last-child")].filter((e) => e.getClientRects().length).map((e) => {
      const range = document.createRange(); range.selectNodeContents(e); const r = range.getBoundingClientRect(); return { text: e.innerText, left: r.left, right: r.right };
    });
    return names.slice(1).filter((n, i) => n.left < names[i].right + 4).map((n) => n.text);
  }));
  assert.deepEqual(overlaps, []);
  assert.ok((await page.eval(() => document.body.innerText)).includes("Замд"), "одоогийн шатны нэр харагдана");
});

for (const size of [{ width: 390, height: 844 }, { width: 1280, height: 900 }]) {
  test(`и-мэйлийн код илгээгдээгүй бол шалтгааныг монголоор хэлнэ, бичсэн хаяг хэвээр: ${size.width}`, async () => {
    const down = "И-мэйл илгээх үйлчилгээ түр ажиллахгүй байна. Дараа дахин оролдоно уу.";
    let fails = true;
    await open("/profile?section=info", { storage: SHOPPER, ...size, routes: { "POST /me/email/change": () => (fails ? { status: 400, body: { error: { code: "BAD_REQUEST", message: down } } } : { body: { data: { email: "new@example.test", expiresInSec: 600, resendAfterSec: 60 } } }) } });
    const field = () => page.waitFor("и-мэйлийн нүд", () => { const e = [...document.querySelectorAll('input[type="email"]')].find((input) => input.getClientRects().length); e?.focus(); return Boolean(e); });
    await field();
    await page.type("new@example.test");
    await page.press("Код илгээх");
    await page.text(down);
    assert.equal(await page.eval(() => document.querySelector('input[type="email"]').value), "new@example.test");
    assert.ok(!(await page.eval(() => document.body.innerText)).includes("Баталгаажуулах код илгээлээ"));
    fails = false;
    await page.ready("Код илгээх");
    await page.press("Код илгээх");
    await page.text("Баталгаажуулах код илгээлээ.");
    assert.deepEqual(writes(), ["POST /me/email/change", "POST /me/email/change"]);
  });
}
