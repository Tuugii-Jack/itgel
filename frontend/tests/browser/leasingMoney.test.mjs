/** Лизингийн портал: Итгэлд төлөх, бэлэн бараа, тохиргоо, SMS. LEASING, OWNER хоёр эрхээр. Сервер хуурамч. Эхлээд `npm run build`. */
import assert from "node:assert/strict";
import { after, afterEach, before, test } from "node:test";
import { launchChrome, sleep } from "../helpers/chrome.mjs";
import { copyBuild, startNext } from "../helpers/nextServer.mjs";
import { ADMIN, LONG } from "./admin.mjs";
import { COLOR } from "./catalog.mjs";
import { leasingServer, leasingSettings, lineOf, manyReady, people } from "./leasingMoney.mjs";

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
  // Жагсаалтын хариу ирээгүй бол хүн сонгож чадахгүй: сонголт нь гарч ирэхийг хүлээнэ.
  if (input.tagName === "SELECT" && ![...input.options].some((o) => o.value === text)) return false;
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
const check = (label) => page.waitFor(`чагт «${label}»`, (name) => { const box = [...document.querySelectorAll('input[type="checkbox"]')].find((e) => { const code = /^Тавиур \w+/.exec(name)?.[0], label = e.getAttribute("aria-label") ?? ""; return code ? label.includes(code) && label.endsWith("сонгох") : label === name || label.endsWith(`, ${name}`); }); if (!box || box.disabled) return false; box.click(); return true; }, label);
/** Чагтуудын байдал: нэр → [чагттай, идэвхгүй]. */
const boxes = () => page.eval(() => Object.fromEntries([...document.querySelectorAll('main input[type="checkbox"]')].map((e) => [/Тавиур \w+/.exec(e.getAttribute("aria-label"))?.[0] ?? e.getAttribute("aria-label")?.replace(" сонгох", ""), [e.checked, e.disabled]])));
const tab = (name) => page.waitFor(`таб «${name}»`, (start) => { const found = [...document.querySelectorAll("main nav button")].find((e) => e.innerText.replace(/\s+/g, " ").trim().startsWith(start)); found?.click(); return Boolean(found); }, name);
/** Харагдаж байгаа товч: идэвхтэй эсэх, байхгүй бол null. */
const enabled = (name) => page.eval((n) => { const found = [...document.querySelectorAll("button")].filter((e) => e.getClientRects().length && e.innerText.trim() === n).at(-1); return found ? !found.disabled : null; }, name);
/** Дэлгэц бүрийн өргөнд: хуудас яг өргөнтэй, утсанд хүснэгтгүй, 14px-ээс жижиг бичвэргүй, «·» тэмдэггүй. */
const fits = async (server, path, text, prepare, widths = [320, 360, 390, 768, 1024, 1280, 1440]) => {
  await open(server, path, { width: widths[0], height: 860 });
  await page.text(text);
  await prepare?.();
  // QR-ын зураг тусдаа ачаалагдана: түр бичвэрийг нь таслагдсан бичвэр гэж тоолохгүй.
  await page.waitFor("QR зурагдсан", () => ![...document.querySelectorAll("main *")].some((e) => e.children.length === 0 && e.textContent.trim() === "QR…"));
  for (const width of widths) {
    await page.resize(width);
    await page.waitFor(`${width}px`, (w) => document.documentElement.clientWidth === w && (w >= 1024 || !document.querySelector("main table")), width);
    // Өргөн солигдсоны дараа зурагдаж дууссан хуудсыг хэмжинэ.
    await page.eval(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true)))));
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
  await page.text("Тавиур 000ABC");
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
  await check("Тавиур 000ABC сонгох");
  await check("Тавиур 001ABC сонгох");
  await picked("2 захиалга сонгосон");
  await picked("613,000₮");
  await page.press("QPay-ээр төлөх", 5);
  await page.text("Хаан банк");
  assert.deepEqual(writes().map((r) => [r.method, r.path, r.body]), [["POST", `${ITGEL}/pay`, { settlementIds: ["s0", "s1"], method: "QPAY" }]]);
  await page.text("QPay нэхэмжлэл хүлээгдэж байна.");
  await picked("0 захиалга сонгосон");
  assert.deepEqual(Object.keys(await boxes()), ["Тавиур 002ABC", "Тавиур 003ABC"], "түгжигдсэн мөр чагтгүй");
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
  await check("Тавиур 002ABC сонгох");
  await check("Тавиур 001ABC сонгох");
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
  for (const code of ["Тавиур 001ABC", "Тавиур 002ABC", "Тавиур 003ABC"]) await check(`${code} сонгох`);
  await page.press("Хэсэгчлэн төлөх");
  await field("Төлөх дүн", "400000");
  await page.press("Хуваарилалт харах");
  await page.press("QPay-ээр 400,000₮ төлөх");
  await qr();
  // 266,000 (хамгийн эрт) бүтнээр, 299,000-аас 134,000. Гурав дахь нь нэхэмжлэлд ороогүй тул чөлөөтэй.
  await page.waitFor("жагсаалт шинэчлэгдсэн", () => document.querySelectorAll('main input[type="checkbox"]').length === 1);
  assert.deepEqual(await boxes(), { "Тавиур 001ABC": [false, false] });
  server.receive("q1");
  await page.press("Төлбөр шалгах");
  await page.text("Итгэлд төлөгдлөө");
  await page.waitFor("хоёр мөр", () => document.querySelectorAll('main input[type="checkbox"]').length === 2);
  await page.text("төлсөн 134,000₮");
  await check("Тавиур 001ABC сонгох");
  await check("Тавиур 002ABC сонгох");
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
  await check("Тавиур 001ABC сонгох");
  await page.press("QPay-ээр төлөх");
  await nearby("холбогдож чадсангүй");
  await qr();
  await picked("0 захиалга сонгосон");
  await page.settled();
  assert.equal(await enabled("QPay-ээр төлөх"), false);
  assert.equal(writes().length, 1);
  // Хэсэгчилсэн төлөлт ч мөн адил: цонх хаагдаж, алдаа, үүссэн нэхэмжлэл нь хуудсан дээр.
  await check("Тавиур 002ABC сонгох");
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
  await check("Тавиур 001ABC сонгох");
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
  await page.settled();
  assert.deepEqual(writes().map((r) => [r.path, r.body]), Array(2).fill([`${ITGEL}/payments/q7/cancel`, null]));
  assert.deepEqual(await boxes(), { "Тавиур 000ABC": [false, false], "Тавиур 001ABC": [false, false], "Тавиур 002ABC": [false, false], "Тавиур 003ABC": [false, false] });

  await page.close();
  const paid = leasingServer();
  paid.lock("q8", "QPAY", ["s1"]);
  paid.receive("q8");
  await open(paid, "/itgel");
  await page.press("Цуцлах");
  await page.press("Тийм, цуцлах");
  await page.text("Төлбөр аль хэдийн орсон тул цуцлахгүй.");
  await noQr();
  await gone("Тавиур 001ABC");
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
  await gone("Тавиур 000ABC");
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
  await page.text("Тавиур 000ABC");
  assert.deepEqual(await boxes(), {}, "хариуцагчгүйгээр чагталж болохгүй");
  assert.ok(!(await body()).includes("Төлбөр шалгах"), "хэнийх нь тодорхойгүй нэхэмжлэл гарахгүй");
  await field("Хариуцагч", "op1");
  await check("Тавиур 000ABC сонгох");
  await check("Тавиур 001ABC сонгох");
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
  await check("Тавиур 001ABC сонгох");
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
  await check("Тавиур 001ABC сонгох");
  server.slow = (at, query) => (query.get("q") === "001" ? 900 : 0);
  await type("Захиалга, хэрэглэгч", "001");
  await page.waitFor("түгжигдсэн", () => [...document.querySelectorAll('main input[type="checkbox"]')].every((e) => e.disabled));
  assert.equal(await enabled("QPay-ээр төлөх"), false);
  for (const end = Date.now() + 3_000; Date.now() < end && !page.requests.some((r) => r.query.includes("q=001")); await sleep(30));
  await type("Захиалга, хэрэглэгч", "002");
  await page.waitFor("002", () => document.querySelectorAll('main input[type="checkbox"]').length === 1 && document.body.innerText.includes("Тавиур 002ABC"));
  await sleep(900);
  assert.deepEqual(await boxes(), { "Тавиур 002ABC": [false, false] });
  assert.ok(await page.eval(() => location.search.includes("q=002")));
  await page.press("Огноо, төлөв");
  await field("Төлөв", "PARTIAL");
  await page.text("Шүүлтэд тохирох тооцоо алга");
  await page.press("Шүүлт цэвэрлэх");
  await page.text("Тавиур 003ABC");
  assert.ok(await page.eval(() => !location.search));
});

