import test from 'node:test';
import assert from 'node:assert/strict';
import { countSkipped, countSms, outcomeOf, smsCost } from '../lib/smsCount.ts';

const row = (customerId, phone, segments) => ({ customerId, name: customerId, phone, segments });

test('нэг хүний хоёр захиалга нэг хүн, хоёр SMS; урт бичвэр хэсгээр', () => {
  const rows = [row('a', '99000001', 1), row('a', '99000001', 2), row('b', '99000002', 1)];
  assert.deepEqual(countSms(rows), { people: 2, phones: 2, sms: 4, repeated: [{ name: 'a', phone: '99000001', orders: 2, sms: 3 }] });
  assert.equal(countSms(rows, true).sms, 3, 'бэлэн загвар нэг мессеж, нэг үнэ');
  assert.deepEqual(countSms([]), { people: 0, phones: 0, sms: 0, repeated: [] });
  assert.equal(countSms([{ name: null, phone: '1' }, { name: null, phone: '1' }]).people, 1, 'хуучин сервер customerId өгөхгүй');
});

test('алгасах хүнийг шалтгаанаар, нэг хүнийг нэг удаа', () => {
  const skip = (kind, customerId, orderId) => ({ kind, customerId, orderId, reason: 'Аль хэдийн илгээсэн' });
  assert.deepEqual(countSkipped([skip('not_arrived', 'a', '1'), skip('not_arrived', 'a', '2'), skip('no_phone', 'b', '3'), skip('already_sent', 'a', '4')]), {
    people: 2, reasons: [{ label: 'бараа ирээгүй', people: 1 }, { label: 'утасгүй', people: 1 }, { label: 'өмнө илгээсэн', people: 1 }],
  });
  assert.deepEqual(countSkipped([{ orderId: '1', customerId: 'a', kind: 'new_kind', reason: 'Шинэ шалтгаан' }]).reasons, [{ label: 'шинэ шалтгаан', people: 1 }]);
});

test('үнэ мэдэгдэхгүй бол дүн үгүй', () => {
  assert.equal(smsCost(12, 70), 840);
  assert.equal(smsCost(0, 70), 0);
  for (const price of [null, undefined, 0]) assert.equal(smsCost(12, price), null);
});

test('үр дүн: хэсгүүдийн нийлбэр, хариугүй хэсэг тодорхойгүй, оролдоогүй нь яваагүйд', () => {
  const part = (over) => ({ pending: 0, delivered: 0, unknown: 0, spent: 0, failed: [], ...over });
  assert.deepEqual(outcomeOf([part({ pending: 6, delivered: 1, unknown: 1, spent: 490 }), part({ pending: 1, failed: [{}], spent: 70 })], 12), { sent: 8, failed: 1, unknown: 1, left: 2, spent: 560 });
  assert.deepEqual(outcomeOf([part({ pending: 8, spent: 560 })], 16, 8), { sent: 8, failed: 0, unknown: 8, left: 0, spent: 560 });
  assert.equal(outcomeOf([part({ pending: 1, spent: null })], 1).spent, null);
});
