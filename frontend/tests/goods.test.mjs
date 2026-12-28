import assert from "node:assert/strict";
import { test } from "node:test";
import "./helpers/tsImports.mjs";

const { canPick, GOODS_SECTIONS, goodsSections, goodsState, movedGoods, needsPayment, payNow } = await import("../features/orders/lib/goods.ts");

const item = (id, qty, extra = {}) => ({ id, name: id, qty, selections: {}, cancelled: false, itemStatus: "waiting", arrivedQty: 0, handedOverQty: 0, pickableQty: 0, waitingQty: qty, fulfilment: null, onTheWay: false, ...extra });
const split = (id, qty, arrived, handed, extra = {}) => item(id, qty, { itemStatus: arrived > handed ? "arrived" : "waiting", arrivedQty: arrived, handedOverQty: handed, pickableQty: arrived - handed, waitingQty: qty - arrived, ...extra });
const order = (code, items, extra = {}) => ({ code, status: "CONFIRMED", subtotal: 100, paidAmount: 100, refundedAmount: 0, dueAmount: 0, storageFee: 0, canChooseFulfilment: false, createdAt: "2026-12-20T04:00:00.000Z", items, nextAction: { etaFrom: null, etaTo: null, nextPayAmount: null }, ...extra });
const seen = (orders) => Object.fromEntries(Object.entries(goodsSections(orders)).filter(([, rows]) => rows.length > 0).map(([key, rows]) => [key, rows.map((row) => `${row.item.id}:${row.qty}`).join(" ")]));
const here = { status: "ARRIVED", canChooseFulfilment: true };

test("мөр бүр байдлаараа хэсэгт орно; хоосон хэсэг гарахгүй, дараалал тогтмол", () => {
  assert.deepEqual(GOODS_SECTIONS.map((row) => row.title), ["Төлөх", "Авахад бэлэн", "Хүргэлтээр очиж байгаа", "Замд яваа", "Захиалсан", "Авсан", "Цуцлагдсан ба буцаалт"]);
  assert.deepEqual(seen([
    order("A", [item("төлөөгүй", 1)], { status: "NEW", paidAmount: 0, dueAmount: 100 }),
    order("B", [split("ирсэн", 1, 1, 0), split("хүргэлт", 1, 1, 0, { fulfilment: "DELIVERY" }), split("очиж", 1, 1, 0, { fulfilment: "PICKUP" })], here),
    order("C", [item("замд", 1, { onTheWay: true }), item("багцгүй", 1)], { status: "IN_BATCH" }),
    order("D", [split("авсан", 2, 2, 2, { itemStatus: "handed_over" })], { status: "HANDED_OVER" }),
    order("E", [item("цуцалсан", 1, { cancelled: true, itemStatus: "cancelled" }), item("үлдсэн", 1)]),
    order("F", [item("бүхэлдээ", 3)], { status: "CANCELLED" }),
  ]), { pay: "төлөөгүй:1", ready: "ирсэн:1 очиж:1", delivering: "хүргэлт:1", coming: "замд:1", ordered: "багцгүй:1 үлдсэн:1", taken: "авсан:2", cancelled: "цуцалсан:1 бүхэлдээ:3" });
  assert.deepEqual(seen([]), {});
});

test("нэг мөрийн ширхэг хэсэгчлэн ирсэн, авсан бол тоогоороо хуваагдана: нийлбэр нь захиалсан тоо", () => {
  assert.deepEqual(seen([order("A", [split("x", 10, 6, 2, { onTheWay: true })], here)]), { ready: "x:4", coming: "x:4", taken: "x:2" });
  assert.deepEqual(seen([order("A", [split("x", 10, 6, 2, { fulfilment: "DELIVERY" })], here)]), { delivering: "x:4", ordered: "x:4", taken: "x:2" });
  // Авсны дараа үлдсэн нь ирээгүй.
  assert.deepEqual(seen([order("A", [split("x", 3, 1, 1, { onTheWay: true })], { status: "ARRIVED" })]), { coming: "x:2", taken: "x:1" });
  for (let qty = 1; qty <= 4; qty += 1) for (let arrived = 0; arrived <= qty; arrived += 1) for (let handed = 0; handed <= arrived; handed += 1) {
    const rows = Object.values(goodsSections([order("A", [split("x", qty, arrived, handed)], here)])).flat();
    assert.equal(rows.reduce((sum, row) => sum + row.qty, 0), qty, `${qty}/${arrived}/${handed}`);
  }
});

