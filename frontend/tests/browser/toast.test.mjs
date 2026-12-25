/** Амжилтын мэдэгдэл доорх товчийг халхлахгүй. Дэлгүүр, админ, 320 ба 390 өргөнд. Эхлээд `npm run build`. */
import assert from "node:assert/strict";
import { after, afterEach, before, test } from "node:test";
import { launchChrome, sleep } from "../helpers/chrome.mjs";
import { copyBuild, startNext } from "../helpers/nextServer.mjs";
import { catalogServer } from "./catalog.mjs";
import { ADMIN, authServer, CUP, shopApi, SHOPPER } from "./shop.mjs";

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

const open = async (path, options) => {
  page = await chrome.newPage({ origin: web.origin, height: 700, ...options });
  await page.goto(path);
};
const toast = (text) => page.waitFor(`мэдэгдэл «${text}»`, (t) => [...document.querySelectorAll(".toasts > div")].some((e) => e.innerText.includes(t)), text);
/** Мэдэгдэл дээр нь байгаа товч: `hidden` — харагдахгүй, `blocked` — товшилт нь мэдэгдэлд очно. */
const under = () => page.eval(() => {
  const boxes = [...document.querySelectorAll(".toasts > div")].map((e) => e.getBoundingClientRect());
  const out = { toasts: boxes.length, hidden: [], blocked: [] };
  for (const e of document.querySelectorAll("button, a.inline-flex, nav.bottom-nav a")) {
    const r = e.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
    if (!r.width || e.closest(".toasts") || y < 0 || y > innerHeight) continue;
    const name = e.innerText.trim() || e.getAttribute("aria-label");
    if (boxes.some((t) => t.top < r.bottom && t.bottom > r.top && t.left < r.right && t.right > r.left)) out.hidden.push(name);
    if (document.elementFromPoint(x, y)?.closest(".toasts")) out.blocked.push(name);
  }
  return out;
});
/** Мэдэгдэл байх хугацаанд хуудас ачаалагдаж дуусан, гүйлгэгдэн, байрлал нь өөрчлөгдсөн ч. */
const clear = async (label) => {
  await sleep(350);
  assert.deepEqual(await under(), { toasts: 1, hidden: [], blocked: [] }, label);
};
const bottom = () => page.eval(() => window.scrollTo(0, document.documentElement.scrollHeight));

for (const width of [320, 390]) {
  test(`${width}: дэлгүүрт нэвтэрмэгц «Гарах» дарагдана`, async () => {
    const server = authServer(), outs = [];
    server.routes["POST /auth/logout"] = (sent) => { outs.push(sent); server.signedIn = false; return { body: { data: { ok: true } } }; };
    // Захиалга нь мэдэгдлийн дараа ирж, товч тэр үед л байрандаа орно.
    server.routes["GET /me/orders"] = () => ({ delay: 200, body: { data: [], meta: { totals: {} } } });
    await open("/profile", { width, api: shopApi(server.routes), external: server.external });
    await page.waitFor("талбар", () => { const found = document.querySelector("input[type=tel]"); found?.focus(); return Boolean(found); });
    await page.type("99112233");
    await page.press("Үргэлжлүүлэх", 5);
    await page.text("Мессежээ илгээнэ үү");
    server.receive();
    await toast("Амжилттай нэвтэрлээ.");
    await page.text("Одоогоор захиалга алга");
    await bottom();
    await clear("нэвтэрсний дараа");
    await page.press("Гарах");
    await page.text("Утсаараа нэвтрэх");
    assert.deepEqual(outs, [{ scope: "customer" }]);
  });

  test(`${width}: админд мэдэгдэл гарсан үед мөр бүрийн товч дарагдана`, async () => {
    const server = catalogServer();
    for (let i = 0; i < 12; i += 1) server.categories.push({ ...server.categories[0], id: `more${i}`, name: `Нэмэлт ${i}`, sortOrder: 10 + i });
    await open("/workspace/shop/categories", { width, api: server.api, ...ADMIN });
    await page.waitFor("нэр", () => { const found = document.querySelector('main input[placeholder^="Ангиллын"]'); found?.focus(); return Boolean(found); });
    await page.type("Шинэ ангилал");
    await page.press("Нэмэх");
    await toast("Ангилал нэмэгдлээ.");
    await page.eval(() => window.scrollTo(0, 420));
    await sleep(350);
    const seen = await under();
    assert.equal(seen.toasts, 1);
    assert.deepEqual(seen.blocked, [], "товшилт мэдэгдэлд биш, товчиндоо очно");
    // Зай олдохгүй үед ч: мэдэгдлийн голд хийсэн товшилт ардах зүйлдээ очно.
    assert.equal(await page.eval(() => { const box = document.querySelector(".toasts > div").getBoundingClientRect(); return Boolean(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)?.closest(".toasts")); }), false);
    // Мэдэгдэлтэй хамгийн ойр мөрийн товчийг байгаа газар нь жинхэнэ товшилтоор.
    const near = await page.eval(() => {
      const box = document.querySelector(".toasts > div").getBoundingClientRect();
      const all = [...document.querySelectorAll("main li button")].filter((e) => e.innerText.trim() === "Нэр засах").map((e) => e.getBoundingClientRect());
      const found = all.sort((a, b) => Math.abs(a.y - box.y) - Math.abs(b.y - box.y))[0];
      return { x: found.x + found.width / 2, y: found.y + found.height / 2 };
    });
    await page.tap(near);
    await page.waitFor("нэр засах талбар", () => Boolean(document.querySelector('main li input')));
  });

  test(`${width}: үйлдэлтэй, алдааны мэдэгдэл дарагдсаар`, async () => {
    await open(`/p/${CUP}`, { width, api: shopApi() });
    await page.press("Сагсанд хийх");
    await toast("Сагсанд нэмлээ");
    await clear("бараа нэмсний дараа");
    await page.waitFor("«Сагс» холбоос", () => { const r = document.querySelector(".toasts a").getBoundingClientRect(); const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return Boolean(top?.closest(".toasts a")); });
    await page.press("Сагс");
    await page.waitFor("сагс", () => location.pathname === "/cart");
    await page.close();

    await open("/profile?section=notify", { width, storage: SHOPPER, api: shopApi({ "PATCH /me": () => ({ status: 500, body: { error: { code: "INTERNAL", message: "Алдаа" } } }) }) });
    await page.waitFor("унтраалга", () => { const found = document.querySelector("[role=switch]"); found?.click(); return Boolean(found); });
    await toast("Тохиргоог хадгалж чадсангүй");
    await sleep(250);
    await page.press("Хаах");
    await page.waitFor("хаагдсан", () => !document.querySelector(".toasts > div"));
  });
}
