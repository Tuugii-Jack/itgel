import assert from "node:assert/strict";
import { test } from "node:test";
import "./helpers/tsImports.mjs";

const { cargoHref, cargoTabOf, chunksOf, countText, dayTitle, filterPeople, goodsText, isGood, peopleByDay, shippedText, smsText, storageText, unsent, waitedText } = await import("../features/cargo/lib/cargo.ts");
const { byVariant, feeKey, feeOf, goodFee, lineKey, NO_DRAFT, qtyOf, receivePlan, withFee, withLine } = await import("../features/cargo/lib/receive.ts");
const now = new Date("2026-12-28T04:00:00.000Z"), money = (amount) => `${amount.toLocaleString("en-US")}₮`;

test("хэсэг, холбоос: танихгүй хаяг эхний хэсэгт; ирсэн мөр гаргалтаараа олдоно", () => {
  assert.deepEqual(["", "transit", "arrived", "sms", "буруу"].map(cargoTabOf), ["print", "transit", "arrived", "sms", "print"]);
  assert.deepEqual([cargoHref("print"), cargoHref("transit", "r&1")], ["/workspace/shop/cargo?stage=print", "/workspace/shop/cargo?stage=transit&good=r%261"]);
  assert.deepEqual([isGood("r1", "r1"), isGood("g1:r1", "r1"), isGood("old:r1:2026-12-01", "r1"), isGood("g1:r2", "r1")], [true, true, true, false]);
});

