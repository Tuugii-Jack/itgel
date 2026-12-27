import "./helpers/tsImports.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";

const { changedOnly, madeByLost, onSale, readyTemplate } = await import("../features/leasing/ready/readyBody.ts");

test("хариу нь тасарсан үүсгэлтийг олно: өмнө байсан, өөр үнэ, ангилалтай, хуучин ижил нэртэй барааг авахгүй", () => {
  const at = Date.parse("2026-12-24T10:00:00Z"), body = { name: "Ор", categoryId: "c1", images: [], options: [], sellPrice: 100, stock: 1, status: "ACTIVE" };
  const row = (id, extra = {}) => ({ id, name: "Ор", categoryId: "c1", createdAt: "2026-12-24T10:00:01Z", rounds: [{ sellPrice: 100 }], ...extra });
  const others = [row("known"), row("price", { rounds: [{ sellPrice: 90 }] }), row("category", { categoryId: "c2" }), row("name", { name: "Ор 2" }), row("old", { createdAt: "2026-12-24T09:00:00Z" })];
  const known = new Set(["known"]);
  assert.equal(madeByLost(others, { at, body }, known), null);
  assert.equal(madeByLost([...others, row("mine")], { at, body }, known).id, "mine");
});

test("загварт хэмжээний хүснэгт орохгүй: сервер дээрх нь хэвээр", () => {
  const draft = { name: " Ор ", description: "", categoryId: "c1", options: [{ name: "Өнгө", values: ["Хар", " "] }, { name: "", values: [] }], combos: [], sizeChart: [{ size: "S", heightRange: "", chestCm: "" }] };
  assert.deepEqual(readyTemplate(draft, ["a"]), { name: "Ор", description: undefined, categoryId: "c1", images: ["a"], options: [{ name: "Өнгө", values: ["Хар"] }] });
  assert.equal(readyTemplate(draft, [], true).description, "");
});

test("дууссан бараа дэлгүүрт харагдсаар, ноорог, нуусан нь харагдахгүй", () => {
  assert.deepEqual(["ACTIVE", "SOLD_OUT", "HIDDEN", "DRAFT", "CLOSED", "ARCHIVED"].map(onSale), [true, true, false, false, false, false]);
});

test("зөвхөн өөрчилсөн талбар: арилгасан тайлбар хоосон бичвэрээр, хөндөөгүй сонголт огт явахгүй", () => {
  const before = { name: "Ор", description: "Шинэ", images: ["a"], options: [{ name: "Өнгө", values: ["Хар"] }] };
  assert.deepEqual(changedOnly(before, { ...before, options: [{ name: "Өнгө", values: ["Хар"] }] }), {});
  assert.deepEqual(changedOnly(before, { ...before, description: "", images: ["a", "b"] }), { description: "", images: ["a", "b"] });
});
