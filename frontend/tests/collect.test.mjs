import assert from "node:assert/strict";
import { test } from "node:test";
import "./helpers/tsImports.mjs";

const { collectPayHref, collectSum, keepPicked, movedAlong, orderedDays, payHref, startingPick } = await import("../features/orders/lib/collect.ts");
const { payGroups, payPartOf } = await import("../features/payments/lib/payParts.ts");

const line = (id, extra = {}) => ({ id, name: id, qty: 1, selections: {}, size: null, color: null, image: null, arrivedQty: 1, pickableQty: 1, cargo: 3000, storage: 0, method: null, ...extra });
const order = (code, lines, extra = {}) => {
  const cargo = lines.reduce((sum, row) => sum + row.cargo, 0), storage = lines.reduce((sum, row) => sum + row.storage, 0);
  return { code, createdAt: "2026-12-20T04:00:00.000Z", account: "SHOP", goodsDue: 0, payAtStore: false, place: null, preparing: lines.filter((row) => row.method === "DELIVERY"), lines, due: { PICKUP: cargo + storage, DELIVERY: cargo }, ...extra };
};
const all = (...orders) => new Set(orders.flatMap((row) => row.lines.map((one) => one.id)));

test("ирсэн, арга сонгоогүй бүх бараа сонгогдсон; солихоор орвол өмнө сонгосон нь", () => {
  const orders = [order("A", [line("a"), line("b", { method: "DELIVERY" })]), order("B", [line("c")])], done = [order("A", [line("a", { method: "PICKUP" })])];
  assert.deepEqual([...startingPick(orders, "new")], ["a", "c"]);
  assert.deepEqual([...startingPick(orders, "change")], ["b"]);
  assert.deepEqual([[...startingPick(done, "new")], [...startingPick([order("A", [line("a")])], "change")]], [["a"], ["a"]]);
});

test("нийт дүн: карго захиалгаар бүтэн, хураамж авах аргаараа; задаргаа нийлбэртэйгээ тэнцүү", () => {
  const a = order("A", [line("a", { storage: 2000 }), line("b", { storage: 1000 })]), b = order("B", [line("c")], { goodsDue: 500, due: { PICKUP: 3500, DELIVERY: 3500 } });
  assert.deepEqual(collectSum([a, b], all(a, b), "PICKUP"), { total: 12500, storage: 3000, goods: 500, cargo: 9000, leasing: 0, whole: false });
  assert.deepEqual(collectSum([a, b], all(a, b), "DELIVERY"), { total: 9500, storage: 0, goods: 500, cargo: 9000, leasing: 0, whole: false });
  // Нэгийг нь хүргүүлнэ: үлдсэнийх нь хураамж хэвээр, карго нь хоёулангийнх.
  assert.deepEqual(collectSum([a, b], new Set(["a"]), "DELIVERY"), { total: 7000, storage: 1000, goods: 0, cargo: 6000, leasing: 0, whole: true });
  // Үлдсэн нь хүргэлттэй бол өөрөө авах барааныхаа хураамжийг л төлнө.
  const mixed = order("M", [line("a", { storage: 2000 }), line("b", { storage: 1000, method: "DELIVERY" })]);
  assert.equal(collectSum([mixed], new Set(["a"]), "PICKUP").total, 8000);
  assert.equal(collectSum([a, b], new Set(), "PICKUP").total, 0);
  // Каргогоо төлчихсөн захиалга: сөрөг болохгүй.
  assert.deepEqual(collectSum([order("P", [line("a")], { due: { PICKUP: 0, DELIVERY: 0 } })], new Set(["a"]), "PICKUP"), { total: 0, storage: 0, goods: 0, cargo: 0, leasing: 0, whole: false });
  assert.equal(collectSum([order("L", [line("a")], { account: "LEASING" })], new Set(["a"]), "PICKUP").leasing, 3000);
});

test("өөр төхөөрөмжөөс арга нь солигдсон мөр сонгогдсон хэвээр үлдэхгүй", () => {
  const before = [order("A", [line("a"), line("b")]), order("B", [line("c")])], after = [order("A", [line("a"), line("b", { method: "PICKUP" })])];
  assert.deepEqual([...keepPicked(before, after, new Set(["a", "b", "c"]))], ["a"]);
});

