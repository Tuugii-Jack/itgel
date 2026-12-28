/** Нэвтрэх дэлгэц: өөрөө мессеж илгээх ба кодоор. Мессежийн үйлчилгээ хуурамч. Эхлээд `npm run build`. */
import assert from "node:assert/strict";
import { after, afterEach, before, test } from "node:test";
import { launchChrome, sleep } from "../helpers/chrome.mjs";
import { copyBuild, startNext } from "../helpers/nextServer.mjs";
import zxing from "@zxing/library";
import { authServer, cartOf, products, shopApi, SHOPPER } from "./shop.mjs";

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

const open = async (server, path = "/profile", options = {}) => {
  page = await chrome.newPage({ origin: web.origin, api: shopApi(server.routes), external: server.external, ...options });
  await page.goto(path);
};
const body = () => page.eval(() => document.body.innerText);
const field = () => page.waitFor("талбар", () => { const found = document.querySelector("main input, input"); found?.focus(); return Boolean(found); });
const enterPhone = async (phone = "99112233") => { await field(); await page.type(phone); };
const startMessage = async (server, path, options) => {
  await open(server, path, options);
  await page.text("150₮");
  await enterPhone();
  await page.press("Үргэлжлүүлэх", 5);
  await page.text("Мессежээ илгээнэ үү");
};
/** Хөтөч мессеж апп руу шилжсэн, буцаж ирсэн мэт. */
const setVisible = (visible) => page.eval((state) => {
  Object.defineProperty(document, "visibilityState", { value: state, configurable: true });
  document.dispatchEvent(new Event("visibilitychange"));
}, visible ? "visible" : "hidden");
const greeting = () => page.text("Сайн уу, Болор");

test("150₮ гарахыг илгээхээс өмнө хэлнэ; мессеж ирмэгц товч дарахгүйгээр нэвтэрнэ", async () => {
  const server = authServer();
  await startMessage(server);
  assert.deepEqual(server.starts, ["99112233"], "5 даралт нэг л удаа эхлүүлнэ");
  const text = await body();
  for (const part of ["9911-2233", "144773", "itgelshop 048291", "яг ингэж, жижиг үсгээр", "150₮", "бүү илгээ"]) assert.ok(text.includes(part), part);
  assert.equal(await page.eval(() => [...document.querySelectorAll("a")].find((e) => e.innerText.trim() === "Мессеж нээх").getAttribute("href")), "sms:144773?body=itgelshop%20048291");
  assert.equal(server.finishes, 0, "мессеж ирээгүй байхад манай серверийг дарамтлахгүй");
  server.receive();
  await greeting();
  assert.equal(server.finishes, 1);
  assert.equal(await page.eval(() => sessionStorage.getItem("itgel.auth.login")), null);
});

const { BinaryBitmap, HybridBinarizer, QRCodeReader, RGBLuminanceSource } = zxing;
/** Дэлгэц дээр зурагдсан QR-ыг утасны камер шиг уншина. */
const scan = async () => {
  await page.waitFor("QR", () => document.querySelector("[aria-label='Мессеж бэлдэж нээх QR код'] svg"));
  const { size, light } = await page.eval(async () => {
    const svg = document.querySelector("[aria-label='Мессеж бэлдэж нээх QR код'] svg"), image = new Image(), size = 480, edge = 40;
    image.src = `data:image/svg+xml;base64,${btoa(new XMLSerializer().serializeToString(svg))}`;
    await image.decode();
    const canvas = Object.assign(document.createElement("canvas"), { width: size, height: size }), draw = canvas.getContext("2d");
    draw.fillStyle = "#fff";
    draw.fillRect(0, 0, size, size);
    draw.drawImage(image, edge, edge, size - 2 * edge, size - 2 * edge);
    return { size, light: [...draw.getImageData(0, 0, size, size).data].filter((_, i) => i % 4 === 0) };
  });
  return new QRCodeReader().decode(new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(Uint8ClampedArray.from(light), size, size)))).getText();
};
const copied = () => page.eval(() => window.copied);

