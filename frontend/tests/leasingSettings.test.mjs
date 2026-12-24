import "./helpers/tsImports.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";

const { leasingChanges, leasingForm, readGaps, readTiers } = await import("../features/leasing/settings/form.ts");
const saved = {
  feeTiers: [{ minAmount: 500000, ratePercent: 11 }, { minAmount: 0, ratePercent: 15 }], suggestedFeeTiers: [], payGaps: [5, 8, 8], choiceHint: "{fee}", termsTitle: "Нөхцөл", termsBody: "", smsDueToday: "a", smsOverdue: "b", smsArrivedUnpaid: "c",
  bankName: "Хаан банк", bankAccountNumber: "50", bankAccountName: "Нэр", paymentNote: "", publicName: "", contactPhone: "", chatUrl: "", settlementAdmin: null, updatedAt: "",
};

test("өөрчлөгдсөн талбар л явна; буцааж ижил болгосон, бичлэгийн хэлбэр нь өөр шатлал өөрчлөлт биш", () => {
  const form = leasingForm(saved, {});
  assert.deepEqual(form.tiers, [{ min: "500,000", rate: "11" }, { min: "0", rate: "15" }]);
  assert.deepEqual(leasingChanges(saved, {}), { body: {}, sections: [], problem: null });
  assert.deepEqual(leasingChanges(saved, { contactPhone: "", gaps: ["5", "8", "8"], tiers: [{ min: "0", rate: "15.0" }, { min: "500000", rate: "11" }] }), { body: {}, sections: [], problem: null });
  assert.deepEqual(leasingChanges(saved, { contactPhone: "99112233", smsOverdue: "" }), { body: { contactPhone: "99112233", smsOverdue: "" }, sections: ["contact", "sms"], problem: null });
  assert.deepEqual(leasingChanges(saved, { tiers: [{ min: "300,000", rate: "12,5" }, ...form.tiers] }).body, { feeTiers: [{ minAmount: 300000, ratePercent: 12.5 }, { minAmount: 500000, ratePercent: 11 }, { minAmount: 0, ratePercent: 15 }] });
});

test("шатлал: хоосон, бутархай, давхардсан, 0₮-гүй бол илгээхгүй", () => {
  const zero = { min: "0", rate: "15" };
  for (const [rows, message] of [[[{ min: "", rate: "10" }, zero], /бүхэл тоогоор/], [[{ min: "1.5", rate: "10" }, zero], /бүхэл тоогоор/], [[{ min: "100", rate: "" }, zero], /0.1-ээс 100/], [[{ min: "100", rate: "101" }, zero], /0.1-ээс 100/], [[zero, { min: "0", rate: "9" }], /хоёр мөр/], [[{ min: "100", rate: "9" }], /0₮-өөс эхэлсэн/]]) {
    assert.match(readTiers(rows).problem, message);
    const { body, problem, sections } = leasingChanges(saved, { tiers: rows });
    assert.deepEqual([body, sections], [{}, ["terms"]]);
    assert.match(problem, message);
  }
});

test("хуваарь: 2 эсвэл 3 зай, нийт 7–90 хоног", () => {
  assert.deepEqual(readGaps(["10", "11"]), { gaps: [10, 11] });
  assert.match(readGaps(["10", ""]).problem, /бүхэл тоогоор/);
  assert.match(readGaps(["1", "2", "3"]).problem, /Одоо 6 хоног/);
  assert.match(readGaps(["60", "31"]).problem, /Одоо 91 хоног/);
});

test("серверийн хязгаараас урт бичвэрийг нэрээр нь хэлнэ", () => {
  assert.match(leasingChanges(saved, { smsOverdue: "а".repeat(401) }).problem, /«Хоцорсон» 400 тэмдэгтээс урт/);
});