test("итгэл: QPay идэвхгүй бол төлөх товч хаалттай; хүлээгдэж байгаа нэхэмжлэл уншигдаагүйг нуухгүй", async () => {
  const server = leasingServer();
  server.qpayReady = false;
  server.reads["/pending"] = { status: 500, body: { error: { code: "ERROR", message: "Түр алдаа." } } };
  await open(server, "/itgel");
  await check("Тавиур 001ABC сонгох");
  await page.text("Итгэлийн QPay одоогоор идэвхгүй");
  assert.equal(await enabled("QPay-ээр төлөх"), false);
  await nearby("Түр алдаа.");
});

test("итгэл: олон бараатай захиалга мөр мөрөөр, 50-аас хэтрэхгүй; 210 мөр дээр чагт шууд", async () => {
  const lines = [lineOf(0), lineOf(0, { id: "s0b", productName: "Ус буцалгагч", sku: "Цэнхэр", qty: 2 }), ...Array.from({ length: 208 }, (_, i) => lineOf(i + 1))];
  const server = leasingServer({ lines });
  await open(server, "/itgel");
  await check("Ус буцалгагч сонгох");
  await picked("1 захиалга сонгосон");
  await page.press("Бүгдийг сонгох");
  await picked("49 захиалга, 50 мөр сонгосон");
  for (let i = 0; i < 4; i += 1) {
    await page.ready("Дараагийн мөрүүд");
    await page.press("Дараагийн мөрүүд");
    await page.waitFor("мөр", (n) => document.querySelectorAll('main input[type="checkbox"]').length >= n, Math.min(210, 50 * (i + 2)));
  }
  assert.equal((await boxes())["Тавиур 150ABC"][1], true, "50 дүүрсэн");
  await page.press("Цэвэрлэх");
  await picked("0 захиалга сонгосон");
  const ms = await page.eval(() => new Promise((resolve) => { const box = [...document.querySelectorAll('main input[type="checkbox"]')].at(-1), at = performance.now(); box.click(); requestAnimationFrame(() => setTimeout(() => resolve(performance.now() - at))); }));
  assert.ok(ms < 400, `чагт ${Math.round(ms)}ms`);
  await picked("1 захиалга сонгосон");
});

