/** Хүргэлтийг дүүргээр хуваарилах: хүргэгчид, шүүлт, гараар шилжүүлэх, хоцорсон, хэвлэлт. Сервер хуурамч. Эхлээд `npm run build`. */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { after, afterEach, before, test } from "node:test";
import { launchChrome, sleep } from "../helpers/chrome.mjs";
import { copyBuild, startNext } from "../helpers/nextServer.mjs";
import { ADMIN } from "./admin.mjs";
import { drop, stockServer, ubDay } from "./stock.mjs";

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

const PHONE = { width: 390, height: 844 }, WIDE = { width: 1280, height: 900 }, SCREENS = [{ width: 320, height: 640 }, PHONE, WIDE];
const open = async (server, path = "", size = WIDE) => {
  page = await chrome.newPage({ origin: web.origin, api: server.api, ...ADMIN, ...size });
  await page.goto(`/workspace/shop/deliveries${path}`);
};
const shot = async (name) => { if (process.env.SHOTS) writeFileSync(`${process.env.SHOTS}/${name}.png`, await page.screenshot()); };
const wide = () => page.eval(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const body = () => page.eval(() => document.body.innerText);
const gone = (text) => page.waitFor(`«${text}» алга болох`, (t) => !document.body.innerText.includes(t), text);
/** Бичих хүсэлтүүд. Урьдчилж харах (`/preview`) юу ч өөрчилдөггүй. */
const wrote = () => page.requests.filter((r) => r.method !== "GET" && !r.path.endsWith("/preview")).map((r) => [r.method, r.path, r.body]);
/** Хүргэгчийн картан доторх товч. */
const inCard = (name, button) => page.waitFor(`${name}: «${button}»`, ([who, text]) => { const card = [...document.querySelectorAll("main li")].find((e) => e.querySelector("div")?.innerText.startsWith(who)); const found = [...(card?.querySelectorAll("button") ?? [])].find((e) => e.getClientRects().length && !e.disabled && e.innerText.trim().split("\n")[0] === text); found?.click(); return Boolean(found); }, [name, button]);
const fill = (label, value) => page.waitFor(`талбар «${label}»`, ([name, text]) => { const e = [...document.querySelectorAll("label")].filter((x) => x.getClientRects().length && x.textContent.trim().startsWith(name)).map((x) => x.querySelector("input")).find(Boolean); if (!e) return false; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, text); e.dispatchEvent(new Event("input", { bubbles: true })); return true; }, [label, value]);
const tabs = (label) => page.eval((name) => [...document.querySelectorAll(`nav[aria-label="${name}"] button`)].map((e) => e.innerText.replace(/\s+/g, " ").trim()), label);
const tab = (label, start) => page.waitFor(`таб «${start}»`, ([name, text]) => { const e = [...document.querySelectorAll(`nav[aria-label="${name}"] button`)].find((b) => b.innerText.trim().startsWith(text)); e?.click(); return Boolean(e); }, [label, start]);
const select = (name) => page.eval((n) => { const e = document.querySelector(`select[aria-label="${n}, хүргэгч"]`); return e && { text: e.selectedOptions[0].text, options: [...e.options].map((o) => o.text) }; }, name);
const giveTo = (name, text) => page.waitFor(`${name} → ${text}`, ([n, t]) => { const e = document.querySelector(`select[aria-label="${n}, хүргэгч"]`), option = [...(e?.options ?? [])].find((o) => o.text === t); if (!option || e.disabled) return false; e.value = option.value; e.dispatchEvent(new Event("change", { bubbles: true })); return true; }, [name, text]);
const selected = (name, text) => page.waitFor(`${name}: ${text}`, ([n, t]) => { const e = document.querySelector(`select[aria-label="${n}, хүргэгч"]`); return e?.getAttribute("aria-busy") === "false" && e.selectedOptions[0].text === t; }, [name, text]);
const catchPrint = () => page.eval(() => { window.printed = []; URL.createObjectURL = (blob) => { blob.text().then((text) => window.printed.push(text)); return "about:blank"; }; window.open = () => null; });
const printed = (n = 0) => page.waitFor("хэвлэсэн", (i) => window.printed[i], n);
const sheets = (html) => html.split('<section class="courier">').slice(1).map((sheet) => [/<h1>(.*?)<\/h1>/.exec(sheet)[1], [...sheet.matchAll(/<span class="code">(.*?)<\/span>/g)].map((m) => m[1])]);

/* ---------- Хүргэгчид ---------- */

