/** Бараа, гаргалт, урьдчилсан, бэлэн, ангилал: ADMIN, STAFF эрхээр. Сервер хуурамч. Эхлээд `npm run build`. */
import assert from "node:assert/strict";
import { after, afterEach, before, test } from "node:test";
import { launchChrome, sleep } from "../helpers/chrome.mjs";
import { copyBuild, startNext } from "../helpers/nextServer.mjs";
import { ADMIN, adminServer } from "./admin.mjs";
import { cargoServer } from "./cargo.mjs";
import { catalogServer, COLOR, combos, SIZE, ubDate } from "./catalog.mjs";
import { stockServer } from "./stock.mjs";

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

const shut = async () => { await page.close(); page = undefined; };
const PHONE = { width: 390, height: 844 };
const SHOP = "/workspace/shop";
const open = async (server, path, size = { width: 1280, height: 900 }) => {
  page = await chrome.newPage({ origin: web.origin, api: server.api, ...ADMIN, ...size });
  await page.goto(path.startsWith("/workspace") ? path : SHOP + path);
  return page;
};
/** Хуурамч сервер дээр болсныг хүлээнэ. */
const until = async (what, done) => { for (let i = 0; i < 200; i += 1) { if (done()) return; await sleep(40); } assert.fail(`Хүлээгээд болсонгүй: ${what}`); };
const body = () => page.eval(() => document.body.innerText);
const search = () => page.eval(() => decodeURIComponent(location.search));
const sent = (method, path) => page.requests.filter((r) => r.method === method && r.path === path);
const writes = () => page.requests.filter((r) => r.method !== "GET");
const wrote = () => writes().map((r) => [r.method, r.path, r.body]);
const asked = () => page.requests.map((r) => r.path).filter((path) => path !== "/admin/auth/me").sort();
const gone = (text) => page.waitFor(`«${text}» алга болох`, (t) => !document.body.innerText.includes(t), text);
const nearby = (text) => page.waitFor(`«${text}» алдаа`, (t) => [...document.querySelectorAll('[role="alert"]')].some((e) => e.innerText.includes(t)), text);
/** Харагдаж байгаа, нэр нь (эсвэл `aria-label`) ингэж эхэлсэн товчийг дарна. */
const click = (name) => page.waitFor(`товч «${name}»`, (n) => {
  const found = [...document.querySelectorAll("button, summary")].find((e) => e.getClientRects().length && !e.disabled && (e.innerText.trim().startsWith(n) || e.getAttribute("aria-label")?.startsWith(n)));
  found?.click();
  return Boolean(found);
}, name);
/** Маягт нээгдсэний дараа сонгох жагсаалтаас нь барааг дарна: ард үлдсэн хүснэгтийн ижил нэртэй товчийг биш. */
const choose = async (name) => {
  await page.text("Дэлгүүрт ингэж харагдана");
  await page.waitFor(`сонгох бараа «${name}»`, (n) => { const found = [...document.querySelectorAll("section li button")].find((e) => e.getClientRects().length && !e.disabled && e.innerText.trim().startsWith(n)); found?.click(); return Boolean(found); }, name);
};
const state = (name) => page.eval((n) => { const e = [...document.querySelectorAll("button")].find((b) => b.getClientRects().length && (b.innerText.trim().startsWith(n) || b.getAttribute("aria-label")?.startsWith(n))); return e ? (e.disabled ? "off" : "on") : null; }, name);
/** Шошгоор нь (эсвэл `aria-label`) олсон харагдаж байгаа талбар. */
const set = (label, value) => page.waitFor(`талбар «${label}»`, ([name, text]) => {
  const shown = (e) => e?.getClientRects().length && !e.disabled && e;
  const field = shown([...document.querySelectorAll("input, select, textarea")].find((e) => shown(e) && e.getAttribute("aria-label")?.startsWith(name)))
    || shown([...document.querySelectorAll("label")].filter((e) => shown(e) && e.textContent.trim().startsWith(name)).map((e) => e.querySelector("input, select, textarea")).find(shown));
  if (!field) return false;
  // Жагсаалтын хариу ирээгүй бол хүн сонгож чадахгүй: сонголт нь гарч ирэхийг хүлээнэ.
  if (field.tagName === "SELECT" && ![...field.options].some((o) => o.value === text)) return false;
  if (field.type === "checkbox") { field.click(); return true; }
  Object.getOwnPropertyDescriptor(field.constructor.prototype, "value").set.call(field, text);
  field.dispatchEvent(new Event(field.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
  return true;
}, [label, value]);
const valueOf = (label) => page.eval((name) => [...document.querySelectorAll("label")].find((e) => e.getClientRects().length && e.textContent.trim().startsWith(name))?.querySelector("input, select, textarea")?.value, label);
const priced = (rows) => rows.map(([selections, sellPrice]) => ({ selections, sellPrice, costPrice: 0 }));
const LENGTHS = { "120 см": 245000, "160 см": 285000, "200 см": 335000 };
const refused = { status: 409, body: { error: { code: "CONFLICT", message: "Төлөв өөрчлөгдсөн байна." } } };
const IMG = (url) => (url.startsWith("data:") ? url.slice(url.lastIndexOf("#") + 1) : url);
/** Хөтчид үүсгэсэн `n` PNG. `bad` дугаартай нь зураг биш. */
const files = (n, bad = 0) => page.waitFor("файл сонгох", async ([count, broken]) => {
  const input = document.querySelector('input[type="file"]');
  if (!input || input.disabled) return false;
  const all = new DataTransfer();
  for (let i = 1; i <= count; i += 1) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 40;
    canvas.getContext("2d").fillRect(0, 0, 10 + i, 10);
    const blob = await new Promise((done) => canvas.toBlob(done, "image/png"));
    all.items.add(i === broken ? new File(["зураг биш"], `f${i}.heic`, { type: "image/heic" }) : new File([blob], `f${i}.png`, { type: "image/png" }));
  }
  input.files = all.files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
}, [n, bad]);
const tiles = () => page.eval(() => document.querySelectorAll('ul[aria-label="Барааны зургууд"] li[draggable]').length);

/* ---------- Бараа ---------- */

test("бараа: хайлт, ангилал URL-д, дахин нээхэд хэвээр, хүсэлт өмнөх шигээ хоёр", async () => {
  await open(catalogServer(), "/products");
  await page.text("Охидын ягаан куртик");
  assert.deepEqual(asked(), ["/admin/categories", "/admin/products"]);
  assert.match(sent("GET", "/admin/products")[0].query, /view=templates/);
  const text = await body();
  for (const word of ["3 урт, 2 өнгө", "Сонголтгүй", "5 хэмжээ", "Гаргаагүй", "2 удаа гаргасан", "7 зураг"]) assert.ok(text.includes(word), word);
  await set("Ангилал", "cat1");
  await gone("Охидын ягаан куртик");
  await page.text("Ус буцалгагч");
  assert.match(await search(), /category=cat1/);
  assert.equal(sent("GET", "/admin/categories").length, 1, "ангиллыг дахин татахгүй");
  await page.goto(`${SHOP}/products?q=${encodeURIComponent("ор")}&category=cat0`);
  await page.text("Модон ор");
  assert.ok(!(await body()).includes("Ус буцалгагч"));
});

test("бараа: шүүлт солигдож байхад хуучин мөр дээр юу ч хийхгүй, хоцорсон хариу шинийг дарахгүй", async () => {
  const server = catalogServer();
  await open(server, "/products");
  await page.text("Модон ор");
  Object.assign(server.slow, { cat0: 1_200, cat1: 300 });
  await set("Ангилал", "cat0");
  await page.waitFor("мөрүүд түгжигдсэн", () => [...document.querySelectorAll("tbody button, tbody input, thead input")].every((e) => e.disabled));
  assert.ok((await body()).includes("Охидын ягаан куртик"), "жагсаалт анивчиж хоосрохгүй");
  await set("Ангилал", "cat1");
  await gone("Охидын ягаан куртик");
  await sleep(1_300);
  assert.ok((await body()).includes("Ус буцалгагч") && !(await body()).includes("Модон ор"));
});

test("бараа устгах: нэртэй нь асууна, 5 даралт нэг хүсэлт, алдвал чагт хэвээр, шүүлт солиход чагт арилна", async () => {
  const server = catalogServer();
  await open(server, "/products");
  await set("Хувцасны өлгүүр тавиур сонгох");
  await set("Ус буцалгагч сонгох");
  await click("Устгах");
  await page.text("2 бараа устгах уу?");
  assert.deepEqual(writes(), []);
  Object.assign(server, { fail: refused, delay: 200 });
  await page.press("Тийм, устгах", 5);
  await nearby("Төлөв өөрчлөгдсөн байна.");
  assert.equal(writes().length, 1);
  await click("Үгүй");
  assert.ok((await body()).includes("2 бараа сонгосон"));
  await set("Ангилал", "cat1");
  await gone("2 бараа сонгосон");
  await set("Ангилал", "");
  await page.text("Хувцасны өлгүүр тавиур");
  assert.ok(!(await body()).includes("бараа сонгосон"));
  server.fail = null;
  await page.waitFor("нээлттэй", () => !document.querySelector("tbody input").disabled);
  await set("Хувцасны өлгүүр тавиур сонгох");
  await set("Ус буцалгагч сонгох");
  await click("Устгах");
  await page.press("Тийм, устгах", 5);
  await gone("Хувцасны өлгүүр тавиур");
  assert.deepEqual(wrote().slice(1), [["POST", "/admin/products/bulk-delete", { ids: ["p1", "p2"] }]]);
});

/** Монгол А-Я: Ө нь О-ийн, Ү нь У-ийн дараа. */
const LETTERS = ["Аяга", "Жүрж шахагч", "Орны бүтээлэг", "Өлгүүр", "Пүүз", "Ус буцалгагч", "Үсний хатаагч", "Фен"];
for (const size of [PHONE, { width: 1280, height: 900 }]) {
  test(`бараа, ангилал А-Я дарааллаар, дараагийн хуудас ч: ${size.width}`, async () => {
    const server = catalogServer({ count: 36 });
    // Сүүлд зассан, эсвэл үүсгэсэн дарааллаар биш.
    server.products.forEach((row, i) => { row.name = `${LETTERS[(i * 5) % LETTERS.length]} ${Math.floor(i / 8) + 1}`; });
    server.categories.forEach((row, i) => { row.name = ["Үнэт эдлэл", "Өрөөний тавилга", "Цахилгаан бараа", "Орны даавуу"][i]; });
    const wanted = LETTERS.flatMap((name) => server.products.filter((row) => row.name.startsWith(name)).map((row) => row.name).sort());
    await open(server, "/products", size);
    await page.text("Аяга 1");
    const names = () => page.eval(() => [...document.querySelectorAll('main [aria-label$=" сонгох"]:not([aria-label^="Бүгдийг"])')].filter((e) => e.closest("li, tr")?.getClientRects().length).map((e) => e.getAttribute("aria-label").replace(/ сонгох$/, "")));
    assert.deepEqual(await names(), wanted.slice(0, 30));
    await click("Цааш үзэх");
    await page.waitFor("бүх мөр", (n) => [...document.querySelectorAll('main [aria-label$=" сонгох"]:not([aria-label^="Бүгдийг"])')].filter((e) => e.closest("li, tr")?.getClientRects().length).length === n, wanted.length);
    assert.deepEqual(await names(), wanted);
    assert.ok(sent("GET", "/admin/products").every((r) => r.query.includes("sort=name")));
    await click("Бараа нэмэх");
    await page.text("Нэр, ангилал");
    assert.deepEqual(await page.eval(() => [...document.querySelectorAll("select")].find((e) => e.getClientRects().length).innerText.split("\n").map((t) => t.trim()).filter(Boolean)), ["Орны даавуу", "Өрөөний тавилга", "Үнэт эдлэл", "Цахилгаан бараа"]);
  });
}

test("бараа: 240 барааг хуудаслаж үзнэ, утсанд ч устгаж болно", async () => {
  await open(catalogServer({ count: 240 }), "/products", PHONE);
  await page.text("Бараа 001");
  await click("Цааш үзэх, 210 бараа");
  await page.waitFor("60 карт", () => document.querySelectorAll("main li").length === 60);
  await page.eval(() => document.querySelector('[aria-label="Бараа 031 сонгох"]').scrollIntoView({ block: "center" }));
  await set("Бараа 031 сонгох");
  await page.text("1 бараа сонгосон");
  const bar = await page.eval(() => [...document.querySelectorAll("button")].find((e) => e.innerText.trim() === "Устгах").getBoundingClientRect().top);
  assert.ok(bar > 0 && bar < 844, "доор байгаа карт чагтлахад «Устгах» дэлгэцэд үлдэнэ");
});

test("бараа засаад буцахад жагсаалт, шүүлт, байрлал хэвээр; хадгалаагүй бол асууна", async () => {
  await open(catalogServer({ count: 90 }), "/products?category=cat0");
  await page.text("Бараа 001");
  await page.eval(() => window.scrollTo(0, 700));
  await sleep(100);
  await click("Бараа 025 засах");
  await page.text("Бараа засах");
  assert.match(await search(), /edit=x24/);
  await click("Бараа");
  await page.text("Бараа нэмэх");
  assert.equal(sent("GET", "/admin/products").length, 1, "буцахад дахин татахгүй");
  assert.ok(await page.eval(() => window.scrollY) > 400);
  await click("Бараа 025 засах");
  // Маягт нээгдэхээс өмнө бичвэл жагсаалтын ижил нэртэй хайлтад орно.
  await page.text("Бараа засах");
  await set("Барааны нэр", "Шинэ нэр");
  await click("Бараа");
  await page.text("Хадгалахгүй гарах уу?");
  await click("Үгүй, үлдэх");
  assert.equal(await valueOf("Барааны нэр"), "Шинэ нэр");
  await page.eval(() => history.back());
  await page.text("Бараа нэмэх");
  assert.deepEqual(writes(), []);
});

test("шүүлтээ хариу иртэл буцаахад мөрүүд түгжээтэй үлдэхгүй", async () => {
  for (const [path, change, back, row] of [["/products", () => set("Ангилал", "cat1"), () => set("Ангилал", ""), "Модон ор"], ["/preorders", () => set("Барааны нэр", "өлгүүр"), () => set("Барааны нэр", ""), "Ус буцалгагч"]]) {
    const server = catalogServer();
    await open(server, path);
    await page.text(row);
    Object.assign(server.slow, { cat1: 800, "өлгүүр": 800 });
    await change();
    await sleep(450);
    await back();
    await page.waitFor(`${path} нээлттэй`, () => { const all = [...document.querySelectorAll("tbody button")]; return all.length > 2 && all.every((e) => !e.disabled); });
    await sleep(900);
    assert.ok((await body()).includes(row), "хаясан хариу жагсаалтыг солихгүй");
    await shut();
  }
});

/* ---------- Бараа нэмэх, засах ---------- */

test("шинэ бараа: илгээх бие хуучин маягттай яг ижил, 5 даралт нэг хүсэлт", async () => {
  const server = catalogServer();
  await open(server, "/products");
  await page.text("Модон ор");
  await click("Бараа нэмэх");
  await page.text("Нэр, ангилал");
  assert.equal(await state("Хадгалах"), "off");
  await set("Барааны нэр", " Шинэ ширээ ");
  await set("Тайлбар", " Тайлбар мөр ");
  await set("Ангилал", "cat1");
  await click("Төрөл нэмэх");
  await click("Өнгө");
  await set("Өнгө: шинэ утга", "Хар, Цагаан");
  await page.eval(() => document.querySelector('input[aria-label="Өнгө: шинэ утга"]').focus());
  await page.key("Enter");
  await page.waitFor("утга нэмэгдсэн", () => Boolean(document.querySelector('[aria-label="Цагаан хасах"]')));
  await click("Хэмжээний хүснэгт");
  await click("Мөр нэмэх");
  await set("1-р мөр, хэмжээ", "S");
  await set("1-р мөр, өндөр", "150-160");
  server.delay = 250;
  await page.press("Хадгалах", 5);
  await page.text("Бараа үүслээ.");
  assert.deepEqual(wrote(), [["POST", "/admin/products", { name: "Шинэ ширээ", description: "Тайлбар мөр", categoryId: "cat1", images: [], options: [{ name: "Өнгө", values: ["Хар", "Цагаан"] }], sizeChart: [{ size: "S", heightRange: "150-160", chestCm: "" }] }]]);
  await page.text("Шинэ ширээ");
});

test("бараа засах: бие хуучинтай ижил; тайлбарыг арилгаж болно; нэмээгүй утга алга болохгүй", async () => {
  const server = catalogServer();
  await open(server, "/products?edit=p1");
  await page.text("Өнгө, хэмжээ");
  assert.equal(sent("GET", "/admin/products").length, 0, "холбоосоор нээхэд жагсаалт татахгүй");
  await set("Барааны нэр", "Өлгүүр");
  await page.press("Хадгалах");
  await page.text("Бараа хадгалагдлаа.");
  const [[method, path, first]] = wrote();
  assert.deepEqual([method, path, { ...first, images: first.images.map(IMG) }], ["PATCH", "/admin/products/p1", { name: "Өлгүүр", description: "Металл хүрээтэй, модон тавиуртай.", categoryId: "cat0", images: ["p1-0", "p1-1", "p1-2", "p1-3", "p1-4"], options: [SIZE, COLOR], sizeChart: [] }]);
  await page.text("Өлгүүр");
  await click("Өлгүүр засах");
  await set("Тайлбар", "");
  await set("Өнгө: шинэ утга", "Саарал");
  await page.press("Хадгалах");
  await page.waitFor("хадгалсан", () => !location.search.includes("edit"));
  const second = writes()[1].body;
  assert.equal(second.description, "");
  assert.deepEqual(second.options[1].values, ["Хар", "Цагаан", "Саарал"]);
});

/** ADMIN: «Төрөл нэмэх» → «Шинэ төрөл» → зөвхөн энэ бараанд. Бусад: «Өөр төрөл» → нэрийг нь мөрөнд нь бичнэ. */
const ownType = async (name) => {
  await click("Төрөл нэмэх");
  if ((await page.eval(() => document.body.innerText)).includes("Шинэ төрөл")) {
    await click("Шинэ төрөл");
    await set("Шинэ төрлийн нэр", name);
    await click("Зөвхөн энэ бараанд");
    return;
  }
  await click("Өөр төрөл");
  await set("Төрлийн нэр", name);
  await click("Болсон");
};
/** Маягт дээр байгаа, утгад нэмээгүй бичвэр. */
const typedIn = (label) => page.eval((name) => document.querySelector(`input[aria-label="${name}: шинэ утга"]`)?.value ?? null, label);

for (const size of [PHONE, { width: 1280, height: 900 }]) {
  test(`«Өөр төрөл» утгагүй бол хадгалахгүй, нэрийг нь хэлнэ, бичсэн зүйл хэвээр: ${size.width}`, async () => {
    await open(catalogServer(), "/products?edit=p1", size);
    await page.text("Өнгө, хэмжээ");
    await set("Барааны нэр", "Өлгүүр 2");
    await ownType("Материал");
    await page.press("Хадгалах");
    await nearby("«Материал» төрөлд утга нэмнэ үү эсвэл хасна уу.");
    assert.deepEqual(writes(), [], "хүсэлт явахгүй");
    assert.equal(await valueOf("Барааны нэр"), "Өлгүүр 2");
    assert.ok((await body()).includes("Материал"), "төрөл нь маягтад үлдэнэ");
    await set("Материал: шинэ утга", "Мод, Төмөр");
    await page.press("Хадгалах");
    await page.text("Бараа хадгалагдлаа.");
    assert.deepEqual(writes()[0].body.options, [SIZE, COLOR, { name: "Материал", values: ["Мод", "Төмөр"] }]);
    assert.deepEqual(page.errors, []);
  });
}

test("дээд төрлийг хасахад доод төрөлд бичээд нэмээгүй утга алга болохгүй", async () => {
  await open(catalogServer(), "/products?edit=p2");
  await page.text("Өнгө, хэмжээ");
  await set("Өнгө: шинэ утга", "Улаан");
  await ownType("Материал");
  await set("Материал: шинэ утга", "Мод");
  await click("Өнгө төрлийг хасах");
  assert.equal(await typedIn("Материал"), "Мод", "нүдэндээ хэвээр");
  await page.press("Хадгалах");
  await page.text("Бараа хадгалагдлаа.");
  assert.deepEqual(writes()[0].body.options, [{ name: "Материал", values: ["Мод"] }]);
});

test("нэрийг нь засаж байхдаа өөр төрөл хасахад хассан төрөл буцаж ирэхгүй, шинэ нэр хадгалагдана", async () => {
  await open(catalogServer(), "/products?edit=p1");
  await page.text("Өнгө, хэмжээ");
  await click("Хар: нэр засах");
  await set("Хар: шинэ нэр", "Хар мат");
  // Жинхэнэ хулганаар: талбараас гарах, хасах хоёр дараалан болно.
  await page.tap(await page.eval(() => { const r = document.querySelector('[aria-label="Урт төрлийг хасах"]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }));
  await page.waitFor("нэр солигдсон", () => Boolean(document.querySelector('[aria-label="Хар мат хасах"]')));
  await page.press("Хадгалах");
  await page.text("Бараа хадгалагдлаа.");
  assert.deepEqual(writes()[0].body.options, [{ name: "Өнгө", values: ["Хар мат", "Цагаан"] }]);
});

test("шинэ барааны зураг: бие, дараалал хуучинтай ижил", async () => {
  await open(catalogServer(), "/products?edit=new");
  await set("Барааны нэр", "Зурагтай");
  await files(2);
  await page.text("2 / 30");
  await page.waitFor("дууссан", () => ![...document.querySelectorAll("button")].some((e) => e.innerText.trim() === "Хадгалах" && e.disabled));
  await page.press("Хадгалах");
  await page.text("Бараа хадгалагдлаа.");
  const template = { name: "Зурагтай", categoryId: "cat0", options: [], sizeChart: [] };
  assert.deepEqual(wrote().map(([m, p, b]) => [m, p, b?.images ? { ...b, images: b.images.map(IMG) } : b]), [
    ["POST", "/admin/products", { ...template, images: [] }],
    ["POST", "/admin/products/made1/images/upload", null], ["POST", "/admin/products/made1/images/upload", null],
    ["PATCH", "/admin/products/made1/images", { images: ["up1", "up2"] }],
    ["PATCH", "/admin/products/made1", { ...template, images: ["up1", "up2"] }],
  ]);
});

test("зураг оруулж байхад сүлжээ тасарвал: бичсэн зүйл, орсон зураг хэвээр, дахин оролдоход давхар орохгүй", async () => {
  const server = catalogServer();
  server.uploads = (n) => (n === 2 ? { drop: true } : null);
  await open(server, "/products?edit=new", PHONE);
  await set("Барааны нэр", "Зурагтай");
  await set("Тайлбар", "Урт тайлбар");
  await files(3);
  await nearby("2 зураг ороогүй байна");
  assert.equal(await tiles(), 1);
  assert.equal(await valueOf("Барааны нэр"), "Зурагтай");
  assert.equal(await valueOf("Тайлбар"), "Урт тайлбар");
  await page.press("Хадгалах");
  await nearby("Дахин оролдох эсвэл зургийг нь хасаад");
  assert.equal(sent("PATCH", "/admin/products/made1").length, 0, "ороогүй зурагтай хадгалахгүй");
  server.uploads = () => null;
  await click("Дахин оролдох");
  await page.text("3 / 30");
  await until("жагсаалт хадгалагдсан", () => server.products[0].images.length === 3);
  assert.equal(sent("POST", "/admin/products").length, 1, "бараа ганц үүснэ");
  assert.equal(server.uploaded, 4, "1 орсон, 1 тасарсан, 2 дахин: орсныг давтахгүй");
  assert.deepEqual(sent("PATCH", "/admin/products/made1/images").at(-1).body.images.map(IMG), ["up1", "up3", "up4"]);
  await page.press("Хадгалах");
  await page.text("Бараа хадгалагдлаа.");
  assert.deepEqual(server.products[0].images.map(IMG), ["up1", "up3", "up4"]);
});

test("нэг файл муу байхад бусад зураг нь орно, муу файлаа хасаад хадгална", async () => {
  await open(catalogServer(), "/products?edit=p5");
  await page.text("2 / 30");
  await files(3, 2);
  await page.text("4 / 30");
  await page.text("Орсонгүй.");
  await click("f2.heic файлыг болих");
  await page.press("Хадгалах");
  await page.text("Бараа хадгалагдлаа.");
  assert.deepEqual(writes().at(-1).body.images.map(IMG), ["p5-0", "p5-1", "up1", "up2"]);
});

test("зургийн дараалал: хурдан даралт сүүлийнхээрээ хадгалагдана, хасахын өмнө асууна, алдвал дахин оролдоно", async () => {
  const server = catalogServer();
  await open(server, "/products?edit=p1");
  await page.text("5 / 30");
  server.delay = 400;
  await click("5-р зургийг урагш");
  await click("4-р зургийг урагш");
  await click("3-р зургийг урагш");
  await sleep(1_300);
  const saved = sent("PATCH", "/admin/products/p1/images").map((r) => r.body.images.map(IMG));
  assert.deepEqual(saved.at(-1), ["p1-0", "p1-4", "p1-1", "p1-2", "p1-3"]);
  assert.ok(saved.length <= 3);
  assert.deepEqual(server.products[0].images.map(IMG), saved.at(-1), "сервер дээр сүүлийн дараалал");
  await click("2-р зургийг хасах");
  await page.text("2-р зургийг хасах уу?");
  server.net = "offline";
  await click("Тийм, хасах");
  await nearby("Зургийн өөрчлөлт хадгалагдсангүй.");
  server.net = "ok";
  await click("Дахин оролдох");
  await until("хадгалагдсан", () => server.products[0].images.length === 4);
  assert.equal(await page.eval(() => document.querySelectorAll('[role="alert"]').length), 0);
  assert.deepEqual(server.products[0].images.map(IMG), ["p1-0", "p1-1", "p1-2", "p1-3"]);
});

test("зураг оруулахын өмнөх үүсгэх хариу тасарвал хоёр дахь бараа үүсэхгүй", async () => {
  const server = catalogServer();
  await open(server, "/products?edit=new", PHONE);
  await set("Барааны нэр", "Тасарсан зурагтай");
  server.net = "lost";
  await files(2);
  await nearby("Сервертэй холбогдож чадсангүй");
  server.net = "ok";
  await click("Дахин оролдох");
  await page.text("2 / 30");
  await until("зураг холбогдсон", () => server.products[0].images.length === 2);
  await click("1-р зургийг хойш");
  await until("дараалал хадгалагдсан", () => IMG(server.products[0].images[0]) === "up2");
  await page.press("Хадгалах");
  await page.text("Бараа хадгалагдлаа.");
  assert.equal(server.products.filter((row) => row.name === "Тасарсан зурагтай").length, 1);
  assert.equal(server.uploaded, 2);
});

test("бараа хадгалахад хариу тасарвал: бичсэн нь хэвээр, дахин дарахад хоёр дахь бараа үүсэхгүй", async () => {
  const server = catalogServer();
  await open(server, "/products?edit=new");
  await set("Барааны нэр", "Тасарсан бараа");
  server.net = "lost";
  await page.press("Хадгалах");
  await nearby("Дахин дарахад давхар үүсэхгүй.");
  assert.equal(await valueOf("Барааны нэр"), "Тасарсан бараа");
  await set("Тайлбар", "Дараа нь нэмсэн");
  server.net = "ok";
  await page.press("Хадгалах");
  await page.waitFor("хаагдсан", () => !location.search.includes("edit"));
  const made = server.products.filter((row) => row.name === "Тасарсан бараа");
  assert.equal(made.length, 1);
  assert.equal(made[0].description, "Дараа нь нэмсэн");
});

test("«Хадгалаад бэлэн гаргах»: барааг хадгалаад гаргалтын маягт бэлэн төрлөөр нээгдэнэ", async () => {
  await open(catalogServer(), "/products?edit=p4");
  await page.text("Дараа нь");
  await click("Хадгалаад бэлэн гаргах");
  await page.text("Худалдаанд гаргах");
  await page.text("Итали хос ширээ");
  assert.match(await search(), /release=p4&kind=ready|kind=ready&release=p4/);
  assert.equal(await page.eval(() => document.querySelector('[aria-label="Гаргалтын төрөл"] [aria-pressed="true"]').innerText.trim()), "Бэлэн бараа");
});

/* ---------- Гаргах ---------- */

const SAME = { costPrice: 0, stock: 0, status: "ACTIVE", skuStocks: [] };
const CLOSE = "2099-01-05T10:00:00.000Z";
const byLength = priced(combos([SIZE, COLOR]).map((row) => [row, LENGTHS[row.Урт]]));
const closeOn = async (time = "18:00") => { await set("Өдөр", "2099-01-05"); await set("Цаг", time); };

test("урьдчилсан гаргалт: илгээх бие хуучин маягттай яг ижил", async (t) => {
  const cases = [
    ["p5", async () => { await set("Зарах үнэ", "39900"); await closeOn("18:20"); await set("Дотоод тэмдэглэл", " нийлүүлэгч А "); }, { ...SAME, sellPrice: 39900, closeAt: "2099-01-05T10:20:00.000Z", note: "нийлүүлэгч А", optionPrices: [] }],
    ["p1", () => closeOn(), { ...SAME, sellPrice: 285000, closeAt: CLOSE, optionPrices: byLength }],
    ["p2", () => closeOn(), { ...SAME, sellPrice: 299000, closeAt: CLOSE, optionPrices: priced(combos([COLOR]).map((row) => [row, 299000])) }],
  ];
  for (const [id, fill, expected] of cases) {
    await t.test(id, async () => {
      const server = catalogServer();
      server.delay = 150;
      await open(server, `/products?release=${id}`);
      await page.waitFor("бараа ирсэн", () => [...document.querySelectorAll("button")].some((e) => e.innerText.trim() === "Солих"));
      assert.equal(await state("Худалдаанд гаргах"), "off", "дутуу үед гаргахгүй");
      await fill();
      await page.press("Худалдаанд гаргах", 5);
      await page.text("Урьдчилсан захиалга үүслээ.");
      assert.deepEqual(wrote(), [["POST", `/admin/products/${id}/rounds`, expected]]);
    });
  }
});

test("бүгд нэг үнэтэй барааны үнийг солиход хуучин үнээр зарагдах сонголт үлдэхгүй", async () => {
  await open(catalogServer(), "/products?release=p2");
  await page.text("Өнгө бүр өөр үнэтэй");
  assert.equal(await valueOf("Зарах үнэ"), "299,000");
  await set("Зарах үнэ", "310000");
  await closeOn();
  await page.press("Худалдаанд гаргах");
  await page.text("Урьдчилсан захиалга үүслээ.");
  const { sellPrice, optionPrices } = writes()[0].body;
  assert.equal(sellPrice, 310000);
  assert.deepEqual(optionPrices, priced(combos([COLOR]).map((row) => [row, 310000])));
});

test("урт бүр өөр үнэ: гурван нүдээр зургаан хослолын үнэ, дэлгүүрийн харагдац шууд дагана", async () => {
  await open(catalogServer(), "/products?release=p1", PHONE);
  await page.text("Урт бүр өөр үнэтэй");
  assert.equal(await valueOf("120 см"), "245,000");
  await page.text("245,000₮-с");
  await set("120 см", "199000");
  await page.text("199,000₮-с");
  await click("7 хоног");
  assert.equal(await valueOf("Өдөр"), ubDate(7));
  await page.text("үлдлээ");
  await page.press("Худалдаанд гаргах");
  await page.text("Урьдчилсан захиалга үүслээ.");
  assert.deepEqual(writes()[0].body.optionPrices, priced(combos([SIZE, COLOR]).map((row) => [row, { ...LENGTHS, "120 см": 199000 }[row.Урт]])));
  assert.equal(writes()[0].body.closeAt, new Date(`${ubDate(7)}T18:00:00+08:00`).toISOString());
});

test("бэлэн гаргалт: үлдэгдлийн бие хуучинтай ижил, хуучин тоо хуулагдахгүй, буруу тоо явахгүй", async () => {
  const server = catalogServer();
  await open(server, "/ready");
  await page.text("Сунадаг төмөр ор");
  await click("Бэлэн бараа гаргах");
  await choose("Хээтэй цагаан шкаф");
  await page.text("Нийт 0 ш");
  await set("Хар", "1.5");
  await set("Бүх сонголтын үлдэгдэл", "3");
  await page.press("Худалдаанд гаргах");
  await nearby("Үлдэгдлийг бүхэл тоогоор");
  await click("Бүгдэд бөглөх");
  await page.text("Нийт 6 ш");
  await page.press("Худалдаанд гаргах", 5);
  await page.text("Бэлэн бараа гарлаа.");
  await gone("Дэлгүүрт ингэж харагдана");
  await click("Бэлэн бараа гаргах");
  await choose("Сунадаг төмөр ор");
  await set("Ширхэг", "5");
  await page.press("Худалдаанд гаргах");
  await page.waitFor("хаагдсан", () => !location.search.includes("new"));
  assert.deepEqual(wrote(), [
    ["POST", "/admin/products/p7/rounds", { ...SAME, sellPrice: 320000, stock: 6, closeAt: null, optionPrices: priced(combos([COLOR]).map((row) => [row, 320000])), skuStocks: combos([COLOR]).map((selections) => ({ selections, stock: 3 })) }],
    ["POST", "/admin/products/p3/rounds", { ...SAME, sellPrice: 758000, stock: 5, closeAt: null, optionPrices: [] }],
  ]);
});

test("гаргах: ноорог, нуусан төлөвөөр хадгална; төрлөө сольж гаргавал нөгөө хуудас нээгдэнэ", async () => {
  for (const [press, status] of [["Ноорог хадгалах", "DRAFT"], ["Нуугаад хадгалах", "HIDDEN"]]) {
    await open(catalogServer(), "/preorders?new=1");
    await choose("Сунадаг төмөр ор");
    await closeOn();
    await page.press(press, 3);
    await page.text("Дэлгүүрт харагдахгүй.");
    assert.deepEqual(wrote(), [["POST", "/admin/products/p3/rounds", { ...SAME, status, sellPrice: 758000, closeAt: CLOSE, optionPrices: [] }]]);
    await shut();
  }
  await open(catalogServer(), "/preorders?new=1");
  await click("Бэлэн бараа");
  await choose("Итали хос ширээ");
  await set("Ширхэг", "4");
  await page.press("Худалдаанд гаргах");
  await page.text("Агуулахад байгаа, шууд авах боломжтой бараа.");
  assert.equal(await page.eval(() => location.pathname), "/workspace/shop/ready");
});

test("гаргах: хариу тасарсны дараа дахин дарахад хоёр дахь гаргалт үүсэхгүй; огт хүрээгүй бол үүснэ", async () => {
  for (const [net, made] of [["lost", 2], ["offline", 2]]) {
    const server = catalogServer();
    await open(server, "/preorders?new=1");
    await choose("Модон ор");
    await closeOn();
    await set("Зарах үнэ", "270000");
    server.net = net;
    await page.press("Худалдаанд гаргах");
    await nearby("Дахин дарахад давхар үүсэхгүй.");
    assert.equal(await valueOf("Зарах үнэ"), "270,000", "бичсэн үнэ хэвээр");
    server.net = "ok";
    await page.press("Худалдаанд гаргах");
    await page.text("Урьдчилсан захиалга үүслээ.");
    assert.equal(server.products.find((row) => row.id === "p6").rounds.length, made, net);
    await shut();
  }
});

test("гаргах: хариу тасарсны дараа үнээ өөрчилбөл далд хоёр дахийг нь үүсгэхгүй, хэлнэ", async () => {
  const server = catalogServer();
  await open(server, "/preorders?new=1");
  await choose("Модон ор");
  await closeOn();
  server.net = "lost";
  await page.press("Худалдаанд гаргах");
  await nearby("Дахин дарахад давхар үүсэхгүй.");
  server.net = "ok";
  await set("Зарах үнэ", "270000");
  await page.press("Худалдаанд гаргах");
  await nearby("4-р гаргалт аль хэдийн үүссэн байна");
  assert.equal(server.products.find((row) => row.id === "p6").rounds.length, 2);
});

test("бараа сонгох хайлт: хариу иртэл хуучин жагсаалтаас сонгогдохгүй", async () => {
  const server = catalogServer();
  await open(server, "/preorders?new=1");
  await page.text("Модон ор");
  server.slow["ус"] = 900;
  await set("Барааны нэр", "ус");
  await page.waitFor("түгжигдсэн", () => [...document.querySelectorAll("section li button")].every((e) => e.disabled));
  await page.waitFor("ганц бараа", () => document.querySelectorAll("section li button:not(:disabled)").length === 1);
  await choose("Ус буцалгагч");
  await page.text("Цахилгаан бараа. 2 өнгө, 4 зураг");
});

/* ---------- Урьдчилсан, бэлэн ---------- */

test("урьдчилсан: таб, хайлт URL-д, нэг хүсэлт, таб солиход хүсэлт явахгүй", async () => {
  await open(catalogServer(), "/preorders");
  await page.text("Ус буцалгагч");
  assert.deepEqual(asked(), ["/admin/products"]);
  const text = await body();
  for (const word of ["6 цагийн дараа", "7 өдрийн дараа", "299,000₮", "245,000₮-с", "15 хүн, 19 ш", "4-р гаргалт"]) assert.ok(text.includes(word), word);
  // Ачаа дэлгэцэд нэргүй: дотоод бүртгэл.
  assert.ok(!text.includes("12-р сарын 3-р ачаа"));
  assert.match(text.replace(/\s+/g, " "), /Ажиллаж байгаа 2 Хаагдсан 1 Архив 1/);
  await click("Хаагдсан");
  await page.text("Модон ор");
  assert.match(await search(), /tab=closed/);
  assert.equal(page.requests.filter((r) => r.path === "/admin/products").length, 1);
  await page.goto(`${SHOP}/preorders?tab=archived&q=${encodeURIComponent("өлгүүр")}`);
  await page.text("3-р гаргалт");
  assert.ok(!(await body()).includes("Модон ор"));
  assert.equal(await page.eval(() => document.querySelector('a[href*="batches"]')?.getAttribute("href") ?? null), null);
});

test("урьдчилсан: хоцорсон хайлтын хариу шинийг дарахгүй, солигдож байхад товч түгжээтэй", async () => {
  const server = catalogServer();
  await open(server, "/preorders");
  await page.text("Ус буцалгагч");
  Object.assign(server.slow, { "ус": 1_500, "өлгүүр": 200 });
  await set("Барааны нэр", "ус");
  await page.waitFor("түгжигдсэн", () => [...document.querySelectorAll("tbody button")].every((e) => e.disabled));
  await sleep(450);
  await set("Барааны нэр", "өлгүүр");
  await gone("299,000₮");
  await sleep(1_500);
  assert.ok((await body()).includes("Хувцасны өлгүүр тавиур") && !(await body()).includes("299,000₮"));
});

test("гаргалтын цаг дуусмагц өөрөө «Хаагдсан» руу шилжинэ, хүсэлт явахгүй", async () => {
  const server = catalogServer();
  server.products[1].rounds[0].closeAt = new Date(Date.now() + 4_000).toISOString();
  await open(server, "/preorders");
  await page.text("1 минутын дараа");
  await gone("Ус буцалгагч");
  assert.match((await body()).replace(/\s+/g, " "), /Ажиллаж байгаа 1 Хаагдсан 2/);
  assert.equal(page.requests.filter((r) => r.path === "/admin/products").length, 1);
});

test("архивлах: асууна, 5 даралт нэг хүсэлт, алдаа мөрөндөө, утсан дээр ч ажиллана", async () => {
  const server = catalogServer();
  await open(server, "/preorders", PHONE);
  await click("Хувцасны өлгүүр тавиур, 4-р гаргалт: архивлах");
  await page.text("Архивлах уу?");
  assert.deepEqual(writes(), []);
  Object.assign(server, { fail: refused, delay: 200 });
  await page.press("Тийм, архивлах", 5);
  await nearby("Төлөв өөрчлөгдсөн байна.");
  assert.ok(await page.eval(() => Boolean(document.querySelector('li [role="alert"]'))));
  server.fail = null;
  await page.press("Тийм, архивлах", 5);
  await gone("4-р гаргалт");
  assert.deepEqual(wrote(), Array(2).fill(["PATCH", "/admin/rounds/r1", { status: "ARCHIVED" }]));
});

test("захиалгууд: худалдан авагч, захиалга руу ороод буцахад байрандаа, жагсаалт дахин татахгүй", async () => {
  await open(catalogServer(), "/preorders");
  await click("Ус буцалгагч, 6-р гаргалт: захиалгууд");
  await page.text("Нийлүүлэгч рүү захиалах тоо");
  assert.match(await search(), /round=r2/);
  await page.eval(() => history.back());
  await page.text("Хугацаа дуусахад захиалга өөрөө хаагдана.");
  assert.equal(page.requests.filter((r) => r.path === "/admin/products").length, 1);
  await click("Ус буцалгагч, 6-р гаргалт: захиалгууд");
  await click("Д. Номин");
  await page.waitFor("захиалга", () => location.search.includes("order=o2"));
  await click("Худалдан авагчид");
  await page.text("Нийлүүлэгч рүү захиалах тоо");
});

test("100-аас олон бараатай бол үлдсэнийг нь хэлж, үзүүлнэ: дутуу тоо гаргахгүй", async () => {
  await open(catalogServer({ count: 240 }), "/preorders");
  await page.text("Эхний 100 барааны гаргалт харагдаж байна.");
  assert.doesNotMatch((await body()).replace(/\s+/g, " "), /Ажиллаж байгаа \d/);
  await click("Үлдсэн 92 барааг үзэх");
  await page.waitFor("бүгд", () => /Ажиллаж байгаа 192/.test(document.body.innerText.replace(/\s+/g, " ")));
  assert.deepEqual(page.requests.filter((r) => r.path === "/admin/products").map((r) => new URLSearchParams(r.query).get("page")), [null, "2"]);
});

test("бэлэн бараа: үлдэгдэл, нөөцөлсөн тоо, дууссан нь", async () => {
  await open(catalogServer(), "/ready", PHONE);
  await page.text("Сунадаг төмөр ор");
  const text = await body();
  for (const word of ["2 ш үлдсэн", "6 ш үлдсэн", "Төлбөр хүлээж буй", "758,000₮", "2-р гаргалт, сонголтгүй"]) assert.ok(text.includes(word), word);
  assert.equal(await state("Сунадаг төмөр ор, 2-р гаргалт: захиалгууд"), "on");
  await click("Дууссан");
  await page.text("4 хүн, 4 ш");
});

/* ---------- Гаргалт засах ---------- */

test("гаргалт засах: зөвхөн өөрчилсөн талбар явна; бэлэн барааны үлдэгдэл харсан тоотойгоо", async (t) => {
  const run = (name, path, id, fill, expected) => t.test(name, async () => {
    const server = catalogServer();
    const round = server.products.flatMap((row) => row.rounds).find((row) => row.id === id);
    await open(server, `${path}?edit=${id}`);
    await page.text("Гаргалт засах");
    await page.text("Дэлгүүрт ингэж харагдана");
    await fill();
    await page.press("Хадгалах", 5);
    await page.text("Гаргалт хадгалагдлаа.");
    // Мэдэгдэл гарсан нь жагсаалтын хүсэлт явсан гэсэн үг биш: дуусахыг нь хүлээгээд тоолно.
    await page.settled();
    const [[method, target, { seen, ...sentBody }], ...more] = wrote();
    assert.deepEqual([method, target, sentBody, more], ["PATCH", `/admin/rounds/${id}`, expected(round), []]);
    assert.deepEqual(seen, round.closeAt ? undefined : { stock: round.stock, skuStocks: round.skuStocks }, "харсан үлдэгдлээ хамт хэлнэ");
    assert.equal(sent("GET", "/admin/products").length, 2, "нээхэд нэг, хадгалсны дараа нэг");
  });
  await run("урьдчилсан, тэмдэглэл", "/preorders", "r1", () => set("Дотоод тэмдэглэл", "шинэ"), () => ({ note: "шинэ" }));
  await run("бэлэн, сонголтгүй", "/ready", "r4", () => set("Ширхэг", "9"), () => ({ stock: 9, skuStocks: [] }));
  await run("бэлэн, сонголттой", "/ready", "r7", () => set("Хар", "5"), () => ({ stock: 8, skuStocks: combos([COLOR]).map((selections, i) => ({ selections, stock: [5, 3][i] })) }));
  await run("бэлэн, үнэ", "/ready", "r7", () => set("Зарах үнэ", "310000"), () => ({ sellPrice: 310000, optionPrices: priced(combos([COLOR]).map((row) => [row, 310000])), stock: 7, skuStocks: combos([COLOR]).map((selections, i) => ({ selections, stock: [4, 3][i] })) }));
});

test("багц нь дууссан гаргалтын тэмдэглэлийг засаж болно", async () => {
  await open(catalogServer(), "/preorders?tab=closed&edit=r6");
  await set("Дотоод тэмдэглэл", "шинэ");
  await page.press("Хадгалах");
  await page.text("Гаргалт хадгалагдлаа.");
  assert.equal("batchId" in writes()[0].body, false);
  assert.deepEqual(writes()[0].body, { note: "шинэ" });
});

test("гаргалт хаах: төлөөгүй захиалга цуцлагдахыг хэлж асууна", async () => {
  await open(catalogServer(), "/preorders?edit=r2");
  await page.text("Дэлгүүрт ингэж харагдана");
  await set("Гаргалтын төлөв", "CLOSED");
  await page.press("Хадгалах");
  await page.text("Захиалга авахаа зогсоох уу?");
  await page.text("Төлөөгүй захиалга цуцлагдана. Төлсөн нь «Замд» болох хүртлээ «Захиалсан» хэвээр.");
  assert.deepEqual(writes(), []);
  await page.press("Тийм, хаах", 5);
  await page.text("Гаргалт хадгалагдлаа.");
  assert.deepEqual(writes().map((r) => r.body.status), ["CLOSED"]);
});

test("гаргалт устгах: асууна, серверийн татгалзал товчны дэргэд, маягт хэвээр", async () => {
  const server = catalogServer();
  await open(server, "/ready?edit=r4", PHONE);
  await page.text("Дэлгүүрт ингэж харагдана");
  await set("Дотоод тэмдэглэл", "миний тэмдэглэл");
  await click("Гаргалт устгах");
  await page.text("Энэ гаргалтыг устгах уу?");
  assert.deepEqual(writes(), []);
  await page.press("Тийм, устгах", 5);
  await nearby("11 захиалгын мөр холбогдсон");
  assert.equal(await valueOf("Дотоод тэмдэглэл"), "миний тэмдэглэл");
  assert.equal(writes().length, 1);
});

test("гаргалт хадгалахад сүлжээ тасарвал бичсэн үнэ, үлдэгдэл хэвээр", async () => {
  const server = catalogServer();
  await open(server, "/ready?edit=r4");
  await page.text("Дэлгүүрт ингэж харагдана");
  await set("Ширхэг", "9");
  await set("Зарах үнэ", "270000");
  server.net = "offline";
  await page.press("Хадгалах");
  await nearby("Бичсэн зүйл хэвээр байна");
  assert.deepEqual([await valueOf("Ширхэг"), await valueOf("Зарах үнэ")], ["9", "270,000"]);
  server.net = "ok";
  await page.press("Хадгалах");
  await page.text("Гаргалт хадгалагдлаа.");
  assert.equal(server.products[3].rounds[0].stock, 9);
});

test("засаж байхад зарагдвал: хөндөөгүй тоо буцаж нэмэгдэхгүй, хөндсөн бол шинэ тоог хэлж дахин асууна", async () => {
  const server = catalogServer();
  const at = (i) => server.products[i].rounds[0];
  await open(server, "/ready?edit=r4");
  await page.text("Дэлгүүрт ингэж харагдана");
  server.products[3].rounds[0] = { ...at(3), stock: 4 };
  await set("Зарах үнэ", "270000");
  await page.press("Хадгалах");
  await page.text("Гаргалт хадгалагдлаа.");
  assert.deepEqual([at(3).stock, at(3).sellPrice], [4, 270000], "зарагдсан 2 буцаж ирэхгүй");
  await shut();

  await open(server, "/ready?edit=r7");
  await page.text("Дэлгүүрт ингэж харагдана");
  server.products[6].rounds[0] = { ...at(6), stock: 4, skuStocks: combos([COLOR]).map((selections) => ({ selections, stock: 2 })) };
  await set("Хар", "10");
  await page.press("Хадгалах");
  await nearby("Үлдэгдэл энэ хооронд өөрчлөгдсөн: «Хар» одоо 2 ш.");
  assert.deepEqual([await valueOf("Хар"), await valueOf("Цагаан")], ["10", "2"], "бичсэн нь хэвээр, хөндөөгүй нь шинэчлэгдсэн");
  await page.press("Хадгалах");
  await page.text("Гаргалт хадгалагдлаа.");
  assert.deepEqual(at(6).skuStocks.map((row) => row.stock), [10, 2]);
});

test("засаж байхад өөр ажилтан сонголт нэмсэн бол дахин дарсан ч түүний үлдэгдэл устахгүй, маягтаа дахин нээхийг хэлнэ", async () => {
  const server = catalogServer();
  const row = server.products[6];
  await open(server, "/ready?edit=r7");
  await page.text("Дэлгүүрт ингэж харагдана");
  const added = [...row.rounds[0].skuStocks, { selections: { Өнгө: "Ногоон" }, stock: 5 }];
  row.rounds[0] = { ...row.rounds[0], stock: 12, skuStocks: added };
  await set("Зарах үнэ", "330000");
  for (let i = 0; i < 2; i += 1) {
    await page.press("Хадгалах");
    await until("серверийн хариу", () => writes().length === i + 1);
    await nearby("Өөр ажилтан «Ногоон» сонголт нэмсэн байна.");
  }
  assert.deepEqual(row.rounds[0].skuStocks, added);
});

test("хариу нь тасарсан засварыг буцааж хадгалахад анхны утга нь явна: хуучин үнэ дэлгүүрт үлдэхгүй", async () => {
  const server = catalogServer();
  const round = () => server.products[0].rounds.find((entry) => entry.id === "r1");
  await open(server, "/preorders?edit=r1");
  await page.text("Дэлгүүрт ингэж харагдана");
  const before = round().note;
  await set("Дотоод тэмдэглэл", "андуурсан");
  server.net = "lost";
  await page.press("Хадгалах");
  await nearby("Хариу ирсэнгүй");
  assert.equal(round().note, "андуурсан");
  server.net = "ok";
  await set("Дотоод тэмдэглэл", before ?? "");
  await page.press("Хадгалах");
  await page.text("Гаргалт хадгалагдлаа.");
  assert.equal(round().note, before ?? null);
});

test("сонголт нь дараа нэмэгдсэн, нийт тоогоор явж байгаа гаргалтын үнийг засахад үлдэгдэл 0 болохгүй", async () => {
  const server = catalogServer();
  const row = server.products[6];
  row.rounds[0] = { ...row.rounds[0], stock: 14, skuStocks: [], optionPrices: [] };
  await open(server, "/ready?edit=r7");
  await page.text("Нийт 14 ш");
  await set("Зарах үнэ", "330000");
  await page.press("Хадгалах");
  await page.text("Гаргалт хадгалагдлаа.");
  assert.deepEqual([writes()[0].body.stock, writes()[0].body.skuStocks, row.rounds[0].stock], [14, [], 14]);
  await click("Хээтэй цагаан шкаф, 2-р гаргалт: үлдэгдэл засах");
  await click("Сонголт бүрээр тоолох");
  await set("Хар", "5");
  await set("Цагаан", "6");
  await page.press("Хадгалах");
  await until("хослолоор хадгалагдсан", () => row.rounds[0].skuStocks.length === 2);
  assert.equal(row.rounds[0].stock, 11);
});

/* ---------- Ангилал ---------- */

test("ангилал: нэмэх, нэр засах, нуух, устгах; бие хуучинтай ижил, 5 даралт нэг хүсэлт", async () => {
  const server = catalogServer();
  await open(server, "/categories");
  await page.text("4 ангилал");
  assert.deepEqual(asked(), ["/admin/categories"]);
  assert.ok((await body()).includes("Бараагүй, дэлгүүрт харагдахгүй"));
  assert.equal(await state("Гэр ахуйн тавилга: устгах"), null, "бараатай ангилалд устгах товч байхгүй");
  server.delay = 200;
  await set("Шинэ ангилал", " Шинэ ");
  await page.press("Нэмэх", 5);
  await page.text("5 ангилал");
  await click("Гэр ахуйн тавилга: нуух");
  await page.text("5 бараа, дэлгүүрт харагдахгүй");
  await click("Цахилгаан бараа: нэр засах");
  await set("Цахилгаан бараа: шинэ нэр", "Цахилгаан");
  await page.press("Хадгалах", 5);
  await gone("Цахилгаан бараа");
  await click("Улирлын бараа: устгах");
  await page.text("«Улирлын бараа» ангиллыг устгах уу?");
  await page.settled();
  assert.equal(writes().length, 3);
  await page.press("Тийм, устгах", 5);
  await gone("Улирлын бараа");
  assert.deepEqual(wrote(), [["POST", "/admin/categories", { name: "Шинэ", sortOrder: 4 }], ["PATCH", "/admin/categories/cat0", { isActive: false }], ["PATCH", "/admin/categories/cat1", { name: "Цахилгаан" }], ["DELETE", "/admin/categories/cat3", null]]);
});

test("ангилал: алдаа мөрөндөө, бичсэн нэр хэвээр, хариу тасарсны дараа давхар үүсэхгүй", async () => {
  const server = catalogServer();
  await open(server, "/categories", PHONE);
  await click("Цахилгаан бараа: нэр засах");
  await set("Цахилгаан бараа: шинэ нэр", "Цахилгаан");
  server.fail = refused;
  await page.press("Хадгалах");
  await page.waitFor("мөрийн алдаа", () => document.querySelector('li [role="alert"]')?.innerText.includes("Төлөв өөрчлөгдсөн байна."));
  assert.equal(await page.eval(() => document.querySelector("li input").value), "Цахилгаан");
  server.fail = null;
  await set("Шинэ ангилал", "Цэцэрлэг");
  server.net = "lost";
  await page.press("Нэмэх");
  await nearby("Дахин дарахад давхар үүсэхгүй.");
  server.net = "ok";
  await page.press("Нэмэх");
  await page.text("5 ангилал");
  assert.equal(server.categories.filter((row) => row.name === "Цэцэрлэг").length, 1);
});

/* ---------- Нийтлэг алдаа ---------- */

/** Захиалга, ачаа, бараагаар хуудсууд ижил аргаар татдаг: сүлжээ удаан үед буруу таб дараад буцахад жагсаалт түгжигдэж байсан. */
test("захиалга, ачаа, бараагаар: шүүлтээ хариу иртэл буцаахад жагсаалт түгжээтэй үлдэхгүй", async (t) => {
  const pages = [
    ["?list=1", adminServer(), "Төлөв", "Төлөөгүй", "Бүгд", "Тавиур 002ABC"],
    ["/cargo", cargoServer(), "Ачааны алхам", "2", "1", "Өчигдөр хаагдсан"],
    ["/orders/by-product?state=closed&q=тавиур", stockServer(), "Гаргалтын шүүлт", "Захиалга авч байгаа", "Хаагдсан", "Хувцасны өлгүүр тавиур"],
  ];
  const tab = (nav, name) => page.waitFor(`таб «${name}»`, ([label, start]) => { const found = [...document.querySelectorAll("nav button")].filter((e) => !label || e.closest("nav").getAttribute("aria-label") === label).find((e) => e.innerText.trim().startsWith(start)); found?.click(); return Boolean(found); }, [nav, name]);
  for (const [path, server, nav, other, first, row] of pages) {
    await t.test(path, async () => {
      await open(server, path === "/" ? "" : path);
      await page.text(row);
      server.delay = 900;
      await tab(nav, other);
      await sleep(300);
      await tab(nav, first);
      await sleep(1_300);
      assert.equal(await page.eval(() => document.querySelectorAll('main [aria-busy="true"]').length), 0);
      assert.ok((await body()).includes(row));
      await shut();
    });
  }
});

/* ---------- Эрх, хэмжээ ---------- */

test("STAFF эдгээр хуудсанд орохгүй, мэдээлэл нь ч татагдахгүй", async () => {
  for (const path of ["/products", "/preorders", "/ready", "/categories", "/products?edit=p1"]) {
    await open(catalogServer({ role: "STAFF" }), path);
    await page.waitFor("өөр хуудас", () => location.pathname === "/workspace/shop/today" || location.pathname === "/workspace/shop");
    assert.ok(!page.requests.some((r) => /products|categories|rounds/.test(r.path)), path);
    await shut();
  }
});

const SCREENS = ["/products", "/products?edit=p1", "/products?edit=new", "/products?release=p1", "/products?release=p7&kind=ready", "/preorders", "/preorders?tab=closed", "/preorders?new=1", "/preorders?edit=r1", "/ready", "/ready?edit=r7", "/categories"];
test("хуудас бүр 320–1440 px дээр хажуу тийш гүйхгүй, урт нэр багтана, утсанд хүснэгтгүй, алдаагүй", async (t) => {
  for (const width of [320, 360, 390, 768, 1024, 1280, 1440]) {
    await t.test(`${width}px`, async () => {
      for (const path of SCREENS) {
        await open(catalogServer({ long: true }), path, { width, height: 900 });
        await page.waitFor(`${path} ачаалсан`, () => document.querySelector("h1") && ![...document.querySelectorAll('main .shimmer, main [aria-busy="true"]')].some((e) => e.getClientRects().length) && document.querySelector("main").innerText.length > 200);
        const found = await page.eval(() => ({
          wide: document.documentElement.scrollWidth, tables: document.querySelectorAll("main table").length,
          small: [...document.querySelectorAll("main *")].filter((e) => e.children.length === 0 && e.textContent.trim() && e.getClientRects().length && parseFloat(getComputedStyle(e).fontSize) < 14).map((e) => e.textContent.slice(0, 30)),
          low: [...document.querySelectorAll("main button, main select, main input:not([type=checkbox]):not([type=file])")].filter((e) => e.getClientRects().length && e.getBoundingClientRect().height < 43.5 && !getComputedStyle(e, "::before").height.startsWith("44")).map((e) => e.innerText || e.getAttribute("aria-label")),
        }));
        assert.deepEqual({ ...found, tables: width < 1200 ? found.tables : 0 }, { wide: width, tables: 0, small: [], low: [] }, `${path} ${width}`);
        assert.deepEqual(page.errors, [], path);
        await shut();
      }
    });
  }
});

test("лизингийн бэлэн барааны маягт шинэчилсэн сонголт, үлдэгдлийн хэсгээр хэвээр ажиллана", async () => {
  const server = catalogServer({ role: "LEASING" });
  const made = [];
  const user = { id: "l", name: "Л. Админ", email: "l@example.test", role: "LEASING", hasLoginPhone: true, loginPhones: ["99000003"], destinations: ["leasing"] };
  const api = (request) => {
    if (request.path === "/admin/auth/me") return { body: { data: user } };
    if (request.path.startsWith("/leasing/products/categories")) return { body: { data: server.categories.map((row) => ({ ...row, productCount: 0 })) } };
    if (request.path === "/leasing/products" && request.method === "GET") return { body: { data: [], meta: { total: 0, page: 1, pageSize: 50, pages: 1 } } };
    if (request.path === "/leasing/products") { made.push(request.body); return { status: 201, body: { data: { id: "lp", rounds: [], currentRound: null } } }; }
    if (request.path === "/leasing/products/option-types") return server.api({ ...request, path: "/admin/option-types" });
    if (request.path === "/leasing/finance/ready/stock") return { body: { data: { onHand: 0, reserved: 0, available: 0, roundCount: 0 } } };
    return { body: { data: [] } };
  };
  await open({ api }, "/workspace/leasing/ready");
  await click("Бараа нэмэх");
  await page.text("Дэлгүүрт харуулах");
  await set("Барааны нэр", "Лизингийн ор");
  await click("Төрөл нэмэх");
  await page.waitFor("төрөл", () => { const e = [...document.querySelectorAll("button")].find((b) => b.innerText.trim() === "Өнгө"); e?.click(); return Boolean(e); });
  await set("Өнгө: шинэ утга", "Хар, Цагаан");
  await click("Нэмэх");
  await page.waitFor("утга", () => Boolean(document.querySelector('[aria-label="Цагаан хасах"]')));
  // Утгагүй төрлийг чимээгүй хаяхгүй.
  await set("Зарах үнэ", "500000");
  await ownType("Материал");
  await page.press("Хадгалах");
  await nearby("«Материал» төрөлд утга нэмнэ үү эсвэл хасна уу.");
  assert.deepEqual(made, []);
  await click("Материал төрлийг хасах");
  await set("Бүх сонголтын үлдэгдэл", "2");
  await click("Бүгдэд бөглөх");
  await set("Цагаан", "5");
  await page.press("Хадгалах");
  await page.waitFor("илгээсэн", () => !document.body.innerText.includes("Дэлгүүрт харуулах"));
  assert.deepEqual([made[0].stock, made[0].skuStocks, made[0].options, made[0].sellPrice], [7, [{ selections: { Өнгө: "Хар" }, stock: 2 }, { selections: { Өнгө: "Цагаан" }, stock: 5 }], [COLOR], 500000]);
  assert.deepEqual(page.errors, []);
});

test("дэлгүүрийн нүүр: хайлтаа хариу иртэл буцаахад түгжигдэхгүй, барааг засаад шууд гаргах маягт руу орно", async () => {
  const server = catalogServer();
  await open(server, "/storefront");
  await page.text("Итали хос ширээ");
  server.slow["өлгүүр"] = 900;
  await set("Барааны нэрээр хайх", "өлгүүр");
  await sleep(500);
  await set("Барааны нэрээр хайх", "");
  await sleep(1_100);
  assert.equal(await page.eval(() => document.querySelectorAll('main [aria-busy="true"]').length), 0);
  await page.waitFor("засах цэс", () => { const card = document.querySelector('[data-round="r4"]'); const e = [...(card?.querySelectorAll("button") ?? [])].find((b) => b.innerText.trim() === "Засах, харах"); e?.click(); return Boolean(e); });
  await click("Нэр, зураг");
  await click("Хадгалаад бэлэн гаргах");
  await page.text("Худалдаанд гаргах");
  assert.equal(await page.eval(() => location.pathname + location.search), "/workspace/shop/products?release=p4&kind=ready");
  assert.deepEqual(writes().map((r) => [r.method, r.path]), [["PATCH", "/admin/products/p4"]]);
});