test("итгэл: захиалга нээгээд буцахад сонголт хэвээр; дэлгүүрийн админ лизингийн хэсэгт орохгүй", async () => {
  await open(leasingServer(), "/itgel");
  await check("Тавиур 001ABC сонгох");
  await page.press("Э. Анужин");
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
  for (const [path, text, prepare] of [["/itgel", LONG.product, () => page.eval(() => document.querySelectorAll('main input[type="checkbox"]')[1].click())], ["/itgel?tab=pending", "ХААН 240112"], ["/itgel?tab=history", "Цуцалсан"], ["/itgel?owner=op1", LONG.product]]) {
    const server = leasingServer({ role: path.includes("owner") ? "OWNER" : "LEASING", long: true, lines });
    server.lock("pay1", "BANK_TRANSFER", ["s2"]);
    server.lock("q7", "QPAY", ["s3"]);
    await fits(server, path, text, prepare);
  }
});

/* --- Бэлэн бараа --- */
const GOODS = "/leasing/products";
/** Нэр нь, эсвэл `aria-label` нь ингэж эхэлсэн харагдаж байгаа товч. */
const click = (name) => page.waitFor(`товч «${name}»`, (n) => { const found = [...document.querySelectorAll("main button")].find((e) => e.getClientRects().length && !e.disabled && (e.innerText.trim().startsWith(n) || e.getAttribute("aria-label")?.startsWith(n))); found?.click(); return Boolean(found); }, name);
const IMG = (url) => url.slice(url.lastIndexOf("#") + 1);
const wrote = () => writes().map((r) => [r.method, r.path, r.body?.images ? { ...r.body, images: r.body.images.map(IMG) } : r.body]);
/** Үлдэгдлийн нүд: хослолын нэрээр. */
const cell = (label, value) => page.waitFor(`нүд «${label}»`, ([name, text]) => {
  const input = [...document.querySelectorAll("main label")].find((e) => e.getClientRects().length && e.textContent.trim() === name)?.querySelector("input");
  if (!input) return false;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, text);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  return true;
}, [label, value]);
const cellOf = (label) => page.eval((name) => [...document.querySelectorAll("main label")].find((e) => e.getClientRects().length && e.textContent.trim() === name)?.querySelector("input")?.value, label);
const files = (n) => page.waitFor("файл сонгох", async (count) => {
  const input = document.querySelector('input[type="file"]');
  if (!input || input.disabled) return false;
  const all = new DataTransfer(), canvas = document.createElement("canvas");
  canvas.width = canvas.height = 40;
  for (let i = 1; i <= count; i += 1) all.items.add(new File([await new Promise((done) => canvas.toBlob(done, "image/png"))], `f${i}.png`, { type: "image/png" }));
  input.files = all.files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
}, n);
const closed = () => page.waitFor("маягт хаагдсан", () => !location.search.includes("edit") && !location.search.includes("new"));

test("бэлэн бараа: зарагдаж байгаа, нуусан хоёр таб; нуух, гаргах нэг хүсэлт, алдаа нь мөрөндөө", async () => {
  const server = leasingServer();
  await open(server, "/ready");
  await page.text("Ус буцалгагч");
  await page.settled();
  assert.deepEqual(page.requests.map((r) => r.path).filter((path) => path !== "/admin/auth/me").sort(), ["/leasing/finance/ready/stock", GOODS]);
  await page.waitFor("таб", () => [...document.querySelectorAll("main nav button")].map((e) => e.innerText.replace(/\s+/g, " ").trim()).join() === "Зарагдаж байгаа 3,Нуусан 1");
  const text = (await body()).replace(/\s+/g, " ");
  for (const word of ["лизингээс шилжсэн", "289,000₮ 2 ш 0 ш 2 ш", "250,000₮ 3 ш 1 ш 2 ш", "Нийт байгаа 11 ш"]) assert.ok(text.includes(word), word);
  assert.ok(!text.includes("Хуучин ширээ"));
  server.fail = { status: 409, body: { error: { code: "CONFLICT", message: "Төлөв өөрчлөгдсөн байна." } } };
  await click("Модон ор: нуух");
  await nearby("Төлөв өөрчлөгдсөн байна.");
  server.fail = null;
  server.delay = 250;
  // Алдаа гарсны дараа ч эргэлдэгч нь 0.4 секунд үлдэж, тэр хооронд даралт авахгүй.
  await page.waitFor("товч чөлөөлөгдөх", () => { const b = document.querySelector('[aria-label="Модон ор: нуух"]'); return Boolean(b) && !b.disabled && !b.getAttribute("aria-busy"); });
  await page.eval(() => { const b = document.querySelector('[aria-label="Модон ор: нуух"]'); for (let i = 0; i < 5; i += 1) b.click(); });
  await gone("Модон ор");
  await tab("Нуусан");
  await click("Хуучин ширээ: дэлгүүрт гаргах");
  await gone("Хуучин ширээ");
  assert.deepEqual(wrote(), [["PATCH", `${GOODS}/rounds/rg2`, { status: "HIDDEN" }], ["PATCH", `${GOODS}/rounds/rg2`, { status: "HIDDEN" }], ["PATCH", `${GOODS}/rounds/rg4`, { status: "ACTIVE" }]]);
});

