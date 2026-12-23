import assert from "node:assert/strict";
import { test } from "node:test";
import { appendPage, recallList, rememberList } from "../features/catalog/listMemory.ts";

const page = (ids, n = 1) => ({ items: ids.map((id) => ({ id })), total: 9, page: n, pages: 3 });

test("a list is kept while the shopper looks at a product, not longer", () => {
  assert.equal(recallList("order"), null);
  rememberList("order", page(["a"]), 0);
  assert.deepEqual(recallList("order", 299_000), page(["a"]));
  assert.equal(recallList("order", 301_000), null);
  assert.equal(recallList("ready", 0), null);
});

test("the next page never repeats a product that moved up", () => {
  const all = appendPage(page(["a", "b"]), page(["b", "c"], 2));
  assert.deepEqual(all.items.map((p) => p.id), ["a", "b", "c"]);
  assert.equal(all.page, 2);
});
