/**
 * Машин дээр суусан Chrome-ыг DevTools protocol-оор шууд удирдана: нэмэлт сан хэрэггүй.
 * API хаана ч байхгүй: `api` бүх /api хүсэлтэд хариулна, гадны хаяг руу юу ч явахгүй.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CHROME = [
  process.env.CHROME_PATH,
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].find((path) => path && existsSync(path));

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function launchChrome() {
  assert.ok(CHROME, "Chrome олдсонгүй. CHROME_PATH-д замыг нь өгнө үү.");
  const profile = mkdtempSync(join(tmpdir(), "itgel-chrome-"));
  const child = spawn(CHROME, [
    "--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--hide-scrollbars",
    ...(process.env.CI ? ["--no-sandbox"] : []), "about:blank",
  ], { stdio: ["ignore", "ignore", "pipe"] });
  const url = await new Promise((resolve, reject) => {
    let text = "";
    child.stderr.on("data", (chunk) => {
      text += chunk;
      const found = /ws:\/\/\S+/.exec(text);
      if (found) resolve(found[0]);
    });
    child.on("exit", () => reject(new Error(`Chrome нээгдсэнгүй: ${text.slice(-300)}`)));
  });
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });

  let lastId = 0;
  const waiting = new Map();
  const listeners = new Map();
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) {
      const { resolve, reject } = waiting.get(message.id);
      waiting.delete(message.id);
      if (message.error) reject(new Error(message.error.message)); else resolve(message.result);
    } else listeners.get(message.sessionId)?.(message.method, message.params);
  };
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const id = ++lastId;
    waiting.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params, sessionId }));
  });

  return {
    newPage: (options) => openPage(send, listeners, options),
    async close() {
      child.removeAllListeners("exit");
      const gone = new Promise((resolve) => child.on("exit", resolve));
      child.kill("SIGKILL");
      await gone;
      try {
        rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
      } catch {
        // Chrome-ын дэд процесс файлаа хаагаагүй байж болно: түр хавтсыг систем өөрөө цэвэрлэнэ.
      }
    },
  };
}

/**
 * Дотоод захиалгын код (PH-…) хэрэглэгч, админы ямар ч дэлгэцэд гарах ёсгүй (ганц үл хамаарах нь төлбөрийн дэлгэрэнгүйн «Дотоод дугаар»): бичвэр, aria-label, зургийн нэр, цонхны гарчиг. Тест бүрийн
 * дэлгэц өөрчлөгдөх бүрд шалгаж, `page.close` дээр унагана. Холбоос, QR доторх нь дотоод дугаар тул зөвшөөрөгдөнө.
 */
const WATCH_CODES = `(() => {
  const attributes = ["aria-label", "aria-description", "title", "alt", "placeholder"], admin = () => /^\\/(workspace|admin)(\\/|$)/.test(location.pathname);
  const report = (where, text) => { const at = String(text ?? "").search(admin() ? /PH-/ : /PH-|[Бб]аталгааж(?:сан|лаа|на)/); if (at >= 0) window.__codeSeen(location.pathname + " " + where + ": " + String(text).slice(Math.max(0, at - 40), at + 30)); };
  const look = (node) => {
    if (node.nodeType === 3) { if (!node.parentElement?.closest("script, style, noscript, template, [data-internal-number]")) report("бичвэр", node.data); return; }
    if (node.nodeType !== 1 || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(node.tagName)) return;
    for (const name of attributes) if (node.hasAttribute(name)) report(name, node.getAttribute(name));
    for (const child of node.childNodes) look(child);
  };
  new MutationObserver((records) => {
    for (const record of records) record.type === "childList" ? record.addedNodes.forEach(look) : record.type === "attributes" ? report(record.attributeName, record.target.getAttribute(record.attributeName)) : look(record.target);
  }).observe(document, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: attributes });
})()`;

/** JSON биш бие (зураг) — null. */
const readBody = ({ postData }) => {
  try {
    return postData ? JSON.parse(postData) : null;
  } catch {
    return null;
  }
};

/**
 * `storage` — хуудас нээгдэхээс өмнө localStorage-д орно.
 * `context` — өөр хуудасны `page.context`: нэг хөтчийн хоёр дахь цонх, localStorage, cookie нь дундын.
 * `external(url)` — гадны хаягийн хариу: { status?, body }. Өгөхгүй бол 404. Жинхэнэ интернэт рүү юу ч гарахгүй.
 * `api({ method, path, body, key })` → { status?, body, delay? }, эсвэл { drop: true }: хүсэлт очсон ч хариу нь замдаа тасарна.
 */