test("бэлэн бараа: хайлт URL-д, хожуу хариу дарахгүй, буцаахад мөр түгжигдэхгүй", async () => {
  const server = leasingServer();
  server.slow = (at, query) => (query.get("q") === "ор" ? 900 : 0);
  await open(server, "/ready");
  await page.text("Ус буцалгагч");
  await type("Барааны нэр", "ор");
  await page.waitFor("түгжигдсэн", () => document.querySelector('[aria-label="Ус буцалгагч: засах"]')?.disabled);
  await type("Барааны нэр", "");
  await page.waitFor("чөлөөтэй", () => document.querySelector('[aria-label="Ус буцалгагч: засах"]')?.disabled === false);
  await type("Барааны нэр", "ор");
  for (const end = Date.now() + 3_000; Date.now() < end && !page.requests.some((r) => r.query.includes("q="));) await sleep(30);
  await type("Барааны нэр", "шкаф");
  await gone("Ус буцалгагч");
  await sleep(900);
  assert.ok((await body()).includes("Хээтэй шкаф") && !(await body()).includes("Модон ор"));
  assert.ok(decodeURIComponent(await page.eval(() => location.search)).includes("q=шкаф"));
});

test("бэлэн бараа: зөвхөн үнэ засахад үлдэгдэл илгээхгүй; энэ хооронд зарагдсан тоо хэвээр", async () => {
  const server = leasingServer();
  await open(server, "/ready", PHONE);
  await click("Модон ор: засах");
  await field("Зарах үнэ", "245000");
  server.goods[1].rounds[0].stock = 2;
  server.delay = 250;
  await page.press("Хадгалах", 5);
  await closed();
  assert.deepEqual(wrote(), [["PATCH", `${GOODS}/rounds/rg2`, { sellPrice: 245000 }]]);
  assert.equal(server.goods[1].rounds[0].stock, 2);
  await page.text("245,000₮");
});

test("бэлэн бараа: тоо засахад зарагдсаныг мэдээлж, бичсэн тоо хэвээр; баригдсанаас бага бол товчны дэргэд хэлнэ", async () => {
  const server = leasingServer();
  await open(server, "/ready?edit=g2&round=rg2");
  await page.text("1 ш нь захиалгад түр баригдсан");
  await field("Барааны нэр", "Модон том ор");
  await field("Тоо ширхэг", "8");
  server.goods[1].rounds[0].stock = 2;
  await page.press("Хадгалах");
  await nearby("одоо 2 ш");
  assert.equal(await valueOf("Тоо ширхэг"), "8");
  await field("Тоо ширхэг", "0");
  await page.press("Хадгалах");
  await nearby("бага үлдэгдэл тавих боломжгүй");
  await field("Тоо ширхэг", "7");
  await page.press("Хадгалах");
  await closed();
  const count = (stock, seen) => ["PATCH", `${GOODS}/rounds/rg2`, { stock, skuStocks: [], seen: { stock: seen, skuStocks: [] } }], name = ["PATCH", `${GOODS}/g2`, { name: "Модон том ор" }];
  assert.deepEqual(wrote(), [name, count(8, 3), name, count(0, 2), name, count(7, 2)]);
  assert.equal(server.goods[1].rounds[0].stock, 7);
});

test("бэлэн бараа: нэр нь хадгалагдсан ч тоо нь 409 болсны дараа нэрээ буцаавал анхны нэр нь явна", async () => {
  const server = leasingServer();
  await open(server, "/ready?edit=g2&round=rg2");
  await page.text("1 ш нь захиалгад түр баригдсан");
  await field("Барааны нэр", "Андуурсан");
  await field("Тоо ширхэг", "8");
  server.goods[1].rounds[0].stock = 2;
  await page.press("Хадгалах");
  await nearby("одоо 2 ш");
  await field("Барааны нэр", "Модон ор");
  await page.press("Хадгалах");
  await closed();
  assert.deepEqual([server.goods[1].name, server.goods[1].rounds[0].stock], ["Модон ор", 8]);
});

test("бэлэн бараа: сонголт нэмэхэд бичсэн тоо хэвээр; хослол бүрийн үлдэгдэл явна", async () => {
  const server = leasingServer();
  await open(server, "/ready?edit=g3&round=rg3");
  await cell("Хар", "9");
  // Энэ хооронд цагаанаас нэг зарагдсан: хөндөөгүй тоо нь серверийнхээр үлдэнэ.
  server.goods[2].rounds[0].skuStocks[1].stock = 1;
  await page.waitFor("утга бичих", () => { const input = [...document.querySelectorAll("main input")].find((e) => /Өнгө/.test(e.getAttribute("aria-label") ?? e.placeholder ?? "")); if (!input) return false; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "Ногоон"); input.dispatchEvent(new Event("input", { bubbles: true })); return true; });
  await page.press("Хадгалах");
  await nearby("Бичсэн сонголтыг нэмлээ");
  assert.deepEqual([await cellOf("Хар"), await cellOf("Цагаан"), await cellOf("Ногоон")], ["9", "2", ""]);
  assert.deepEqual(writes(), []);
  await cell("Ногоон", "4");
  await page.press("Хадгалах");
  await closed();
  const rows = (...all) => all.map(([value, stock]) => ({ selections: { Өнгө: value }, stock }));
  assert.deepEqual(wrote(), [
    ["PATCH", `${GOODS}/g3`, { options: [{ name: "Өнгө", values: [...COLOR.values, "Ногоон"] }] }],
    ["PATCH", `${GOODS}/rounds/rg3`, { stock: 15, skuStocks: rows(["Хар", 9], ["Цагаан", 2], ["Ногоон", 4]), seen: { stock: 5, skuStocks: rows(["Хар", 3], ["Цагаан", 2]) } }],
  ]);
  assert.deepEqual(server.goods[2].rounds[0].skuStocks.map((row) => row.stock), [9, 1, 4]);
});

