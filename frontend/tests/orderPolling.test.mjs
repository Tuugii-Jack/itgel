import assert from "node:assert/strict";
import { test } from "node:test";
import {
  isTrackPaymentOpen,
  shouldPollPayment,
  shouldPollSuccess,
} from "../lib/orderPolling.ts";

function shopUnpaid(over = {}) {
  return {
    status: "NEW",
    paymentState: "UNPAID",
    dueAmount: 100000,
    isLeasing: false,
    cargoPayMethod: null,
    fulfilment: null,
    paidAmount: 0,
    refundedAmount: 0,
    subtotal: 100000,
    ...over,
  };
}

function leasing(over = {}) {
  return {
    status: "NEW",
    paymentState: "PARTIAL",
    dueAmount: 90000,
    isLeasing: true,
    cargoPayMethod: null,
    fulfilment: null,
    paidAmount: 10000,
    refundedAmount: 0,
    subtotal: 100000,
    leasingFeePaid: true,
    nextPayKind: "PRINCIPAL",
    payPlan: { overdue: false, dueToday: false },
    ...over,
  };
}

test("keeps leftover leasing QR open but does not treat remainder as an active poll", () => {
  const leftover = leasing();
  assert.equal(isTrackPaymentOpen(leftover), true);
  assert.equal(shouldPollPayment(leftover), false);
  assert.equal(shouldPollSuccess(leftover), false);
});

test("polls leftover only after a user prepay attempt, and stops once paidAmount increases", () => {
  const leftover = leasing({ paidAmount: 10000, dueAmount: 90000 });
  assert.equal(shouldPollPayment(leftover, { prepayAttemptAtPaid: null }), false);
  assert.equal(shouldPollPayment(leftover, { prepayAttemptAtPaid: 10000 }), true);
  assert.equal(
    shouldPollPayment(
      leasing({ paidAmount: 18333, dueAmount: 81667 }),
      { prepayAttemptAtPaid: 10000 },
    ),
    false,
  );
});

test("polls fee hold, due today, overdue, and remaining balance", () => {
  assert.equal(
    shouldPollPayment(
      leasing({
        leasingFeePaid: false,
        nextPayKind: "FEE",
        paidAmount: 0,
        dueAmount: 110000,
        paymentState: "UNPAID",
      }),
    ),
    true,
  );
  assert.equal(shouldPollPayment(leasing({ payPlan: { dueToday: true } })), true);
  assert.equal(shouldPollPayment(leasing({ payPlan: { overdue: true } })), true);
  assert.equal(
    shouldPollPayment(leasing({ nextPayKind: "BALANCE", dueAmount: 90000 })),
    true,
  );
});

test("polls unpaid shop orders and stops after cancel or cash cargo", () => {
  assert.equal(shouldPollPayment(shopUnpaid()), true);
  assert.equal(shouldPollSuccess(shopUnpaid()), true);
  assert.equal(isTrackPaymentOpen(shopUnpaid({ status: "CANCELLED" })), false);
  assert.equal(shouldPollPayment(shopUnpaid({ cargoPayMethod: "CASH" })), false);
});

test("success page polls an extra unpaid shop order", () => {
  assert.equal(shouldPollSuccess(leasing({ leasingFeePaid: true }), shopUnpaid()), true);
  assert.equal(shouldPollSuccess(leasing(), leasing()), false);
});

test("бараа ирж, авах аргаа сонгосны дараа каргогоо захиалгын хуудаснаас төлнө: өөрөө авах ч гэсэн", () => {
  const cargo = (over) => shopUnpaid({ status: "ARRIVED", paymentState: "PARTIAL", dueAmount: 10000, paidAmount: 100000, items: [{ itemStatus: "arrived", fulfilment: null }], ...over });
  assert.equal(isTrackPaymentOpen(cargo()), false, "эхлээд авах аргаа сонгоно");
  for (const fulfilment of ["PICKUP", "DELIVERY"]) {
    assert.equal(isTrackPaymentOpen(cargo({ fulfilment })), true, fulfilment);
    assert.equal(isTrackPaymentOpen(cargo({ fulfilment, cargoPayMethod: "CASH" })), true, `${fulfilment}: бэлэн мөнгө авахаа больсон`);
    assert.equal(isTrackPaymentOpen(cargo({ fulfilment, status: "IN_TRANSIT" })), true, `${fulfilment}: нэг хэсэг нь ирсэн`);
    assert.equal(isTrackPaymentOpen(cargo({ fulfilment, status: "IN_TRANSIT", items: [{ itemStatus: "waiting", fulfilment: null }] })), false, `${fulfilment}: юу ч ирээгүй`);
  }
  assert.equal(isTrackPaymentOpen(cargo({ fulfilment: "PICKUP", paidAmount: 0, dueAmount: 110000, paymentState: "UNPAID" })), true, "барааны үнэ ч дутуу");
  assert.equal(isTrackPaymentOpen(cargo({ fulfilment: "PICKUP", dueAmount: 0, paymentState: "PAID" })), false);
});
