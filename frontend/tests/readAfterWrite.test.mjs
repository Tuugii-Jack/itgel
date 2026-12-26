import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, afterEach, before, beforeEach, test } from "node:test";
import "./helpers/tsImports.mjs";

/**
 * Бичсэний дараах уншилт хэзээ ч өмнөх хариуг авахгүй. Сервер асуух агшны `version`-г хариулна, бичих бүрд нэмэгдэнэ.
 * Удаан сүлжээ: хариуг тест өөрөө (`answer`) явуулна.
 */
let server, client;
let version = 0;
let writes = "ok";
/** Хариугаа хүлээж байгаа хүсэлтүүд, ирсэн дарааллаараа. */
let waiting = [];
const seen = [];
/** Тест бүр өөр захиалгатай: унасан тестийн хожуу хариу дараагийнхыг хөндөхгүй. */
let order = "", tests = 0;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

before(async () => {
  server = createServer((req, res) => {
    req.resume();
    seen.push(`${req.method} ${req.url.replace("/api", "")}`);
    const read = req.method === "GET", now = version;
    waiting.push({ read, refuse: () => { res.writeHead(500, { "content-type": "application/json" }); res.end("{}"); }, send: () => {
      if (!read) version += 1;
      if (!read && writes === "lost") return void req.socket.destroy();
      const failed = !read && writes === "error";
      res.writeHead(failed ? 409 : 200, { "content-type": "application/json" });
      res.end(JSON.stringify(failed ? { error: { code: "CONFLICT", message: "Төлөв өөрчлөгдсөн." } } : { data: read ? now : "ok" }));
    } });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  process.env.NEXT_PUBLIC_API_URL = `http://127.0.0.1:${server.address().port}/api`;
  client = await import("../lib/api/client.ts");
});
after(() => { server.closeAllConnections(); server.close(); });
beforeEach(() => { order = `/admin/orders/o${++tests}`; });
afterEach(() => { for (const { send } of waiting) send(); waiting = []; seen.length = 0; version = 0; writes = "ok"; client.clearRequestCache(); });

/** Сервер дээр нийт `n` хүсэлт ирэхийг хүлээнэ. Нэг секундэд ирээгүй бол өмнөх хүсэлтэд нийлсэн гэсэн үг. */
async function arrived(n) {
  for (const end = Date.now() + 1_000; Date.now() < end; await sleep(5)) if (seen.length >= n) return;
  assert.fail(`${n} хүсэлт явах ёстой, явсан нь: ${seen.join(", ")}`);
}
/** Эхний хүлээж буй уншилт эсвэл бичилтийн хариуг явуулна. */
const answer = (read) => waiting.splice(waiting.findIndex((entry) => entry.read === read), 1)[0].send();
const get = (path, auth = "admin") => client.request(path, { auth }).then(({ data }) => data);
const post = (path, auth = "admin") => client.request(path, { method: "POST", auth, body: {} }).then(() => "ok", (error) => error.code);
const limit = { timeout: 5_000 };

for (const [how, code] of [["ok", "ok"], ["error", "CONFLICT"], ["lost", "NETWORK"]]) {
  test(`a read after a write (${how}) never joins a read that started before it`, limit, async () => {
    writes = how;
    const before = get(order);
    await arrived(1);
    const write = post(`${order}/payments`);
    await arrived(2);
    answer(false);
    assert.equal(await write, code);
    const later = get(order);
    await arrived(3);
    answer(true);
    answer(true);
    assert.equal(await later, 1, "бичсэний дараах байдал");
    await before;
    assert.equal(seen.filter((row) => row.startsWith("GET")).length, 2);
  });

  test(`a read started while the write (${how}) was running is not reused once it ends`, limit, async () => {
    writes = how;
    const write = post(`${order}/payments`);
    await arrived(1);
    const during = get(order);
    await arrived(2);
    answer(false);
    assert.equal(await write, code);
    const later = get(order);
    await arrived(3);
    answer(true);
    answer(true);
    assert.equal(await later, 1);
    await during;
  });
}

test("a read started during a write does not join the one from before it", limit, async () => {
  const before = get(order);
  await arrived(1);
  const write = post(`${order}/payments`);
  await arrived(2);
  const during = get(order);
  await arrived(3);
  assert.deepEqual(seen, [`GET ${order}`, `POST ${order}/payments`, `GET ${order}`]);
  answer(true); answer(true); answer(false);
  await Promise.all([before, during, write]);
});

test("an upload counts as a write too", limit, async () => {
  const before = get(order);
  await arrived(1);
  const upload = client.uploadBinary("/admin/uploads", new Blob(["x"], { type: "image/png" }));
  await arrived(2);
  answer(false);
  await upload;
  const later = get(order);
  await arrived(3);
  answer(true); answer(true);
  assert.equal(await later, 1);
  await before;
});

test("when the old read ends it does not unregister the new one: a third read still joins the new", limit, async () => {
  const old = get(order);
  await arrived(1);
  const write = post(`${order}/payments`);
  await arrived(2);
  answer(false);
  await write;
  const fresh = get(order);
  await arrived(3);
  answer(true);
  await old;
  const third = get(order);
  await sleep(60);
  assert.equal(seen.length, 3, "шинэ хүсэлтэд нийлнэ, дөрөв дэх хүсэлт явахгүй");
  answer(true);
  assert.deepEqual(await Promise.all([fresh, third]), [1, 1]);
});

test("an old answer that arrives after the new one hands over the new one, so it cannot overwrite the page", limit, async () => {
  const old = get(order);
  await arrived(1);
  const write = post(`${order}/payments`);
  await arrived(2);
  answer(false);
  await write;
  const fresh = get(order);
  await arrived(3);
  waiting.pop().send();
  assert.equal(await fresh, 1);
  answer(true);
  assert.equal(await old, 1, "хуучин хариу (0) хуудсанд хүрэхгүй");
});

test("without a write identical reads still share one request, different ones do not", limit, async () => {
  const same = Array.from({ length: 5 }, () => get(order));
  const other = get(`${order}/ledger`);
  await arrived(2);
  await sleep(60);
  assert.deepEqual(seen, [`GET ${order}`, `GET ${order}/ledger`]);
  answer(true); answer(true);
  assert.deepEqual(await Promise.all([...same, other]), [0, 0, 0, 0, 0, 0]);
});

test("a write on one address refreshes every address: order, list and QPay all ask again", limit, async () => {
  const paths = [order, `${order}/qpay`, "/admin/orders?page=1", "/leasing/finance/itgel/pending", "/orders/PH-1"];
  const before = paths.map((path) => get(path));
  await arrived(5);
  const write = post(`${order}/payments`);
  await arrived(6);
  answer(false);
  await write;
  const later = paths.map((path) => get(path));
  await arrived(11);
  for (let i = 0; i < 10; i += 1) answer(true);
  assert.deepEqual(await Promise.all(later), [1, 1, 1, 1, 1]);
  await Promise.all(before);
});

test("the short catalog cache: a list read during a product write is not kept once the write ends", limit, async () => {
  const write = post("/admin/products/p1");
  await arrived(1);
  const during = get("/admin/products");
  await arrived(2);
  answer(true);
  assert.equal(await during, 0);
  answer(false);
  await write;
  const later = get("/admin/products");
  await arrived(3);
  answer(true);
  assert.equal(await later, 1);
  // Бичих үйлдэлгүй бол 8 секундын кэш хэвээр.
  assert.equal(await get("/admin/products"), 1);
  assert.equal(seen.length, 3);
});

// Гаргалтын үнэ, үлдэгдэл, төлөв, шинэ захиалга бүгд барааны жагсаалтыг хуучруулна: хаягаар нь ялгахгүй.
for (const path of ["/leasing/products/rounds/r1", "/leasing/products/p1", "/admin/rounds/r1", "/admin/orders", "/leasing/finance/itgel/pay"]) {
  test(`a write to ${path} drops the cached product list`, limit, async () => {
    const first = get("/admin/products");
    await arrived(1);
    answer(true);
    assert.equal(await first, 0);
    assert.equal(await get("/admin/products"), 0);
    assert.equal(seen.length, 1, "бичихээс өмнө кэшээс");
    const write = post(path);
    await arrived(2);
    answer(false);
    await write;
    const later = get("/admin/products");
    await arrived(3);
    answer(true);
    assert.equal(await later, 1);
  });
}

test("a failed old read is not an error once the new one has answered", limit, async () => {
  const old = get(order);
  await arrived(1);
  const write = post(`${order}/payments`);
  await arrived(2);
  answer(false);
  await write;
  const fresh = get(order);
  await arrived(3);
  waiting.pop().send();
  assert.equal(await fresh, 1);
  waiting.pop().refuse();
  assert.equal(await old, 1);
});

test("the cart price question is a POST that changes nothing: reads around it still share one request", limit, async () => {
  const { shopOrdersApi } = await import("../features/orders/shop-api.ts");
  const first = get("/store", "customer");
  await arrived(1);
  const quote = shopOrdersApi.quoteCart([]);
  await arrived(2);
  const second = get("/store", "customer");
  await sleep(60);
  assert.equal(seen.length, 2);
  answer(true); answer(false);
  await Promise.all([first, second, quote]);
  await get("/store", "customer");
  assert.equal(seen.length, 2, "кэш нь ч хэвээр");
});