test("QR, «Хуулах» товч, дэлгэц гурвуулаа яг ижил бичвэр өгнө: том үсэг, илүү зай орохгүй", async () => {
  const server = authServer();
  const expectText = async (text) => {
    const uri = await scan();
    assert.equal(uri, `sms:144773?body=${encodeURIComponent(text)}`);
    assert.equal(decodeURIComponent(uri.split("body=")[1]), text);
    await page.eval(() => { navigator.clipboard.writeText = async (value) => { window.copied = value; }; });
    await page.eval(() => document.querySelector("[aria-label='Мессеж хуулах']").click());
    await page.waitFor("хуулсан", () => window.copied !== undefined);
    assert.equal(await copied(), text);
    const shown = await page.eval((wanted) => {
      const cell = [...document.querySelectorAll("dd")].find((e) => e.textContent === wanted);
      return cell && [cell.innerText, getComputedStyle(cell).textTransform, getComputedStyle(cell).fontVariantCaps];
    }, text);
    assert.deepEqual(shown, [text, "none", "normal"], "CSS үсгийг томруулж харуулахгүй");
  };
  await startMessage(server, "/profile", { width: 1280, height: 800 });
  await page.text("жижиг үсгээр");
  await expectText("itgelshop 048291");
  await page.close();
  server.signedIn = true;
  await open(server, "/profile?section=info", { storage: SHOPPER, width: 1280, height: 800 });
  await page.waitFor("утасны талбар", () => { const found = document.querySelector("input[type=tel]"); found?.focus(); return Boolean(found); });
  await page.type("88112233");
  await page.press("Үргэлжлүүлэх", 5);
  await page.text("Мессежээ илгээнэ үү");
  await expectText("itgelshop dugaar 048292");
});

test("далд байхад асуухгүй, буцаж ирмэгц шууд шалгана", async () => {
  const server = authServer();
  await startMessage(server);
  await page.waitFor("эхний асуулт", () => true);
  await setVisible(false);
  await sleep(300);
  const before = server.polls.length;
  await sleep(3_600);
  assert.equal(server.polls.length, before, "далд байхад хүсэлт гарахгүй");
  server.receive();
  const back = Date.now();
  await setVisible(true);
  await greeting();
  assert.ok(server.polls.at(-1) - back < 700, "3 секунд хүлээхгүй");
});

test("утас хуудсыг хаасан ч буцаж ирэхэд үргэлжилнэ, дахин 150₮ төлөхгүй", async () => {
  const server = authServer();
  await startMessage(server, "/cart", { storage: cartOf(products[0]) });
  await page.goto("/order");
  server.receive();
  await page.goto("/cart");
  await page.text("Захиалаад төлөх");
  assert.equal(server.starts.length, 1);
  assert.equal(server.finishes, 1);
});

test("хугацаа дуусвал хэлж, шинэ мессежээр дахин эхэлнэ", async () => {
  const server = authServer({ life: 1_200 });
  await startMessage(server);
  await page.text("Хугацаа дууслаа");
  await page.press("Шинэ мессеж авах", 5);
  await page.text("itgelshop 048292");
  assert.equal(server.starts.length, 2);
});

test("мессежийн үйлчилгээ унасан үед хэлж, сагс, дугаар хэвээр дахин оролдоно", async () => {
  const server = authServer();
  server.down = true;
  await open(server, "/cart", { storage: cartOf(products[0]) });
  await page.text("150₮");
  await enterPhone();
  await page.press("Үргэлжлүүлэх");
  await page.text("Одоо нэвтрэх боломжгүй байна");
  assert.equal(await page.eval(() => JSON.parse(localStorage.getItem("itgel.cart.v2")).length), 1);
  assert.ok(!(await body()).includes("Кодоор нэвтрэх"), "нөөц зам хаалттай бол санал болгохгүй");
  server.down = false;
  await page.press("Дахин оролдох", 5);
  await page.text("Мессежээ илгээнэ үү");
  assert.deepEqual(server.starts, ["99112233"]);
});

