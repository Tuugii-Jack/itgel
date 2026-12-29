/** Хүргэлт: Бэлдэх → Жолоочид өгсөн → Хүргэсэн. Зөвхөн «Тийм» шилжүүлнэ, дахин хэвлэх юу ч өөрчлөхгүй. Сервер хуурамч. Эхлээд `npm run build`. */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { after, afterEach, before, test } from "node:test";
import { launchChrome, sleep } from "../helpers/chrome.mjs";
import { copyBuild, startNext } from "../helpers/nextServer.mjs";
import { ADMIN } from "./admin.mjs";
import { drop, stockServer } from "./stock.mjs";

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

const PHONE = { width: 390, height: 844 }, WIDE = { width: 1280, height: 900 }, SCREENS = [PHONE, WIDE], HOUR = 3_600_000;
const open = async (server, path = "", size = WIDE) => {
  page = await chrome.newPage({ origin: web.origin, api: server.api, ...ADMIN, ...size });
  await page.goto(`/workspace/shop/deliveries${path}`);
};
const shot = async (name) => { if (process.env.SHOTS) writeFileSync(`${process.env.SHOTS}/${name}.png`, await page.screenshot()); };
const wide = () => page.eval(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const body = () => page.eval(() => document.body.innerText);
const gone = (text) => page.waitFor(`«${text}» алга болох`, (t) => !document.body.innerText.includes(t), text);
const nearby = (text) => page.waitFor(`«${text}» алдаа`, (t) => [...document.querySelectorAll('[role="alert"]')].some((e) => e.innerText.includes(t)), text);
const wrote = () => page.requests.filter((r) => r.method !== "GET").map((r) => [r.method, r.path, r.body]);
const gives = () => page.requests.filter((r) => r.path === "/admin/deliveries/give");
const tabs = (label) => page.eval((name) => [...document.querySelectorAll(`nav[aria-label="${name}"] button`)].map((e) => e.innerText.replace(/\s+/g, " ").trim()), label);
const tab = (label, start) => page.waitFor(`таб «${start}»`, ([name, text]) => { const e = [...document.querySelectorAll(`nav[aria-label="${name}"] button`)].find((b) => b.innerText.trim().startsWith(text)); e?.click(); return Boolean(e); }, [label, start]);
const stage = async (name) => { await tab("Шат", name); await page.waitFor(`«${name}» ачаалсан`, (n) => document.querySelector('nav[aria-label="Шат"] [aria-current], nav[aria-label="Шат"] [aria-pressed="true"], nav[aria-label="Шат"] [aria-selected="true"]')?.innerText.startsWith(n) && !document.querySelector("main [aria-busy='true'], main [aria-hidden] .animate-pulse"), name); await page.settled(); };
/** Дэлгэц дээрх захиалгууд, дээрээс доош. */
const codes = () => page.eval(() => [...document.querySelectorAll("main article")].map((e) => e.getAttribute("aria-label").split(", ").at(-1)));
const inRow = (code, button) => page.waitFor(`${code}: «${button}»`, ([c, text]) => { const found = [...document.querySelectorAll(`main article[aria-label$=", ${c}"] button`)].find((e) => !e.disabled && e.innerText.trim() === text); found?.click(); return Boolean(found); }, [code, button]);
const pick = (code) => page.waitFor(`${code}: сонгох`, (c) => { const e = document.querySelector(`main article[aria-label$=", ${c}"] input[type="checkbox"]`); if (!e || e.disabled) return false; e.click(); return true; }, code);
const catchPrint = () => page.eval(() => { window.printed = []; URL.createObjectURL = (blob) => { blob.text().then((text) => window.printed.push(text)); return "about:blank"; }; window.open = () => ({ focus() {}, print() {}, close() {}, addEventListener() {}, document: { readyState: "complete" } }); });
const printed = (n = 0) => page.waitFor("хэвлэсэн", (i) => window.printed[i], n);
const sheets = (html) => html.split('<section class="courier">').slice(1).map((sheet) => [/<h1>(.*?)<\/h1>/.exec(sheet)[1], [...sheet.matchAll(/<li>(Тавиур \w+)/g)].map((m) => m[1]).sort()]);
/** Асуултыг уншаад батална: дөнгөж гарч ирсэн үед нь дарсныг дэлгэц үл тооно. */
const yes = async (name, times) => { await sleep(750); await page.press(name, times); };
const GIVE = "Хэвлээд жолоочид өгөх";
/** Жолоочид аль хэдийн өгсөн хүргэлт. */
const out = (server, id, extra = {}) => { const entry = server.deliveries.find((row) => row.id === id); server.trips.push({ id: `t${server.trips.length + 1}`, deliveryId: id, batchId: "b1", givenAt: new Date(Date.now() - HOUR).toISOString(), deliveredAt: null, returnedAt: null, chosenAt: entry.chosenAt, courierId: "k1", courierName: "Б. Жолооч", itemIds: entry.order.items.map((it) => it.itemId), ...extra }); };
const ago = (hours) => ({ chosenAt: new Date(Date.now() - hours * HOUR - 60_000).toISOString() });

/* ---------- Жолоочид өгөх ---------- */

for (const size of SCREENS) {
  test(`${size.width}: хэвлээд «Үгүй» гэвэл бүгд Бэлдэх дотор, «Тийм» л шилжүүлнэ; 5 даралт нэг хүсэлт`, async () => {
    const server = stockServer();
    await open(server, "", size);
    await page.text("Тавиур 000DEL");
    assert.deepEqual(await tabs("Шат"), ["Бэлдэх 6", "Жолоочид өгсөн 0", "Хүргэсэн"]);
    assert.equal(await wide(), 0);
    await shot(`prepare-${size.width}`);
    await catchPrint();
    await page.press(`${GIVE} (4)`);
    assert.deepEqual(sheets(await printed()), [["Б. Жолооч", ["Тавиур 000DEL", "Тавиур 001DEL", "Тавиур 1002DEL", "Тавиур 1003DEL"]]]);
    // Хэвлэх цонхны хариуг хүлээхгүй: асуулт шууд гарна.
    await page.text("4 хүргэлтийг жолоочид өгсөн үү?");
    await page.settled();
    await shot(`asking-${size.width}`);
    assert.equal(await wide(), 0);
    await page.press("Үгүй");
    await gone("жолоочид өгсөн үү?");
    assert.deepEqual(wrote(), []);
    assert.equal((await codes()).length, 6);
    await page.press(`${GIVE} (4)`);
    assert.deepEqual(sheets(await printed(1)), sheets(await printed(0)), "дахин хэвлэж болно");
    server.delay = 200;
    await yes("Тийм, өгсөн", 5);
    await page.text("4 хүргэлтийг жолоочид өгсөн.");
    server.delay = 0;
    await page.waitFor("үлдсэн нь", () => document.querySelectorAll("main article").length === 2);
    assert.deepEqual((await codes()).sort(), ["Тавиур 002DEL", "Тавиур 003DEL"]);
    assert.equal(gives().length, 1);
    assert.match(gives()[0].key, /^[\w-]{20,}$/);
    assert.deepEqual(gives()[0].body.deliveries.find((row) => row.id === "d0"), { id: "d0", courierId: "k1", district: "Баянзүрх", khoroo: "26-р хороо", addressText: "Хүннү хотхон, 312-р байр, 5 давхар, 41 тоот", items: [{ itemId: "d0-1", qty: 1 }] });
    await page.settled();
    assert.deepEqual((await tabs("Шат")).slice(0, 2), ["Бэлдэх 2", "Жолоочид өгсөн 4"]);
    assert.deepEqual(page.errors, []);
  });

  test(`${size.width}: «Тийм»-ийн дараа бүлгээр нь дахин хэвлэнэ: төлөв, өгсөн цаг, тооллого, хүргэгч хэвээр`, async () => {
    const server = stockServer();
    for (const id of ["d0", "d1"]) out(server, id);
    out(server, "d2", { batchId: "b2", givenAt: new Date(Date.now() - 3 * HOUR).toISOString(), courierId: "k2", courierName: "Т. Унаа" });
    const before = JSON.stringify(server.trips);
    await open(server, "?stage=out", size);
    await page.text("Б. Жолооч");
    assert.deepEqual((await page.eval(() => [...document.querySelectorAll("main section h2")].map((e) => e.innerText.replace(/\s+/g, " ")))).map((text) => text.replace(/\S+ \d\d:\d\d/, "ЦАГ")).sort(), ["Б. Жолооч ЦАГ өгсөн, 2 хүргэлт", "Т. Унаа ЦАГ өгсөн, 1 хүргэлт"]);
    assert.equal(await wide(), 0);
    await shot(`out-${size.width}`);
    await catchPrint();
    await page.eval(() => document.querySelector('button[aria-label="Б. Жолооч: дахин хэвлэх"]').click());
    const html = await printed();
    assert.deepEqual(sheets(html), [["Б. Жолооч", ["Тавиур 000DEL", "Тавиур 001DEL"]]]);
    assert.match(html, /<div class="reprint">Дахин хэвлэсэн, \d+-р сарын \d+, \d\d:\d\d<\/div>/);
    // Нэгийг, хэдэн бүлгээс сонгож ч болно.
    await pick("Тавиур 001DEL");
    await pick("Тавиур 002DEL");
    await page.text("2 сонгосон");
    await page.settled();
    await shot(`out-picked-${size.width}`);
    await page.eval(() => [...document.querySelectorAll("[data-bottom-bar] button")].find((e) => e.innerText.trim() === "Дахин хэвлэх").click());
    assert.deepEqual(sheets(await printed(1)), [["Б. Жолооч", ["Тавиур 001DEL"]], ["Т. Унаа", ["Тавиур 002DEL"]]]);
    assert.ok(!(await body()).includes("жолоочид өгсөн үү?"));
    assert.deepEqual(wrote(), []);
    assert.equal(JSON.stringify(server.trips), before);
    assert.deepEqual(page.errors, []);
  });

  test(`${size.width}: 48 цагаас шар, 72 цагаас улаан, удсан нь дээрээ; нэг хаяг руу очих нь зэрэгцэнэ`, async () => {
    const server = stockServer({ deliveries: 3 });
    server.deliveries.push(drop(20, -9, { id: "late", ...ago(73) }), drop(21, 0, { id: "warn", ...ago(49) }), drop(26, 0, { id: "ok", ...ago(47) }));
    const twin = drop(7, 0, { id: "twin", ...ago(1) }), late = server.deliveries.find((row) => row.id === "late");
    Object.assign(twin, { district: late.district, khoroo: late.khoroo, addressText: late.addressText });
    twin.order.customer = late.order.customer;
    server.deliveries.push(twin);
    await open(server, "", size);
    await page.text("73 цаг болсон");
    assert.deepEqual((await codes()).slice(0, 4), ["Тавиур 020DEL", "Тавиур 007DEL", "Тавиур 021DEL", "Тавиур 026DEL"]);
    assert.deepEqual(await page.eval(() => [...document.querySelectorAll("main article [data-age]")].slice(0, 4).map((e) => `${e.dataset.age} ${e.innerText}`)), ["late 73 цаг болсон", "ok 1 цаг болсон", "warn 49 цаг болсон", "ok 47 цаг болсон"]);
    await page.text("Нэг хаяг, 2 захиалга");
    assert.ok(!(await body()).includes("Хоцорсон"));
    assert.equal(await wide(), 0);
    await shot(`ages-${size.width}`);
  });

  test(`${size.width}: олныг зэрэг «Хүргэсэн», болоогүйг нь нэр, шалтгаантай хэлнэ; бусад нь хадгалагдана`, async () => {
    const server = stockServer();
    for (const id of ["d0", "d1", "d2"]) out(server, id);
    server.refuseTrip.t2 = "Хэрэглэгч QPay төлбөрөө бүрэн төлнө.";
    await open(server, "?stage=out", size);
    await page.press("Бүгдийг сонгох");
    await page.press("Хүргэсэн (3)");
    await page.text("3 хүргэлтийг хүргэсэн үү?");
    server.delay = 200;
    await yes("Тийм, хүргэсэн", 5);
    await page.text("1 хүргэлт болсонгүй");
    server.delay = 0;
    await page.text("Ч. Мишээл: Хэрэглэгч QPay төлбөрөө бүрэн төлнө.");
    await page.text("2 хүргэлт хүргэсэн боллоо, 1 нь болсонгүй.");
    await page.settled();
    await shot(`bulk-${size.width}`);
    assert.deepEqual(await codes(), ["Тавиур 001DEL"]);
    assert.deepEqual(wrote().map((r) => [r[1], [...r[2].ids].sort()]), [["/admin/deliveries/delivered", ["t1", "t2", "t3"]]]);
    await stage("Хүргэсэн");
    assert.deepEqual((await codes()).sort(), ["Тавиур 000DEL", "Тавиур 002DEL"]);
    assert.ok(!(await body()).includes("төлбөрөө бүрэн төлнө"), "өөр шат руу дагахгүй");
    assert.equal(await wide(), 0);
  });
}

for (const size of SCREENS) {
  test(`${size.width}: товчийг хэдэн ч удаа хурдан дарсан асуултыг өөрөө батлахгүй`, async () => {
    const server = stockServer();
    await open(server, "", size);
    await page.text("Тавиур 000DEL");
    await catchPrint();
    await page.press(`${GIVE} (4)`, 6);
    await page.text("4 хүргэлтийг жолоочид өгсөн үү?");
    await sleep(200);
    assert.deepEqual(wrote(), []);
    for (const id of ["d0", "d1"]) out(server, id);
    await page.goto("/workspace/shop/deliveries?stage=out");
    await page.press("Бүгдийг сонгох");
    await page.press("Хүргэсэн (2)", 6);
    await page.text("2 хүргэлтийг хүргэсэн үү?");
    await sleep(200);
    assert.deepEqual(wrote(), []);
    await page.press("Үгүй");
    for (const name of ["Хүргэсэн", "Буцаж ирсэн"]) {
      await page.press(name, 6);
      await page.text(name === "Хүргэсэн" ? "хүргэсэн үү?" : "буцаж ирсэн үү?");
      await sleep(200);
      assert.deepEqual(wrote(), []);
      await page.press("Үгүй");
    }
    assert.equal(server.trips.filter((trip) => trip.deliveredAt || trip.returnedAt).length, 0);
  });
}

for (const size of SCREENS) {
  test(`${size.width}: төлбөр дутуу нь хамгийн доор, шар, улаан биш, хэвлэгдэхгүй, өгөгдөхгүй; төлмөгц дээшээ орно`, async () => {
    const server = stockServer();
    Object.assign(server.deliveries[0], ago(100));
    server.deliveries[0].order.shopDueAmount = 5000;
    await open(server, "", size);
    await page.text("Төлбөр хүлээж байна, 1");
    assert.equal((await codes()).at(-1), "Тавиур 000DEL");
    const row = await page.eval(() => { const e = [...document.querySelectorAll("main article")].at(-1); return { text: e.innerText, age: e.querySelector("[data-age]").dataset.age, box: Boolean(e.querySelector('input[type="checkbox"]')) }; });
    assert.ok(row.text.includes("Төлбөр дутуу 5,000₮") && !/цаг болсон/.test(row.text), row.text);
    assert.deepEqual([row.age, row.box], ["unpaid", false]);
    await page.text("хүргэгчгүй 2, төлбөр дутуу 1 нь орохгүй");
    assert.equal(await wide(), 0);
    await shot(`unpaid-top-${size.width}`);
    await page.eval(() => document.querySelector('section[aria-label="Төлбөр хүлээж байна"]').scrollIntoView({ block: "center" }));
    await shot(`unpaid-${size.width}`);
    await catchPrint();
    await page.press(`${GIVE} (3)`);
    assert.deepEqual(sheets(await printed()), [["Б. Жолооч", ["Тавиур 001DEL", "Тавиур 1002DEL", "Тавиур 1003DEL"]]]);
    await yes("Тийм, өгсөн");
    await page.text("3 хүргэлтийг жолоочид өгсөн.");
    assert.ok((await codes()).includes("Тавиур 000DEL"));
    server.deliveries[0].order.shopDueAmount = 0;
    Object.assign(server.deliveries[0], ago(0));
    await page.goto("/workspace/shop/deliveries");
    await page.press(`${GIVE} (1)`);
    assert.ok(!(await body()).includes("Төлбөр хүлээж байна"));
    assert.deepEqual(page.errors, []);
  });
}

test("390: гурван шат нэг мөрөнд, дүүрэг, хайлт «Шүүх» дотор, эхний хүргэлт гүйлгэхгүйгээр бүтэн; 360-д ч шат багтана", async () => {
  const server = stockServer();
  server.busy = true;
  await open(server, "", PHONE);
  await page.text("Тавиур 000DEL");
  await page.settled();
  const fits = () => page.eval(() => { const nav = document.querySelector('nav[aria-label="Шат"]'), all = [...nav.children].map((e) => e.getBoundingClientRect()); return { rows: new Set(all.map((r) => Math.round(r.top))).size, scroll: nav.scrollWidth - nav.clientWidth, inside: all.every((r) => r.left >= 0 && r.right <= innerWidth), cut: [...nav.children].some((e) => e.scrollWidth > e.clientWidth) }; });
  assert.deepEqual(await fits(), { rows: 1, scroll: 0, inside: true, cut: false });
  const seen = await page.eval(() => { const card = document.querySelector("main article").getBoundingClientRect(), bar = document.querySelector("[data-bottom-bar]").getBoundingClientRect(); return { scroll: scrollY, bottom: card.bottom, limit: bar.top }; });
  assert.ok(seen.scroll === 0 && seen.bottom <= seen.limit, JSON.stringify(seen));
  await shot("compact-390");
  assert.equal(await page.eval(() => document.querySelector("main input[aria-label^='Нэр, утас']").getClientRects().length), 0);
  await page.press("Шүүх");
  await tab("Дүүрэг", "Сүхбаатар");
  await page.waitFor("шүүсэн", () => document.querySelectorAll("main article").length === 1);
  await shot("filter-390");
  await page.press("Шүүх 1");
  await page.waitFor("хаагдсан", () => document.querySelector("main input[aria-label^='Нэр, утас']").getClientRects().length === 0);
  assert.equal((await codes()).length, 1, "хаасан ч шүүлт хэвээр, товчин дээр харагдана");
  server.trips.push(...Array.from({ length: 120 }, (_, i) => ({ id: `x${i}`, deliveryId: "d1", batchId: "z", givenAt: new Date().toISOString(), deliveredAt: null, returnedAt: null, chosenAt: new Date().toISOString(), courierId: "k1", courierName: "Б. Жолооч", itemIds: [] })));
  await page.close();
  await open(server, "", { width: 360, height: 740 });
  await page.text("Тавиур 000DEL");
  assert.deepEqual(await fits(), { rows: 1, scroll: 0, inside: true, cut: false });
  assert.equal(await wide(), 0);
});

test("1280: дүүрэг, хайлт, тайлбарууд хэвээр ил, «Шүүх» товчгүй; цэсний тоо «Бэлдэх»-тэй хамт өөрчлөгдөнө", async () => {
  const server = stockServer();
  await open(server);
  await page.text("Тавиур 000DEL");
  const text = await body();
  for (const part of ["Хамгийн удсан нь дээрээ.", "Асаавал дэлгүүрт анхааруулга гарна.", "2 хүргэлт хүргэгчгүй байна", "Бүх дүүрэг"]) assert.ok(text.includes(part), part);
  assert.ok(!text.includes("Шүүх"));
  const menu = () => page.eval(() => document.querySelector('a[href="/workspace/shop/deliveries"]').innerText.replace(/\s+/g, " ").trim());
  await page.waitFor("цэсний тоо", () => /6/.test(document.querySelector('a[href="/workspace/shop/deliveries"]').innerText));
  await catchPrint();
  await page.press(`${GIVE} (4)`);
  await yes("Тийм, өгсөн");
  await page.waitFor("цэсний тоо 2", () => /\b2\b/.test(document.querySelector('a[href="/workspace/shop/deliveries"]').innerText));
  assert.deepEqual([(await tabs("Шат"))[0], await menu()], ["Бэлдэх 2", "Хүргэлт 2"]);
});

test("хэвлэсний дараа хаяг нь солигдсон хүргэлт үлдэж, дахин хэвлэхийг хэлнэ; бусад нь өгөгдөнө", async () => {
  const server = stockServer();
  await open(server);
  await page.text("Тавиур 000DEL");
  await catchPrint();
  await page.press(`${GIVE} (4)`);
  await printed();
  server.deliveries[0].addressText = "Шинэ байр 9";
  await yes("Тийм, өгсөн");
  await page.text("С. Ганзориг: Хаяг нь солигдсон. Дахин хэвлэнэ үү.");
  await page.text("Шинэ байр 9");
  assert.equal(server.trips.length, 3);
  await page.settled();
  await shot("moved-1280");
  await page.press(`${GIVE} (1)`);
  assert.match(await printed(1), /Шинэ байр 9/);
  await yes("Тийм, өгсөн");
  await page.text("1 хүргэлтийг жолоочид өгсөн.");
  assert.equal(server.trips.length, 4);
});

test("асууж байхад хуудас хаагдсан, өөр шат руу шилжсэн бол юу ч шилжихгүй, асуулт буцаж гарахгүй", async () => {
  const server = stockServer();
  await open(server);
  await page.text("Тавиур 000DEL");
  await catchPrint();
  await page.press(`${GIVE} (4)`);
  await page.text("жолоочид өгсөн үү?");
  await page.goto("/workspace/shop/deliveries");
  await page.text("Тавиур 000DEL");
  assert.ok(!(await body()).includes("жолоочид өгсөн үү?"));
  assert.equal((await codes()).length, 6);
  await catchPrint();
  await page.press(`${GIVE} (4)`);
  await page.text("жолоочид өгсөн үү?");
  await stage("Жолоочид өгсөн");
  await page.text("Жолоочид байгаа хүргэлт алга.");
  await stage("Бэлдэх");
  assert.ok(!(await body()).includes("жолоочид өгсөн үү?"));
  assert.equal((await codes()).length, 6);
  assert.deepEqual(wrote(), []);
  assert.equal(server.trips.length, 0);
});

test("«Тийм»-ийн хариу тасарсан: дахин дарахад ижил түлхүүр, давхар шилжихгүй, анхны өгсөн цаг хэвээр", async () => {
  const server = stockServer();
  await open(server);
  await page.text("Тавиур 000DEL");
  await catchPrint();
  await page.press(`${GIVE} (4)`);
  server.lose = 1;
  await yes("Тийм, өгсөн");
  await nearby("Хариу ирсэнгүй");
  const first = JSON.stringify(server.trips);
  await sleep(30);
  await yes("Тийм, өгсөн");
  await page.text("4 хүргэлтийг жолоочид өгсөн.");
  assert.equal(gives().length, 2);
  assert.equal(gives()[0].key, gives()[1].key);
  assert.equal(JSON.stringify(server.trips), first);
  assert.equal(server.trips.length, 4);
});

test("хариу тасарсны дараа «Үгүй» гэвэл жагсаалт шинэчлэгдэж, жинхэнэ байдлыг харуулна", async () => {
  const server = stockServer();
  await open(server);
  await page.text("Тавиур 000DEL");
  await catchPrint();
  await page.press(`${GIVE} (4)`);
  server.lose = 1;
  await yes("Тийм, өгсөн");
  await nearby("Хариу ирсэнгүй");
  await page.press("Үгүй");
  await page.waitFor("шинэ жагсаалт", () => document.querySelectorAll("main article").length === 2);
  assert.deepEqual((await tabs("Шат")).slice(0, 2), ["Бэлдэх 2", "Жолоочид өгсөн 4"]);
});

test("сонгосноо л өгнө; хооронд нь солигдсон хүргэгчтэй нь үлдэж, аль нь, яагаад гэдгийг хэлнэ", async () => {
  const server = stockServer();
  await open(server);
  await pick("Тавиур 000DEL");
  await pick("Тавиур 001DEL");
  await catchPrint();
  await page.press(`${GIVE} (2)`);
  await page.text("2 хүргэлтийг жолоочид өгсөн үү?");
  Object.assign(server.deliveries[1], { courierId: "k2", courierName: "Т. Унаа", courierManual: true });
  await yes("Тийм, өгсөн");
  await page.text("Ч. Мишээл: Хүргэгч нь Т. Унаа болж солигдсон байна.");
  assert.ok((await codes()).includes("Тавиур 001DEL"));
  assert.ok(!(await codes()).includes("Тавиур 000DEL"));
  assert.deepEqual(server.trips.map((trip) => trip.deliveryId), ["d0"]);
});

test("дахин хэвлэхэд хооронд нь хүргэгдсэн, буцаж ирсэн, цуцлагдсан нь орохгүй", async () => {
  const server = stockServer();
  for (const id of ["d0", "d1", "d2", "d3"]) out(server, id);
  await open(server, "?stage=out");
  await page.text("Тавиур 003DEL");
  await catchPrint();
  server.trips[0].deliveredAt = server.trips[1].returnedAt = new Date().toISOString();
  server.deliveries[2].order.status = "CANCELLED";
  await page.eval(() => document.querySelector('button[aria-label="Б. Жолооч: дахин хэвлэх"]').click());
  assert.deepEqual(sheets(await printed()), [["Б. Жолооч", ["Тавиур 003DEL"]]]);
  await page.text("3 хүргэлт орсонгүй");
  await gone("Тавиур 000DEL");
  assert.deepEqual(wrote(), []);
});

test("«Буцаж ирсэн»: Бэлдэх рүү анхны цагтайгаа буцна, асууж байж", async () => {
  const server = stockServer();
  Object.assign(server.deliveries[0], ago(60));
  out(server, "d0");
  await open(server, "?stage=out", PHONE);
  await page.text("60 цаг болсон");
  await inRow("Тавиур 000DEL", "Буцаж ирсэн");
  await page.text("буцаж ирсэн үү?");
  assert.deepEqual(wrote(), []);
  server.delay = 150;
  await yes("Тийм, буцаж ирсэн", 5);
  await page.text("Жолоочид байгаа хүргэлт алга.");
  server.delay = 0;
  assert.deepEqual(wrote(), [["POST", "/admin/deliveries/trips/t1/returned", undefined]].map((r) => [r[0], r[1], wrote()[0][2]]));
  await stage("Бэлдэх");
  await page.text("60 цаг болсон");
  assert.equal((await codes())[0], "Тавиур 000DEL");
});

test("жолоочид өгсний дараа сонгосон бараа гарсан хүргэлтэд нэмэгдэхгүй, Бэлдэх дотор тусдаа", async () => {
  const server = stockServer();
  out(server, "d0");
  server.deliveries[0].order.items.push({ itemId: "d0-2", name: "Нэмж сонгосон хөнжил", qty: 1, selections: {}, size: null, color: null });
  await open(server, "?stage=out");
  await page.text("Тавиур 000DEL");
  assert.ok(!(await body()).includes("Нэмж сонгосон хөнжил"));
  await inRow("Тавиур 000DEL", "Хүргэсэн");
  await yes("Тийм, хүргэсэн");
  await gone("Тавиур 000DEL");
  await stage("Бэлдэх");
  const row = await page.eval(() => document.querySelector('main article[aria-label$=", Нэмж сонгосон хөнжил"]').innerText);
  assert.ok(row.includes("Нэмж сонгосон хөнжил") && !row.includes("Тавиур 000DEL,"), row);
});

test("«Хүргэсэн» асууна, 5 даралт нэг хүсэлт, алдаа мөрөндөө", async () => {
  const server = stockServer();
  for (const id of ["d0", "d1"]) out(server, id);
  await open(server, "?stage=out");
  await inRow("Тавиур 000DEL", "Хүргэсэн");
  await page.text("Тавиур 000DEL: хүргэсэн үү?");
  assert.deepEqual(wrote(), []);
  server.refuseTrip.t1 = "Хэрэглэгч QPay төлбөрөө бүрэн төлнө.";
  server.delay = 250;
  await yes("Тийм, хүргэсэн", 5);
  await page.waitFor("мөрийн алдаа", () => document.querySelector('main article[aria-label$=", Тавиур 000DEL"]')?.innerText.includes("Хэрэглэгч QPay төлбөрөө бүрэн төлнө."));
  assert.equal(wrote().length, 1);
  server.refuseTrip = {};
  await inRow("Тавиур 000DEL", "Хүргэсэн");
  await yes("Тийм, хүргэсэн", 5);
  await gone("Тавиур 000DEL");
  await page.settled();
  assert.deepEqual(wrote().map((r) => [r[1], r[2]]), Array(2).fill(["/admin/deliveries/delivered", { ids: ["t1"] }]));
  assert.deepEqual(await codes(), ["Тавиур 001DEL"]);
});

test("шат солигдож байхад хуучин мөр дээр юу ч хийх боломжгүй; шат, дүүрэг, хайлт URL-д, шүүхэд дахин татахгүй", async () => {
  const server = stockServer();
  out(server, "d0");
  await open(server);
  await page.text("Тавиур 001DEL");
  await tab("Дүүрэг", "Сүхбаатар");
  await gone("Тавиур 001DEL");
  assert.equal(await page.eval(() => new URLSearchParams(location.search).get("district")), "Сүхбаатар");
  assert.equal(page.requests.filter((r) => r.path === "/admin/deliveries/board").length, 1, "шүүхэд дахин татахгүй");
  server.slow.board = 900;
  await tab("Шат", "Жолоочид өгсөн");
  await sleep(150);
  assert.equal(await page.eval(() => [...document.querySelectorAll("main article button, main article input, [data-bottom-bar] button")].filter((e) => !e.disabled).length), 0);
  await page.text("Тавиур 000DEL");
  assert.equal(await page.eval(() => location.search), "?stage=out");
  await page.goto("/workspace/shop/deliveries?q=PH-003");
  await page.text("Тавиур 003DEL");
  assert.deepEqual(await codes(), ["Тавиур 003DEL"]);
  assert.deepEqual(wrote(), []);
});

test("«Ачаалалтай»: засах эрхтэй хүн л солино; STAFF зөвхөн харна, хэвлэнэ", async () => {
  const server = stockServer();
  await open(server, "", PHONE);
  await page.text("Тавиур 000DEL");
  assert.ok((await page.eval(() => document.querySelector('[role="switch"][aria-label="Ачаалалтай"]').closest("section").getBoundingClientRect().height)) <= 56, "утсанд нэг мөр");
  server.delay = 150;
  await page.eval(() => { const e = document.querySelector('[role="switch"][aria-label="Ачаалалтай"]'); for (let i = 0; i < 4; i += 1) e.click(); });
  await page.waitFor("асаасан", () => document.querySelector('[role="switch"][aria-label="Ачаалалтай"]').getAttribute("aria-checked") === "true");
  assert.deepEqual(wrote(), [["PATCH", "/admin/deliveries/busy", { busy: true }]]);
  await shot("busy-390");
  await page.close();
  const staff = stockServer({ role: "STAFF" });
  staff.busy = true;
  out(staff, "d1");
  await open(staff, "", PHONE);
  await page.settled();
  await page.goto("/workspace/shop/deliveries");
  await page.text("Ачаалалтай");
  await page.text("Тавиур 000DEL");
  const locked = () => page.eval(() => document.querySelectorAll('main [role="switch"], main article button, main article input, main article select').length);
  assert.equal(await locked(), 0);
  await catchPrint();
  await page.press("Хэвлэх (3)");
  await printed();
  await sleep(100);
  assert.ok(!(await body()).includes("жолоочид өгсөн үү?"));
  await stage("Жолоочид өгсөн");
  await page.text("Тавиур 001DEL");
  assert.equal(await locked(), 0);
  assert.deepEqual(wrote(), []);
});