for (const size of SCREENS) {
  test(`хүргэгчид ${size.width}: дүүрэг онооход хэдэн хүргэлт шилжихийг асууна; «Сүхбаатар» дүүрэг, аймаг тусдаа`, async () => {
    const server = stockServer();
    await open(server, "?tab=couriers", size);
    await page.text("2 хүргэлт хүргэгчгүй байна: Сүхбаатар 1, Хан-Уул 1");
    await page.text("Дүүрэг оноогоогүй");
    assert.equal(await wide(), 0);
    await shot(`couriers-${size.width}`);
    await inCard("Т. Унаа", "Дүүрэг оноох");
    await inCard("Т. Унаа", "Сүхбаатар");
    await inCard("Т. Унаа", "Баянзүрх");
    assert.equal(await wide(), 0);
    await page.press("Хадгалах");
    // Өнөөдрийн 3, маргаашийн 2: хүргэгдээгүй нь бүгд шилжинэ.
    await page.text("5 хүргэлт шилжинэ. Хадгалах уу?");
    const text = await body();
    for (const line of ["Сүхбаатар: хүргэгчгүй → Т. Унаа, 1 хүргэлт", "Баянзүрх: Б. Жолооч → Т. Унаа, 4 хүргэлт"]) assert.ok(text.includes(line), line);
    await page.eval(() => [...document.querySelectorAll("button")].find((e) => e.innerText.trim() === "Тийм, хадгалах").scrollIntoView({ block: "center" }));
    await sleep(80);
    await shot(`areas-${size.width}`);
    assert.deepEqual(wrote(), []);
    server.delay = 200;
    await page.press("Тийм, хадгалах", 5);
    await page.text("5 хүргэлт шилжлээ.");
    await page.text("1 хүргэлт хүргэгчгүй байна: Хан-Уул 1");
    assert.deepEqual(wrote(), [["PATCH", "/admin/couriers/k2/areas", { places: ["Сүхбаатар", "Баянзүрх"], expected: 5 }]]);
    // Аймаг дүүрэгтэйгээ андуурагдахгүй: нэр нь бүтнээрээ.
    await inCard("Б. Жолооч", "Дүүрэг оноох");
    await inCard("Б. Жолооч", "Бүх аймгийг сонгох");
    await page.text("Бүх аймаг сонгосон");
    await page.press("Хадгалах");
    await page.sends("PATCH", "/admin/couriers/k1/areas");
    const all = wrote()[1][2].places;
    assert.deepEqual([all.length, all.includes("Сүхбаатар аймаг"), all.includes("Сүхбаатар")], [21, true, false]);
    assert.deepEqual(page.errors, []);
  });
}

test("баталж байх хооронд тоо өөрчлөгдвөл хадгалахгүй, шинэ тоогоор дахин асууна", async () => {
  const server = stockServer();
  await open(server, "?tab=couriers", PHONE);
  await inCard("Т. Унаа", "Дүүрэг оноох");
  await inCard("Т. Унаа", "Сүхбаатар");
  await page.press("Хадгалах");
  await page.text("1 хүргэлт шилжинэ.");
  server.deliveries.push(drop(8));
  await page.press("Тийм, хадгалах");
  await page.text("Шилжих хүргэлт 2 болж өөрчлөгдлөө.");
  await page.text("2 хүргэлт шилжинэ. Хадгалах уу?");
  await page.press("Тийм, хадгалах");
  await page.text("2 хүргэлт шилжлээ.");
  assert.deepEqual(wrote().map((r) => r[2].expected), [1, 2]);
});

test("идэвхгүй болгох: юу болохыг хэлж асууна, дүүрэг нь хүргэгчгүй болж анхааруулна, буцааж идэвхжүүлнэ", async () => {
  const server = stockServer();
  server.deliveries.push(drop(3, 0, { id: "hand", courierId: "k1", courierName: "Б. Жолооч", courierManual: true }));
  await open(server, "?tab=couriers", PHONE);
  await inCard("Б. Жолооч", "Идэвхгүй болгох");
  await page.text("«Б. Жолооч» хүргэгчийг идэвхгүй болгох уу?");
  const text = await body();
  for (const line of ["Баянзүрх хүргэгчгүй болно.", "4 хүргэлт «Хуваарилаагүй» болно.", "Гараар түүнд өгсөн 1 хүргэлт"]) assert.ok(text.includes(line), line);
  await page.press("Тийм, идэвхгүй болгох", 5);
  await page.text("7 хүргэлт хүргэгчгүй байна");
  assert.deepEqual(wrote(), [["PATCH", "/admin/couriers/k1", { isActive: false, expected: 5 }]]);
  await page.text("Идэвхгүй 2");
  await page.eval(() => [...document.querySelectorAll("summary")].find((e) => e.innerText.startsWith("Идэвхгүй")).click());
  await inCard("Б. Жолооч", "Идэвхжүүлэх").catch(() => page.press("Идэвхжүүлэх"));
  await page.waitFor("идэвхжсэн", () => document.body.innerText.includes("идэвхтэй боллоо"));
});

