import assert from "node:assert/strict";
import { test } from "node:test";
import "./helpers/tsImports.mjs";

const { correctionWarnings, manualPayBody, manualPayReady, NO_PAYMENT, parsedAmount } = await import("../features/orders/lib/manualPay.ts");
const draft = (extra) => ({ ...NO_PAYMENT, method: "CASH", ...extra });

test("анхдагч дүн бүтэн үлдэгдэл, багасгаж болно, ихэсгэж болохгүй", () => {
  assert.equal(parsedAmount(draft(), 45_000), 45_000);
  assert.equal(parsedAmount(draft(), 30_000), 30_000, "нийт дүн өөрчлөгдвөл дагана");
  assert.equal(parsedAmount(draft({ amount: "20,000" }), 45_000), 20_000);
  for (const amount of ["45,001", "0", "", "-5", "1.5", "мянга"]) assert.equal(manualPayReady(draft({ amount }), 45_000), false, amount);
  assert.equal(manualPayReady(draft(), 0), false);
});

test("арга заавал сонгоно; дансанд дугаар заавал, картад биш; бэлэнд дугаар явахгүй", () => {
  assert.equal(manualPayReady(NO_PAYMENT, 45_000), false);
  assert.equal(manualPayReady(draft({ method: "BANK_TRANSFER", reference: "  " }), 45_000), false);
  assert.equal(manualPayReady(draft({ method: "BANK_TRANSFER", reference: "ХААН 1" }), 45_000), true);
  assert.equal(manualPayReady(draft({ method: "CARD" }), 45_000), true);
  assert.deepEqual(manualPayBody(draft({ method: "CARD", reference: " 77 " }), 45_000), { method: "CARD", amount: 45_000, due: 45_000, reference: "77" });
  assert.deepEqual(manualPayBody(draft({ method: "CARD" }), 45_000), { method: "CARD", amount: 45_000, due: 45_000 });
  assert.deepEqual(manualPayBody(draft({ amount: "5000", reference: "x" }), 45_000), { method: "CASH", amount: 5_000, due: 45_000 });
});

test("залруулгын анхааруулга: олгосон, жолоочид, лизингийн тооцоо", () => {
  assert.deepEqual(correctionWarnings({ handedQty: 0, courierQty: 0, settled: false }), []);
  const all = correctionWarnings({ handedQty: 2, courierQty: 1, settled: true }).join(" ");
  for (const word of ["олгогдсон (2 ширхэг)", "жолоочид өгөгдсөн (1 ширхэг)", "Лизингийн тооцоонд"]) assert.ok(all.includes(word));
});
