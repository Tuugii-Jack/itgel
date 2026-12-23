import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, afterEach, before, mock, test } from "node:test";
import "./helpers/tsImports.mjs";

/** Хариу өгдөггүй, алдаа өгдөг жинхэнэ HTTP сервер. Цагийг mock-оор урагшлуулна. */
let server;
let plan = [];
const seen = [];
let arrived = [];
let client;

const step = {
  hang: () => {},
  drop: (req) => req.socket.destroy(),
  /** Header ирээд бие нь хэзээ ч дуусахгүй. */
  stall: (_req, res) => { res.writeHead(200, { "content-type": "application/json", "content-length": "100" }); res.write('{"data":'); },
  ok: (_req, res) => { res.writeHead(200, { "content-type": "application/json" }); res.end('{"data":{"ok":true}}'); },
  status: (code, body = "<html>bad gateway</html>", headers = {}) => (_req, res) => { res.writeHead(code, headers); res.end(body); },
};

before(async () => {
  server = createServer((req, res) => {
    seen.push(`${req.method} ${req.url}`);
    req.resume();
    (plan.shift() ?? step.ok)(req, res);
    for (const resolve of arrived.splice(0)) resolve();
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  process.env.NEXT_PUBLIC_API_URL = `http://127.0.0.1:${server.address().port}/api`;
  client = await import("../lib/api/client.ts");
});
after(() => { server.closeAllConnections(); server.close(); });
afterEach(() => { mock.timers.reset(); plan = []; seen.length = 0; arrived = []; });

const settle = () => new Promise((resolve) => setImmediate(resolve));
/** Сервер n дэх хүсэлтийг хүлээж авах хүртэл хүлээнэ. */
async function requests(n) {
  while (seen.length < n) await new Promise((resolve) => arrived.push(resolve));
  await settle();
}
function track(promise) {
  const state = { done: false };
  state.result = promise.then((value) => ({ value }), (error) => ({ error })).finally(() => { state.done = true; });
  return state;
}
const useClock = () => mock.timers.enable({ apis: ["setTimeout", "Date"] });
async function flush() { for (let i = 0; i < 20; i++) await settle(); }
const limit = { timeout: 4_000 };

test("a server that never answers: GET stops after 15 seconds, tries once more, then explains", limit, async () => {
  useClock();
  plan = [step.hang, step.hang];
  const call = track(client.request("/orders/a"));
  await requests(1);
  mock.timers.tick(14_999);
  await flush();
  assert.equal(seen.length, 1);
  mock.timers.tick(1);
  await flush();
  mock.timers.tick(1_000);
  await requests(2);
  mock.timers.tick(15_000);
  const { error } = await call.result;
  assert.equal(error.code, "TIMEOUT");
  assert.match(error.message, /Сервер/);
  assert.equal(seen.length, 2);
});

test("a response whose body never finishes also times out", limit, async () => {
  useClock();
  plan = [step.stall, step.ok];
  const call = track(client.request("/orders/b"));
  await requests(1);
  mock.timers.tick(15_000);
  await flush();
  mock.timers.tick(1_000);
  assert.deepEqual((await call.result).value, { data: { ok: true } });
});

for (const [name, first] of [
  ["a dropped connection", step.drop],
  ["502", step.status(502)],
  ["503", step.status(503)],
  ["504", step.status(504)],
]) {
  test(`GET succeeds on the second try after ${name}`, limit, async () => {
    plan = [first, step.ok];
    assert.deepEqual(await client.request("/orders/c"), { data: { ok: true } });
    assert.deepEqual(seen, ["GET /api/orders/c", "GET /api/orders/c"]);
  });
}

test("GET gives up after the second failure with a readable message", limit, async () => {
  plan = [step.status(503), step.status(503)];
  await assert.rejects(client.request("/orders/d"), (error) => {
    assert.equal(error.status, 503);
    assert.match(error.message, /Сервер түр ажиллахгүй/);
    return true;
  });
  assert.equal(seen.length, 2);
});

test("other errors are not retried", limit, async () => {
  for (const code of [400, 401, 404, 409, 500]) {
    seen.length = 0;
    plan = [step.status(code, '{"error":{"code":"X","message":"үгүй"}}')];
    await assert.rejects(client.request(`/orders/e${code}`), { status: code, message: "үгүй" });
    assert.equal(seen.length, 1);
  }
});

for (const method of ["POST", "PATCH", "DELETE"]) {
  test(`${method} is never repeated automatically`, limit, async () => {
    for (const first of [step.drop, step.status(502), step.status(503), step.status(504)]) {
      seen.length = 0;
      plan = [first];
      await assert.rejects(client.request("/orders", { method, body: { a: 1 } }));
      assert.equal(seen.length, 1);
    }
    useClock();
    seen.length = 0;
    plan = [step.hang];
    const call = track(client.request("/orders", { method, body: { a: 1 } }));
    await requests(1);
    mock.timers.tick(15_000);
    const { error } = await call.result;
    assert.equal(error.code, "TIMEOUT");
    // Сервер дээр хийгдсэн байж болзошгүйг хэлнэ — хэрэглэгч шууд дахин дарахгүй.
    assert.match(error.message, /хийгдсэн байж магадгүй/);
    mock.timers.tick(60_000);
    await flush();
    assert.equal(seen.length, 1);
  });
}

test("429 is not retried and the same GET waits for Retry-After", limit, async () => {
  useClock();
  const limited = step.status(429, '{"error":{"code":"TOO_MANY_REQUESTS","message":"түр хүлээнэ үү"}}', { "retry-after": "30" });
  plan = [limited];
  await assert.rejects(client.request("/orders/f"), { status: 429, retryAfterSec: 30 });
  mock.timers.tick(29_000);
  await assert.rejects(client.request("/orders/f"), { status: 429, retryAfterSec: 1 });
  assert.equal(seen.length, 1);
  // Өөр хүсэлтийг хаахгүй: хязгаар нь замаараа, дугаараараа тусдаа байдаг.
  await client.request("/orders/g");
  mock.timers.tick(1_000);
  assert.deepEqual(await client.request("/orders/f"), { data: { ok: true } });
  assert.equal(seen.length, 3);
});

test("429 without a body still tells how long to wait; POST is left to the server", limit, async () => {
  plan = [step.status(429, "", { "retry-after": "7" })];
  await assert.rejects(client.request("/auth/otp", { method: "POST", body: {} }), (error) => {
    assert.match(error.message, /7 секунд/);
    return true;
  });
  assert.deepEqual(await client.request("/auth/otp", { method: "POST", body: {} }), { data: { ok: true } });
});

test("image upload waits 60 seconds and is not repeated", limit, async () => {
  useClock();
  plan = [step.hang];
  const call = track(client.uploadBinary("/admin/products/1/images/upload", new Blob(["x"], { type: "image/webp" })));
  await requests(1);
  mock.timers.tick(59_999);
  await flush();
  assert.equal(call.done, false);
  mock.timers.tick(1);
  const { error } = await call.result;
  assert.equal(error.code, "TIMEOUT");
  assert.match(error.message, /Зураг/);
  assert.equal(seen.length, 1);
});
