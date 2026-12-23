import assert from "node:assert/strict";
import { test } from "node:test";
import { doneText, waitingText } from "../lib/waitingText.ts";

test("a button names the action it is waiting for", () => {
  assert.equal(waitingText("Хадгалах"), "Хадгалж байна…");
  assert.equal(waitingText("Төлбөр шалгах"), "Төлбөр шалгаж байна…");
  assert.equal(waitingText("3 дугаарт илгээх"), "3 дугаарт илгээж байна…");
  assert.equal(waitingText("Цааш үзэх · 24 бараа"), "Цааш ачаалж байна…");
  assert.equal(doneText("Хадгалах"), "Хадгаллаа");
  assert.equal(doneText("Карго хадгалах"), "Карго хадгаллаа");
});

test("an unknown label has no made-up verb", () => {
  assert.equal(waitingText("Хүргэсэн"), null);
  assert.equal(waitingText(""), null);
  assert.equal(doneText("Хүргэсэн"), "Боллоо");
});