test("хөтөч verify.mn-д хүрэхгүй байсан ч «Шалгах» манай сервероор нэвтрүүлнэ", async () => {
  const server = authServer();
  server.blocked = true;
  await startMessage(server);
  await page.press("Шалгах");
  await page.text("Мессеж хараахан ирээгүй байна");
  server.receive();
  await page.press("Шалгах", 5);
  await greeting();
  assert.equal(server.finishes, 2);
});

test("илгээж чадахгүй хүнд юу шалгахыг хэлж, нээлттэй бол кодоор оруулна; хожуу ирсэн мессеж ч нэвтрүүлнэ", async () => {
  const server = authServer({ fallback: true });
  await startMessage(server);
  await page.press("Илгээж чадахгүй байна");
  await page.text("Өөр SIM байж болно");
  await page.press("Кодоор нэвтрэх", 5);
  await page.text("Кодоо оруулна уу");
  assert.equal(server.codes, 1);
  await field();
  await page.type("000000");
  await page.text("Код буруу байна.");
  await page.ready("Нэвтрэх");
  await page.eval(() => document.querySelector("input").select());
  await page.type("123456");
  await greeting();

  await page.close();
  const late = authServer();
  await startMessage(late);
  await page.press("Илгээж чадахгүй байна");
  await page.text("Өөр SIM байж болно");
  assert.ok(!(await body()).includes("Кодоор нэвтрэх"));
  late.receive();
  await greeting();
});

test("анх удаа нэвтэрсэн хүнээс нэрийг нь асууна", async () => {
  const server = authServer({ name: null });
  await startMessage(server);
  server.receive();
  await page.text("Таныг хэн гэдэг вэ");
  await field();
  await page.type("Болор");
  await page.press("Үргэлжлүүлэх", 5);
  await greeting();
  assert.equal(page.requests.filter((r) => r.method === "PATCH" && r.path === "/me").length, 1);
});

for (const [width, height] of [[360, 740], [390, 844], [1280, 800]]) {
  test(`${width}: нэрээ хадгалаад үргэлжлүүлэн дарсан даралт шинэ хуудасны юуг ч нээхгүй`, async () => {
    const server = authServer({ name: null });
    await startMessage(server, "/profile", { width, height });
    server.receive();
    await page.text("Таныг хэн гэдэг вэ");
    await field();
    await page.type("Болор");
    await page.ready("Үргэлжлүүлэх");
    const at = await page.eval(() => {
      const r = [...document.querySelectorAll("button")].filter((e) => e.innerText.trim() === "Үргэлжлүүлэх").at(-1).getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    });
    for (let i = 0; i < 8; i += 1) { await page.tap(at); await sleep(50); }
    await greeting();
    await sleep(800);
    assert.equal(await page.eval(() => location.pathname + location.search), "/profile");
    // Түр хориг нь арилсан: дараагийн даралт ажиллана.
    await page.eval(() => document.querySelector("nav a[href='/profile?section=info']").scrollIntoView({ block: "center" }));
    const row = await page.eval(() => { const r = document.querySelector("nav a[href='/profile?section=info']").getBoundingClientRect(); return { x: r.x + 60, y: r.y + r.height / 2 }; });
    await page.tap(row);
    await page.waitFor("тохиргоо", () => location.search === "?section=info");
  });
}

test("кодын горимд шинэ загвартай ч одоогийн урсгал ажиллана", async () => {
  const server = authServer({ mode: "code" });
  await open(server);
  await page.text("6 оронтой код очно");
  assert.ok(!(await body()).includes("150₮"));
  await enterPhone();
  await page.press("Код авах", 5);
  await page.text("9911-2233 дугаарт SMS явууллаа");
  assert.equal(server.codes, 1);
  assert.deepEqual([server.starts.length, server.polls.length], [0, 0]);
  await field();
  await page.type("123456");
  await greeting();
  assert.equal(page.requests.filter((r) => r.path === "/auth/verify").length, 1);
});