test("өдрийн мөр Улаанбаатарын хуанлигаар: өнөөдөр, өчигдөр, огноо; замд яваа нь хоногоор", () => {
  assert.deepEqual([dayTitle("print", "2026-12-28", now), dayTitle("print", "2026-12-27", now), dayTitle("arrived", "2026-12-09", now), dayTitle("sms", null, now), dayTitle("print", null, now)], ["Өнөөдөр хаагдсан", "Өчигдөр хаагдсан", "12-р сарын 9-нд ирсэн", "Ирсэн огноо нь бүртгэгдээгүй", "Огноогүй"]);
  assert.deepEqual([dayTitle("transit", "2026-12-13", now), dayTitle("transit", "2026-12-28", now), shippedText("2026-12-13", now), shippedText("2026-12-28", now), shippedText(null, now)], ["15 хоносон", "Өнөөдөр гарсан", "12-р сарын 13-нд гарсан", "", ""]);
  // Шөнө дундаас хойш Улаанбаатарт аль хэдийн маргааш.
  assert.equal(dayTitle("print", "2026-12-28", new Date("2026-12-28T16:30:00.000Z")), "Өчигдөр хаагдсан");
  assert.equal(countText([{ qty: 80 }, { qty: 1 }]), "2 бараа, 81 ш");
  assert.deepEqual(chunksOf([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
});

test("хүний мөр: хүлээсэн хугацаа, SMS, агуулах", () => {
  assert.deepEqual([waitedText("2026-12-28T03:30:00.000Z", now), waitedText("2026-12-28T01:00:00.000Z", now), waitedText("2026-12-26T20:00:00.000Z", now), waitedText("2026-12-15T04:00:00.000Z", now), waitedText(null, now)], ["Сая", "3 цаг", "1 хоног", "13 хоног", "Огноогүй"]);
  assert.deepEqual([{ sms: "none", smsFailed: false }, { sms: "none", smsFailed: true }, { sms: "new" }, { sms: "sent", smsAt: null }, { sms: "waiting" }, { sms: "no_phone" }].map((row) => smsText(row, now)), ["Яваагүй", "Явсангүй", "Шинэ бараанд яваагүй", "Явсан", "Явсан эсэх тодорхойгүй", "Утасгүй"]);
  assert.deepEqual(["none", "new", "sent", "waiting", "no_phone"].map((sms) => unsent({ sms })), [true, true, false, false, false]);
  assert.deepEqual([{ storageDue: 14000, freeDaysLeft: 0 }, { storageDue: 0, freeDaysLeft: 13 }, { storageDue: 0, freeDaysLeft: 0 }, { storageDue: 0, freeDaysLeft: null, delivery: true }, { storageDue: 0, freeDaysLeft: null, delivery: false }].map((row) => storageText(row, money)), ["14,000₮", "13 хоног үнэгүй", "Үнэгүй хоног дууссан", "Хүргэлтээр", "Үнэгүй"]);
  assert.deepEqual([goodsText({ names: ["Модон ор"], pieces: 2 }), goodsText({ names: ["А", "Б", "В"], pieces: 4 })], ["Модон ор, 2 ш", "3 бараа, 4 ш"]);
});

test("хүн хайх нэр, утас, бараагаар; шүүлт; өдрөөр бүлэглэнэ", () => {
  const person = (id, more) => ({ id, name: "Б. Болор", phone: "99001122", names: ["Модон ор"], sms: "none", storageDue: 0, day: "2026-12-27", since: "2026-12-27T04:00:00.000Z", ...more });
  const people = [person("a"), person("b", { name: "Э. Анужин", phone: "88110000", names: ["Аяга 160 см"], sms: "sent", storageDue: 500 }), person("c", { name: null, phone: null, sms: "new", day: "2026-12-28", since: "2026-12-28T01:00:00.000Z" }), person("d", { day: null, since: null })];
  const ids = (filter, q) => filterPeople(people, filter, q).map((row) => row.id).join("");
  assert.deepEqual([ids("", ""), ids("unsent", ""), ids("storage", ""), ids("", "болор"), ids("", "9900-11"), ids("", "88 11"), ids("", "160"), ids("", "аяга анужин"), ids("unsent", "анужин"), ids("", "байхгүй")], ["abcd", "acd", "b", "ad", "ad", "b", "b", "b", "", ""]);
  assert.deepEqual(peopleByDay(people).map((row) => [row.day, row.people.map((one) => one.id).join("")]), [["2026-12-28", "c"], ["2026-12-27", "ab"], [null, "d"]]);
});

const variant = (name, waiting, cargoFee, arrived = 0) => ({ selections: name ? { Өнгө: name } : {}, label: name, ordered: waiting + arrived, arrived, waiting, cargoFee });
const good = (roundId, ...variants) => ({ id: roundId, roundId, name: `Бараа ${roundId}`, variants });

test("ирсэн болгох: анхдагч нь ирээгүй бүх ширхэг, сүүлийн үнээр; хоосон, буруу үнэ заагдана; 0 нь нэрээрээ", () => {
  const coat = good("r1", variant("Ягаан", 5, 5000), variant("Цэнхэр", 3, 5000), variant("Хар", 0, 5000, 2)), lamp = good("r2", variant("", 4, null, 2));
  assert.deepEqual(receivePlan([coat, lamp], {}), {
    lines: [{ roundId: "r1", selections: { Өнгө: "Ягаан" }, seen: 0, add: 5, cargoFee: 5000 }, { roundId: "r1", selections: { Өнгө: "Цэнхэр" }, seen: 0, add: 3, cargoFee: 5000 }, { roundId: "r2", selections: {}, seen: 2, add: 4, cargoFee: null }],
    goods: 2, pieces: 12, cargo: null, bad: [feeKey("r2")], free: [],
  });
  const free = receivePlan([coat, lamp], { r2: withFee(NO_DRAFT, "0") });
  assert.deepEqual([free.cargo, free.bad, free.free], [40000, [], ["Бараа r2"]]);
  for (const raw of ["-5", "1.5", "мянга", " "]) assert.deepEqual(receivePlan([lamp], { r2: withFee(NO_DRAFT, raw) }).bad, ["r2"], raw);
});

test("дутуу ирсэн: сонголт бүр өөр тоо, өөр карго; 0 ширхэг орохгүй; үлдсэнээс хэтрэхгүй; нэг үнэ бүгдэд нь", () => {
  const coat = good("r1", variant("Ягаан", 5, 5000), variant("Цэнхэр", 3, 5000)), [pink, blue] = coat.variants, key = lineKey(blue);
  assert.equal(byVariant(NO_DRAFT, coat), false);
  let draft = withLine({ ...NO_DRAFT, partial: true }, key, { qty: 0 });
  assert.deepEqual(receivePlan([coat], { r1: draft }).lines.map((line) => [line.selections.Өнгө, line.add]), [["Ягаан", 5]]);
  draft = withLine(withLine(draft, key, { qty: 2 }), key, { fee: "6500" });
  assert.deepEqual([qtyOf(draft, blue), feeOf(draft, blue), feeOf(draft, pink)], [2, "6500", "5000"]);
  assert.deepEqual([receivePlan([coat], { r1: draft }).pieces, receivePlan([coat], { r1: draft }).cargo], [7, 38000]);
  assert.equal(qtyOf(draft, { ...blue, waiting: 1 }), 1, "өөр хүн бүртгэсэн бол үлдсэнээр");
  // «Дутуу ирсэн»-ийг болисон ч өөр үнэтэй сонголтууд тусдаа талбартай хэвээр: нэгийг нь нууж бичихгүй.
  assert.equal(byVariant({ ...draft, partial: false }, coat), true);
  assert.equal(qtyOf({ ...draft, partial: false }, blue), 3);
  const same = withFee(draft, "7000");
  assert.deepEqual([goodFee(same, coat), feeOf(same, blue), qtyOf(same, blue)], ["7000", "7000", 2]);
});