test("бэлэн бараа нэмэх: OWNER эзэмшигчээ сонгоно; хариу тасарвал дахин дарахад давхар үүсэхгүй, бичсэн нь хэвээр", async () => {
  const server = leasingServer({ role: "OWNER" });
  await open(server, "/ready");
  await page.press("Бараа нэмэх");
  await field("Барааны нэр", "Хүлцэх ор");
  await field("Зарах үнэ", "180000");
  await field("Тоо ширхэг", "2");
  await page.press("Хадгалах");
  await nearby("эзэмшигчээ сонгоно уу");
  assert.deepEqual(writes(), []);
  await field("Лизингийн эзэмшигч", "op1");
  server.net = "lost";
  await page.press("Хадгалах");
  await nearby("Дахин дарахад давхар үүсэхгүй");
  assert.equal(await valueOf("Барааны нэр"), "Хүлцэх ор");
  server.net = "ok";
  server.delay = 250;
  await field("Зарах үнэ", "185000");
  await page.press("Хадгалах", 5);
  await closed();
  const made = { name: "Хүлцэх ор", categoryId: "cat0", images: [], options: [] }, rest = { stock: 2, skuStocks: [], status: "ACTIVE", ownerAdminId: "op1" };
  assert.deepEqual(wrote(), [["POST", GOODS, { ...made, sellPrice: 180000, ...rest }], ["PATCH", `${GOODS}/made1`, made], ["PATCH", `${GOODS}/rounds/rmade1`, { ...made, sellPrice: 185000, ...rest }]]);
  assert.equal(server.goods.filter((row) => row.name === "Хүлцэх ор").length, 1);
  await page.text("185,000₮");
});

test("бэлэн бараа нэмэх: зураг ороход ноорог үүснэ, тасарсныг дахин оруулна, хадгалахад дэлгүүрт гарна", async () => {
  const server = leasingServer();
  server.uploads = (n) => (n === 2 ? { drop: true } : null);
  await open(server, "/ready?new=1");
  await field("Барааны нэр", "Хүлцэх ор");
  await files(2);
  await nearby("1 зураг ороогүй байна");
  const draft = { name: "Хүлцэх ор", categoryId: "cat0", images: [], options: [] };
  assert.deepEqual(wrote()[0], ["POST", GOODS, { ...draft, sellPrice: 1, stock: 0, status: "DRAFT" }]);
  await click("Дахин оролдох");
  await page.waitFor("хоёр зураг", () => document.querySelectorAll('ul[aria-label="Барааны зургууд"] li[draggable]').length === 2);
  await field("Зарах үнэ", "180,000");
  await field("Тоо ширхэг", "2");
  await page.press("Хадгалах");
  await closed();
  const saved = { ...draft, images: ["up1", "up3"] };
  assert.deepEqual(wrote().slice(-2), [["PATCH", `${GOODS}/made1`, saved], ["PATCH", `${GOODS}/rounds/rmade1`, { ...saved, sellPrice: 180000, stock: 2, skuStocks: [], status: "ACTIVE" }]]);
  assert.equal(sent("POST", GOODS).length, 1);
});

test("бэлэн бараа: дэлгүүрт харуулах чагт, ноорог; тайлбарыг арилгаж болно; хадгалаагүй гарахдаа асууна", async () => {
  const server = leasingServer();
  await open(server, "/ready?edit=g2&round=rg2");
  await field("Тайлбар", "");
  await page.waitFor("чагт", () => { const box = document.querySelector('main input[type="checkbox"]'); box?.click(); return Boolean(box); });
  await page.press("Болих");
  await page.press("Үгүй");
  await page.press("Хадгалах");
  await closed();
  assert.deepEqual(wrote(), [["PATCH", `${GOODS}/g2`, { description: "" }], ["PATCH", `${GOODS}/rounds/rg2`, { status: "HIDDEN" }]]);
  await tab("Нуусан");
  await click("Модон ор: засах");
  await page.press("Ноорог хадгалах");
  await closed();
  assert.equal(server.goods[1].rounds[0].status, "DRAFT");
  await page.text("Ноорог");
});

test("бэлэн бараа: 260 бараа хуудаслаж, хайлт шууд", async () => {
  const server = leasingServer({ goods: manyReady(260) });
  await open(server, "/ready");
  await page.press("Үлдсэн 160 барааг үзэх");
  await page.press("Үлдсэн 60 барааг үзэх");
  await page.waitFor("бүгд", () => document.querySelectorAll("main tbody tr").length === 208);
  const ms = await page.eval(() => new Promise((resolve) => { const at = performance.now(), tab = [...document.querySelectorAll("main nav button")][1]; tab.click(); requestAnimationFrame(() => setTimeout(() => resolve(performance.now() - at))); }));
  assert.ok(ms < 600, `таб ${Math.round(ms)}ms`);
  assert.equal(sent("GET", GOODS).length, 3);
});

