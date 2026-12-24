/** Лизингийн портал: Итгэлд төлөх, бэлэн бараа, тохиргоо, SMS. LEASING, OWNER хоёр эрхээр. Сервер хуурамч. Эхлээд `npm run build`. */
import assert from "node:assert/strict";
import { after, afterEach, before, test } from "node:test";
import { launchChrome, sleep } from "../helpers/chrome.mjs";
import { copyBuild, startNext } from "../helpers/nextServer.mjs";
import { ADMIN } from "./admin.mjs";
import { leasingServer, lineOf } from "./leasingMoney.mjs";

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

const PHONE = { width: 390, height: 844 };
const AT = "/workspace/leasing";
const open = async (server, path, size = { width: 1280, height: 900 }) => {
  page = await chrome.newPage({ origin: web.origin, api: server.api, ...ADMIN, ...size });
  await page.goto(AT + path);
};
const body = () => page.eval(() => document.body.innerText);
const writes = () => page.requests.filter((r) => r.method !== "GET");
const sent = (method, path) => page.requests.filter((r) => r.method === method && r.path === path);
const gone = (text) => page.waitFor(`«${text}» алга болох`, (t) => !document.body.innerText.includes(t), text);
const nearby = (text) => page.waitFor(`«${text}» алдаа`, (t) => [...document.querySelectorAll('main [role="alert"], dialog[open] [role="alert"]')].some((e) => e.innerText.includes(t)), text);
/** Гарчгаар нь олсон талбар. */
const field = (label, value) => page.waitFor(`талбар «${label}»`, ([name, text]) => {
  const input = [...document.querySelectorAll("label")].find((e) => e.getClientRects().length && e.innerText.trim().startsWith(name))?.querySelector("input, textarea, select");
  if (!input || input.disabled) return false;
  Object.getOwnPropertyDescriptor(input.constructor.prototype, "value").set.call(input, text);
  input.dispatchEvent(new Event(input.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
  return true;
}, [label, value]);
const valueOf = (label) => page.eval((name) => [...document.querySelectorAll("label")].find((e) => e.innerText.trim().startsWith(name))?.querySelector("input, textarea, select")?.value, label);
const type = (placeholder, value) => page.waitFor(placeholder, ([start, text]) => {
  const input = [...document.querySelectorAll(`main input[placeholder*="${start}" i], main textarea[placeholder*="${start}" i], dialog[open] input[placeholder*="${start}" i]`)].find((e) => e.getClientRects().length);
  if (!input) return false;
  Object.getOwnPropertyDescriptor(input.constructor.prototype, "value").set.call(input, text);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  return true;
}, [placeholder, value]);
const check = (label) => page.waitFor(`чагт «${label}»`, (name) => { const box = [...document.querySelectorAll('input[type="checkbox"]')].find((e) => e.getAttribute("aria-label") === name); if (!box || box.disabled) return false; box.click(); return true; }, label);
/** Чагтуудын байдал: нэр → [чагттай, идэвхгүй]. */
const boxes = () => page.eval(() => Object.fromEntries([...document.querySelectorAll('main input[type="checkbox"]')].map((e) => [e.getAttribute("aria-label")?.replace(" сонгох", ""), [e.checked, e.disabled]])));
const tab = (name) => page.waitFor(`таб «${name}»`, (start) => { const found = [...document.querySelectorAll("main nav button")].find((e) => e.innerText.replace(/\s+/g, " ").trim().startsWith(start)); found?.click(); return Boolean(found); }, name);
/** Харагдаж байгаа товч: идэвхтэй эсэх, байхгүй бол null. */
const enabled = (name) => page.eval((n) => { const found = [...document.querySelectorAll("button")].filter((e) => e.getClientRects().length && e.innerText.trim() === n).at(-1); return found ? !found.disabled : null; }, name);
/** Дэлгэц бүрийн өргөнд: хуудас яг өргөнтэй, утсанд хүснэгтгүй, 14px-ээс жижиг бичвэргүй, «·» тэмдэггүй. */
const fits = async (server, path, text, prepare, widths = [320, 360, 390, 768, 1024, 1280, 1440]) => {
  await open(server, path, { width: widths[0], height: 860 });
  await page.text(text);
  await prepare?.();
  for (const width of widths) {
    await page.resize(width);
    await page.waitFor(`${width}px`, (w) => document.documentElement.clientWidth === w && (w >= 1024 || !document.querySelector("main table")), width);
    const found = await page.eval(() => {
      const seen = [...document.querySelectorAll("main *")].filter((e) => e.children.length === 0 && e.textContent.trim() && e.getClientRects().length && e.tagName !== "OPTION" && !e.closest(".slant-end"));
      // Гүйдэг мөрнөөс (таб) бусад зүйл дэлгэцээс гарахгүй.
      const out = [...document.querySelectorAll("main li, main section, main td, main form, main fieldset")].filter((e) => e.getClientRects().length && e.getBoundingClientRect().right > document.documentElement.clientWidth + 0.5).map((e) => e.innerText.slice(0, 30));
      return { out, width: document.documentElement.scrollWidth, tables: document.querySelectorAll("main table").length, small: seen.filter((e) => parseFloat(getComputedStyle(e).fontSize) < 14).map((e) => e.textContent.trim().slice(0, 30)), dots: seen.filter((e) => e.textContent.includes("·")).map((e) => e.textContent.trim().slice(0, 40)) };
    });
    assert.deepEqual([found.width, found.small, found.dots, found.out], [width, [], [], []], `${path} ${width}px`);
    if (width < 1024) assert.equal(found.tables, 0, `${path} ${width}px хүснэгт`);
  }
  assert.deepEqual(page.errors, []);
  await page.close();
  page = undefined;
};

/* --- Итгэлд төлөх --- */
const ITGEL = "/leasing/finance/itgel";
const PICKED = 'main [aria-label="Сонгосон тооцоо"]';
/** Төлөх QR. Банкны апп нь зөвхөн утсанд, таблетад гарна. */
const qr = () => page.waitFor("QR", () => Boolean(document.querySelector('main [aria-label="QPay QR код"]')));
const noQr = () => page.waitFor("QR хаагдах", () => !document.querySelector('main [aria-label="QPay QR код"]'));
const picked = (text) => page.waitFor(`сонгосон «${text}»`, ([at, t]) => document.querySelector(at)?.innerText.includes(t), [PICKED, text]);

test("итгэл: LEASING өмнөх 4 хүсэлтээрээ нээгдэж, загварын таб, самбартай; дэлгүүрийн хаяг руу хүсэлтгүй", async () => {
  await open(leasingServer(), "/itgel");
  await page.text("PH-000ABC");
  await page.waitFor("таб", () => [...document.querySelectorAll("main nav button")].map((e) => e.innerText.replace(/\s+/g, " ").trim()).join() === "Төлөх 4,Хүлээгдэж байгаа 0,Төлсөн");
  assert.deepEqual(page.requests.map((r) => r.path).filter((path) => path !== "/admin/auth/me").sort(), ["payment-options", "pending", "settlements", "summary"].map((at) => `${ITGEL}/${at}`));
  await picked("0 захиалга сонгосон");
  assert.equal(await enabled("QPay-ээр төлөх"), false);
  assert.equal(await enabled("Хэсэгчлэн төлөх"), false);
  const text = await body();
  for (const word of ["Дансны орлого бүртгэх", "Батлах", "Хариуцагч"]) assert.ok(!text.includes(word), word);
  assert.ok(text.includes("үндсэн админ шалгаж бүртгэнэ"));
});

test("итгэл: чагталж QPay-ээр төлнө; 5 даралт нэг хүсэлт, агуулга өмнөх шигээ, QR ба банкны апп гарна", async () => {
  const server = leasingServer();
  server.delay = 250;
  await open(server, "/itgel", PHONE);
  await check("PH-000ABC сонгох");
  await check("PH-001ABC сонгох");
  await picked("2 захиалга сонгосон");
  await picked("613,000₮");
  await page.press("QPay-ээр төлөх", 5);
  await page.text("Хаан банк");
  assert.deepEqual(writes().map((r) => [r.method, r.path, r.body]), [["POST", `${ITGEL}/pay`, { settlementIds: ["s0", "s1"], method: "QPAY" }]]);
  await page.text("QPay нэхэмжлэл хүлээгдэж байна.");
  await picked("0 захиалга сонгосон");
  assert.deepEqual(Object.keys(await boxes()), ["PH-002ABC", "PH-003ABC"], "түгжигдсэн мөр чагтгүй");
  const links = await page.eval(() => [...document.querySelectorAll("main a")].map((e) => e.getAttribute("href")));
  assert.ok(links.includes("khanbank://q") && links.includes("https://s.qpay.mn/abc"));
  assert.ok(!links.some((href) => /^javascript:/i.test(href)), "аюултай холбоос");
  assert.ok(await page.eval(() => { const r = document.querySelector('main [aria-label="QPay QR код"]').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }), "утсанд QR нүдэнд харагдана");
  assert.ok(!(await body()).includes("өөрөө шинэчлэгдэнэ"), "автомат шалгалт байхгүй");
  assert.equal(sent("GET", `${ITGEL}/pending`).length, 2);
});

test("итгэл: хэсэгчлэн төлөх — хуваарилалтаа харж байж төлнө; дүн солиход хуучин хуваарилалт хүчингүй", async () => {
  const server = leasingServer();
  await open(server, "/itgel");
  await check("PH-002ABC сонгох");
  await check("PH-001ABC сонгох");
  await page.press("Хэсэгчлэн төлөх");
  assert.equal(await valueOf("Төлөх дүн"), "584000");
  await field("Төлөх дүн", "700000");
  assert.equal(await enabled("Хуваарилалт харах"), false, "сонгосноос их дүн");
  await field("Төлөх дүн", "300000");
  server.fail = { drop: true };
  await page.press("Хуваарилалт харах");
  await nearby("холбогдож чадсангүй");
  assert.equal(await valueOf("Төлөх дүн"), "300000");
  server.fail = null;
  await page.press("Хуваарилалт харах");
  await page.text("Сонгоогүй өрөнд орохгүй");
  await field("Төлөх дүн", "100000");
  await gone("Сонгоогүй өрөнд орохгүй");
  assert.equal(await enabled("QPay-ээр 300,000₮ төлөх"), null);
  await field("Төлөх дүн", "300000");
  await page.press("Хуваарилалт харах");
  server.delay = 250;
  await page.press("QPay-ээр 300,000₮ төлөх", 5);
  await page.waitFor("цонх хаагдсан", () => !document.querySelector("dialog[open]"));
  await qr();
  const preview = { settlementIds: ["s2", "s1"], amount: 300000 };
  // Хамгийн эрт өр: s2 (5 хоногийн өмнөх), дараа нь s1.
  assert.deepEqual(writes().map((r) => [r.path, r.body]), [
    ...Array(3).fill([`${ITGEL}/preview`, preview]),
    [`${ITGEL}/pay`, { settlementIds: ["s2", "s1"], method: "QPAY", amount: 300000, allocations: [{ settlementId: "s2", amount: 299000 }, { settlementId: "s1", amount: 1000 }] }],
  ]);
});

test("итгэл: олон мөрд хэсэгчлэн төлсний дараа үлдсэнийг нь дахин сонгож төлнө", async () => {
  const server = leasingServer({ lines: [lineOf(1), lineOf(2), lineOf(3)] });
  await open(server, "/itgel");
  for (const code of ["PH-001ABC", "PH-002ABC", "PH-003ABC"]) await check(`${code} сонгох`);
  await page.press("Хэсэгчлэн төлөх");
  await field("Төлөх дүн", "400000");
  await page.press("Хуваарилалт харах");
  await page.press("QPay-ээр 400,000₮ төлөх");
  await qr();
  // 266,000 (хамгийн эрт) бүтнээр, 299,000-аас 134,000. Гурав дахь нь нэхэмжлэлд ороогүй тул чөлөөтэй.
  assert.deepEqual(await boxes(), { "PH-001ABC": [false, false] });
  server.receive("q1");
  await page.press("Төлбөр шалгах");
  await page.text("Итгэлд төлөгдлөө");
  await page.waitFor("хоёр мөр", () => document.querySelectorAll('main input[type="checkbox"]').length === 2);
  await page.text("төлсөн 134,000₮");
  await check("PH-001ABC сонгох");
  await check("PH-002ABC сонгох");
  await picked("450,000₮");
  assert.equal(await page.eval(() => Boolean(document.querySelector("dialog[open]"))), false, "өмнөх цонх дахин нээгдэхгүй");
  await page.press("QPay-ээр төлөх");
  await qr();
  server.receive("q2");
  await page.press("Төлбөр шалгах");
  await page.text("Төлөх үлдэгдэл алга.");
  assert.deepEqual(writes().filter((r) => r.path.endsWith("/pay")).map((r) => r.body), [
    { settlementIds: ["s3", "s2"], method: "QPAY", amount: 400000, allocations: [{ settlementId: "s3", amount: 266000 }, { settlementId: "s2", amount: 134000 }] },
    { settlementIds: ["s1", "s2"], method: "QPAY" },
  ]);
});

test("итгэл: төлбөрийн хариу тасарвал жагсаалтаа шалгаж, үүссэн нэхэмжлэлийг харуулна: хоёр дахь хүсэлт явахгүй", async () => {
  const server = leasingServer();
  server.lost = true;
  await open(server, "/itgel");
  await check("PH-001ABC сонгох");
  await page.press("QPay-ээр төлөх");
  await nearby("холбогдож чадсангүй");
  await qr();
  await picked("0 захиалга сонгосон");
  assert.equal(await enabled("QPay-ээр төлөх"), false);
  assert.equal(writes().length, 1);
  // Хэсэгчилсэн төлөлт ч мөн адил: цонх хаагдаж, алдаа, үүссэн нэхэмжлэл нь хуудсан дээр.
  await check("PH-002ABC сонгох");
  await page.press("Хэсэгчлэн төлөх");
  await field("Төлөх дүн", "1000");
  await page.press("Хуваарилалт харах");
  await page.press("QPay-ээр 1,000₮ төлөх");
  await page.waitFor("цонх хаагдсан", () => !document.querySelector("dialog[open]"));
  await nearby("холбогдож чадсангүй");
  assert.equal(server.pending.length, 2);
  assert.equal(writes().length, 3);
});

test("итгэл: QPay хариугүй нэхэмжлэлийг үргэлжлүүлнэ, шинээр үүсгэхгүй", async () => {
  const server = leasingServer();
  server.noInvoice = true;
  await open(server, "/itgel");
  await check("PH-001ABC сонгох");
  await page.press("QPay-ээр төлөх");
  await page.text("QR код хараахан ирээгүй");
  server.noInvoice = false;
  await page.press("Үргэлжлүүлэх", 5);
  await qr();
  assert.deepEqual(writes().map((r) => [r.path, r.body]), [[`${ITGEL}/pay`, { settlementIds: ["s1"], method: "QPAY" }], [`${ITGEL}/payments/q1/resume`, null]]);
});

test("итгэл: нэхэмжлэл цуцлахаас өмнө асууна; төлсөн бол цуцлахгүй, төлснөө харуулна", async () => {
  const server = leasingServer();
  server.lock("q7", "QPAY", ["s1"]);
  await open(server, "/itgel");
  await qr();
  await page.press("Цуцлах");
  await page.press("Үгүй");
  assert.deepEqual(writes(), []);
  await page.press("Цуцлах");
  server.fail = { status: 500, body: { error: { code: "ERROR", message: "Түр алдаа." } } };
  await page.press("Тийм, цуцлах");
  await nearby("Түр алдаа.");
  server.fail = null;
  server.delay = 250;
  await page.press("Цуцлах");
  await page.press("Тийм, цуцлах", 5);
  await noQr();
  assert.deepEqual(writes().map((r) => [r.path, r.body]), Array(2).fill([`${ITGEL}/payments/q7/cancel`, null]));
  assert.deepEqual(await boxes(), { "PH-000ABC": [false, false], "PH-001ABC": [false, false], "PH-002ABC": [false, false], "PH-003ABC": [false, false] });

  await page.close();
  const paid = leasingServer();
  paid.lock("q8", "QPAY", ["s1"]);
  paid.receive("q8");
  await open(paid, "/itgel");
  await page.press("Цуцлах");
  await page.press("Тийм, цуцлах");
  await page.text("Төлбөр аль хэдийн орсон тул цуцлахгүй.");
  await noQr();
  await gone("PH-001ABC");
});

test("итгэл: төлбөр шалгах — ороогүй бол товчны дэргэд хэлнэ, орсон бол өр хаагдана", async () => {
  const server = leasingServer();
  server.lock("q7", "QPAY", ["s0", "s1"]);
  await open(server, "/itgel");
  await page.press("Төлбөр шалгах");
  await page.text("Төлбөр хараахан ороогүй байна");
  server.receive("q7");
  await page.press("Төлбөр шалгах");
  await page.text("Итгэлд төлөгдлөө");
  await noQr();
  await gone("PH-000ABC");
  await page.waitFor("таб", () => document.querySelector("main nav button").innerText.replace(/\s+/g, " ").trim() === "Төлөх 2");
  assert.deepEqual(writes().map((r) => r.path), Array(2).fill(`${ITGEL}/payments/q7/verify`));
});

test("итгэл: хүлээгдэж байгаа — QPay-г шалгаж, цуцалж болно; дансныхыг үндсэн админ шалгана", async () => {
  const server = leasingServer();
  server.lock("pay1", "BANK_TRANSFER", ["s0"]);
  server.lock("q6", "QPAY", ["s1"]);
  server.lock("q7", "QPAY", ["s2"]);
  await open(server, "/itgel?tab=pending");
  await page.text("ХААН 240112");
  await page.text("Үндсэн админ дансаа шалгаж байна");
  const rows = await page.eval(() => [...document.querySelectorAll("main li")].filter((e) => e.querySelector("ul")).map((e) => [e.innerText.split("\n")[0], [...e.querySelectorAll("button")].map((b) => b.innerText.trim()).filter((t) => ["Төлбөр шалгах", "Цуцлах", "Батлах", "Буцаах"].includes(t)).join()]));
  assert.deepEqual(rows, [["299,000₮", "Төлбөр шалгах,Цуцлах"], ["285,000₮", "Төлбөр шалгах,Цуцлах"], ["328,000₮", ""]]);
  assert.equal(await page.eval(() => document.querySelectorAll('main [aria-label="QPay QR код"]').length), 1, "нэг QR");
  await tab("Төлсөн");
  await page.text("Цуцалсан");
  assert.deepEqual(writes(), []);
  assert.ok(await page.eval(() => location.search.includes("tab=history")));
});

test("итгэл: OWNER эхлээд хариуцагчаа сонгоно; хүсэлт бүр хариуцагчтай, солиход сонголт хоосорно", async () => {
  const lines = [lineOf(0), lineOf(1), lineOf(2, { ownerAdminId: "op2", ownerName: "Х. Хуучин" })];
  const server = leasingServer({ role: "OWNER", lines });
  server.lock("q7", "QPAY", ["s2"]);
  await open(server, "/itgel");
  await page.text("PH-000ABC");
  assert.deepEqual(await boxes(), {}, "хариуцагчгүйгээр чагталж болохгүй");
  assert.ok(!(await body()).includes("Төлбөр шалгах"), "хэнийх нь тодорхойгүй нэхэмжлэл гарахгүй");
  await field("Хариуцагч", "op1");
  await check("PH-000ABC сонгох");
  await check("PH-001ABC сонгох");
  await page.press("Хэсэгчлэн төлөх");
  await field("Төлөх дүн", "328000");
  await page.press("Хуваарилалт харах");
  await page.text("Сонгоогүй өрөнд орохгүй");
  await page.press("Хаах");
  await field("Хариуцагч", "op2");
  await picked("0 захиалга сонгосон");
  await qr();
  await field("Хариуцагч", "op1");
  await noQr();
  await check("PH-001ABC сонгох");
  await page.press("QPay-ээр төлөх");
  await qr();
  assert.deepEqual(writes().map((r) => [r.path, r.body]), [
    [`${ITGEL}/preview`, { settlementIds: ["s0", "s1"], amount: 328000, ownerAdminId: "op1" }],
    [`${ITGEL}/pay`, { settlementIds: ["s1"], method: "QPAY", ownerAdminId: "op1" }],
  ]);
  assert.ok(await page.eval(() => location.search.includes("owner=op1")));
});

test("итгэл: шүүлт URL-д; солигдож байхад хуучин мөрийг чагтлах, төлөх боломжгүй, хожуу хариу дарахгүй", async () => {
  const server = leasingServer();
  await open(server, "/itgel");
  await check("PH-001ABC сонгох");
  server.slow = (at, query) => (query.get("q") === "001" ? 900 : 0);
  await type("Захиалга, хэрэглэгч", "001");
  await page.waitFor("түгжигдсэн", () => [...document.querySelectorAll('main input[type="checkbox"]')].every((e) => e.disabled));
  assert.equal(await enabled("QPay-ээр төлөх"), false);
  for (const end = Date.now() + 3_000; Date.now() < end && !page.requests.some((r) => r.query.includes("q=001")); await sleep(30));
  await type("Захиалга, хэрэглэгч", "002");
  await page.waitFor("002", () => document.querySelectorAll('main input[type="checkbox"]').length === 1 && document.body.innerText.includes("PH-002ABC"));
  await sleep(900);
  assert.deepEqual(await boxes(), { "PH-002ABC": [false, false] });
  assert.ok(await page.eval(() => location.search.includes("q=002")));
  await page.press("Огноо, төлөв");
  await field("Төлөв", "PARTIAL");
  await page.text("Шүүлтэд тохирох тооцоо алга");
  await page.press("Шүүлт цэвэрлэх");
  await page.text("PH-003ABC");
  assert.ok(await page.eval(() => !location.search));
});

test("итгэл: QPay идэвхгүй бол төлөх товч хаалттай, хэнд хэлэхийг бичнэ", async () => {
  const server = leasingServer();
  server.qpayReady = false;
  await open(server, "/itgel");
  await check("PH-001ABC сонгох");
  await page.text("Итгэлийн QPay одоогоор идэвхгүй");
  assert.equal(await enabled("QPay-ээр төлөх"), false);
});

test("итгэл: олон бараатай захиалга мөр мөрөөр, 50-аас хэтрэхгүй; 210 мөр дээр чагт шууд", async () => {
  const lines = [lineOf(0), lineOf(0, { id: "s0b", productName: "Ус буцалгагч", sku: "Цэнхэр", qty: 2 }), ...Array.from({ length: 208 }, (_, i) => lineOf(i + 1))];
  const server = leasingServer({ lines });
  await open(server, "/itgel");
  await check("PH-000ABC, Ус буцалгагч сонгох");
  await picked("1 захиалга сонгосон");
  await page.press("Бүгдийг сонгох");
  await picked("49 захиалга, 50 мөр сонгосон");
  for (let i = 0; i < 4; i += 1) await page.press("Дараагийн мөрүүд").then(() => page.waitFor("мөр", (n) => document.querySelectorAll('main input[type="checkbox"]').length >= n, Math.min(210, 50 * (i + 2))));
  assert.equal((await boxes())["PH-150ABC"][1], true, "50 дүүрсэн");
  await page.press("Цэвэрлэх");
  await picked("0 захиалга сонгосон");
  const ms = await page.eval(() => new Promise((resolve) => { const box = [...document.querySelectorAll('main input[type="checkbox"]')].at(-1), at = performance.now(); box.click(); requestAnimationFrame(() => setTimeout(() => resolve(performance.now() - at))); }));
  assert.ok(ms < 400, `чагт ${Math.round(ms)}ms`);
  await picked("1 захиалга сонгосон");
});

test("итгэл: захиалга нээгээд буцахад сонголт хэвээр; дэлгүүрийн админ лизингийн хэсэгт орохгүй", async () => {
  await open(leasingServer(), "/itgel");
  await check("PH-001ABC сонгох");
  await page.press("PH-001ABC");
  await page.waitFor("захиалга", () => location.search.includes("order=o1"));
  await page.eval(() => history.back());
  await picked("1 захиалга сонгосон");
  assert.equal(sent("GET", `${ITGEL}/settlements`).length, 1);
  await page.close();
  for (const role of ["ADMIN", "STAFF"]) {
    await open(leasingServer({ role }), "/itgel");
    await page.waitFor("өөр хуудас руу", () => location.pathname.startsWith("/workspace/shop"));
    assert.deepEqual(page.requests.filter((r) => r.path.startsWith("/leasing/")), []);
    if (role === "ADMIN") await page.close();
  }
});

test("итгэл бүх өргөнд: урт нэртэй ч хуудас өргөсөхгүй", async () => {
  const lines = [lineOf(0), lineOf(0, { id: "s9", sku: "SKU-1", qty: 3 }), lineOf(1, { mismatch: { orderMissing: true, itemMissing: true, orderCode: false, qty: true, unitPrice: false, ledger: false } }), lineOf(2), lineOf(3)];
  for (const [path, text, prepare] of [["/itgel", "PH-000ABC", () => check("PH-001ABC сонгох")], ["/itgel?tab=pending", "ХААН 240112"], ["/itgel?tab=history", "Цуцалсан"], ["/itgel?owner=op1", "PH-000ABC"]]) {
    const server = leasingServer({ role: path.includes("owner") ? "OWNER" : "LEASING", long: true, lines });
    server.lock("pay1", "BANK_TRANSFER", ["s2"]);
    server.lock("q7", "QPAY", ["s3"]);
    await fits(server, path, text, prepare);
  }
});
