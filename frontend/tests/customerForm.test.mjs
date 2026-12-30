import assert from "node:assert/strict";
import { test } from "node:test";
import { changesOf, formOf } from "../features/customers/form.ts";

const row = { id: "c1", email: null, phone: "99112233", name: "Болор", emailVerified: false, phoneVerified: true, address: { district: "Хан-Уул", khoroo: "5", addressText: null }, bank: { name: "Хаан банк", accountNumber: "50", accountName: "Болор", defaultPayout: false }, orderCount: 0, totalSpent: 0, lastOrderAt: null, createdAt: "" };
const change = (patch, of = row, bank = true) => changesOf(of, { ...formOf(of), ...patch }, bank);

test("an untouched form sends nothing, not even an empty e-mail", () => {
  assert.deepEqual(change({}), {});
  assert.deepEqual(change({ name: "Болор ", phone: "9911-2233" }), {});
  assert.deepEqual(change({ name: "Болормаа" }), { name: "Болормаа" });
});
test("address and bank travel as a whole", () => {
  assert.deepEqual(change({ khoroo: "7" }), { district: "Хан-Уул", khoroo: "7", addressText: null });
  assert.deepEqual(change({ bankAccountNumber: "51" }), { bankName: "Хаан банк", bankAccountNumber: "51", bankAccountName: "Болор" });
  assert.deepEqual(change({ bankAccountNumber: "51" }, row, false), {});
});
test("an unverified phone is sent again because saving it verifies it; a wrong phone is never turned into a removal", () => {
  assert.deepEqual(change({}, { ...row, phoneVerified: false }), { phone: "99112233" });
  assert.deepEqual(change({}, { ...row, phone: null, phoneVerified: false }), {});
  assert.deepEqual(change({ phone: "утас" }), { phone: "утас" });
  assert.deepEqual(change({ phone: "" }), { phone: null });
  assert.deepEqual(change({ phone: "+976 8800 1122" }), { phone: "88001122" });
});
test("a new e-mail carries its verified mark", () => {
  assert.deepEqual(change({ email: "a@b.mn" }), { email: "a@b.mn", emailVerified: false });
  assert.deepEqual(change({ email: "" }, { ...row, email: "a@b.mn", emailVerified: true }), {});
});
