import { describe, expect, it } from 'vitest';
import { customerNextActionOf, customerOrderProgress } from '../src/modules/orders/customerNextAction.js';
import { CUSTOMER_STATE_LABEL, goodsParts, isOrdered, partsText, STATE_LABEL } from '../src/modules/orders/state.js';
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
      ordered: true,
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
      ordered: true,
      items: [{ qty: 1, arrivedAt: new Date(), arrivedQty: 1, handedOverAt: null }],
    });
    expect(progress.every((s) => !s.reached && !s.current)).toBe(true);
  });

  it('бэлэн бараанд замд шатыг харуулахгүй', () => {
    const progress = customerOrderProgress({
      status: 'CONFIRMED',
      readyStock: true,
      ordered: true,
      items: [{ qty: 1, arrivedAt: null, arrivedQty: 0, handedOverAt: null }],
    });
    expect(progress.map((s) => s.key)).toEqual(['placed', 'arrived', 'handed']);
  });

  it('төлөөгүй захиалгад аль ч шат эхлээгүй; захиалмагц «Захиалсан», багцад ормогц «Замд»', () => {
    const items = [{ qty: 1, arrivedAt: null, arrivedQty: 0, handedOverAt: null }];
    const at = (ordered: boolean, onTheWay = false) => customerOrderProgress({ status: 'NEW', ordered, onTheWay, items }).filter((s) => s.reached).map((s) => s.label);
    expect([at(false), at(true), at(true, true)]).toEqual([[], ['Захиалсан'], ['Захиалсан', 'Замд']]);
  });

  it('«Захиалсан эсэх» нэг дүрмээр: бүтэн төлсөн, шимтгэл орсон, эсвэл ADMIN оруулсан', () => {
    const row = { status: 'NEW' as const, subtotal: 100_000, paidAmount: 100_000, refundedAmount: 0, leasingFee: 0, shopPaidAmount: 0 };
    expect(isOrdered(row)).toBe(true);
    expect(isOrdered({ ...row, paidAmount: 0 })).toBe(false);
    expect(isOrdered({ ...row, paidAmount: 99_999 })).toBe(false);
    // Буцаасан мөнгө төлсөнд тооцогдохгүй. Лизингт шимтгэл нь хангалттай, дэлгүүрт төлсөн карго шимтгэл биш.
    expect(isOrdered({ ...row, refundedAmount: 1 })).toBe(false);
    expect(isOrdered({ ...row, leasingFee: 10_000, paidAmount: 10_000 })).toBe(true);
    expect(isOrdered({ ...row, leasingFee: 10_000, paidAmount: 10_000, shopPaidAmount: 5_000 })).toBe(false);
    // ADMIN дутуу төлбөртэй оруулсан; цуцалсан.
    expect([isOrdered({ ...row, status: 'CONFIRMED', paidAmount: 0 }), isOrdered({ ...row, status: 'CANCELLED' })]).toEqual([true, false]);
  });

  it('нэг мөрийн ширхэг өөр төлөвтэй бол тоогоор нь хэлнэ', () => {
    const order = { status: 'IN_TRANSIT' as const, subtotal: 1, paidAmount: 1, refundedAmount: 0, leasingFee: 0, shopPaidAmount: 0, batchId: 'b', batchOmittedAt: null, items: [] as never[] };
    const say = (qty: number, arrivedQty: number, handedOverQty: number, batchId: string | null = 'b', labels = STATE_LABEL) =>
      partsText(goodsParts(order, { qty, arrivedQty, handedOverQty, round: { batchId, closeAt: new Date() } }), labels);
    expect([say(3, 2, 0), say(3, 3, 0), say(3, 0, 0), say(4, 3, 1)]).toEqual(['2 нь ирсэн, 1 нь замд', 'Ирсэн', 'Замд', '1 нь олгосон, 2 нь ирсэн, 1 нь замд']);
    expect([say(1, 1, 1), say(1, 1, 1, 'b', CUSTOMER_STATE_LABEL)]).toEqual(['Олгосон', 'Авсан']);
    expect(partsText(goodsParts({ ...order, batchId: null }, { qty: 1, round: { batchId: null, closeAt: new Date() } }))).toBe('Захиалсан');
  });

  it('олгох боломжтой үед л pickup QR өгнө', () => {
    const waiting = customerNextActionOf({
      ordered: true,
      code: 'PH-AAAAAA',
      status: 'IN_TRANSIT',
      items: [{ qty: 1, arrivedAt: null, arrivedQty: 0, handedOverAt: null }],
      totals: paid,
    });
    expect(waiting.pickupQr).toBeNull();
    expect(waiting.etaFrom).toBeNull();

    const ready = customerNextActionOf({
      ordered: true,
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
      ordered: true,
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
      ordered: true,
      code: 'PH-DDDDDD', status: 'ARRIVED', totals: paid,
      items: [{ qty: 1, arrivedAt: new Date(), arrivedQty: 1, handedOverAt: null }],
    });
    expect(next.detail).not.toMatch(/олгосон 0|ирээгүй 0/);
  });

  it('хэсэгчилсэн төлбөрийг барааны явцаас тусад нь заана', () => {
    const next = customerNextActionOf({
      ordered: true,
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
    const next = customerNextActionOf({ ordered: true, ...order, totals: owes });
    expect(next).toMatchObject({ key: 'pay_then_pickup', cta: 'pay', nextPayAmount: 70_000, pickupQr: null });
    expect(next.detail).toMatch(/Бараа ирсэн.*үлдэгдлээ бүрэн төлсний дараа/);
    // Бүрэн төлсөн бол өмнөх шигээ авах аргаа сонгоно, QR нь гарна.
    const settled = customerNextActionOf({ ordered: true, ...order, totals: { ...owes, paidAmount: 110_000, netPaid: 110_000, dueAmount: 0 } });
    expect(settled).toMatchObject({ key: 'choose_fulfilment', pickupQr: 'itgel:pickup:PH-LLLLLL' });
  });
});