async function openPage(send, listeners, { origin, width = 390, height = 844, touch = width < 768, storage = {}, cookies = {}, context, api, external }) {
  const browserContextId = context ?? (await send("Target.createBrowserContext")).browserContextId;
  const { targetId } = await send("Target.createTarget", { url: "about:blank", browserContextId });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  const call = (method, params) => send(method, params, sessionId);
  const page = { context: browserContextId, requests: [], errors: [], /** Хэрэглэгчийн дэлгэцэд гарсан дотоод код, «Баталгаажсан» гэсэн хуучин төлөв. */ codes: [], slowPages: 0, slowScripts: 0 };
  /** Хариу нь ирээгүй хүсэлтийн тоо, сүүлд хүсэлт эсвэл хариу гарсан цаг: `page.settled`. */
  let open = 0;
  let quietSince = Date.now();

  const reply = (requestId, headers, status, body) => call("Fetch.fulfillRequest", {
    requestId, responseCode: status, responseHeaders: Object.entries(headers).map(([name, value]) => ({ name, value })),
    body: Buffer.from(body).toString("base64"),
  });
  const answer = async ({ requestId, request }) => {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      const headers = {
        "access-control-allow-origin": origin, "access-control-allow-credentials": "true",
        "access-control-allow-methods": "GET,POST,PATCH,DELETE", "access-control-allow-headers": "content-type,idempotency-key",
        "content-type": "application/json",
      };
      if (request.method === "OPTIONS") return reply(requestId, headers, 204, "");
      const entry = { method: request.method, path: url.pathname.slice(4), query: url.search, body: readBody(request), key: request.headers["Idempotency-Key"] ?? request.headers["idempotency-key"] };
      page.requests.push(entry);
      const result = await api(entry);
      if (result?.delay) await sleep(result.delay);
      if (result?.drop) return call("Fetch.failRequest", { requestId, errorReason: "ConnectionReset" });
      return reply(requestId, headers, result?.status ?? 200, JSON.stringify(result?.body ?? { data: null }));
    }
    if (url.origin !== origin) {
      const result = external?.(url);
      if (result?.drop) return call("Fetch.failRequest", { requestId, errorReason: "BlockedByClient" });
      return reply(requestId, { "content-type": result ? "application/json" : "text/plain", "access-control-allow-origin": "*" }, result?.status ?? (result ? 200 : 404), result ? JSON.stringify(result.body ?? {}) : "");
    }
    // Удаан утас: HTML нь харагдсан ч JS нь хараахан ажиллаагүй.
    if (url.pathname.endsWith(".js") && page.slowScripts) await sleep(page.slowScripts);
    // Хуудас солих хүсэлт: удаан сүлжээг дуурайна.
    if (url.searchParams.has("_rsc") && page.slowPages) await sleep(page.slowPages);
    return call("Fetch.continueRequest", { requestId });
  };
  listeners.set(sessionId, (method, params) => {
    if (method === "Fetch.requestPaused") {
      open += 1;
      quietSince = Date.now();
      answer(params).catch(() => undefined).finally(() => { open -= 1; quietSince = Date.now(); });
    }
    if (method === "Runtime.bindingCalled" && params.name === "__codeSeen") page.codes.push(params.payload);
    if (method === "Runtime.exceptionThrown") page.errors.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
  });
  await Promise.all([
    call("Page.enable"), call("Runtime.enable"), call("Fetch.enable", { patterns: [{ urlPattern: "*" }] }),
    call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: touch }),
    // Утас, таблетад хулгана байхгүй: `pointer: fine` биш болно.
    call("Emulation.setTouchEmulationEnabled", { enabled: touch }),
    call("Page.addScriptToEvaluateOnNewDocument", {
      source: `if (location.origin === ${JSON.stringify(origin)}) for (const [k, v] of Object.entries(${JSON.stringify(storage)})) if (localStorage.getItem(k) === null) localStorage.setItem(k, v);`,
    }),
  ]);

  await call("Runtime.addBinding", { name: "__codeSeen" });
  await call("Page.addScriptToEvaluateOnNewDocument", { source: WATCH_CODES });
  for (const [name, value] of Object.entries(cookies)) await call("Network.setCookie", { name, value, url: origin });

  page.eval = async (fn, ...args) => {
    const { result, exceptionDetails } = await call("Runtime.evaluate", {
      expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true,
    });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  page.waitFor = async (what, fn, ...args) => {
    for (const end = Date.now() + 8_000; Date.now() < end; await sleep(40)) {
      const value = await page.eval(fn, ...args).catch(() => null);
      if (value) return value;
    }
    const text = await page.eval(() => document.body.innerText.slice(0, 600)).catch(() => "");
    throw new Error(`Хүлээгээд гарсангүй: ${what}\n--- хуудас ---\n${text}\n${page.errors.join("\n")}`);
  };
  /**
   * Хуудас бүрэн ачаалсан: хүлээж буй хүсэлтгүй, 0.3 секунд шинэ хүсэлт гараагүй. «Үүнээс хойш юу ч өөрчлөгдөхгүй»
   * гэж хэмжихийн өмнө дуудна: нэг бичвэр гарсан нь бусад хариу ирсэн гэсэн үг биш.
   */
  page.settled = async () => {
    for (const end = Date.now() + 8_000; Date.now() < end; await sleep(40)) {
      if (open === 0 && Date.now() - quietSince > 300 && (await page.eval(() => document.readyState === "complete").catch(() => false))) return;
    }
    throw new Error(`Хуудас бүрэн ачаалсангүй: ${open} хүсэлт хариугаа хүлээж байна.`);
  };
  /** Ийм хүсэлт дор хаяж `n` удаа явсныг хүлээнэ. Мэдэгдэл гарсан нь хүсэлт явсан гэсэн үг биш. Яг тоог дараа нь шалгана. */
  page.sends = async (method, path, n = 1) => {
    const count = () => page.requests.filter((r) => r.method === method && r.path === path).length;
    for (const end = Date.now() + 8_000; Date.now() < end; await sleep(20)) if (count() >= n) return;
    throw new Error(`${method} ${path}: ${n} удаа явах ёстой, ${count()} явсан.`);
  };
  page.text = (text) => page.waitFor(`«${text}»`, (t) => document.body.innerText.includes(t), text);
  /** Хуудсыг дахин ачаалахгүйгээр дэлгэцийн өргөнийг солино. */
  page.resize = (next, tall = height) => call("Emulation.setDeviceMetricsOverride", { width: next, height: tall, deviceScaleFactor: 1, mobile: next < 768 });
  /** Хуудас нээгдэх бүрд сайтын кодоос өмнө ажиллана. */
  page.beforeLoad = (source) => call("Page.addScriptToEvaluateOnNewDocument", { source });
  page.goto = (path) => call("Page.navigate", { url: origin + path });
  /**
   * Энэ нэртэй товч өмнөх үйлдлээ дуусгатал (эргэлдэгч алга болтол) хүлээнэ: тэр хүртэл даралт авдаггүй.
   * `press` үүнийг өөрөө хийхгүй: түгжээтэй агшинд дарсан даралтыг шалгадаг тестүүд бий.
   */
  page.ready = (name) => page.waitFor(`товч «${name}» чөлөөлөгдөх`, (n) => [...document.querySelectorAll("button")].some((e) => e.getClientRects().length && e.innerText.trim() === n && !e.disabled && !e.getAttribute("aria-busy")), name);
  /** Нэрээр нь олсон товчны төв дээр жинхэнэ хулганаар дарна: дээр нь юм давхарлавал тэр нь дарагдана. */
  page.press = async (name, times = 1) => {
    const find = () => page.waitFor(`товч «${name}»`, (n) => {
      const all = [...document.querySelectorAll("button, a")].filter((e) => e.offsetParent !== null || e.getClientRects().length);
      const found = all.filter((e) => (e.innerText.trim() || e.getAttribute("aria-label")) === n && !e.disabled).at(-1);
      if (!found) return null;
      found.scrollIntoView({ block: "center" });
      const r = found.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    }, name);
    // Хуудас зурагдаж дуусаагүй байхад авсан байрлал хуучирдаг: товч хөдлөхөө болтол хүлээнэ.
    let at = await find();
    for (let i = 0; i < 20; i += 1) {
      await sleep(30);
      const next = await find();
      if (next.x === at.x && next.y === at.y) break;
      at = next;
    }
    for (let i = 0; i < times; i += 1) await page.tap(at);
  };
  /** Дэлгэцийн энэ цэг дээр: тэнд яг юу байгаа нь дарагдана. */
  page.tap = async (at) => {
    for (const type of ["mousePressed", "mouseReleased"]) await call("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 });
  };
  page.type = (text) => call("Input.insertText", { text });
  page.key = async (key) => { for (const type of ["keyDown", "keyUp"]) await call("Input.dispatchKeyEvent", { type, key, code: key }); };
  page.screenshot = async () => Buffer.from((await call("Page.captureScreenshot")).data, "base64");
  page.close = async () => {
    listeners.delete(sessionId);
    await send("Target.disposeBrowserContext", { browserContextId });
    assert.deepEqual([...new Set(page.codes.splice(0))], [], "дотоод код, эсвэл «Баталгаажсан» хэрэглэгчийн дэлгэцэд гарлаа");
  };
  return page;
}