test("шинэ хүргэгч: алдаанд бичсэн нь хэвээр, 5 даралт нэг хүсэлт; нэр, утсыг нь засна", async () => {
  const server = stockServer();
  await open(server, "?tab=couriers", PHONE);
  await page.text("Шинэ хүргэгч");
  await fill("Нэр", "Д. Гантөмөр");
  await fill("Утас", "99112233");
  server.fail = { status: 409, body: { error: { code: "CONFLICT", message: "«Д. Гантөмөр» нэртэй хүргэгч аль хэдийн байна." } } };
  await page.press("Нэмэх");
  await page.text("аль хэдийн байна.");
  assert.equal(await page.eval(() => [...document.querySelectorAll("input")].find((e) => e.value === "99112233") !== undefined), true);
  server.fail = null;
  server.delay = 200;
  await page.press("Нэмэх", 5);
  await page.text("Хүргэгч бүртгэгдлээ.");
  await inCard("Д. Гантөмөр", "Нэр, утас");
  await page.eval(() => { const card = [...document.querySelectorAll("main li")].find((e) => e.innerText.startsWith("Д. Гантөмөр")), input = card.querySelector("input"); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "Гантөмөр"); input.dispatchEvent(new Event("input", { bubbles: true })); });
  await inCard("Д. Гантөмөр", "Хадгалах");
  await page.text("Хадгаллаа.");
  assert.deepEqual(wrote().slice(1), [["POST", "/admin/couriers", { name: "Д. Гантөмөр", phone: "99112233" }], ["PATCH", "/admin/couriers/n3", { name: "Гантөмөр", phone: "99112233" }]]);
});

/* ---------- Жагсаалт ---------- */

for (const size of [PHONE, WIDE]) {
  test(`жагсаалт ${size.width}: хүргэгчээр шүүнэ, тоотой; «Хуваарилаагүй» анхааруулгатай; дүүргийн шүүлт хэвээр`, async () => {
    await open(stockServer(), "", size);
    await page.text("2 хүргэлт хүргэгчгүй байна");
    const wideScreen = size.width > 768;
    // Утсанд хүргэгдээгүй нь л тоологдоно (өмнөх шигээ). «Хуваарилаагүй»-д хүргэгч хүлээж байгаа нь л: анхааруулгын тоотой ижил.
    assert.deepEqual(await tabs("Хүргэгч"), wideScreen ? ["Бүгд 6", "Б. Жолооч 2", "Т. Унаа 0", "Хуваарилаагүй 2"] : ["Бүгд 4", "Б. Жолооч 2", "Т. Унаа 0", "Хуваарилаагүй 2"]);
    assert.equal(await wide(), 0);
    await shot(`list-${size.width}`);
    await tab("Хүргэгч", "Б. Жолооч");
    await gone("PH-002DEL");
    assert.deepEqual((await tabs("Дүүрэг")).map((name) => name.replace(/ \d+$/, "")), ["Бүгд", "Баянзүрх"]);
    assert.equal(await page.eval(() => new URLSearchParams(location.search).get("courier")), "k1");
    await tab("Хүргэгч", "Хуваарилаагүй");
    await page.text("PH-002DEL");
    await gone("PH-000DEL");
    await tab("Дүүрэг", "Хан-Уул");
    await gone("PH-002DEL");
    await page.text("PH-003DEL");
    await page.goto("/workspace/shop/deliveries?courier=k1");
    await page.text("PH-000DEL");
    assert.ok(!(await body()).includes("PH-003DEL"), "хаягаар нээхэд шүүлт хэвээр");
    assert.equal(page.requests.filter((r) => r.path === "/admin/deliveries").length, 2, "шүүхэд дахин татахгүй");
  });
}

