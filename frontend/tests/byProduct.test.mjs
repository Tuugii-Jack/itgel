import assert from "node:assert/strict";
import { test } from "node:test";
import "./helpers/tsImports.mjs";

const { placeOf, productDayTitle, productTabOf } = await import("../features/orders/lib/byProduct.ts");
const { cargoHref, productHref } = await import("../features/cargo/lib/cargo.ts");
const { blockedText, changeLine, piecesOf, seenRounds, splitRows } = await import("../features/orders/lib/ship.ts");
const row = (name, state) => ({ roundId: name, name, state, qty: 3, byVariant: [{ selections: { Өнгө: "Хар" }, size: null, color: "Хар", qty: 3 }] });
const now = new Date("2026-12-28T04:00:00.000Z");

test("таб: хаягаас, хуучин холбоосоос; анхдагч нь «Захиалга авч байгаа»", () => {
  for (const [state, closed, want] of [["", "", "open"], ["open", "", "open"], ["closed", "", "closed"], ["waiting", "", "closed"], ["transit", "", "closed"], ["all", "", "closed"], ["", "all", "closed"], ["", "closed", "closed"], ["", "open", "open"], ["буруу", "", "open"], ["open", "all", "open"]]) assert.equal(productTabOf(state, closed), want, `${state}/${closed}`);
});

test("өдрийн мөр Улаанбаатарын өдрөөр", () => {
  const title = (tab, day) => productDayTitle(tab, day, now);
  assert.deepEqual([title("open", "2026-12-28"), title("open", "2026-12-29"), title("open", "2027-01-05"), title("open", null)], ["Өнөөдөр хаагдана", "Маргааш хаагдана", "1-р сарын 5-нд хаагдана", "Бэлэн бараа"]);
  assert.deepEqual([title("closed", "2026-12-28"), title("closed", "2026-12-27"), title("closed", "2026-12-09"), title("closed", null)], ["Өнөөдөр хаагдсан", "Өчигдөр хаагдсан", "12-р сарын 9-нд хаагдсан", "Бэлэн бараа"]);
  // 23:30-д ч тэр өдөртөө.
  assert.equal(productDayTitle("open", "2026-12-28", new Date("2026-12-28T15:30:00.000Z")), "Өнөөдөр хаагдана");
});

test("«Одоо хаана»: «Ачаа»-гийн дугаар, нэрээр; холбоос тэр бараатай", () => {
  const place = (state, arrivedQty = 0) => placeOf({ state, arrivedQty });
  assert.deepEqual([place("waiting"), place("transit"), place("transit", 5), place("arrived", 8), place("open"), place("ready")], [{ stage: "print", text: "1. Хэвлэх" }, { stage: "transit", text: "2. Замд" }, { stage: "transit", text: "2. Замд, 5 ирсэн" }, { stage: "arrived", text: "3. Ирсэн" }, null, null]);
  assert.deepEqual([cargoHref("transit", "r1"), productHref("r1")], ["/workspace/shop/cargo?stage=transit&good=r1", "/workspace/shop/orders/by-product?state=closed&good=r1"]);
});

test("замд болох, болохгүй нь: шалтгаанаар бүлэглэнэ", () => {
  const { ready, blocked } = splitRows([row("Ор", "waiting"), row("Сандал", "open"), row("Ширээ", "open"), row("Толь", "ready"), row("Хивс", "transit"), row("Гэрэл", "arrived")]);
  assert.deepEqual(ready.map((one) => one.name), ["Ор"]);
  assert.deepEqual(blockedText(blocked), ["Сандал, Ширээ: захиалга авч байгаа", "Толь: бэлэн бараа", "Хивс: аль хэдийн замд", "Гэрэл: бүрэн ирсэн"]);
  assert.equal(blockedText(Array.from({ length: 8 }, (_, i) => ({ name: `Б${i}`, reason: "бэлэн бараа" })))[0], "Б0, Б1, Б2, Б3, Б4 болон 3 бараа: бэлэн бараа");
  assert.equal(piecesOf([row("А", "open"), row("Б", "open")]), 6);
});

test("хүсэлтэд харсан тоо, зөрүүгийн бичвэр", () => {
  assert.deepEqual(seenRounds([row("А", "waiting")]), [{ roundId: "А", qty: 3, variants: [{ selections: { Өнгө: "Хар" }, qty: 3 }] }]);
  assert.equal(changeLine({ roundId: "А", name: "Ор", label: "Хар", seen: 2, now: 3 }), "Ор, Хар: 2 ш байсан, одоо 3 ш");
  assert.equal(changeLine({ roundId: "А", name: "Ор", label: "", seen: 2, now: 0 }), "Ор: 2 ш байсан, одоо 0 ш");
});