test("бэлэн бараа бүх өргөнд: жагсаалт, засах, нэмэх", async () => {
  for (const [path, text, role] of [["/ready", "Зарж болох"], ["/ready?edit=g3&round=rg3", "Дэлгүүрт харуулах"], ["/ready?new=1", "Лизингийн эзэмшигч", "OWNER"]]) await fits(leasingServer({ long: true, role }), path, text);
});

/* --- Тохиргоо --- */
const CONFIG = "/leasing/settings";
const section = (name) => page.waitFor(`хэсэг «${name}»`, (label) => { const found = [...document.querySelectorAll('nav[aria-label="Тохиргооны хэсэг"] button')].find((e) => e.innerText.trim() === label); found?.click(); return Boolean(found); }, name);
/** Шатлалын мөрийн талбар. */
const tier = (row, name, value) => page.waitFor(`${row}-р шатлал, ${name}`, ([n, label, text]) => { const input = [...(document.querySelector(`[aria-label="${n}-р шатлал"]`)?.querySelectorAll("label") ?? [])].find((e) => e.innerText.startsWith(label))?.querySelector("input"); if (!input) return false; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, text); input.dispatchEvent(new Event("input", { bubbles: true })); return true; }, [row, name, value]);
const stored = () => page.text("Өөрчлөлт алга");

test("тохиргоо: зөвхөн өөрчилсөн талбар явна, өөр хүний энэ хооронд зассан нь хэвээр; 5 даралт нэг хүсэлт, тасарсан ч бичсэн нь үлдэнэ", async () => {
  const server = leasingServer();
  await open(server, "/settings?section=contact", PHONE);
  assert.equal(await page.waitFor("нэр", () => document.querySelector("main input")?.value), "Итгэл лизинг");
  assert.deepEqual(page.requests.map((r) => r.path).filter((path) => path !== "/admin/auth/me"), [CONFIG]);
  await field("Утас", "9911");
  await page.press("Хадгалах");
  await nearby("8 оронтой монгол дугаар");
  await field("Утас", "99112233");
  server.settings = { ...server.settings, bankAccountNumber: "777" };
  server.fail = { drop: true };
  await page.press("Хадгалах");
  await nearby("холбогдож чадсангүй");
  assert.equal(await valueOf("Утас"), "99112233");
  server.fail = null;
  server.delay = 250;
  await page.press("Хадгалах", 5);
  await stored();
  assert.deepEqual(wrote().map((r) => r[2]), [{ contactPhone: "9911" }, { contactPhone: "99112233" }, { contactPhone: "99112233" }]);
  assert.equal(server.settings.bankAccountNumber, "777");
  await section("Данс");
  // Хэсэг URL-аар солигддог: өмнөх хэсгийн талбарыг биш, дансныхыг хүлээнэ.
  await page.text("Дансны дугаар");
  assert.equal(await valueOf("Дансны дугаар"), "777");
});

test("тохиргоо: шимтгэл, хуваарийн буруу, хоосон утга илгээгдэхгүй; хэсэг солиход бичсэн нь хэвээр, буцааж болно", async () => {
  const server = leasingServer();
  await open(server, "/settings");
  await page.press("Шатлал нэмэх");
  await page.press("Хадгалах");
  await nearby("бүхэл тоогоор");
  await tier(1, "Үнэ", "300000");
  await tier(1, "Шимтгэл", "13,5");
  await page.press("2 хуваах");
  await field("Сүүлийнх хүртэл", "90");
  await page.press("Хадгалах");
  await nearby("60 хүртэл");
  await field("Сүүлийнх хүртэл", "16");
  await section("Нөхцөл");
  await field("Гарчиг", "Шинэ нөхцөл");
  await page.text("Хадгалаагүй: Шимтгэл, хуваарь, Нөхцөл");
  assert.deepEqual(writes(), []);
  await page.press("Хадгалах");
  await stored();
  assert.deepEqual(wrote(), [["PATCH", CONFIG, { feeTiers: [{ minAmount: 300000, ratePercent: 13.5 }, ...leasingSettings().feeTiers], payGaps: [5, 16], termsTitle: "Шинэ нөхцөл" }]]);
  await section("Шимтгэл, хуваарь");
  await click("3-р шатлалыг хасах");
  await page.press("Буцаах");
  await stored();
  assert.equal(await page.eval(() => document.querySelectorAll('main [role="group"][aria-label$="шатлал"]').length), 4);
  await click("Жишээг авах");
  await page.waitFor("жишээ", () => document.querySelectorAll('main [role="group"][aria-label$="шатлал"]').length === 2);
  assert.equal(writes().length, 1);
});

test("тохиргоо: SMS загварыг анхных руу нь буцаана; тооцоог хадгалаагүй шимтгэлээр турших", async () => {
  await open(leasingServer(), "/settings?section=sms");
  await click("Хоцорсон: анхны бичвэр");
  assert.match(await valueOf("Хоцорсон"), /хугацаа хэтэрсэн байна/);
  await field("Өнөөдөр төлөх", "а".repeat(401));
  await page.press("Хадгалах");
  await nearby("400 тэмдэгтээс урт");
  await section("Шимтгэл, хуваарь");
  await tier(3, "Шимтгэл", "10");
  await section("Тооцоо турших");
  await field("Барааны үнэ", "300,000");
  for (const text of ["Одоо төлөх шимтгэл, 10%", "30,000₮", "3 хуваахад, нэг удаад", "100,000₮", "330,000₮", "Эхлээд 30,000₮ шимтгэл төлнө.", "Шимтгэл нь 10%."]) await page.text(text);
  assert.deepEqual(writes(), []);
});

