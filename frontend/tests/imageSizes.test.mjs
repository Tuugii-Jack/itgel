import assert from "node:assert/strict";
import { test } from "node:test";
import "./helpers/tsImports.mjs";

const { imageConfig, imageHost, smallerImages } = await import("../lib/imageSizes.ts");
const HOST = "pub-abc123.r2.dev", SRC = `https://${HOST}/products/1/a%20b.webp`;

test("хувьсагч тавиагүй, буруу бол зураг эхээрээ, багасгагч ямар ч гадны хаяг хүлээж авахгүй", () => {
  for (const value of [undefined, "", "  ", "localhost", "https://", "a b.c", "*.r2.dev"]) {
    assert.equal(imageHost(value), null, String(value));
    assert.deepEqual(imageConfig(value).remotePatterns, []);
  }
  assert.equal(smallerImages(SRC), null, "тестэд хувьсагчгүй");
});

test("зөвхөн манай сангийн, асуултын тэмдэггүй зургийг багасгана", () => {
  assert.equal(imageHost(`https://${HOST}/`), HOST);
  assert.deepEqual(imageConfig(HOST).remotePatterns, [{ protocol: "https", hostname: HOST, port: "", search: "" }]);
  const small = smallerImages(SRC, HOST);
  assert.equal(small.src, `/_next/image?url=${encodeURIComponent(SRC)}&w=828&q=75`);
  const widths = small.srcSet.split(", ").map((entry) => Number(/ (\d+)w$/.exec(entry)[1]));
  const { deviceSizes, imageSizes } = imageConfig(HOST);
  assert.deepEqual(widths, [...imageSizes, ...deviceSizes], "сервер зөвхөн энэ өргөнүүдийг зөвшөөрнө");
  for (const other of [`${SRC}?x=1`, `https://${HOST}.evil.test/a.webp`, `http://${HOST}/a.webp`, "https://placehold.co/1200x400", "data:image/png;base64,AA", "blob:https://x/1", "/logo.png"]) assert.equal(smallerImages(other, HOST), null, other);
});
