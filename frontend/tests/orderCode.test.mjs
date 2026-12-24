import "./helpers/tsImports.mjs";
import assert from "node:assert/strict";
import test from "node:test";

const { cleanOrderCode, isOrderCode } = await import("../features/orders/lib/orderCode.ts");

test("order code survives how people really type and paste it", () => {
  for (const typed of ["PH-7K2M4Q", "ph-7k2m4q", "7k2m4q", "PH-PH-7K2M4Q", " PH 7K2M4Q ", "РН-7К2М4Q", "PH7K2M4Q"]) assert.equal(cleanOrderCode(typed), "PH-7K2M4Q", typed);
  assert.equal(cleanOrderCode("PH-PH12AB"), "PH-PH12AB", "код өөрөө PH-ээр эхэлж болно");
});

test("order code grows letter by letter and keeps its prefix", () => {
  let value = "PH-";
  for (const letter of "PH12AB") value = cleanOrderCode(value + letter);
  assert.equal(value, "PH-PH12AB");
  assert.equal(cleanOrderCode("PH"), "PH-");
  assert.equal(cleanOrderCode("7PH-"), "PH-7", "курсор угтварын өмнө байсан");
  assert.equal(cleanOrderCode("PH-PH7K2M4Q"), "PH-7K2M4Q");
  assert.equal(isOrderCode("PH-12"), false);
  assert.equal(isOrderCode("PH-7K2M4Q"), true);
});
