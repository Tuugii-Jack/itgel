/** Туслах сервер портоо өөрөө авдаг эсэх: суллагдсан портыг өөр тест эзэлж, түүний хариу Next-ийнх мэт ирдэг байсан. Эхлээд `npm run build`. */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import net from "node:net";
import { mock, test } from "node:test";
import { startNext } from "../helpers/nextServer.mjs";

test("another server that grabs every port the moment it is released never answers for Next", async () => {
  const intruders = [];
  const close = net.Server.prototype.close;
  const grab = mock.method(net.Server.prototype, "close", function (done) {
    const address = this.address();
    return close.call(this, () => {
      const intruder = createServer((_req, res) => { res.writeHead(200, { "content-type": "application/json" }); res.end('{"data":[]}'); });
      intruders.push(intruder.listen(address.port, address.address, done));
    });
  });
  let web;
  try {
    web = await startNext();
    const page = await web.get("/cart");
    assert.equal(page.status, 200);
    assert.match(page.headers["cache-control"] ?? "толгойгүй", /s-maxage=31536000/, "хариу Next-ээс ирэх ёстой");
    assert.match(page.body, /^<!DOCTYPE html>/i);
  } finally {
    grab.mock.restore();
    web?.stop();
    for (const intruder of intruders) { intruder.closeAllConnections(); intruder.close(); }
  }
});