test("тохиргоо: уншиж чадаагүй бол дахин оролдоно; OWNER ч нээнэ", async () => {
  const server = leasingServer({ role: "OWNER" });
  server.reads[CONFIG] = { status: 500, body: { error: { code: "ERROR", message: "Түр алдаа." } } };
  await open(server, "/settings");
  await nearby("Түр алдаа.");
  delete server.reads[CONFIG];
  await click("Дахин оролдох");
  await page.text("Шатлал нэмэх");
});

test("тохиргоо бүх өргөнд", async () => {
  for (const [id, text] of [["terms", "Шатлал нэмэх"], ["contact", "Чатын холбоос"], ["payment", "Нэмэлт заавар"], ["copy", "Дэлгэрэнгүй"], ["sms", "Бараа ирсэн, төлөөгүй"], ["preview", "Нийт төлөх"]]) await fits(leasingServer({ long: true }), `/settings?section=${id}`, text);
});

/* --- SMS --- */
const SMS = "/leasing/sms";
const person = (name) => page.waitFor(`хүн «${name}»`, (n) => { const row = [...document.querySelectorAll('ul[aria-label="Хэрэглэгчид"] label')].find((e) => e.innerText.includes(n)); const box = row?.querySelector("input"); if (!box || box.disabled) return false; box.click(); return true; }, name);
const sentSms = () => sent("POST", SMS);
/** Асуултад харагдаж байгаа хүмүүс. */
const asking = (n) => page.waitFor(`асуулт, ${n} дугаар`, (count) => document.querySelector('[role="alertdialog"]')?.innerText.startsWith(`${count} дугаарт SMS илгээх үү?`) && [...document.querySelectorAll('ul[aria-label="Хүлээн авах хүмүүс"] li')].map((e) => e.innerText.trim()), n);
const settle = () => sleep(750);

test("SMS: яг хэнд, юу очихыг харуулж нэг асууна; Болих бол явахгүй, 5 даралт нэг хүсэлт, бие өмнөх шигээ", async () => {
  const server = leasingServer();
  await open(server, "/sms", PHONE);
  await person("Б. Болор");
  assert.deepEqual(page.requests.map((r) => r.path).filter((path) => path !== "/admin/auth/me"), ["/leasing/customers"]);
  await person("Э. Анужин");
  await type("Таслалаар", "8811-2233, 99100000");
  await type("Жишээ: itgel", "itgel 1-р сарын 1-нд амарна. https://bad.test/x");
  await page.text("3 / 40 дугаар");
  await page.text("3 дугаар × 1 SMS = 3 SMS явна. Үнэ нь манай системд бүртгэлгүй тул дүнг бодоогүй.");
  await page.press("Шалгах");
  assert.deepEqual(await asking(3), ["Б. Болор 9910-0000", "Э. Анужин 9910-0001", "8811-2233"]);
  await page.text("Нийт 3 SMS");
  assert.ok(!(await page.eval(() => document.querySelector('[role="alertdialog"]').innerText)).includes("bad.test"), "илгээх бичвэр нь серверийн цэвэрлэсэн нь");
  await page.press("Болих");
  assert.deepEqual(sentSms(), []);
  await page.press("Шалгах");
  await asking(3);
  await settle();
  server.delay = 250;
  await page.press("Тийм, илгээх", 5);
  await page.text("3 хүнд илгээлээ");
  const [{ body: sentBody }] = sentSms();
  assert.equal(sentSms().length, 1);
  assert.deepEqual(Object.keys(sentBody), ["phones", "text", "previewToken", "sendKey"]);
  assert.deepEqual([sentBody.phones, sentBody.text], [["99100000", "99100001", "88112233"], "itgel 1-р сарын 1-нд амарна."]);
  assert.deepEqual(sent("POST", `${SMS}/preview`)[0].body, { phones: ["99100000", "99100001", "88112233"], text: "itgel 1-р сарын 1-нд амарна. https://bad.test/x" });
  await page.text("0 / 40 дугаар");
  assert.equal(await valueOf("Мессеж"), "");
});

test("SMS: хариу тасарвал үлдсэн нь зогсоно; дахин илгээхэд, хуудас дахин ачаалсан ч хэнд ч хоёр очихгүй", async () => {
  const server = leasingServer();
  server.lostBatch = 2;
  await open(server, "/sms");
  const list = Array.from({ length: 20 }, (_, i) => `8811${1000 + i}`);
  const compose = async () => { await type("Таслалаар", list.join(", ")); await type("Жишээ: itgel", "itgel амралтын мэдэгдэл"); await page.press("Шалгах"); await asking(20); await settle(); };
  await compose();
  await page.press("Тийм, илгээх");
  await nearby("8 / 20 дугаарын хүсэлт дууссан");
  assert.equal(sentSms().length, 2, "дараагийн хэсэг явахгүй");
  assert.equal(server.sms.length, 16);
  await page.goto(`${AT}/sms`);
  await page.text("Өмнөх илгээлт бүрэн дуусаагүй");
  await compose();
  await page.press("Тийм, илгээх");
  await page.text("20 хүнд илгээлээ");
  await gone("Өмнөх илгээлт бүрэн дуусаагүй");
  assert.equal(new Set(sentSms().map((r) => r.body.sendKey)).size, 1);
  assert.deepEqual(sentSms().map((r) => r.body.phones.length), [8, 8, 8, 8, 4]);
  assert.deepEqual(server.sms.map((row) => row.phone).sort(), list);
  // Дууссаны дараах шинэ мессеж шинэ түлхүүртэй.
  await compose();
  await page.press("Тийм, илгээх");
  for (const end = Date.now() + 5_000; Date.now() < end && server.sms.length < 40;) await sleep(30);
  assert.equal(server.sms.length, 40);
  assert.equal(new Set(sentSms().map((r) => r.body.sendKey)).size, 2);
});

