import assert from "node:assert/strict";
import { test } from "node:test";
import { parsePhones, smsSize } from "../features/leasing/sms/compose.ts";

test("дугаар: таслал, мөр, зай, зураас, +976; давхардсан, буруу нь ялгарна", () => {
  assert.deepEqual(parsePhones("99112233, 8811-2233\n+976 9500 1122;97699112234 99112233"), { phones: ["99112233", "88112233", "95001122", "99112234"], invalid: [], repeated: true });
  assert.deepEqual(parsePhones("9911223 абв 11223344 991122334"), { phones: [], invalid: ["9911223", "абв", "11223344", "991122334"], repeated: false });
  assert.deepEqual(parsePhones(" "), { phones: [], invalid: [], repeated: false });
  // Хоёр буруу бичсэн дугаарыг нийлүүлж өөр хүний дугаар үүсгэхгүй.
  assert.deepEqual(parsePhones("991122 3388"), { phones: [], invalid: ["991122", "3388"], repeated: false });
});

test("бичвэрийн хэмжээ серверийнхтэй ижил", () => {
  assert.deepEqual([smsSize(""), smsSize("a".repeat(160)), smsSize("a".repeat(161)), smsSize("ө".repeat(70)), smsSize("ө".repeat(71)), smsSize("ө".repeat(210))], [[0, 0], [160, 1], [161, 2], [70, 1], [71, 2], [210, 4]].map(([chars, segments]) => ({ chars, segments })));
});