test("утас солих нь шинэ дугаараас мессеж илгээж батална", async () => {
  const server = authServer();
  server.signedIn = true;
  await open(server, "/profile?section=info", { storage: SHOPPER });
  await page.text("Нэвтрэх утас солих");
  await page.waitFor("утасны талбар", () => { const found = document.querySelector("input[type=tel]"); found?.focus(); return Boolean(found); });
  await page.type("88112233");
  await page.text("150₮");
  await page.press("Үргэлжлүүлэх", 5);
  await page.text("itgelshop dugaar 048291");
  assert.deepEqual(server.starts, ["88112233"]);
  assert.ok((await body()).includes("8811-2233"));
  server.receive();
  await page.waitFor("солигдсон мэдэгдэл", () => document.body.innerText.includes("Нэвтрэх утас солигдлоо"));
  assert.equal(server.finishes, 1);
});

test("ажилтан өөрийн хуудсаар кодоор нэвтэрч, хүссэн хуудсандаа очно", async () => {
  const server = authServer();
  await open(server, "/workspace/login?next=%2Fworkspace%2Fshop%2Faccount", { width: 1280, height: 800 });
  await page.text("Админ нэвтрэх");
  await enterPhone("99000001");
  await page.press("Код авах", 5);
  await page.text("Кодоо оруулна уу");
  assert.equal(server.codes, 1);
  assert.deepEqual([server.starts.length, server.polls.length], [0, 0]);
  await field();
  await page.type("000000");
  await page.text("Код буруу эсвэл хугацаа нь дууссан байна.");
  await page.ready("Нэвтрэх");
  await page.eval(() => { document.cookie = "itgel_admin_session=1; path=/"; document.querySelector("input").select(); });
  await page.type("123456");
  await page.waitFor("хүссэн хуудас", () => location.pathname === "/workspace/shop/account");
});

test("кодын горимд ажилтны хуудас дэлгүүрийн профайл руу буцаана", async () => {
  await open(authServer({ mode: "code" }), "/workspace/login?next=%2Fworkspace%2Fshop");
  await page.waitFor("профайл", () => location.pathname === "/profile" && location.search === "?next=%2Fworkspace%2Fshop");
  await page.text("Утсаараа нэвтрэх");
});

test("алхам солигдоход фокус шинэ гарчигт очно; хуудас нээгдэхэд булаахгүй", async () => {
  const server = authServer();
  const focused = () => page.eval(() => document.activeElement?.innerText?.trim() ?? "");
  await startMessage(server);
  assert.equal(await focused(), "Мессежээ илгээнэ үү");
  await page.press("Илгээж чадахгүй байна");
  await page.text("Мессеж ирсэнгүй");
  assert.equal(await focused(), "Мессеж ирсэнгүй");
  await page.goto("/profile");
  await page.text("Мессежээ илгээнэ үү");
  assert.notEqual(await focused(), "Мессежээ илгээнэ үү", "үргэлжилсэн хуудас нээгдэхэд хэвийн эхэлнэ");
});

test("бичвэрийг 2 дахин томруулахад илгээх код дундуураа тасрахгүй", async () => {
  await startMessage(authServer());
  const broken = await page.eval(() => {
    const cell = [...document.querySelectorAll("dd")].find((e) => e.innerText.includes("itgelshop"));
    for (const e of [cell, ...cell.closest("div").parentElement.querySelectorAll("button")]) e.style.fontSize = `${parseFloat(getComputedStyle(e).fontSize) * 2}px`;
    const node = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT).nextNode();
    return [...node.data.matchAll(/\S+/g)].filter((word) => {
      const range = document.createRange();
      range.setStart(node, word.index);
      range.setEnd(node, word.index + word[0].length);
      return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size > 1;
    }).map((word) => word[0]);
  });
  assert.deepEqual(broken, []);
  assert.ok(await page.eval(() => document.documentElement.scrollWidth <= innerWidth), "хэвтээ гүйлтгүй");
});
