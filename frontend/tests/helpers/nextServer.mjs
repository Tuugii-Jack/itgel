import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { constants, cpSync, existsSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import net from "node:net";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const root = fileURLToPath(new URL("../../", import.meta.url));
const require = createRequire(import.meta.url);

export function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer().on("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

/** Бодит build-ийг `next start`-аар асаана. API, өгөгдлийн сан хэрэггүй. */
export async function startNext({ cwd = root, env = {} } = {}) {
  assert.ok(existsSync(join(cwd, ".next/BUILD_ID")), "Эхлээд `npm run build` ажиллуулна уу.");
  const port = await freePort();
  const child = spawn(process.execPath, [require.resolve("next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", String(port)], {
    cwd,
    env: { ...process.env, ...env },
    stdio: ["ignore", "ignore", "inherit"],
  });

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

  for (let i = 0; i < 100; i += 1) {
    if (child.exitCode !== null) throw new Error(`next start зогслоо (${child.exitCode}).`);
    try {
      await get("/robots.txt");
      return { get, origin: `http://localhost:${port}`, stop: () => child.kill("SIGKILL") };
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  child.kill();
  throw new Error("next start 10 секундэд бэлэн болсонгүй.");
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