test("шинэ хаяг бичвэл сонгоогүй, бэлдэж байгаа бараа л хамт очно", () => {
  const place = { district: "Хан-Уул", khoroo: "5", address: "Байр 2" }, own = { place: { district: "Хан-Уул", khoroo: "5", addressText: "Байр 1" } };
  const a = order("A", [line("шинэ"), line("бэлдэж", { method: "DELIVERY" }), line("очиж", { method: "PICKUP" })], own);
  assert.deepEqual(movedAlong([a], new Set(["шинэ"]), place), ["бэлдэж"]);
  assert.deepEqual([movedAlong([a], new Set(["шинэ"]), { ...place, address: " Байр 1 " }), movedAlong([a], new Set(), place), movedAlong([a], new Set(["шинэ", "бэлдэж"]), place)], [[], [], []]);
});

test("захиалсан өдөр: ганц захиалгад хэрэггүй, ижил бараа ижил өдөр бол цагтай", () => {
  const same = (code, createdAt) => order(code, [line("Ор")], { createdAt });
  assert.equal(orderedDays([same("A", "2026-12-20T02:05:00.000Z")]).size, 0);
  assert.deepEqual([...orderedDays([same("A", "2026-12-20T02:05:00.000Z"), same("B", "2026-12-20T06:30:00.000Z"), same("C", "2026-12-22T06:30:00.000Z")]).values()], ["12-р сарын 20, 10:05-нд захиалсан", "12-р сарын 20, 14:30-нд захиалсан", "12-р сарын 22-нд захиалсан"]);
  assert.deepEqual([payHref(["A"]), payHref(["A", "B", "C"])], ["/success/A", "/success/A?also=B,C"]);
  assert.deepEqual([collectPayHref(["A"]), collectPayHref(["A", "B", "C"])], ["/t/pay/A", "/t/pay/A?also=B,C"]);
});

test("төлбөрийн хуудас: дэлгүүрийн дансных нэг QR, лизингийн дансных тусдаа", () => {
  const item = (extra = {}) => ({ id: "i", name: "Ор", cancelled: false, pickableQty: 1, fulfilment: "PICKUP", ...extra });
  const row = (code, extra = {}) => ({ code, status: "NEW", paymentState: "UNPAID", dueAmount: 20000, subtotal: 20000, paidAmount: 0, refundedAmount: 0, isLeasing: false, payeeKind: "SHOP", items: [item({ pickableQty: 0, fulfilment: null })], ...extra });
  const shop = row("A"), other = row("B"), resale = row("C", { payeeKind: "LEASING" }), fee = row("D", { isLeasing: true, leasingFeePaid: false, nextPayKind: "FEE", payeeKind: "LEASING" }), done = row("E", { paymentState: "PAID", dueAmount: 0, status: "CONFIRMED" });
  const cargo = row("F", { isLeasing: true, leasingFeePaid: true, payeeKind: "LEASING", status: "ARRIVED", paymentState: "PARTIAL", dueAmount: 3000, shopDue: 3000, items: [item()] });
  const codes = (...orders) => { const { combined, single } = payGroups(orders); return [combined, single].map((rows) => rows.map((one) => one.code).join("")); };
  assert.deepEqual([shop, resale, fee, done, cargo].map(payPartOf), ["SHOP", "LEASING", "LEASING", null, "SHOP"]);
  assert.deepEqual([codes(shop), codes(shop, other, done), codes(shop, other, resale, fee), codes(cargo), codes(cargo, shop), codes(shop, resale)], [["", "A"], ["AB", ""], ["AB", "CD"], ["F", ""], ["FA", ""], ["", "AC"]]);
  // Авах аргаа сонгоогүй, эсвэл үндсэн төлбөр нь үлдсэн лизингийн каргыг эндээс төлөхгүй.
  assert.equal(payPartOf({ ...cargo, items: [item({ fulfilment: null })] }), null);
});
