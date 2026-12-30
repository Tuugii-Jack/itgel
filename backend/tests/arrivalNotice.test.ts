import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/prisma.js', () => ({ prisma: {} }));

import { decideNotice } from '../src/modules/batches/arrivalNotice.js';

const now = Date.parse('2026-12-28T10:00:00Z');
const item = (over: object = {}) => ({ cancelledAt: null, arrivedAt: new Date(now), arrivedQty: 1, qty: 1, handedOverAt: null, handedOverQty: 0, ...over });
const order = (over: object = {}) => ({ id: 'o1', status: 'ARRIVED' as const, deletedAt: null, arrivalNotifiedAt: null as Date | null, items: [item()], ...over });
type Row = Parameters<typeof decideNotice>[1][number];
const sms = (over: Partial<Row> = {}): Row => ({
  id: 'd1', relatedType: 'customer', relatedId: 'c1', covers: { o1: 1 }, provider: 'verify', status: 'queued', error: null, providerMessageId: 'm1',
  acceptedAt: new Date(now - 60_000), createdAt: new Date(now - 60_000), updatedAt: new Date(now - 60_000), ...over,
});
const waitingReply = (over: Partial<Row> = {}) => sms({ status: 'unknown', acceptedAt: null, providerMessageId: null, ...over });
const decide = (o: ReturnType<typeof order>, rows: Row[] = [], opts: object = {}) => {
  const { last: _last, reason: _reason, ...result } = decideNotice(o, rows, { now, ...opts }) as { ok: boolean; kind?: string; last?: Row; reason?: string };
  return result;
};

describe('захиалгыг хүнд нь хэлэх үү', () => {
  it('хэлээгүй, ирсэн бараатай бол хэлнэ', () => {
    expect(decide(order())).toEqual({ ok: true });
  });

  it('ирээгүй, авчихсан, цуцлагдсан бараанд SMS илгээхгүй', () => {
    expect(decide(order({ items: [item({ arrivedAt: null, arrivedQty: 0 })] }))).toEqual({ ok: false, kind: 'not_arrived' });
    expect(decide(order({ items: [item({ handedOverAt: new Date(now), handedOverQty: 1 })] }))).toEqual({ ok: false, kind: 'handed_over' });
    expect(decide(order({ status: 'CANCELLED' }))).toEqual({ ok: false, kind: 'closed' });
  });

  it('явсан SMS-ийг давтахгүй: мэдэгдсэн тэмдэг нь алга болсон ч', () => {
    for (const status of ['queued', 'sent', 'delivered', 'unknown', 'failed'] as const) expect(decide(order(), [sms({ status })]), status).toEqual({ ok: false, kind: 'already_sent' });
    expect(decide(order({ arrivalNotifiedAt: new Date(now) }))).toEqual({ ok: false, kind: 'already_sent' });
  });

  it('хэлснээс хойш шинэ ширхэг ирвэл дахин хэлнэ; солих, цуцлах, тоог засах нь шинэ бараа биш', () => {
    const told = [sms({ covers: { o1: 2 } })], notified = { arrivalNotifiedAt: new Date(now) };
    expect(decide(order({ ...notified, items: [item({ qty: 3, arrivedQty: 3 })] }), told)).toEqual({ ok: true });
    expect(decide(order({ ...notified, items: [item({ qty: 3, arrivedQty: 2 })] }), told)).toEqual({ ok: false, kind: 'already_sent' });
    expect(decide(order({ ...notified, items: [item({ qty: 1, arrivedQty: 1 }), item({ qty: 1, arrivedQty: 1 })] }), told), 'нэгийг нь өөр өнгөөр сольсон').toEqual({ ok: false, kind: 'already_sent' });
    expect(decide(order({ ...notified, items: [item(), item({ cancelledAt: new Date(now) }), item()] }), told), 'нэгийг нь цуцалсны дараа шинэ ирсэн').toEqual({ ok: true });
  });

  it('хариу нь ирээгүй: ижил түлхүүрээр үргэлжлүүлж болох хугацаанд л жагсаалтад', () => {
    expect(decide(order(), [waitingReply()])).toEqual({ ok: true });
    expect(decide(order(), [waitingReply({ createdAt: new Date(now - 25 * 3_600_000) })])).toEqual({ ok: false, kind: 'waiting' });
    expect(decide(order(), [waitingReply({ provider: 'callpro' })])).toEqual({ ok: false, kind: 'waiting' });
    expect(decide(order(), [waitingReply({ status: 'unsent' })]), 'огт явж үзээгүй').toEqual({ ok: true });
  });

  it('яг одоо илгээж байгаа бол хэн ч, «Дахин илгээх» ч давхар явуулахгүй', () => {
    const flying = [waitingReply({ status: 'pending', updatedAt: new Date(now - 1_000) })];
    expect(decide(order(), flying)).toEqual({ ok: false, kind: 'waiting' });
    expect(decide(order(), flying, { resend: true })).toEqual({ ok: false, kind: 'waiting' });
  });

  it('татгалзсан SMS хэлсэнд тооцогдохгүй; түүнээс өмнө хэлсэн нь хэвээр', () => {
    const refused = sms({ id: 'd2', status: 'failed', acceptedAt: null, covers: { o1: 2 } });
    expect(decide(order(), [refused])).toEqual({ ok: true });
    const two = order({ arrivalNotifiedAt: new Date(now), items: [item({ qty: 2, arrivedQty: 2 })] });
    expect(decide(two, [refused, sms()]), 'шинэ бараанд нь дахин оролдоно').toEqual({ ok: true });
    expect(decide(order({ arrivalNotifiedAt: new Date(now) }), [refused, sms()])).toEqual({ ok: false, kind: 'already_sent' });
  });

  it('захиалга бүрээр явдаг байсан үеийн мөр: бүгдийг нь хэлсэн, хариугүйг нь давтахгүй', () => {
    const old = { relatedType: 'order', relatedId: 'o1', covers: null };
    expect(decide(order({ items: [item({ qty: 5, arrivedQty: 5 })] }), [sms(old)])).toEqual({ ok: false, kind: 'already_sent' });
    expect(decide(order(), [waitingReply(old)])).toEqual({ ok: false, kind: 'waiting' });
    expect(decide(order(), [waitingReply({ ...old, status: 'unsent' })])).toEqual({ ok: true });
  });

  it('өөр захиалгын SMS хамаарахгүй', () => {
    expect(decide(order(), [sms({ covers: { o2: 9 } })])).toEqual({ ok: true });
  });
});
