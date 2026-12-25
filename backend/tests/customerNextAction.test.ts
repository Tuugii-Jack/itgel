import { describe, expect, it } from 'vitest';
import { customerNextActionOf, customerOrderProgress } from '../src/modules/orders/customerNextAction.js';
import type { OrderTotals } from '../src/services/money.js';

const paid: OrderTotals = {
  subtotal: 100_000,
  deliveryFee: 0,
  storageFee: 0,
  cargoFee: 0,
  leasingFee: 0,
  total: 100_000,
  paidAmount: 100_000,
  refundedAmount: 0,
  netPaid: 100_000,
  writtenOffAmount: 0,
  dueAmount: 0,
};

describe('хэрэглэгчийн захиалгын явц', () => {
  it('хэсэгчилсэн ирэлтийг бүтэн ирсэн мэт харуулахгүй', () => {
    const progress = customerOrderProgress({
      status: 'ARRIVED',
      items: [
        { qty: 1, arrivedAt: new Date(), arrivedQty: 1, handedOverAt: null },
        { qty: 1, arrivedAt: null, arrivedQty: 0, handedOverAt: null },
      ],
    });
    expect(progress.find((s) => s.current)?.key).toBe('arrived');
    expect(progress.find((s) => s.key === 'handed')?.reached).toBe(false);
  });

  it('цуцлагдсан захиалгад шат гэрэлтэхгүй', () => {
    const progress = customerOrderProgress({
      status: 'CANCELLED',
      items: [{ qty: 1, arrivedAt: new Date(), arrivedQty: 1, handedOverAt: null }],
    });
    expect(progress.every((s) => !s.reached && !s.current)).toBe(true);
  });

  it('бэлэн бараанд замд шатыг харуулахгүй', () => {
    const progress = customerOrderProgress({
      status: 'CONFIRMED',
      readyStock: true,
      items: [{ qty: 1, arrivedAt: null, arrivedQty: 0, handedOverAt: null }],
    });
    expect(progress.map((s) => s.key)).toEqual(['placed', 'confirmed', 'arrived', 'handed']);
  });

  it('төлөөгүй шинэ захиалгыг баталгаажсан гэж харуулахгүй', () => {
    const items = [{ qty: 1, arrivedAt: null, arrivedQty: 0, handedOverAt: null }];
    const at = (status: string, readyStock = false) => customerOrderProgress({ status, readyStock, items }).filter((s) => s.reached).map((s) => s.key);
    expect(at('NEW')).toEqual(['placed']);
    expect(at('NEW', true)).toEqual(['placed']);
    expect(at('CONFIRMED')).toEqual(['placed', 'confirmed']);
    expect(at('CONFIRMED', true)).toEqual(['placed', 'confirmed']);
  });

  it('барааны үнэ бүрэн төлөгдсөн шинэ захиалгыг баталгаажсан гэж харуулна', () => {
    const items = [{ qty: 1, arrivedAt: null, arrivedQty: 0, handedOverAt: null }];
    const current = (totals: OrderTotals, status = 'NEW', readyStock = false) =>
      customerNextActionOf({ code: 'PH-AAAAAA', status, items, totals, readyStock }).progress.find((s) => s.current)?.key;
    expect(current(paid)).toBe('confirmed');
    expect(current(paid, 'NEW', true)).toBe('confirmed');
    expect(current({ ...paid, paidAmount: 0, netPaid: 0, dueAmount: 100_000 })).toBe('placed');
    expect(current({ ...paid, paidAmount: 99_999, netPaid: 99_999, dueAmount: 1 })).toBe('placed');
    // Буцаасан мөнгө төлсөнд тооцогдохгүй; лизингийн шимтгэл дангаараа барааны үнэ биш.
    expect(current({ ...paid, refundedAmount: 40_000, netPaid: 60_000, dueAmount: 40_000 })).toBe('placed');
    expect(current({ ...paid, leasingFee: 10_000, total: 110_000, paidAmount: 10_000, netPaid: 10_000, dueAmount: 100_000 })).toBe('placed');
    // Карго, хураамж дараа нэмэгдсэн ч барааны үнэ төлөгдсөн хэвээр.
    expect(current({ ...paid, cargoFee: 5_000, total: 105_000, dueAmount: 5_000 })).toBe('confirmed');
    expect(customerNextActionOf({ code: 'PH-AAAAAA', status: 'CANCELLED', items, totals: paid }).progress.every((s) => !s.reached)).toBe(true);
  });

  it('олгох боломжтой үед л pickup QR өгнө', () => {
    const waiting = customerNextActionOf({
      code: 'PH-AAAAAA',
      status: 'IN_TRANSIT',
      items: [{ qty: 1, arrivedAt: null, arrivedQty: 0, handedOverAt: null }],
      totals: paid,
    });
    expect(waiting.pickupQr).toBeNull();
    expect(waiting.etaFrom).toBeNull();

    const ready = customerNextActionOf({
      code: 'PH-AAAAAA',
      status: 'ARRIVED',
      items: [{ qty: 1, arrivedAt: new Date(), arrivedQty: 1, handedOverAt: null }],
      totals: paid,
    });
    expect(ready.pickupQr).toBe('itgel:pickup:PH-AAAAAA');
    expect(ready.cta).toBe('pickup');
  });

  it('хэсэгчилсэн ирэлт/олголтын тоог хэрэглэгчид зөв харуулна', () => {
    const next = customerNextActionOf({
      code: 'PH-CCCCCC',
      status: 'ARRIVED',
      items: [
        {
          qty: 10,
          arrivedAt: null,
          arrivedQty: 4,
          handedOverAt: new Date(),
          handedOverQty: 2,
        },
      ],
      totals: paid,
    });
    expect(next.cta).toBe('pickup');
    expect(next.pickupQr).toBe('itgel:pickup:PH-CCCCCC');
    expect(next.detail).toContain('Ирсэн 4, олгосон 2, одоо авах 2, ирээгүй 6');
  });

  it('бүгд ирсэн, юу ч олгоогүй бол тоо жагсаахгүй: энгийн өгүүлбэр хангалттай', () => {
    const next = customerNextActionOf({
      code: 'PH-DDDDDD', status: 'ARRIVED', totals: paid,
      items: [{ qty: 1, arrivedAt: new Date(), arrivedQty: 1, handedOverAt: null }],
    });
    expect(next.detail).not.toMatch(/олгосон 0|ирээгүй 0/);
  });

  it('хэсэгчилсэн төлбөрийг барааны явцаас тусад нь заана', () => {
    const next = customerNextActionOf({
      code: 'PH-BBBBBB',
      status: 'ARRIVED',
      items: [{ qty: 1, arrivedAt: new Date(), arrivedQty: 1, handedOverAt: null }],
      totals: { ...paid, paidAmount: 40_000, netPaid: 40_000, dueAmount: 60_000 },
    });
    expect(next.cta).toBe('pay');
    expect(next.nextPayAmount).toBe(60_000);
    expect(next.pickupQr).toBe('itgel:pickup:PH-BBBBBB');
  });

  it('лизингийн ирсэн бараа: үлдэгдлээ бүрэн төлсний дараа өгнө гэж хэлж, олголтын QR харуулахгүй', () => {
    const order = {
      code: 'PH-LLLLLL',
      status: 'ARRIVED',
      isLeasing: true,
      items: [{ qty: 1, arrivedAt: new Date(), arrivedQty: 1, handedOverAt: null }],
      canChooseFulfilment: true,
    };
    const owes = { ...paid, subtotal: 100_000, leasingFee: 10_000, paidAmount: 40_000, netPaid: 40_000, dueAmount: 70_000 };
    const next = customerNextActionOf({ ...order, totals: owes });
    expect(next).toMatchObject({ key: 'pay_then_pickup', cta: 'pay', nextPayAmount: 70_000, pickupQr: null });
    expect(next.detail).toMatch(/Бараа ирсэн.*үлдэгдлээ бүрэн төлсний дараа/);
    // Бүрэн төлсөн бол өмнөх шигээ авах аргаа сонгоно, QR нь гарна.
    const settled = customerNextActionOf({ ...order, totals: { ...owes, paidAmount: 110_000, netPaid: 110_000, dueAmount: 0 } });
    expect(settled).toMatchObject({ key: 'choose_fulfilment', pickupQr: 'itgel:pickup:PH-LLLLLL' });
  });
});