test("хүргэлт: бэлдэж байгаа, жолоочид өгсөн ширхэг тусдаа; шатыг мэдэхгүй бол ялгахгүй", () => {
  const ship = { fulfilment: "DELIVERY" }, states = (one) => goodsSections([one]).delivering.map((row) => `${row.item.id}:${row.qty} ${goodsState("delivering", row).text}`);
  const row = (withCourier, more = {}) => order("A", [split("x", 5, 4, 1, ship)], { ...here, ...more, ...(withCourier && { withCourier }) });
  assert.deepEqual(states(row({})), ["x:3 Бэлдэж байна"]);
  assert.deepEqual(states(row({ x: 3 })), ["x:3 Жолоочид өгсөн"]);
  assert.deepEqual(states(row({ x: 2 })), ["x:2 Жолоочид өгсөн", "x:1 Бэлдэж байна"]);
  assert.deepEqual(states(row(null)), ["x:3 Хүргэлтээр очно"]);
  for (let out = 0; out <= 6; out += 1) assert.equal(Object.values(goodsSections([row({ x: out })])).flat().reduce((sum, one) => sum + one.qty, 0), 5, `${out}`);
  // Шинэ хаяг бичвэл зөвхөн гараагүй нь хамт очно.
  const delivery = { district: "Хан-Уул", khoroo: "5", addressText: "Байр 1" }, place = { district: "Хан-Уул", khoroo: "5", address: "Байр 2" };
  assert.deepEqual([movedGoods(row({ x: 2 }, { delivery }), place), movedGoods(row({ x: 3 }, { delivery }), place), movedGoods(row(null, { delivery }), place)], [["x"], [], ["x"]]);
  assert.deepEqual([movedGoods(row({}, { delivery }), { ...place, address: " Байр 1 " }), movedGoods(row({}), place)], [[], []]);
});

test("«Төлөх»: барааны үнэ, лизингийн шимтгэл, хугацаа нь болсон хуваарь. Карго дутуу бараа байдлаараа үлдэнэ", () => {
  const unpaid = (extra) => needsPayment(order("A", [], extra));
  assert.equal(unpaid({ paidAmount: 0, dueAmount: 100 }), true);
  assert.equal(unpaid({ paidAmount: 60, dueAmount: 40 }), true);
  assert.equal(unpaid({ paidAmount: 100, dueAmount: 20 }), false, "зөвхөн карго");
  assert.equal(unpaid({ paidAmount: 0, dueAmount: 0 }), false, "өр хаасан");
  const leasing = { isLeasing: true, leasingFee: 10, leasingFeePaid: true, paidAmount: 10, dueAmount: 100, nextPayKind: "PRINCIPAL" };
  assert.equal(unpaid({ ...leasing, leasingFeePaid: false, nextPayKind: "FEE" }), true);
  assert.equal(unpaid({ ...leasing, payPlan: { overdue: false, dueToday: false, steps: [] } }), false, "хугацаа болоогүй");
  assert.equal(unpaid({ ...leasing, payPlan: { overdue: false, dueToday: true, steps: [] } }), true);
  assert.equal(unpaid({ ...leasing, payPlan: { overdue: true, dueToday: false, steps: [] } }), true);
  assert.deepEqual(seen([order("A", [split("x", 2, 1, 0)], { ...here, paidAmount: 0, dueAmount: 100 })]), { pay: "x:1", ready: "x:1" }, "ирсэн нь ирсэн хэвээр");
});

test("сонгож болох мөр: ирсэн, арга сонгоогүй, лизингийн үлдэгдэлгүй", () => {
  const row = (extra, more) => ({ order: order("A", [], { ...here, ...more }), item: split("x", 1, 1, 0, extra), qty: 1 });
  assert.equal(canPick(row()), true);
  assert.equal(canPick(row({ fulfilment: "PICKUP" })), false);
  assert.equal(canPick(row({}, { canChooseFulfilment: false })), false);
  const held = row({}, { isLeasing: true, leasingFeePaid: true, leasingPrincipalDue: 60_000 });
  assert.equal(canPick(held), false);
  assert.match(goodsState("ready", held).text, /^Лизингийн үлдэгдэл 60,000₮ дутуу/);
});

test("төлөв, төлөх дүн нэг өгүүлбэрээр", () => {
  const row = (extra = {}, more = {}) => ({ order: order("A", [], more), item: item("x", 1, extra), qty: 1 });
  assert.equal(goodsState("coming", row({}, { nextAction: { etaFrom: "2027-01-05T04:00:00.000Z", etaTo: null } })).text, "1-р сарын 5-нд ирнэ");
  assert.equal(goodsState("coming", row()).text, "Замд явж байна");
  assert.equal(goodsState("taken", row({ handedOverAt: "2026-12-21T04:00:00.000Z" })).text, "12-р сарын 21-нд авсан");
  assert.equal(goodsState("cancelled", row()).text, "Цуцлагдсан");
  assert.equal(goodsState("pay", row({}, { payPlan: { overdue: true } })).tone, "danger");
  assert.equal(payNow(order("A", [], { dueAmount: 100, nextAction: { nextPayAmount: 40 } })), 40);
  assert.equal(payNow(order("A", [], { dueAmount: 100 })), 100);
  assert.equal(payNow(order("A", [], { dueAmount: 100, status: "CANCELLED" })), 0);
});
