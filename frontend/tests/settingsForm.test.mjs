import assert from "node:assert/strict";
import { test } from "node:test";
import { settingsChanges, settingsForm, wholeNumber, withoutSaved } from "../features/settings/form.ts";
import { historyLine } from "../features/settings/history.ts";

const saved = {
  storeName: "Итгэл", phone: "7000", address: "Хаяг", workHours: "", facebookUrl: "", bankName: "Хаан банк", bankAccountNumber: "50", bankAccountName: "Нэр", paymentNote: "",
  unpaidCancelHours: 12, storageFreeDays: 7, storageFeePerDay: 1500, autoCloseOnDeadline: true, leasingSettlementAdminId: "l1", deliveryFees: { "Хан-Уул": 0, Баянгол: 0 },
};

test("өөрчлөгдсөн талбар л илгээгдэнэ, буцааж ижил болгосон нь өөрчлөлт биш", () => {
  assert.deepEqual(settingsChanges(saved, {}), { body: {}, sections: [], problem: null });
  assert.deepEqual(settingsChanges(saved, { phone: "7000", storageFeePerDay: "1,500", districts: ["Баянгол", "Хан-Уул"], autoCloseOnDeadline: true }).body, {});
  assert.deepEqual(settingsChanges(saved, { phone: "8000", leasingSettlementAdminId: "" }), { body: { phone: "8000", leasingSettlementAdminId: null }, sections: ["store", "payment"], problem: null });
  assert.equal(settingsForm(saved, {}).storageFeePerDay, "1,500");
});

test("дүүрэг: чагт, гараар бичсэн нэр нийлж, хоосон, давхардсан нь хасагдана", () => {
  assert.deepEqual(settingsChanges(saved, { districts: ["Баянгол"], moreDistricts: [" Налайх ", "", "Баянгол"] }).body, { deliveryFees: { Баянгол: 0, Налайх: 0 } });
  assert.deepEqual(settingsChanges(saved, { moreDistricts: [""] }).sections, []);
});

test("тоо: хоосон, бутархай, хасах, хэтэрсэн утга илгээгдэхгүй", () => {
  for (const text of ["", " ", "1.5", "-1", "12цаг", "1,50", "721"]) {
    assert.equal(wholeNumber(text, 720), null, text);
    const { body, problem, sections } = settingsChanges(saved, { unpaidCancelHours: text });
    assert.deepEqual([body, sections], [{}, ["payment"]]);
    assert.match(problem, /0-ээс 720 хүртэл/);
  }
  assert.equal(wholeNumber("0", 720), 0);
  assert.equal(wholeNumber("1,000,000", 1_000_000), 1_000_000);
});

test("хадгалж байхад дахин бичсэн талбар үлдэнэ", () => {
  assert.deepEqual(withoutSaved({ phone: "3", address: "x" }, { phone: "2", address: "x" }), { phone: "3" });
});

test("түүх: ажилтны нэр, захиалгын код харагдахгүй. Танихгүй үйлдлийн кодыг харуулахгүй", () => {
  const log = (extra) => ({ id: "1", actor: "admin:s1", action: "HANDOVER", entity: "Order", entityId: "o1", before: null, after: { code: "PH-1" }, createdAt: "", ...extra });
  const staff = [{ id: "s1", name: "С. Туслах" }];
  assert.deepEqual(historyLine(log(), staff), { who: "С. Туслах", what: "Захиалга: хүлээлгэн өгсөн" });
  assert.deepEqual(historyLine(log({ actor: "system:qpay", action: "NEW_THING", entity: "Unknown", after: null }), staff), { who: "Систем", what: "Бичлэг: өөрчилсөн" });
  assert.equal(historyLine(log({ actor: "admin:gone" }), staff).who, "Админ");
});
