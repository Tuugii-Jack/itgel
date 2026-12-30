import { describe, expect, it } from 'vitest';
import { effectiveRoundStatus, roundDeadlinePassed, roundNotStarted, roundUnseen, shopRoundWhere, startText } from '../src/lib/roundShop.js';

describe('дэлгүүрийн харагдах тойрог', () => {
  const now = new Date('2026-08-20T12:00:00.000Z');

  it('хаах цаг хүрсэн бол хаагдсан', () => {
    expect(roundDeadlinePassed(new Date('2026-08-20T11:59:59.000Z'), now)).toBe(true);
    expect(roundDeadlinePassed(new Date('2026-08-20T12:00:00.000Z'), now)).toBe(true);
    expect(roundDeadlinePassed(new Date('2026-08-20T12:00:01.000Z'), now)).toBe(false);
    expect(roundDeadlinePassed(null, now)).toBe(false);
  });

  it('дэлгүүрт зөвхөн хаагдаагүй ACTIVE/SOLD_OUT', () => {
    const where = shopRoundWhere(now);
    expect(where.status).toEqual({ in: ['ACTIVE', 'SOLD_OUT'] });
    expect(where.OR).toEqual([{ closeAt: null }, { closeAt: { gt: now } }]);
  });

  it('ACTIVE + хүрсэн closeAt → CLOSED', () => {
    expect(
      effectiveRoundStatus('ACTIVE', new Date('2026-08-20T11:00:00.000Z'), now),
    ).toBe('CLOSED');
    expect(
      effectiveRoundStatus('ACTIVE', new Date('2026-08-20T13:00:00.000Z'), now),
    ).toBe('ACTIVE');
    expect(effectiveRoundStatus('HIDDEN', new Date('2026-08-20T11:00:00.000Z'), now)).toBe(
      'HIDDEN',
    );
  });

  it('эхлэх цаг: 1 секундийн өмнө эхлээгүй, яг цагтаа болон дараа нь эхэлсэн; хоосон бол шууд', () => {
    const at = (seconds: number) => new Date(now.getTime() + seconds * 1000);
    expect([1, 0, -1].map((left) => roundNotStarted({ startAt: at(left) }, now))).toEqual([true, false, false]);
    expect([roundNotStarted({ startAt: null }, now), roundNotStarted({}, now)]).toEqual([false, false]);
    expect([true, false].map((showBeforeStart) => roundUnseen({ startAt: at(1), showBeforeStart }, now))).toEqual([false, true]);
    expect(roundUnseen({ startAt: at(0), showBeforeStart: false }, now)).toBe(false);
  });

  it('эхлэх цагийг Улаанбаатарын өдрөөр нэрлэнэ', () => {
    // 2026-08-20 20:00 УБ.
    expect(startText(new Date('2026-08-20T14:30:00.000Z'), now)).toBe('өнөөдөр 22:30-д');
    // УБ-ын шөнө дундаас хойш: UTC-ээр нэг өдөр ч маргааш.
    expect(startText(new Date('2026-08-20T16:00:00.000Z'), now)).toBe('маргааш 00:00-д');
    expect(startText(new Date('2026-08-21T02:00:00.000Z'), now)).toBe('маргааш 10:00-д');
    expect(startText(new Date('2026-08-22T02:00:00.000Z'), now)).toBe('8-р сарын 22, 10:00-д');
  });
});