for (const size of [PHONE, WIDE]) {
  test(`нэг хүргэлтийг бүртгэлтэй хүргэгчид шилжүүлнэ, чөлөөт бичвэргүй, алдвал өмнөх нь: ${size.width}`, async () => {
    const server = stockServer();
    server.deliveries[3].courierName = "Хуучин жолооч";
    server.deliveries[3].courierManual = true;
    await open(server, "", size);
    await page.text("PH-000DEL");
    await selected("Н. Билгүүн", "Хуваарилаагүй");
    assert.equal(await page.eval(() => document.querySelectorAll('main input[list], main input[aria-label*="хүргэх"]').length), 0);
    const names = await page.eval(() => [...document.querySelectorAll('select[aria-label$=", хүргэгч"]')].map((e) => [e.getAttribute("aria-label").replace(", хүргэгч", ""), e.selectedOptions[0].text]));
    const [auto] = names.find(([, text]) => text === "Б. Жолооч (дүүргээр)"), [typed] = names.find(([, text]) => text === "Хуучин жолооч");
    assert.deepEqual((await select(typed)).options, ["Хуваарилаагүй", "Хуучин жолооч", "Б. Жолооч", "Т. Унаа"], "өмнө бичсэн нэр хэвээр, идэвхгүй хүн гарахгүй");
    server.fail = { status: 409, body: { error: { code: "CONFLICT", message: "Т. Унаа идэвхгүй байна." } } };
    await giveTo(auto, "Т. Унаа");
    await page.text("Т. Унаа идэвхгүй байна.");
    await selected(auto, "Б. Жолооч (дүүргээр)");
    server.fail = null;
    await giveTo(auto, "Т. Унаа");
    await selected(auto, "Т. Унаа");
    await giveTo(auto, "Б. Жолооч (дүүргээр)");
    await selected(auto, "Б. Жолооч (дүүргээр)");
    assert.deepEqual(wrote().map((r) => r[2]), [{ courierId: "k2" }, { courierId: "k2" }, { courierId: null }]);
    assert.deepEqual(page.errors, []);
  });
}

for (const size of [PHONE, WIDE]) {
  test(`хоцорсон нь өнөөдрийн жагсаалтад тэмдэгтэй, нэг л удаа; өчигдрийг хамт сонгосон ч давхардахгүй: ${size.width}`, async () => {
    const server = stockServer();
    server.deliveries.push(drop(20, -1, { id: "late1" }), drop(21, -9, { id: "late2" }));
    await open(server, "", size);
    await page.text("PH-020DEL");
    const times = async (code) => (await body()).split(code).length - 1;
    assert.deepEqual([await times("PH-020DEL"), await times("PH-021DEL"), await times("Хоцорсон, ")], [1, 1, 2]);
    assert.equal((await tabs("Хүргэгч"))[0], size.width > 768 ? "Бүгд 8" : "Бүгд 6");
    if (size.width > 768) await page.text("6 хүргэлт, 2 хоцорсон");
    assert.equal(await wide(), 0);
    await shot(`late-${size.width}`);
    await page.goto(`/workspace/shop/deliveries?days=${ubDay(-1)},${ubDay(0)}`);
    await page.waitFor("хоёр өдөр", () => document.body.innerText.includes("2 өдөр") && document.body.innerText.includes("PH-020DEL"));
    assert.deepEqual([await times("PH-020DEL"), await times("PH-021DEL")], [1, 1]);
    // Маргаашийн жагсаалтад хоцорсон нь орохгүй.
    await page.goto(`/workspace/shop/deliveries?days=${ubDay(1)}`);
    await page.text("PH-1002DEL");
    assert.equal(await times("PH-020DEL"), 0);
    assert.ok(!page.requests.filter((r) => r.path === "/admin/deliveries").at(-1).query.includes("overdue"));
  });
}

test("хэвлэх: бүгдийг нэг дор, хүргэгч бүр тусдаа хуудас; шүүсэн бол зөвхөн тэр хүн; хүргэсэн нь орохгүй", async () => {
  const server = stockServer();
  server.deliveries.push(drop(20, -1, { id: "late1" }));
  await open(server);
  await page.text("PH-020DEL");
  await catchPrint();
  await page.press("Хэвлэж өгөх");
  const all = await printed();
  assert.deepEqual(sheets(all), [["Хуваарилаагүй", ["PH-002DEL", "PH-020DEL", "PH-003DEL"]]].reduce((rest, own) => [...rest, own], [["Б. Жолооч", ["PH-001DEL", "PH-000DEL"]]]));
  assert.match(all, /3 хүргэлт, үүнээс 1 хоцорсон/);
  await tab("Хүргэгч", "Б. Жолооч");
  await gone("PH-002DEL");
  await page.press("Хэвлэж өгөх");
  assert.deepEqual(sheets(await printed(1)), [["Б. Жолооч", ["PH-001DEL", "PH-000DEL"]]]);
  if (process.env.SHOTS) writeFileSync(`${process.env.SHOTS}/print.html`, all);
});

test("STAFF: хүргэгчдийг харна, засах товчгүй", async () => {
  await open(stockServer({ role: "STAFF" }), "?tab=couriers", PHONE);
  await page.text("Б. Жолооч");
  const text = await body();
  for (const word of ["Дүүрэг оноох", "Идэвхгүй болгох", "Шинэ хүргэгч"]) assert.ok(!text.includes(word), word);
  await page.goto("/workspace/shop/deliveries");
  await page.text("PH-000DEL");
  assert.equal(await page.eval(() => document.querySelectorAll('select[aria-label$=", хүргэгч"]').length), 0);
});
