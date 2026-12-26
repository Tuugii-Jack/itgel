import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { constants, cpSync, existsSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const root = fileURLToPath(new URL("../../", import.meta.url));
const require = createRequire(import.meta.url);

/**
 * Сервер бүр сул портыг өөрөө авч (`0`), авсан портоо хэлнэ. Чөлөөт порт урьдчилж олоод суллаж болохгүй:
 * дахин автал зэрэг явж буй өөр тестийн сервер эзэлж, түүний хариу Next-ийнх мэт ирнэ.
 */

/** Каталогийн API-ийн орлуулагч. `url` — Next-д өгөх `CATALOG_API_URL`. */
export async function startApi(handler) {
  const server = http.createServer(handler);
  await new Promise((resolve, reject) => server.on("error", reject).listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}/api`,
    stop: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}

/** `next start` сонсож эхэлсний дараа хаягаа хэвлэдэг: «- Local: http://127.0.0.1:52341». */
async function portOf(child) {
  let text = "";
  let late;
  child.stdout.setEncoding("utf8");
  try {
    return await new Promise((resolve, reject) => {
      late = setTimeout(() => reject(new Error(`next start 10 секундэд хаягаа хэлсэнгүй: ${text}`)), 10_000);
      child.on("error", reject);
      child.on("exit", (code, signal) => reject(new Error(`next start зогслоо (${code ?? signal}).`)));
      child.stdout.on("data", (chunk) => {
        text += chunk;
        const found = /http:\/\/127\.0\.0\.1:(\d+)\D/.exec(text);
        if (found) resolve(Number(found[1]));
      });
    });
  } finally {
    clearTimeout(late);
  }
}

/** Бодит build-ийг `next start`-аар асаана. API, өгөгдлийн сан хэрэггүй. */
export async function startNext({ cwd = root, env = {} } = {}) {
  assert.ok(existsSync(join(cwd, ".next/BUILD_ID")), "Эхлээд `npm run build` ажиллуулна уу.");
  const child = spawn(process.execPath, [require.resolve("next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", "0"], {
    cwd,
    env: { ...process.env, ...env },
    stdio: ["ignore", "pipe", "inherit"],
  });
  const stop = () => child.kill("SIGKILL");

  try {
    const port = await portOf(child);
    const get = (path, { host = "itgelshop.mn", cookie } = {}) =>
      new Promise((resolve, reject) => {
        const headers = { host, ...(cookie ? { cookie } : {}) };
        http
          .get({ host: "127.0.0.1", port, path, headers }, (res) => {
            let body = "";
            res.setEncoding("utf8");
            res.on("data", (chunk) => (body += chunk));
            res.on("end", () =>
              resolve({ status: res.statusCode, location: res.headers.location, headers: res.headers, body }));
          })
          .on("error", reject);
      });
    await get("/robots.txt");
    return { get, origin: `http://localhost:${port}`, stop };
  } catch (error) {
    stop();
    throw error;
  }
}

/**
 * Build-ийн түр хуулбар. ISR шинэ хуудсаа `.next` дотор бичдэг тул тестийн бараа
 * жинхэнэ build-д үлдэхээс сэргийлнэ. `forget` — build үед бэлдсэн энэ хуудсуудыг хуулахгүй.
 */
export function copyBuild({ forget = [] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "itgel-next-"));
  for (const name of readdirSync(root)) if (name !== ".next") symlinkSync(join(root, name), join(dir, name));
  const app = join("server", "app") + sep;
  cpSync(join(root, ".next"), join(dir, ".next"), {
    recursive: true,
    mode: constants.COPYFILE_FICLONE,
    filter: (source) => {
      const path = relative(join(root, ".next"), source);
      if (/^(cache|dev|diagnostics|trace|server\/route-cache)/.test(path)) return false;
      return !forget.some((page) => path.startsWith(`${app}${page}.`) && !/\.(js|json|map)$/.test(path));
    },
  });
  return { dir, remove: () => rmSync(dir, { recursive: true, force: true }) };
}