test("SMS: яваагүй хүн л сонгоотой үлдэнэ, дахин илгээхэд бусдад очихгүй; бичвэр солиход анхааруулна", async () => {
  const server = leasingServer();
  server.dead.add("99100001");
  await open(server, "/sms");
  for (const name of ["Б. Болор", "Э. Анужин", "Д. Номин"]) await person(name);
  await type("Жишээ: itgel", "itgel мэдэгдэл");
  await page.press("Шалгах");
  await asking(3);
  await settle();
  await page.press("Тийм, илгээх");
  await nearby("2 хүнд илгээсэн, 1 хүнд яваагүй. Э. Анужин 9910-0001: Дугаар ашиглалтад байхгүй.");
  await page.text("1 / 40 дугаар");
  assert.equal(await valueOf("Мессеж"), "itgel мэдэгдэл");
  await type("Жишээ: itgel", "itgel өөр мэдэгдэл");
  await page.text("өмнөхийг авсан хүнд шинэ мессеж бас очно");
  await page.press("Өмнөх бичвэрийг буцаах");
  server.dead.clear();
  await page.press("Шалгах");
  assert.deepEqual(await asking(1), ["Э. Анужин 9910-0001"]);
  await settle();
  await page.press("Тийм, илгээх");
  await page.text("1 хүнд илгээлээ");
  assert.equal(new Set(sentSms().map((r) => r.body.sendKey)).size, 1);
  assert.deepEqual(server.sms.map((row) => row.phone).sort(), ["99100000", "99100001", "99100002"]);
});

test("SMS: буруу, олон дугаар, урт бичвэр илгээгдэхгүй; асуулт гарсны дараа өөрчилбөл шинээр шалгана", async () => {
  await open(leasingServer(), "/sms");
  assert.equal(await page.waitFor("товч", () => { const b = [...document.querySelectorAll("main button")].find((e) => e.innerText.trim() === "Шалгах"); return b?.disabled ? "off" : b && "on"; }), "off");
  await type("Жишээ: itgel", "а".repeat(211));
  await type("Таслалаар", "99112233 99112233, 1234");
  await page.text("Буруу: 1234");
  await click("Зөвийг нь үлдээх");
  assert.equal(await valueOf("Өөр дугаар"), "99112233");
  await page.text("Мессеж 210 тэмдэгтээс урт байна");
  await type("Жишээ: itgel", "а".repeat(71));
  await page.text("71 / 210 тэмдэгт, 2 SMS");
  await page.text("1 дугаар × 2 SMS = 2 SMS");
  await type("Таслалаар", Array.from({ length: 41 }, (_, i) => `8811${1000 + i}`).join(" "));
  await page.text("Нэг удаад 40 хүртэл дугаарт илгээнэ");
  assert.equal(await enabled("Шалгах"), false);
  await type("Таслалаар", "88112233");
  await page.press("Шалгах");
  await asking(1);
  await type("Таслалаар", "88112234");
  await page.waitFor("асуулт хаагдсан", () => !document.querySelector('[role="alertdialog"]'));
  assert.deepEqual(sentSms(), []);
});

test("SMS: хайлт URL-д, солигдож байхад хуучин мөрийг сонгохгүй, сонгосон хүн хэвээр", async () => {
  const server = leasingServer();
  server.people = people(45);
  server.slow = (at, query) => (query.get("q") === "анужин" ? 900 : 0);
  await open(server, "/sms");
  await page.text("45 хүнээс эхний 30 нь");
  await person("Б. Болор");
  await type("Нэр, утас", "анужин");
  await page.waitFor("түгжигдсэн", () => [...document.querySelectorAll('ul[aria-label="Хэрэглэгчид"] input')].every((e) => e.disabled));
  for (const end = Date.now() + 3_000; Date.now() < end && !page.requests.some((r) => r.query.includes("q="));) await sleep(30);
  await type("Нэр, утас", "номин");
  await page.waitFor("номин", () => { const rows = [...document.querySelectorAll('ul[aria-label="Хэрэглэгчид"] li')]; return rows.length === 5 && rows.every((e) => e.innerText.includes("Номин")); });
  await sleep(900);
  assert.ok(!(await body()).includes("Анужин"));
  await page.text("Б. Болор 9910-0000");
  await click("Б. Болор хасах");
  await page.text("0 / 40 дугаар");
});

test("SMS бүх өргөнд: урт нэр, асуулттай", async () => {
  await fits(leasingServer({ long: true }), "/sms", "0 / 40 дугаар", async () => {
    await page.waitFor("хүн", () => { const all = [...document.querySelectorAll('ul[aria-label="Хэрэглэгчид"] input')]; all[0]?.click(); return Boolean(all[0]); });
    await type("Жишээ: itgel", "Х".repeat(140));
    await page.press("Шалгах");
    await asking(1);
  });
});
