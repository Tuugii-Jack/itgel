/** Нэвтрээгүй ажилтан хаана очих вэ: горимыг сервер шийднэ. Эхлээд `npm run build`. */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, before, test } from "node:test";
import { freePort, startNext } from "../helpers/nextServer.mjs";

const ADMIN = "admin.itgelshop.mn";
let api, port;
let asked = 0;
let answer = { customer: "verify", codeFallback: false, operatorFee: 150 };

before(async () => {
  port = await freePort();
  api = createServer((req, res) => {
    if (req.url === "/api/auth/methods") asked += 1;
    if (answer === "hang") return;
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ data: answer }));
  }).listen(port, "127.0.0.1");
});
after(() => {
  api?.closeAllConnections();
  api?.close();
});
const start = () => startNext({ env: { CATALOG_API_URL: `http://127.0.0.1:${port}/api` } });

test("with message login staff go to their own page, on both hosts, and the mode is asked once a minute", async () => {
  answer = { customer: "verify", codeFallback: false, operatorFee: 150 };
  asked = 0;
  const web = await start();
  try {
    for (const host of [undefined, ADMIN]) {
      const res = await web.get("/workspace/shop?tab=new", { host });
      assert.equal(res.status, 307);
      const to = new URL(res.location, `https://${host ?? "itgelshop.mn"}`);
      assert.equal(to.pathname + to.search, "/workspace/login?next=%2Fworkspace%2Fshop%3Ftab%3Dnew");
      if (host) assert.equal(to.host, host, "ажилтан админы хаяг дээрээ үлдэнэ");
      assert.equal((await web.get("/workspace/login?next=/workspace/shop", { host })).status, 200);
    }
    assert.equal(asked, 1);
    assert.equal((await web.get("/workspace/shop", { cookie: "itgel_admin_session=1" })).status, 200);
    assert.equal(asked, 1, "нэвтэрсэн хүнд сервер асуухгүй");
  } finally {
    web.stop();
  }
});

for (const [name, value] of [["code login", { customer: "code", codeFallback: false, operatorFee: 150 }], ["a silent API", "hang"]]) {
  test(`with ${name} staff keep using the shop profile`, async () => {
    answer = value;
    const web = await start();
    try {
      const from = Date.now();
      const res = await web.get("/workspace/shop", { host: ADMIN });
      assert.equal(res.location, "https://itgelshop.mn/profile?next=%2Fworkspace%2Fshop");
      assert.ok(Date.now() - from < 2_500);
    } finally {
      web.stop();
    }
  });
}
