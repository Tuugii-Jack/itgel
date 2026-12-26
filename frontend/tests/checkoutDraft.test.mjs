import assert from "node:assert/strict";
import { test } from "node:test";
import {
  clearCheckoutDraft,
  finishCheckoutOrder,
  forgetCheckoutOrder,
  patchCheckoutDraft,
  readCheckoutDraft,
  rememberCheckoutOrder,
  resolveCheckoutStep,
  writeCheckoutDraft,
} from "../lib/checkoutDraft.ts";
import { customerNameLabel } from "../lib/format.ts";

const emptyDraft = (customerId) => ({
  customerId,
  note: "",
  payMethod: null,
  step: "choose",
  pendingOrderCode: "",
  pendingAlso: [],
  earlier: [],
});

const store = new Map();
globalThis.sessionStorage = {
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => {
    store.set(key, String(value));
  },
  removeItem: (key) => {
    store.delete(key);
  },
};

test("checkout draft keeps only this customer's note", () => {
  store.clear();
  writeCheckoutDraft({ customerId: "cust-a", note: "орой залга" });
  assert.equal(readCheckoutDraft("cust-a").note, "орой залга");
  assert.equal(readCheckoutDraft("cust-b").note, "");
  assert.equal(readCheckoutDraft("cust-b").customerId, "cust-b");
});

test("legacy name/phone drafts are not reused after account change", () => {
  store.clear();
  store.set(
    "itgel.checkout.draft",
    JSON.stringify({ name: "Хуучин", phone: "99112233", note: "хуучин тэмдэглэл" }),
  );
  assert.deepEqual(readCheckoutDraft("cust-a"), emptyDraft("cust-a"));
});

test("clearing the draft drops the previous customer's note", () => {
  store.clear();
  writeCheckoutDraft({ customerId: "cust-a", note: "сануулга" });
  clearCheckoutDraft();
  assert.equal(readCheckoutDraft("cust-a").note, "");
});

test("empty profile names stay empty in data and show Нэргүй in admin", () => {
  assert.equal(customerNameLabel(null), "Нэргүй");
  assert.equal(customerNameLabel(""), "Нэргүй");
  assert.equal(customerNameLabel("  "), "Нэргүй");
  assert.equal(customerNameLabel("Батаа"), "Батаа");
});

test("payMethod and step persist across reads; pay without method falls back to choose", () => {
  store.clear();
  writeCheckoutDraft({
    customerId: "cust-a",
    note: "орой",
    payMethod: "qpay",
    step: "pay",
    pendingOrderCode: "",
    pendingAlso: [],
  });
  const draft = readCheckoutDraft("cust-a");
  assert.equal(draft.payMethod, "qpay");
  assert.equal(draft.step, "pay");
  assert.equal(resolveCheckoutStep({ step: "pay", payMethod: null }), "choose");
  assert.equal(resolveCheckoutStep({ step: "pay", payMethod: "leasing" }), "pay");

  patchCheckoutDraft("cust-a", { step: "pay", payMethod: null });
  assert.equal(readCheckoutDraft("cust-a").step, "choose");
  assert.equal(readCheckoutDraft("cust-a").note, "орой");
});

test("legacy leasing boolean maps to payMethod", () => {
  store.clear();
  store.set(
    "itgel.checkout.draft",
    JSON.stringify({ customerId: "cust-a", note: "", leasing: true, step: "pay" }),
  );
  const draft = readCheckoutDraft("cust-a");
  assert.equal(draft.payMethod, "leasing");
  assert.equal(draft.step, "pay");
});

test("cart note patch keeps payMethod, step, and pending order", () => {
  store.clear();
  writeCheckoutDraft({
    customerId: "cust-a",
    note: "",
    payMethod: "leasing",
    step: "pay",
    pendingOrderCode: "PH-TEST",
    pendingAlso: ["PH-SPLIT"],
  });
  patchCheckoutDraft("cust-a", { note: "орой залга" });
  const draft = readCheckoutDraft("cust-a");
  assert.equal(draft.note, "орой залга");
  assert.equal(draft.payMethod, "leasing");
  assert.equal(draft.step, "pay");
  assert.equal(draft.pendingOrderCode, "PH-TEST");
  assert.deepEqual(draft.pendingAlso, ["PH-SPLIT"]);
});

test("a finished order is forgotten once; the rest of the split order stays", () => {
  store.clear();
  patchCheckoutDraft("cust-a", { note: "x", payMethod: "qpay" });
  rememberCheckoutOrder("cust-a", "PH-MAIN", ["PH-EXTRA"]);
  assert.equal(forgetCheckoutOrder("cust-a", "PH-OTHER"), false);
  assert.equal(forgetCheckoutOrder("cust-b", "PH-MAIN"), false);
  assert.equal(forgetCheckoutOrder("cust-a", "PH-MAIN"), true);
  assert.equal(forgetCheckoutOrder("cust-a", "PH-MAIN"), false);
  const draft = readCheckoutDraft("cust-a");
  assert.deepEqual([draft.pendingOrderCode, draft.pendingAlso, draft.note], ["PH-EXTRA", [], "x"]);
});

test("төлсөн захиалгын тэмдэглэл, лизингийн сонголт дараагийн захиалгад үлдэхгүй", () => {
  store.clear();
  patchCheckoutDraft("cust-a", { note: "Орой 6-аас хойш", payMethod: "leasing" });
  rememberCheckoutOrder("cust-a", "PH-MAIN", ["PH-EXTRA"]);
  assert.equal(finishCheckoutOrder("cust-a", "PH-OTHER"), false);
  assert.equal(finishCheckoutOrder("cust-a", "PH-MAIN"), true);
  assert.equal(readCheckoutDraft("cust-a").payMethod, "leasing", "хосынх нь нэг нь төлөгдөөгүй хэвээр");
  assert.equal(finishCheckoutOrder("cust-a", "PH-EXTRA"), true);
  assert.deepEqual(readCheckoutDraft("cust-a"), emptyDraft("cust-a"));
});

test("ordering a changed cart keeps the earlier unpaid order known", () => {
  store.clear();
  rememberCheckoutOrder("cust-a", "PH-ONE", ["PH-SPLIT"]);
  rememberCheckoutOrder("cust-a", "PH-TWO");
  assert.deepEqual(readCheckoutDraft("cust-a").earlier, ["PH-ONE", "PH-SPLIT"]);
  assert.equal(forgetCheckoutOrder("cust-a", "PH-ONE"), true);
  const draft = readCheckoutDraft("cust-a");
  assert.deepEqual([draft.pendingOrderCode, draft.earlier], ["PH-TWO", ["PH-SPLIT"]]);
});

test("writeCheckoutDraft without payMethod does not stay on pay step", () => {
  store.clear();
  writeCheckoutDraft({
    customerId: "cust-a",
    note: "",
    payMethod: null,
    step: "pay",
    pendingOrderCode: "",
    pendingAlso: [],
  });
  assert.equal(readCheckoutDraft("cust-a").step, "choose");
});

